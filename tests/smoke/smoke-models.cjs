const assert = require("assert");
const fs = require("fs");
const vm = require("vm");

const context = { console, Math };
context.globalThis = context;
vm.createContext(context);

const modelFiles = fs.readdirSync("models").filter((file) => file.endsWith(".js"));
vm.runInContext(fs.readFileSync("models/model-core.js", "utf8"), context, { filename: "model-core.js" });
modelFiles.filter((file) => file !== "model-core.js").forEach((file) => {
  vm.runInContext(fs.readFileSync(`models/${file}`, "utf8"), context, { filename: file });
});

const linearPoints = [{ x: -1, y: -1 }, { x: 1, y: 1 }];
assert.strictEqual(context.LinearModel.mse(linearPoints, { w: 1, b: 0 }), 0);
assert(context.LinearModel.gradient(linearPoints, { w: 0, b: 0 }).dw < 0);
assert(context.LinearModel.train(linearPoints, { w: 0, b: 0 }, 0.2, 4).w > 0);

const logisticPoints = [{ x: -1, y: 0, label: 0 }, { x: 1, y: 0, label: 1 }];
assert(context.LogisticModel.metrics(logisticPoints, { w1: 4, w2: 0, b: 0 }).accuracy === 1);
assert(context.LogisticModel.train(logisticPoints, { w1: 0, w2: 0, b: 0 }, 0.5, 0, 4).w1 > 0);

const centroids = [{ x: -1, y: 0, lastX: -1, lastY: 0 }, { x: 1, y: 0, lastX: 1, lastY: 0 }];
assert.deepStrictEqual([...context.KMeansModel.assign(linearPoints, centroids)], [0, 1]);
assert.deepStrictEqual([...context.KMeansModel.step(linearPoints, centroids, 1).assignments], [0, 1]);
assert.strictEqual(context.KMeansModel.nearestIndex({ x: -0.8, y: 0 }, centroids), 0);

const leaves = [
  { xMin: -1, xMax: 0, yMin: -1, yMax: 1, depth: 1 },
  { xMin: 0, xMax: 1, yMin: -1, yMax: 1, depth: 1 },
];
const treePoints = [{ x: -0.5, y: 0, label: -1 }, { x: 0.5, y: 0, label: 1 }];
assert.strictEqual(context.TreeModel.metrics(treePoints, leaves).accuracy, 1);
assert(context.TreeModel.bestSplit(treePoints, { xMin: -1, xMax: 1, yMin: -1, yMax: 1 }, "x", 0).gain > 0);

const net = context.NeuralNetworkModel.makeNet();
assert.strictEqual(net.h.length, 4);
assert(context.NeuralNetworkModel.forward({ x: 0, y: 0 }, net).p > 0);
assert.strictEqual(
  context.NeuralNetworkModel.probability({ x: 0.2, y: -0.1 }, net),
  context.NeuralNetworkModel.forward({ x: 0.2, y: -0.1 }, net).p,
);
assert.notStrictEqual(context.NeuralNetworkModel.train(logisticPoints, net, 0.2, 1), net);

const forestPoints = [{ x: -1, y: 0, label: 0 }, { x: -0.5, y: 0, label: 0 }, { x: 0.5, y: 0, label: 1 }, { x: 1, y: 0, label: 1 }];
const tree = context.ForestModel.buildTree(forestPoints, 0, 2, context.ForestModel.rng(1), 2);
assert.strictEqual(context.ForestModel.predictTree(tree, forestPoints[0]), 0);
assert.strictEqual(context.ForestModel.predictTree(tree, forestPoints[3]), 1);
const secondTree = context.ForestModel.buildTree(forestPoints, 0, 2, context.ForestModel.rng(2), 2);
const forest = [tree, secondTree];
const forestMetrics = context.ForestModel.metrics(forestPoints, forest);
assert(Number.isFinite(forestMetrics.score) && forestMetrics.accuracy === 1);
const stability = context.ForestModel.stabilityTrend(forestPoints, forest);
assert.strictEqual(stability.length, forest.length);
assert.strictEqual(stability[1].count, 2);
const bagA = context.ForestModel.bootstrap(forestPoints, context.ForestModel.rng(3));
const bagB = context.ForestModel.bootstrap(forestPoints, context.ForestModel.rng(4));
assert(Number.isFinite(context.ForestModel.oobEstimate(forestPoints, forest, [bagA.membership, bagB.membership])));

assert.strictEqual(context.GbmModel.mse([0, 1], [0, 1]), 0);

