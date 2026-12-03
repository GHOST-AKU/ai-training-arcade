const runtime = window.LabRuntime;
const $ = runtime.query;
const model = window.CnnModel;
const canvas = $("#chart");
const ctx = canvas.getContext("2d");
const toast = $("#toast");
const rate = $("#learningRate");
const filterPicker = $("#filterPicker");
const samplePicker = $("#samplePicker");
const errorsOnly = $("#errorsOnly");
const history = runtime.createHistory();

const classNames = ["横线", "竖线", "直角"];
const epochsPerStep = 6;
const levels = [
  {
    shortName: "位置平移",
    seed: 38,
    noise: 0.08,
    rate: 0.35,
    maxRounds: 8,
    target: 0.9,
    description: "用左侧图案训练，在新位置识别相同的笔画。",
  },
  {
    shortName: "噪声干扰",
    seed: 67,
    noise: 0.34,
    rate: 0.05,
    maxRounds: 12,
    target: 0.9,
    description: "背景和笔画亮度都有扰动。调整学习率，让卷积核抓住主要形状。",
  },
];
const viewNotes = {
  kernels: "观察初始和当前卷积核。绿色代表正权重，蓝色代表负权重。",
  features: "黄色框标出最强响应和对应的输入区域。池化保留响应强度。",
  errors: "比较两个模型对同一张测试图的三类预测概率。",
};
const initialCnn = model.makeNetwork(17, "cnn");
const initialMlp = model.makeNetwork(17, "mlp");
let levelIndex = 0;
let activeView = "kernels";
let sampleIndex = 0;
let data;
let state;

const percent = (value) => `${(100 * value).toFixed(1)}%`;
const workLimit = () => levels[levelIndex].maxRounds * epochsPerStep;
const isCleared = () => state.round > 0 && state.test.accuracy >= levels[levelIndex].target;
const filterIndex = () => Number(filterPicker.value || 0);

function evaluateState(next) {
  const test = model.evaluate(data.test, next.net);
  return {
    ...next,
    train: model.evaluate(data.train, next.net),
    test,
    baselineTrain: model.evaluate(data.train, next.baseline),
    baselineTest: model.evaluate(data.test, next.baseline),
    best: Math.max(next.best, test.accuracy),
  };
}

function parameterCount(net) {
  return [...net.hidden, ...net.output].reduce((count, unit) => count + unit.weights.length + 1, 0);
}

function hasMistake(sample, index) {
  return state.test.predictions[index].label !== sample.label || state.baselineTest.predictions[index].label !== sample.label;
}

function updateInspector() {
  $("#filterControl").hidden = activeView === "errors";
  $("#sampleControl").hidden = activeView === "kernels";
  $("#errorControl").hidden = activeView !== "errors";
  if (activeView === "kernels") {
    runtime.setText($("#inspectReadout"), `卷积核 ${filterIndex() + 1} · 绿为正权重，蓝为负权重。两张图使用同一色阶。`);
    return;
  }

  const filterErrors = activeView === "errors" && errorsOnly.checked;
  const indices = data.test.map((_, index) => index).filter((index) => !filterErrors || hasMistake(data.test[index], index));
  if (!indices.includes(sampleIndex)) sampleIndex = indices[0] ?? -1;
  samplePicker.textContent = "";
  for (const index of indices) {
    const option = document.createElement("option");
    option.value = String(index);
    option.textContent = `样本 ${index + 1} · ${classNames[data.test[index].label]}`;
    samplePicker.append(option);
  }
  samplePicker.disabled = sampleIndex === -1;
  samplePicker.value = String(sampleIndex);
  if (sampleIndex === -1) {
    runtime.setText($("#inspectReadout"), "两个模型在这组测试样本上都没有错分。");
    return;
  }

  const sample = data.test[sampleIndex];
  const number = sampleIndex + 1;
  const actual = classNames[sample.label];
  if (activeView === "features") {
    const feature = model.forward(sample.pixels, state.net).features[filterIndex()];
    runtime.setText($("#inspectReadout"), `样本 ${number} · 真实类别 ${actual} · 池化输出 ${feature.activation.toFixed(3)}`);
  } else {
    const cnnLabel = classNames[state.test.predictions[sampleIndex].label];
    const mlpLabel = classNames[state.baselineTest.predictions[sampleIndex].label];
    runtime.setText($("#inspectReadout"), `样本 ${number} · 真实类别 ${actual} · CNN 预测 ${cnnLabel} · MLP 预测 ${mlpLabel}`);
  }
}

