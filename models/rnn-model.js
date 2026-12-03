(function registerRnnModel(global) {
  "use strict";

  const core = global.ModelCore;
  if (!core) throw new Error("RnnModel requires model-core.js before rnn-model.js");
  const { binaryLogitLoss, seededRandom, sigmoid } = core;
  const hiddenSize = 4;
  const symbolCount = 4;
  const maxGradientNorm = 2;
  const weightKeys = ["inputWeights", "recurrentWeights", "hiddenBias", "outputWeights"];

  function makeDataset(length, seed) {
    if (!Number.isInteger(length) || length < 2 || length > 12) {
      throw new RangeError("Sequence length must be an integer from 2 to 12");
    }
    const random = seededRandom(seed);
    const suffixes = Array.from({ length: 2 ** (length - 1) }, (_, index) => index);
    for (let index = suffixes.length - 1; index > 0; index -= 1) {
      const pick = Math.floor(random() * (index + 1));
      [suffixes[index], suffixes[pick]] = [suffixes[pick], suffixes[index]];
    }

    const trainPairs = Math.min(16, suffixes.length / 2);
    const testPairs = Math.min(8, suffixes.length - trainPairs);
    function examples(masks) {
      return masks.flatMap((mask) => {
        const tail = Array.from({ length: length - 1 }, (_, bit) => 2 + ((mask >> bit) & 1));
        return [0, 1].map((label) => ({ tokens: [label, ...tail], label }));
      });
    }

    return {
      train: examples(suffixes.slice(0, trainPairs)),
      test: examples(suffixes.slice(trainPairs, trainPairs + testPairs)),
    };
  }

  function makeNetwork(seed) {
    const random = seededRandom(seed);
    const weights = (length, scale) => Float64Array.from({ length }, () => (2 * random() - 1) * scale);
    const inputWeights = weights(hiddenSize * symbolCount, 0.35);
    const recurrentWeights = weights(hiddenSize ** 2, 0.08);
    // A diagonal near one lets the initial network carry some state across steps.
    for (let unit = 0; unit < hiddenSize; unit += 1) {
      recurrentWeights[unit * hiddenSize + unit] += 0.85;
    }
    return {
      inputWeights,
      recurrentWeights,
      hiddenBias: new Float64Array(hiddenSize),
      outputWeights: weights(hiddenSize, 0.35),
      outputBias: 0,
    };
  }

  function forward(tokens, net) {
    const states = [new Float64Array(hiddenSize)];
    for (const token of tokens) {
      const previous = states.at(-1);
      const hidden = new Float64Array(hiddenSize);
      for (let unit = 0; unit < hiddenSize; unit += 1) {
        let total = net.hiddenBias[unit] + net.inputWeights[unit * symbolCount + token];
        for (let from = 0; from < hiddenSize; from += 1) {
          total += net.recurrentWeights[unit * hiddenSize + from] * previous[from];
        }
        hidden[unit] = Math.tanh(total);
      }
      states.push(hidden);
    }

    const last = states.at(-1);
    const logit = last.reduce((total, value, unit) => total + value * net.outputWeights[unit], net.outputBias);
    return { states, logit, probability: sigmoid(logit) };
  }

  function zeroGradients(net) {
    const gradients = { outputBias: 0 };
    for (const key of weightKeys) gradients[key] = new Float64Array(net[key].length);
    return gradients;
  }

  function backward(sample, net, { states, probability }, gradients, norms) {
    const outputDelta = probability - sample.label;
    gradients.outputBias += outputDelta;
    const last = states.at(-1);
    let stateGradient = new Float64Array(hiddenSize);
    let previousGradient = new Float64Array(hiddenSize);
    for (let unit = 0; unit < hiddenSize; unit += 1) {
      gradients.outputWeights[unit] += outputDelta * last[unit];
      stateGradient[unit] = net.outputWeights[unit] * outputDelta;
    }

    for (let step = sample.tokens.length - 1; step >= 0; step -= 1) {
      if (norms) norms[step] = Math.hypot(...stateGradient);
      previousGradient.fill(0);
      const hidden = states[step + 1];
      const previous = states[step];
      const token = sample.tokens[step];
      for (let unit = 0; unit < hiddenSize; unit += 1) {
        const delta = stateGradient[unit] * (1 - hidden[unit] ** 2);
        gradients.hiddenBias[unit] += delta;
        gradients.inputWeights[unit * symbolCount + token] += delta;
        for (let from = 0; from < hiddenSize; from += 1) {
          const index = unit * hiddenSize + from;
          gradients.recurrentWeights[index] += delta * previous[from];
          previousGradient[from] += net.recurrentWeights[index] * delta;
        }
      }
      const currentGradient = stateGradient;
      stateGradient = previousGradient;
      previousGradient = currentGradient;
    }
  }

  function trace(sample, net) {
    const result = forward(sample.tokens, net);
    const gradients = new Float64Array(sample.tokens.length);
    backward(sample, net, result, zeroGradients(net), gradients);
    return { states: result.states.slice(1), gradients, probability: result.probability };
  }

  function evaluate(samples, net, lastOnly = false) {
    let loss = 0;
    let correct = 0;
    for (const sample of samples) {
      const tokens = lastOnly ? sample.tokens.slice(-1) : sample.tokens;
      const { probability, logit } = forward(tokens, net);
      loss += binaryLogitLoss(logit, sample.label);
      if (Number(probability >= 0.5) === sample.label) correct += 1;
    }
    return { loss: loss / samples.length, accuracy: correct / samples.length };
  }

  function train(samples, net, learningRate, epochs) {
    const next = { outputBias: net.outputBias };
    for (const key of weightKeys) next[key] = net[key].slice();
    for (let epoch = 0; epoch < epochs; epoch += 1) {
      const gradients = zeroGradients(next);
      for (const sample of samples) {
        backward(sample, next, forward(sample.tokens, next), gradients);
      }
      let squaredNorm = gradients.outputBias ** 2;
      for (const key of weightKeys) {
        squaredNorm += gradients[key].reduce((sum, value) => sum + value ** 2, 0);
      }
      const normalizer = Math.max(samples.length, Math.sqrt(squaredNorm) / maxGradientNorm);
      const step = learningRate / normalizer;
      next.outputBias -= step * gradients.outputBias;
      for (const key of weightKeys) {
        for (let index = 0; index < next[key].length; index += 1) {
          next[key][index] -= step * gradients[key][index];
        }
      }
    }
    return next;
  }

  global.RnnModel = { hiddenSize, makeDataset, makeNetwork, trace, evaluate, train };
})(typeof window === "undefined" ? globalThis : window);