assert.strictEqual(context.GbmModel.buildWeakLearner(linearPoints, [0, 0], 2).values.length, 2);

const svmPoints = [{ x: -1, y: 0, label: -1 }, { x: 1, y: 0, label: 1 }];
const svmMetrics = context.SvmModel.metrics(svmPoints, [1, 1], 0, context.SvmModel.gamma(2));
assert(svmMetrics.accuracy >= 0.5);
const scorer = context.SvmModel.createScorer(svmPoints, [1, 1], 0, context.SvmModel.gamma(2));
assert.strictEqual(scorer(svmPoints[0]), context.SvmModel.scorePoint(svmPoints, svmPoints[0], [1, 1], 0, context.SvmModel.gamma(2)));
const svmKernelMatrix = context.SvmModel.createKernelMatrix(svmPoints, context.SvmModel.gamma(2));
assert.strictEqual(svmKernelMatrix.length, 4);
assert.strictEqual(svmKernelMatrix[1], svmKernelMatrix[2]);
assert.strictEqual(context.SvmModel.train(svmPoints.map((point, index) => ({ ...point, index })), [0, 0], 0, 1, 2, 0, 0, svmKernelMatrix).round, 1);

const cnn = context.CnnModel;
assert.ok(cnn, "CNN: the pixel classifier is available to the model runtime");
const pixels = new Float64Array(64);
pixels[2 * 8 + 4] = 0.75;
const initialCnn = cnn.makeNetwork(17, "cnn");
const fixture = cnn.makeNetwork(17, "cnn");
fixture.hidden[0].weights.fill(0);
fixture.hidden[0].weights[0] = 1;
fixture.hidden[0].bias = 0;
const response = cnn.forward(pixels, fixture, true).features[0];
assert.strictEqual(response.map.length, 36, "CNN: valid 3×3 convolution produces a 6×6 map");
assert.strictEqual(response.map[2 * 6 + 4], 0.75, "CNN: each position uses the same kernel");
assert.strictEqual(response.peak, 2 * 6 + 4, "CNN: pooling records the winning position");
assert.strictEqual(response.activation, 0.75, "CNN: pooling returns the largest ReLU activation");

const shapes = cnn.makeDataset(38, 0.08);
const trainingPositions = new Set(shapes.train.map(({ x, y }) => `${x},${y}`));
assert(shapes.test.every(({ x, y }) => !trainingPositions.has(`${x},${y}`)), "CNN: test positions are absent from training");
for (const split of [shapes.train, shapes.test]) {
  assert.strictEqual(new Set(split.map(({ label }) => label)).size, 3, "CNN: every shape occurs in both splits");
}
assert.deepStrictEqual(shapes, cnn.makeDataset(38, 0.08), "CNN: a seed reproduces the training and test samples");

const gradientBatch = shapes.train.slice(0, 6);
const learningRate = 0.05;
const updated = cnn.train(gradientBatch, initialCnn, learningRate, 1);
assert.deepStrictEqual(initialCnn, cnn.makeNetwork(17, "cnn"), "CNN: training preserves the previous snapshot");
let checkedGradient = false;
for (let filterIndex = 0; filterIndex < initialCnn.hidden.length; filterIndex += 1) {
  const before = initialCnn.hidden[filterIndex].weights;
  const after = updated.hidden[filterIndex].weights;
  const weightIndex = before.findIndex((weight, index) => Math.abs(weight - after[index]) > 1e-6);
  if (weightIndex < 0) continue;
  const finiteDifference = (offset) => {
    const perturbed = cnn.makeNetwork(17, "cnn");
    perturbed.hidden[filterIndex].weights[weightIndex] += offset;
    return cnn.evaluate(gradientBatch, perturbed).loss;
  };
  const epsilon = 1e-4;
  const numerical = (finiteDifference(epsilon) - finiteDifference(-epsilon)) / (2 * epsilon);
  const analytical = (before[weightIndex] - after[weightIndex]) / learningRate;
  assert(Math.abs(numerical - analytical) < 1e-5, "CNN: the kernel update matches the loss gradient");
  checkedGradient = true;
}
assert(checkedGradient, "CNN: training updates at least one convolution weight");

const trainedCnn = cnn.train(shapes.train, initialCnn, 0.5, 72);
const initialMlp = cnn.makeNetwork(17, "mlp");
const trainedMlp = cnn.train(shapes.train, initialMlp, 0.5, 72);
assert(cnn.evaluate(shapes.test, trainedCnn).accuracy >= 0.9, "CNN: learned features classify unseen positions");
assert(cnn.evaluate(shapes.train, trainedMlp).loss < cnn.evaluate(shapes.train, initialMlp).loss,
  "CNN: the fully connected comparison trains on the same data");