function updateRate() {
  runtime.setText($("#rateLabel"), Number(rate.value).toFixed(2));
}

function updateHud() {
  const cleared = isCleared();
  const finished = cleared || state.work >= workLimit();
  runtime.setOutcome(cleared);
  runtime.setProgress($("#progressFill"), state.test.accuracy / levels[levelIndex].target);
  runtime.setWorkBudget(state.work, workLimit(), epochsPerStep);
  runtime.setTexts({
    "#scoreValue": percent(state.test.accuracy),
    "#roundValue": state.round,
    "#cnnTrain": percent(state.train.accuracy),
    "#cnnTest": percent(state.test.accuracy),
    "#mlpTrain": percent(state.baselineTrain.accuracy),
    "#mlpTest": percent(state.baselineTest.accuracy),
    "#bestLabel": state.round ? `最佳 ${percent(state.best)}` : "等待开始",
  });
  $("#stepBtn").disabled = finished;
  $("#autoBtn").disabled = finished;
  $("#undoBtn").disabled = history.size === 0;
  updateRate();
  updateInspector();
}

function resetGame(keepParameters = false) {
  const level = levels[levelIndex];
  data = model.makeDataset(level.seed, level.noise);
  state = evaluateState({ net: initialCnn, baseline: initialMlp, round: 0, work: 0, best: 0 });
  sampleIndex = 0;
  history.clear();
  if (!keepParameters) rate.value = level.rate.toFixed(2);
  runtime.setTexts({
    "#targetLabel": `测试目标 ${percent(level.target)}`,
    "#missionText": `${level.description} 训练 ${data.train.length} 张 · 测试 ${data.test.length} 张。`,
    "#cnnParams": parameterCount(state.net),
    "#mlpParams": parameterCount(state.baseline),
    "#toast": "先训练一批，再比较卷积核变化和两种模型在新位置上的表现。",
  });
  runtime.setShapeContext(viewNotes[activeView]);
  controller.trainingLog.reset();
  updateHud();
}

function trainStep() {
  if (isCleared()) {
    controller.stopAuto();
    return;
  }
  const next = { ...state };
  if (!runtime.spendWork(next, epochsPerStep, workLimit())) {
    controller.stopAuto();
    return;
  }

  const learningRate = Number(rate.value);
  next.net = model.train(data.train, state.net, learningRate, epochsPerStep);
  next.baseline = model.train(data.train, state.baseline, learningRate, epochsPerStep);
  next.round += 1;
  history.push(state);
  state = evaluateState(next);

  const summary = `第 ${state.round} 批 · CNN 训练损失 ${state.train.loss.toFixed(3)} · 测试 CNN ${percent(state.test.accuracy)} / MLP ${percent(state.baselineTest.accuracy)}`;
  controller.trainingLog.add(summary);
  if (isCleared()) {
    runtime.setText(toast, `通关！CNN 在新位置上的正确率达到 ${percent(state.test.accuracy)}。`);
    controller.stopAuto();
  } else if (state.work >= workLimit()) {
    runtime.setText(toast, "预算耗尽。检查训练损失和错分样本，调整学习率后重试。");
    controller.stopAuto();
  } else {
    runtime.setText(toast, summary);
  }
  updateHud();
  controller.render();
}

function undo() {
  const previous = history.pop();
  if (!previous) return;
  state = previous;
  controller.trainingLog.removeLatest();
  runtime.setText(toast, `已撤回到第 ${state.round} 批。`);
  updateHud();
  controller.render();
}

function setView(view) {
  activeView = view;
  runtime.setShapeContext(viewNotes[view]);
  updateInspector();
}

function refreshInspection() {
  updateInspector();
  controller.render();
}

function selectSample() {
  sampleIndex = Number(samplePicker.value);
  refreshInspection();
}

function layout({ width, height }) {
  const gap = width < 480 ? 18 : 38;
  const side = Math.max(1, Math.min(Math.floor((width - gap - 32) / 2), height - 68, 260));
  const x = Math.floor((width - side * 2 - gap) / 2);
  const y = Math.floor((height - side) / 2);
  return [{ x, y, side }, { x: x + side + gap, y, side }];
}

function label(text, x, y, width, color = "#eff4f8") {
  ctx.fillStyle = color;
  ctx.font = "13px 'Arcade Pixel', monospace";
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(text, x, y, width);
}

