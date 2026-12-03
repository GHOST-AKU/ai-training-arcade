(function registerLstmModel(global) {
  "use strict";

  const core = global.ModelCore;
  if (!core) throw new Error("LstmModel requires model-core.js before lstm-model.js");
  const { binaryLogitLoss, seededRandom, sigmoid } = core;
  const hiddenSize = 4;
  const symbolCount = 4;
  const inputOffset = 0;
  const forgetOffset = hiddenSize;
  const outputOffset = 2 * hiddenSize;
  const candidateOffset = 3 * hiddenSize;
  const gateSize = 4 * hiddenSize;
  const maxGradientNorm = 2;
  const weightKeys = ["inputWeights", "recurrentWeights", "gateBias", "outputWeights"];

  function makeDataset(length, seed, rewriteSteps = []) {
    if (!Number.isInteger(length) || length < 8 || rewriteSteps.some(
      (step) => !Number.isInteger(step) || step < 1 || step >= length - 1,
    )) {
      throw new RangeError("LSTM sequences need at least 8 steps and an interior rewrite position");
    }
    const random = seededRandom(seed);
    const used = new Set();
    const samples = [];
    for (let pair = 0; pair < 24; pair += 1) {
      const writeAt = rewriteSteps.length ? rewriteSteps[pair % rewriteSteps.length] : 0;
      let context;
      let key;
      do {
        context = Array.from({ length }, (_, step) => {
          if (step === 0) return writeAt ? pair % 2 : -1;
          if (step === writeAt) return -1;
          return random() < 0.5 ? 2 : 3;
        });
        key = context.join(",");
      } while (used.has(key));
      used.add(key);
      for (const label of [0, 1]) {
        const tokens = context.slice();
        tokens[writeAt] = label;
        samples.push({ tokens, label });
      }
    }
    return { train: samples.slice(0, 32), test: samples.slice(32) };
  }

  function makeNetwork(seed) {
    const random = seededRandom(seed);
    const weights = (length, scale) => Float64Array.from({ length }, () => (2 * random() - 1) * scale);
    const gateBias = new Float64Array(gateSize);
    // An open forget gate gives the initial model a path for retaining information.
    gateBias.fill(2.4, forgetOffset, outputOffset);
    return {
      inputWeights: weights(gateSize * symbolCount, 0.4),
      recurrentWeights: weights(gateSize * hiddenSize, 0.16),
      gateBias,
      outputWeights: weights(hiddenSize, 0.4),
      outputBias: 0,
    };
  }

  function forward(tokens, net) {
    const initial = { hidden: new Float64Array(hiddenSize), cell: new Float64Array(hiddenSize) };
    const states = [initial];
    for (const token of tokens) {
      const previous = states.at(-1);
      const gates = new Float64Array(gateSize);
      for (let gate = 0; gate < gateSize; gate += 1) {
        let total = net.gateBias[gate] + net.inputWeights[gate * symbolCount + token];
        for (let unit = 0; unit < hiddenSize; unit += 1) {
          total += net.recurrentWeights[gate * hiddenSize + unit] * previous.hidden[unit];
        }
        gates[gate] = gate < candidateOffset ? sigmoid(total) : Math.tanh(total);
      }

      const input = gates.subarray(inputOffset, forgetOffset);
      const forget = gates.subarray(forgetOffset, outputOffset);
      const output = gates.subarray(outputOffset, candidateOffset);
      const candidate = gates.subarray(candidateOffset);
      const cell = new Float64Array(hiddenSize);
      const hidden = new Float64Array(hiddenSize);
      for (let unit = 0; unit < hiddenSize; unit += 1) {
        cell[unit] = forget[unit] * previous.cell[unit] + input[unit] * candidate[unit];
        hidden[unit] = output[unit] * Math.tanh(cell[unit]);
      }
      states.push({ input, forget, output, candidate, cell, hidden });
    }

    const last = states.at(-1);
    const logit = last.hidden.reduce((sum, value, unit) => sum + value * net.outputWeights[unit], net.outputBias);
    return { states, logit, probability: sigmoid(logit) };
  }

  function zeroGradients(net) {
    const gradients = { outputBias: 0 };
    for (const key of weightKeys) gradients[key] = new Float64Array(net[key].length);
    return gradients;
  }

  function backward(sample, net, { states, probability }, gradients) {
    const delta = probability - sample.label;
    const last = states.at(-1);
    gradients.outputBias += delta;
    const hiddenGradient = new Float64Array(hiddenSize);
    const cellGradient = new Float64Array(hiddenSize);
    const gateDeltas = new Float64Array(gateSize);
    for (let unit = 0; unit < hiddenSize; unit += 1) {
      gradients.outputWeights[unit] += delta * last.hidden[unit];
      hiddenGradient[unit] = delta * net.outputWeights[unit];
    }

    for (let time = sample.tokens.length - 1; time >= 0; time -= 1) {
      const { input, forget, output, candidate, cell } = states[time + 1];
      const previous = states[time];
      for (let unit = 0; unit < hiddenSize; unit += 1) {
        const readout = Math.tanh(cell[unit]);
        // The cell receives gradients through both the next cell and this step's hidden state.
        const cellDelta = cellGradient[unit] + hiddenGradient[unit] * output[unit] * (1 - readout ** 2);
        gateDeltas[inputOffset + unit] = cellDelta * candidate[unit] * input[unit] * (1 - input[unit]);
        gateDeltas[forgetOffset + unit] = cellDelta * previous.cell[unit] * forget[unit] * (1 - forget[unit]);
        gateDeltas[outputOffset + unit] = hiddenGradient[unit] * readout * output[unit] * (1 - output[unit]);
        gateDeltas[candidateOffset + unit] = cellDelta * input[unit] * (1 - candidate[unit] ** 2);
        cellGradient[unit] = cellDelta * forget[unit];
      }

      hiddenGradient.fill(0);
      for (let gate = 0; gate < gateSize; gate += 1) {
        const gateDelta = gateDeltas[gate];
        gradients.gateBias[gate] += gateDelta;
        gradients.inputWeights[gate * symbolCount + sample.tokens[time]] += gateDelta;
        for (let unit = 0; unit < hiddenSize; unit += 1) {
          const index = gate * hiddenSize + unit;
          gradients.recurrentWeights[index] += gateDelta * previous.hidden[unit];
          hiddenGradient[unit] += net.recurrentWeights[index] * gateDelta;
        }
      }
    }
  }

  function trace(sample, net) {
    const { states, probability } = forward(sample.tokens, net);
    return { steps: states.slice(1), probability };
  }

  function evaluate(samples, net) {
    let loss = 0;
    let correct = 0;
    for (const sample of samples) {
      const { probability, logit } = forward(sample.tokens, net);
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
      const step = learningRate / Math.max(samples.length, Math.sqrt(squaredNorm) / maxGradientNorm);
      next.outputBias -= step * gradients.outputBias;
      for (const key of weightKeys) {
        for (let index = 0; index < next[key].length; index += 1) {
          next[key][index] -= step * gradients[key][index];
        }
      }
    }
    return next;
  }

  global.LstmModel = { hiddenSize, makeDataset, makeNetwork, trace, evaluate, train };
})(typeof window === "undefined" ? globalThis : window);