const rnn = context.RnnModel;
assert.ok(rnn, "RNN: the sequence classifier is available to the model runtime");
const memory = rnn.makeNetwork(29);
for (const weights of [memory.inputWeights, memory.recurrentWeights, memory.hiddenBias, memory.outputWeights]) weights.fill(0);
memory.inputWeights[1] = 0.5;
memory.recurrentWeights[0] = 0.75;
memory.outputWeights[0] = 1;
const sample = { tokens: [1, 2, 3], label: 1 };
const trace = rnn.trace(sample, memory);
const firstState = Math.tanh(0.5);
const secondState = Math.tanh(0.75 * firstState);
assert.strictEqual(trace.states[0][0], firstState, "RNN: the first state reads the opening token");
assert.strictEqual(trace.states[1][0], secondState, "RNN: the next state retains information through the recurrent weight");
assert.strictEqual(trace.states[2][0], Math.tanh(0.75 * secondState), "RNN: the recurrent weight is shared across steps");
assert(trace.gradients[0] > 0, "RNN: the loss sends a gradient back to the first state");

const rate = 0.1;
const updatedRnn = rnn.train([sample], memory, rate, 1);
for (const [parameter, index] of [["inputWeights", 1], ["recurrentWeights", 0]]) {
  const epsilon = 1e-5;
  const lossAt = (offset) => {
    const check = { ...memory, [parameter]: memory[parameter].slice() };
    check[parameter][index] += offset;
    return rnn.evaluate([sample], check).loss;
  };
  const numeric = (lossAt(epsilon) - lossAt(-epsilon)) / (2 * epsilon);
  const actual = (memory[parameter][index] - updatedRnn[parameter][index]) / rate;
  assert(Math.abs(actual - numeric) < 1e-6, `RNN: ${parameter} update matches the total sequence loss gradient`);
}
assert.strictEqual(memory.inputWeights[1], 0.5, "RNN: training preserves the previous weights for undo");

const sequences = rnn.makeDataset(5, 37);
const trainingTails = new Set(sequences.train.map(({ tokens }) => tokens.slice(1).join(",")));
const testPairs = new Map();
for (const { tokens, label } of sequences.test) {
  const tail = tokens.slice(1).join(",");
  assert(!trainingTails.has(tail), "RNN: test suffixes are held out from training");
  assert.strictEqual(tokens[0], label, "RNN: the target is the opening symbol");
  if (!testPairs.has(tail)) testPairs.set(tail, []);
  testPairs.get(tail).push(label);
}
assert([...testPairs.values()].every((labels) => labels.length === 2 && labels[0] !== labels[1]),
  "RNN: each test suffix has both opening symbols");
assert.strictEqual(rnn.evaluate(sequences.test, updatedRnn, true).accuracy, 0.5,
  "RNN: the same classifier cannot recover the first symbol from the last token alone");

const lstm = context.LstmModel;
assert.ok(lstm, "LSTM: the gated sequence model is available to the runtime");
const gated = lstm.makeNetwork(41);
for (const weights of [gated.inputWeights, gated.recurrentWeights, gated.gateBias, gated.outputWeights]) weights.fill(0);
const units = lstm.hiddenSize;
gated.inputWeights[3 * units * 4 + 1] = 0.6;
gated.gateBias[units] = Math.log(3);
gated.outputWeights[0] = 0.5;
const gatedSample = { tokens: [1, 2, 3], label: 1 };
const steps = lstm.trace(gatedSample, gated).steps;
const firstCell = 0.5 * Math.tanh(0.6);
assert.strictEqual(steps[0].cell[0], firstCell, "LSTM: the input gate scales the candidate write");
assert(Math.abs(steps[1].cell[0] - 0.75 * firstCell) < 1e-12, "LSTM: the forget gate scales the previous cell");
assert(Math.abs(steps[2].hidden[0] - 0.5 * Math.tanh(0.75 ** 2 * firstCell)) < 1e-12, "LSTM: the output gate scales the cell readout");

