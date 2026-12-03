(function registerCnnModel(global) {
  "use strict";

  const imageSize = 8;
  const kernelSize = 3;
  const mapSize = imageSize - kernelSize + 1;
  const featureCount = 4;
  const shapes = [
    [[0, 1], [1, 1], [2, 1]],
    [[1, 0], [1, 1], [1, 2]],
    [[0, 0], [0, 1], [0, 2], [1, 2], [2, 2]],
  ];
  const trainPositions = [[1, 1], [1, 3], [2, 1], [2, 3]];
  const testPositions = [[4, 1], [4, 3], [3, 4], [4, 4]];

  function seededRandom(seed) {
    let state = seed >>> 0;
    return () => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 0x100000000;
    };
  }

  function makeDataset(seed, noise) {
    const random = seededRandom(seed);
    function makeSplit(positions) {
      const samples = [];
      for (const [x, y] of positions) {
        shapes.forEach((shape, label) => {
          for (let repeat = 0; repeat < 2; repeat += 1) {
            const pixels = Float64Array.from({ length: imageSize ** 2 }, () => random() * noise);
            for (const [dx, dy] of shape) {
              pixels[(y + dy) * imageSize + x + dx] = 1 - random() * noise;
            }
            samples.push({ pixels, label, x, y });
          }
        });
      }
      return samples;
    }
    return { train: makeSplit(trainPositions), test: makeSplit(testPositions) };
  }

  function makeNetwork(seed, kind) {
    const random = seededRandom(seed);
    function layer(units, fanIn, bias) {
      const scale = Math.sqrt(6 / fanIn);
      return Array.from({ length: units }, () => ({
        weights: Float64Array.from({ length: fanIn }, () => (2 * random() - 1) * scale),
        bias,
      }));
    }
    return {
      kind,
      hidden: layer(featureCount, kind === "cnn" ? kernelSize ** 2 : imageSize ** 2, 0.05),
      output: layer(shapes.length, featureCount, 0),
    };
  }

  function denseScore(inputs, unit) {
    let score = unit.bias;
    for (let index = 0; index < inputs.length; index += 1) {
      score += inputs[index] * unit.weights[index];
    }
    return score;
  }

  function convolve(pixels, unit, includeMap) {
    const map = includeMap ? new Float64Array(mapSize ** 2) : null;
    let activation = 0;
    let peak = -1;
    for (let y = 0; y < mapSize; y += 1) {
      for (let x = 0; x < mapSize; x += 1) {
        let score = unit.bias;
        for (let row = 0; row < kernelSize; row += 1) {
          const inputStart = (y + row) * imageSize + x;
          const weightStart = row * kernelSize;
          for (let column = 0; column < kernelSize; column += 1) {
            score += pixels[inputStart + column] * unit.weights[weightStart + column];
          }
        }
        const value = Math.max(0, score);
        const index = y * mapSize + x;
        if (map) map[index] = value;
        if (value > activation) {
          activation = value;
          peak = index;
        }
      }
    }
    return { activation, peak, map };
  }

  function forward(pixels, net, includeMaps = false) {
    const features = net.kind === "cnn"
      ? net.hidden.map((unit) => convolve(pixels, unit, includeMaps))
      : net.hidden.map((unit) => ({ activation: Math.max(0, denseScore(pixels, unit)) }));
    const activations = features.map((feature) => feature.activation);
    const logits = net.output.map((unit) => denseScore(activations, unit));
    const largest = Math.max(...logits);
    const exponentials = logits.map((score) => Math.exp(score - largest));
    const total = exponentials.reduce((sum, value) => sum + value, 0);
    return {
      features,
      activations,
      probabilities: exponentials.map((value) => value / total),
      logits,
      logPartition: largest + Math.log(total),
      prediction: logits.indexOf(largest),
    };
  }

  function evaluate(samples, net) {
    let loss = 0;
    let correct = 0;
    const predictions = samples.map(({ pixels, label }) => {
      const { prediction, probabilities, logits, logPartition } = forward(pixels, net);
      loss += logPartition - logits[label];
      if (prediction === label) correct += 1;
      return { label: prediction, probabilities };
    });
    return { loss: loss / samples.length, accuracy: correct / samples.length, predictions };
  }

  function copyLayer(layer) {
    return layer.map((unit) => ({ weights: unit.weights.slice(), bias: unit.bias }));
  }

  function zeroGradients(layer) {
    return layer.map((unit) => ({ weights: new Float64Array(unit.weights.length), bias: 0 }));
  }

  function accumulateDense(gradient, inputs, delta) {
    gradient.bias += delta;
    for (let index = 0; index < inputs.length; index += 1) {
      gradient.weights[index] += delta * inputs[index];
    }
  }

  function accumulateKernel(gradient, pixels, peak, delta) {
    // Global max pooling sends the gradient back through the winning patch.
    const x = peak % mapSize;
    const y = Math.floor(peak / mapSize);
    gradient.bias += delta;
    for (let row = 0; row < kernelSize; row += 1) {
      for (let column = 0; column < kernelSize; column += 1) {
        gradient.weights[row * kernelSize + column] += delta * pixels[(y + row) * imageSize + x + column];
      }
    }
  }

  function updateLayer(layer, gradients, step) {
    layer.forEach((unit, index) => {
      const gradient = gradients[index];
      unit.bias -= step * gradient.bias;
      for (let weight = 0; weight < unit.weights.length; weight += 1) {
        unit.weights[weight] -= step * gradient.weights[weight];
      }
    });
  }

  function train(samples, net, learningRate, epochs) {
    const next = { kind: net.kind, hidden: copyLayer(net.hidden), output: copyLayer(net.output) };
    const step = learningRate / samples.length;
    for (let epoch = 0; epoch < epochs; epoch += 1) {
      const hiddenGradients = zeroGradients(next.hidden);
      const outputGradients = zeroGradients(next.output);
      for (const { pixels, label } of samples) {
        const { features, activations, probabilities } = forward(pixels, next);
        const outputDeltas = probabilities.map((probability, index) => probability - Number(label === index));
        outputDeltas.forEach((delta, index) => accumulateDense(outputGradients[index], activations, delta));
        features.forEach(({ activation, peak }, index) => {
          if (activation === 0) return;
          const delta = outputDeltas.reduce((sum, value, output) => sum + value * next.output[output].weights[index], 0);
          if (net.kind === "cnn") accumulateKernel(hiddenGradients[index], pixels, peak, delta);
          else accumulateDense(hiddenGradients[index], pixels, delta);
        });
      }
      updateLayer(next.hidden, hiddenGradients, step);
      updateLayer(next.output, outputGradients, step);
    }
    return next;
  }

  global.CnnModel = { imageSize, kernelSize, mapSize, convolve, makeDataset, makeNetwork, forward, evaluate, train };
})(typeof window === "undefined" ? globalThis : window);