function drawCells(values, size, { x, y, side }, color, showWeights = false) {
  const cell = side / size;
  values.forEach((value, index) => {
    const left = x + index % size * cell;
    const top = y + Math.floor(index / size) * cell;
    ctx.fillStyle = color(value);
    ctx.fillRect(left, top, cell, cell);
    if (showWeights) {
      ctx.fillStyle = "#f1f7fc";
      ctx.font = `${Math.min(16, cell * 0.36)}px 'Arcade Pixel', monospace`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(value.toFixed(2), left + cell / 2, top + cell / 2, cell - 4);
    }
  });
  runtime.drawGrid(ctx, { left: x, top: y, width: side, height: side }, { columns: size, rows: size, lineWidth: 1 });
}

function drawOutline({ x, y, side }, size, fromX, fromY, length) {
  const unit = side / size;
  ctx.strokeStyle = "#ffd447";
  ctx.lineWidth = 2;
  ctx.strokeRect(x + fromX * unit, y + fromY * unit, unit * length, unit * length);
}

function drawKernels(left, right) {
  const before = initialCnn.hidden[filterIndex()].weights;
  const after = state.net.hidden[filterIndex()].weights;
  const scale = Math.max(0.001, ...[...before, ...after].map(Math.abs));
  const color = (value) => `rgba(${value >= 0 ? "34, 240, 164" : "59, 215, 255"}, ${0.05 + 0.43 * Math.abs(value) / scale})`;
  label("初始权重", left.x, left.y - 12, left.side);
  label("当前权重", right.x, right.y - 12, right.side);
  drawCells(before, model.kernelSize, left, color, true);
  drawCells(after, model.kernelSize, right, color, true);
}

function drawInput(sample, box) {
  const grayscale = (value) => `rgba(234, 243, 253, ${value})`;
  label("测试输入 · 8×8", box.x, box.y - 12, box.side);
  drawCells(sample.pixels, model.imageSize, box, grayscale);
}

function drawFeatureMap(sample, left, right) {
  const { map, activation, peak } = model.forward(sample.pixels, state.net, true).features[filterIndex()];
  drawInput(sample, left);
  label("ReLU 特征图 · 6×6", right.x, right.y - 12, right.side);
  const color = (value) => `rgba(59, 215, 255, ${0.92 * value / Math.max(activation, 1e-9)})`;
  drawCells(map, model.mapSize, right, color);
  if (peak >= 0) {
    const x = peak % model.mapSize;
    const y = Math.floor(peak / model.mapSize);
    drawOutline(left, model.imageSize, x, y, model.kernelSize);
    drawOutline(right, model.mapSize, x, y, 1);
  }
}

function drawPredictions(sample, left, right) {
  const cnn = state.test.predictions[sampleIndex];
  const mlp = state.baselineTest.predictions[sampleIndex];
  const { x, y, side } = right;
  drawInput(sample, left);
  label("分类概率", x, y - 12, side);
  label("CNN", x, y + 4, side / 2, "#3bd7ff");
  label("MLP", x + side / 2, y + 4, side / 2, "#a8b0bd");
  const rowHeight = (side - 10) / classNames.length;
  classNames.forEach((name, index) => {
    const top = y + 10 + index * rowHeight;
    label(name, x, top + 11, side, index === sample.label ? "#ffd447" : "#eff4f8");
    ctx.fillStyle = "#3bd7ff";
    ctx.fillRect(x, top + 15, cnn.probabilities[index] * side, 4);
    ctx.fillStyle = "#a8b0bd";
    ctx.fillRect(x, top + 22, mlp.probabilities[index] * side, 4);
  });
}

function draw(metrics) {
  if (!state) return;
  ctx.clearRect(0, 0, metrics.width, metrics.height);
  const [left, right] = layout(metrics);
  if (activeView === "kernels") {
    drawKernels(left, right);
  } else if (sampleIndex === -1) {
    label("两个模型在这组测试样本上都没有错分。", 16, metrics.height / 2, metrics.width - 32);
  } else if (activeView === "features") {
    drawFeatureMap(data.test[sampleIndex], left, right);
  } else {
    drawPredictions(data.test[sampleIndex], left, right);
  }
}

const controller = runtime.createLabController({
  canvas,
  context: ctx,
  draw,
  levels,
  getLevelIndex: () => levelIndex,
  setLevelIndex: (index) => { levelIndex = index; },
  setView,
  reset: resetGame,
  actions: { step: trainStep, undo },
  auto: { intervalMs: 450 },
  inputs: [
    { element: rate, handler: updateRate },
    { element: filterPicker, event: "change", handler: refreshInspection },
    { element: samplePicker, event: "change", handler: selectSample },
    { element: errorsOnly, event: "change", handler: refreshInspection },
  ],
});

controller.start();