const initialLstm = lstm.makeNetwork(41);
const trainedLstm = lstm.train([gatedSample], initialLstm, 0.1, 1);
for (const [parameter, index] of [
  ["inputWeights", 3 * units * 4 + 1], ["recurrentWeights", units * units],
  ["gateBias", 0], ["gateBias", units], ["gateBias", 2 * units],
]) {
  const epsilon = 1e-5;
  const lossAt = (offset) => {
    const check = { ...initialLstm, [parameter]: initialLstm[parameter].slice() };
    check[parameter][index] += offset;
    return lstm.evaluate([gatedSample], check).loss;
  };
  const numeric = (lossAt(epsilon) - lossAt(-epsilon)) / (2 * epsilon);
  const actual = (initialLstm[parameter][index] - trainedLstm[parameter][index]) / 0.1;
  assert(Math.abs(actual - numeric) < 1e-6, `LSTM: ${parameter} update matches the sequence loss gradient`);
}
assert.deepStrictEqual(initialLstm, lstm.makeNetwork(41), "LSTM: training leaves the previous weights intact for undo");

const writes = lstm.makeDataset(24, 83, [7, 10, 13]);
const seen = new Set(writes.train.map(({ tokens }) => tokens.join(",")));
for (let index = 0; index < writes.test.length; index += 2) {
  const [a, b] = writes.test.slice(index, index + 2);
  const writeAt = a.tokens.findLastIndex((token) => token === 0 || token === 1);
  assert(writeAt > 0 && a.tokens[0] === b.tokens[0], "LSTM: paired rewrite samples start with the same memory");
  assert.strictEqual(a.tokens[writeAt], a.label, "LSTM: the target is the most recent memory write");
  assert.strictEqual(b.tokens[writeAt], b.label, "LSTM: each pair tests both possible writes");
  assert(a.tokens.every((token, step) => step === writeAt || token === b.tokens[step]), "LSTM: only the most recent write differs across the pair");
  assert(!seen.has(a.tokens.join(",")) && !seen.has(b.tokens.join(",")), "LSTM: evaluation sequences are held out");
}

const attention = context.AttentionModel;
assert.ok(attention, "Self-Attention: the inspector model is available");
const projection = context.ModelCore.scaledDotProductAttention([[1, 0], [0, 1]], [[1, 0], [0, 1]], [[2], [7]], { causal: true });
assert.strictEqual(projection.weights[0][1], 0, "Causal attention assigns zero to future keys");
assert.strictEqual(projection.output[0][0], 2, "The masked first query receives only its visible value");
assert(Math.abs(projection.weights[1].reduce((sum, value) => sum + value, 0) - 1) < 1e-12, "Each softmax row sums to one");
const cooler = attention.inspect(attention.examples[0].tokens, false, 0.5);
const warmer = attention.inspect(attention.examples[0].tokens, false, 2);
assert(Math.max(...cooler.weights.at(-1)) > Math.max(...warmer.weights.at(-1)), "Attention temperature changes the peak of the selected row");

const transformer = context.TransformerModel;
assert.ok(transformer, "Transformer: the trainable decoder is available");
const transformerData = transformer.makeDataset(3, 52);
const decoder = transformer.makeNetwork(19);
const prediction = transformer.inspect(transformerData.test[0], decoder);
assert.strictEqual(prediction.heads.length, 2, "Transformer: both heads are exposed for inspection");
assert(prediction.heads.every(({ weights }) => weights.every((row, index) => row.slice(index + 1).every((weight) => weight === 0))),
  "Transformer: both heads use causal masking");
const bank = (sample) => JSON.stringify(sample.tokens.slice(0, -1));
const seenBanks = new Set(transformerData.train.map(bank));
assert(transformerData.test.every((sample) => !seenBanks.has(bank(sample))), "Transformer: test banks are held out across all query variants");
const decoderBatch = transformerData.train.slice(0, 6);
const decoderStep = transformer.train(decoderBatch, decoder, 0.02, 1);
for (const [parameter, index] of [["query", 0], ["key", 1], ["value", 2], ["ffIn", 3]]) {
  const epsilon = 1e-5;
  const lossAt = (offset) => {
    const check = { ...decoder, [parameter]: decoder[parameter].slice() };
    check[parameter][index] += offset;
    return transformer.evaluate(decoderBatch, check).loss;
  };
  const numeric = (lossAt(epsilon) - lossAt(-epsilon)) / (2 * epsilon);
  const actual = (decoder[parameter][index] - decoderStep[parameter][index]) / 0.02;
  assert(Math.abs(numeric - actual) < 4e-6, `Transformer: ${parameter} follows the gradient through attention and both residual blocks`);
}
assert.deepStrictEqual(decoder, transformer.makeNetwork(19), "Transformer: model weights are immutable across training steps");

console.log("Pure model smoke passed.");
