(function registerTransformerModel(global) {
  "use strict";

  const { scaledDotProductAttention, seededRandom, softmax } = global.ModelCore;
  const values = [2, 4, 7];
  const width = 10;
  const headCount = 2;
  const headWidth = width / headCount;
  const ffWidth = 14;
  const parameters = ["query", "key", "value", "mix", "ffIn", "ffInBias", "ffOut", "ffOutBias", "readout", "readoutBias"];

  function makeDataset(keyCount, seed) {
    if (keyCount !== 3 && keyCount !== 4) throw new RangeError("Use three or four keys");
    const random = seededRandom(seed);
    function shuffled(items) {
      const order = items.slice();
      for (let index = order.length - 1; index > 0; index -= 1) {
        const pick = Math.floor(random() * (index + 1));
        [order[index], order[pick]] = [order[pick], order[index]];
      }
      return order;
    }

    const keys = Array.from({ length: keyCount }, (_, key) => key);
    const trainBanks = keyCount === 3 ? 16 : 18;
    const testBanks = 6;
    const banks = new Map();
    while (banks.size < trainBanks + testBanks) {
      const pool = keyCount === 3 ? values : [...values, values[Math.floor(random() * values.length)]];
      const assignment = shuffled(pool);
      const tokens = shuffled(keys).map((key) => ({ key, value: assignment[key] }));
      banks.set(tokens.map(({ key, value }) => `${key}=${value}`).join(","), tokens);
    }
    function examples(groups) {
      return groups.flatMap((tokens) => tokens.map(({ key, value }) => ({
        tokens: [...tokens, { key, value: null }],
        label: values.indexOf(value),
      })));
    }
    const prompts = [...banks.values()];
    return { train: examples(prompts.slice(0, trainBanks)), test: examples(prompts.slice(trainBanks)) };
  }

  function makeNetwork(seed) {
    const random = seededRandom(seed);
    const weights = (rows, columns) => Float64Array.from({ length: rows * columns },
      () => (2 * random() - 1) * Math.sqrt(3 / rows));
    return {
      query: weights(width, width), key: weights(width, width), value: weights(width, width), mix: weights(width, width),
      ffIn: weights(width, ffWidth), ffInBias: new Float64Array(ffWidth),
      ffOut: weights(ffWidth, width), ffOutBias: new Float64Array(width),
      readout: weights(width, values.length), readoutBias: new Float64Array(values.length),
    };
  }

  function encode({ key, value }, position) {
    const vector = new Float64Array(width);
    vector[key] = 1.5;
    if (value !== null) vector[4 + values.indexOf(value)] = 1;
    vector[7] = value === null ? -1 : 1;
    vector[8] = Math.sin(position) * 0.25;
    vector[9] = Math.cos(position) * 0.25;
    return vector;
  }

  function linear(input, weights, bias) {
    const size = weights.length / input.length;
    const outputs = new Float64Array(size);
    if (bias) outputs.set(bias);
    for (let from = 0; from < input.length; from += 1) {
      for (let to = 0; to < size; to += 1) {
        outputs[to] += input[from] * weights[from * size + to];
      }
    }
    return outputs;
  }

  function add(left, right) {
    return left.map((value, index) => value + right[index]);
  }

  function normalize(input) {
    const mean = input.reduce((sum, value) => sum + value, 0) / input.length;
    const variance = input.reduce((sum, value) => sum + (value - mean) ** 2, 0) / input.length;
    const scale = 1 / Math.sqrt(variance + 1e-5);
    return { values: input.map((value) => (value - mean) * scale), scale };
  }

  function forward(tokens, net) {
    const embeddings = tokens.map(encode);
    const query = embeddings.map((input) => linear(input, net.query));
    const key = embeddings.map((input) => linear(input, net.key));
    const value = embeddings.map((input) => linear(input, net.value));
    const heads = Array.from({ length: headCount }, (_, index) => {
      const offset = index * headWidth;
      const split = (rows) => rows.map((row) => row.subarray(offset, offset + headWidth));
      const queries = split(query);
      const keys = split(key);
      const values = split(value);
      return { queries, keys, values, ...scaledDotProductAttention(queries, keys, values, { causal: true }) };
    });
    const context = tokens.map((_, index) => {
      const vector = new Float64Array(width);
      heads.forEach((head, part) => vector.set(head.output[index], part * headWidth));
      return vector;
    });
    const attended = embeddings.map((input, index) => normalize(add(input, linear(context[index], net.mix))));
    const activated = attended.map(({ values }) => linear(values, net.ffIn, net.ffInBias).map((value) => Math.max(0, value)));
    const feedForward = activated.map((hidden) => linear(hidden, net.ffOut, net.ffOutBias));
    const output = attended.map(({ values }, index) => normalize(add(values, feedForward[index])));
    const logits = linear(output.at(-1).values, net.readout, net.readoutBias);
    const probabilities = softmax(logits);
    return { embeddings, heads, context, attended, activated, feedForward, output, logits, probabilities };
  }

  function linearBackward(input, weights, delta, weightGradient, biasGradient) {
    const inputGradient = new Float64Array(input.length);
    for (let to = 0; to < delta.length; to += 1) {
      if (biasGradient) biasGradient[to] += delta[to];
      for (let from = 0; from < input.length; from += 1) {
        const index = from * delta.length + to;
        weightGradient[index] += input[from] * delta[to];
        inputGradient[from] += weights[index] * delta[to];
      }
    }
    return inputGradient;
  }

  function normalizeBackward({ values, scale }, delta) {
    const mean = delta.reduce((sum, value) => sum + value, 0) / delta.length;
    const aligned = delta.reduce((sum, value, index) => sum + value * values[index], 0) / delta.length;
    return delta.map((value, index) => scale * (value - mean - aligned * values[index]));
  }

  function backward(sample, net, result, gradient) {
    // The classification loss reads the final row. Keys and values from all visible rows receive gradients.
    const outputDelta = result.probabilities.map((probability, index) => probability - Number(index === sample.label));
    const hiddenDelta = linearBackward(result.output.at(-1).values, net.readout, outputDelta, gradient.readout, gradient.readoutBias);
    const ffDelta = normalizeBackward(result.output.at(-1), hiddenDelta);
    const activation = result.activated.at(-1);
    const activationDelta = linearBackward(activation, net.ffOut, ffDelta, gradient.ffOut, gradient.ffOutBias);
    const attended = result.attended.at(-1);
    const ffInputDelta = linearBackward(attended.values, net.ffIn,
      activationDelta.map((value, index) => activation[index] > 0 ? value : 0), gradient.ffIn, gradient.ffInBias);
    const mixDelta = normalizeBackward(attended, add(ffDelta, ffInputDelta));
    const contextDelta = linearBackward(result.context.at(-1), net.mix, mixDelta, gradient.mix);

    const queryDelta = new Float64Array(width);
    const keyDeltas = result.embeddings.map(() => new Float64Array(width));
    const valueDeltas = result.embeddings.map(() => new Float64Array(width));
    result.heads.forEach((head, part) => {
      const offset = part * headWidth;
      const alpha = head.weights.at(-1);
      const query = head.queries.at(-1);
      const alphaDelta = head.values.map((value) => value.reduce((sum, component, index) =>
        sum + component * contextDelta[offset + index], 0));
      const mean = alpha.reduce((sum, weight, index) => sum + weight * alphaDelta[index], 0);
      alpha.forEach((weight, token) => {
        const scoreDelta = weight * (alphaDelta[token] - mean) / Math.sqrt(headWidth);
        for (let index = 0; index < headWidth; index += 1) {
          queryDelta[offset + index] += scoreDelta * head.keys[token][index];
          keyDeltas[token][offset + index] = scoreDelta * query[index];
          valueDeltas[token][offset + index] = weight * contextDelta[offset + index];
        }
      });
    });
    linearBackward(result.embeddings.at(-1), net.query, queryDelta, gradient.query);
    result.embeddings.forEach((embedding, index) => {
      linearBackward(embedding, net.key, keyDeltas[index], gradient.key);
      linearBackward(embedding, net.value, valueDeltas[index], gradient.value);
    });
  }

  function inspect(sample, net) {
    return forward(sample.tokens, net);
  }

  function evaluate(samples, net) {
    let loss = 0;
    let correct = 0;
    for (const sample of samples) {
      const { logits, probabilities } = inspect(sample, net);
      const maximum = Math.max(...logits);
      loss += maximum - logits[sample.label] + Math.log(logits.reduce((sum, value) => sum + Math.exp(value - maximum), 0));
      if (probabilities.indexOf(Math.max(...probabilities)) === sample.label) correct += 1;
    }
    return { loss: loss / samples.length, accuracy: correct / samples.length };
  }

  function train(samples, net, learningRate, epochs) {
    const next = {};
    for (const key of parameters) next[key] = net[key].slice();
    for (let epoch = 0; epoch < epochs; epoch += 1) {
      const gradient = {};
      for (const key of parameters) gradient[key] = new Float64Array(next[key].length);
      for (const sample of samples) {
        backward(sample, next, inspect(sample, next), gradient);
      }
      let sumSquares = 0;
      for (const key of parameters) sumSquares += gradient[key].reduce((sum, value) => sum + value ** 2, 0);
      const step = learningRate / Math.max(samples.length, Math.sqrt(sumSquares) / 4);
      for (const key of parameters) {
        for (let index = 0; index < next[key].length; index += 1) {
          next[key][index] -= step * gradient[key][index];
        }
      }
    }
    return next;
  }

  global.TransformerModel = { values, width, headCount, headWidth, ffWidth, makeDataset, makeNetwork, inspect, evaluate, train };
})(typeof window === "undefined" ? globalThis : window);
