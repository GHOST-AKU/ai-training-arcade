const runtime = window.LabRuntime;
const $ = runtime.query;
const model = window.RnnModel;
const canvas = $("#chart");
const ctx = canvas.getContext("2d");
const rate = $("#learningRate");
const samplePicker = $("#samplePicker");
const stepPicker = $("#stepPicker");
const history = runtime.createHistory();

const symbols = ["A", "B", "·", "+"];
const epochsPerStep = 6;
const initialNet = model.makeNetwork(29);
const levels = [
  {
    shortName: "短序列",
    length: 5,
    seed: 37,
    maxRounds: 8,
    target: 0.9,
    description: "读完 5 步后，判断第一个符号是 A 还是 B。后面的 · 和 + 是干扰信号。",
  },
  {
    shortName: "长序列",
    length: 10,
    seed: 81,
    maxRounds: 14,
    target: 0.9,
    description: "读完 10 步后，仍要记住首符。调整学习率，并比较首步和末步的梯度。",
  },
];
const viewNotes = {
  states: "每列是一个时间步，每行是一个隐藏单元。绿色为正值，蓝色为负值，颜色深浅表示大小。",
  gradients: "曲线显示末步分类损失对每步隐藏状态的梯度范数。反向传播从右向左进行。",
};

let levelIndex = 0;
let activeView = "states";
let data;
let state;
let inspection;

const percent = (value) => `${(value * 100).toFixed(1)}%`;
const workLimit = () => levels[levelIndex].maxRounds * epochsPerStep;
const isCleared = () => state.round > 0 && state.testAccuracy >= levels[levelIndex].target;
const selectedSample = () => data.test[Number(samplePicker.value)];
const selectedStep = () => Number(stepPicker.value);

function measure(net) {
  return {
    trainLoss: model.evaluate(data.train, net).loss,
    testAccuracy: model.evaluate(data.test, net).accuracy,
    lastAccuracy: model.evaluate(data.test, net, true).accuracy,
  };
}

function fillOptions(select, labels) {
  select.textContent = "";
  labels.forEach((label, index) => {
    const option = document.createElement("option");
    option.value = String(index);
    option.textContent = label;
    select.append(option);
  });
  select.value = "0";
}

function gradientLabel(value) {
  return value > 0 && value < 0.001 ? value.toExponential(2) : value.toFixed(3);
}

function updateReadout() {
  const index = selectedStep();
  const step = index + 1;
  if (activeView === "gradients") {
    runtime.setText($("#inspectReadout"), `第 ${step} 步 · 梯度范数 ${gradientLabel(inspection.gradients[index])}`);
  } else {
    const values = Array.from(inspection.states[index], (value) => value.toFixed(2)).join(", ");
    runtime.setText($("#inspectReadout"), `第 ${step} 步 · 隐藏状态 [${values}]`);
  }
}

function inspectSample() {
  const sample = selectedSample();
  inspection = model.trace(sample, state.net);
  const tokens = sample.tokens.map((token) => symbols[token]).join(" ");
  const target = symbols[sample.label];
  const predicted = symbols[Number(inspection.probability >= 0.5)];
  runtime.setText($("#predictionLine"), `输入 ${tokens} · 首符 ${target} · 末步预测 ${predicted} · P(B) ${percent(inspection.probability)}`);
  updateReadout();
}

function updateRate() {
  runtime.setText($("#rateLabel"), Number(rate.value).toFixed(2));
}

function updateHud() {
  const done = isCleared();
  const finished = done || state.work >= workLimit();
  runtime.setOutcome(done);
  runtime.setWorkBudget(state.work, workLimit(), epochsPerStep);
  runtime.setProgress($("#progressFill"), state.testAccuracy / levels[levelIndex].target);
  runtime.setTexts({
    "#scoreValue": percent(state.testAccuracy),
    "#roundValue": state.round,
    "#trainLoss": state.trainLoss.toFixed(3),
    "#sequenceAccuracy": percent(state.testAccuracy),
    "#lastAccuracy": percent(state.lastAccuracy),
    "#bestLabel": state.round ? `最佳 ${percent(state.best)}` : "等待开始",
  });
  $("#stepBtn").disabled = finished;
  $("#autoBtn").disabled = finished;
  $("#undoBtn").disabled = history.size === 0;
  updateRate();
  inspectSample();
}

function resetGame(keepParameters = false) {
  const level = levels[levelIndex];
  data = model.makeDataset(level.length, level.seed);
  state = { net: initialNet, round: 0, work: 0, best: 0, ...measure(initialNet) };
  history.clear();
  if (!keepParameters) rate.value = "0.35";
  fillOptions(samplePicker, data.test.map((sample, index) => `序列 ${index + 1} · 首符 ${symbols[sample.label]}`));
  fillOptions(stepPicker, Array.from({ length: level.length }, (_, index) => String(index + 1)));
  runtime.setTexts({
    "#targetLabel": `测试目标 ${percent(level.target)}`,
    "#missionText": level.description,
    "#toast": "训练一批，然后对比两条尾部相同的序列，观察 RNN 是否保留了开头的信号。",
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
  next.net = model.train(data.train, state.net, Number(rate.value), epochsPerStep);
  next.round += 1;
  const metrics = measure(next.net);
  history.push(state);
  state = { ...next, ...metrics, best: Math.max(state.best, metrics.testAccuracy) };
  const summary = `第 ${state.round} 批 · 训练损失 ${state.trainLoss.toFixed(3)} · 完整序列 ${percent(state.testAccuracy)} · 仅末步 ${percent(state.lastAccuracy)}`;
  controller.trainingLog.add(summary);
  if (isCleared()) {
    runtime.setText($("#toast"), `通关！RNN 在未见过的序列上达到 ${percent(state.testAccuracy)} 正确率。`);
    controller.stopAuto();
  } else if (state.work >= workLimit()) {
    runtime.setText($("#toast"), "预算耗尽。查看训练损失和反传梯度，调整学习率后重试。");
    controller.stopAuto();
  } else {
    runtime.setText($("#toast"), summary);
  }
  updateHud();
  controller.render();
}

function undo() {
  const previous = history.pop();
  if (!previous) return;
  state = previous;
  controller.trainingLog.removeLatest();
  runtime.setText($("#toast"), `已撤回到第 ${state.round} 批。`);
  updateHud();
  controller.render();
}

function setView(view) {
  activeView = view;
  runtime.setShapeContext(viewNotes[view]);
  updateReadout();
}

function writeLabel(text, x, y, color = "#a8b0bd", align = "center") {
  ctx.fillStyle = color;
  ctx.font = "12px 'Arcade Pixel', monospace";
  ctx.textAlign = align;
  ctx.textBaseline = "middle";
  ctx.fillText(text, x, y);
}

function drawStates(bounds, cellWidth) {
  const height = bounds.height / model.hiddenSize;
  inspection.states.forEach((hidden, step) => {
    hidden.forEach((value, unit) => {
      const color = value < 0 ? "59, 215, 255" : "34, 240, 164";
      ctx.fillStyle = `rgba(${color}, ${Math.abs(value) * 0.85})`;
      ctx.fillRect(bounds.left + step * cellWidth, bounds.top + unit * height, cellWidth, height);
    });
  });
  runtime.drawGrid(ctx, bounds, { columns: inspection.states.length, rows: model.hiddenSize, lineWidth: 1 });
  for (let unit = 0; unit < model.hiddenSize; unit += 1) {
    writeLabel(`h${unit + 1}`, bounds.left - 9, bounds.top + (unit + 0.5) * height, "#a8b0bd", "right");
  }
}

function drawGradients(bounds, cellWidth) {
  const { gradients } = inspection;
  const maximum = Math.max(...gradients) || 1;
  runtime.drawGrid(ctx, bounds, { columns: gradients.length, rows: 4, lineWidth: 1 });
  runtime.drawAxes(ctx, bounds, { xLabel: "时间步", yLabel: "‖∂L/∂hₜ‖₂", xOffset: -32, yOffset: -43, lineWidth: 1 });
  const points = {
    ...bounds,
    left: bounds.left + cellWidth / 2,
    right: bounds.right - cellWidth / 2,
    width: bounds.width - cellWidth,
  };
  runtime.drawSeries(ctx, gradients, points, { min: 0, max: maximum, pointSize: 5, lineWidth: 2, color: "#3bd7ff" });
  writeLabel(gradientLabel(maximum), bounds.left - 8, bounds.top, "#a8b0bd", "right");
  writeLabel("0", bounds.left - 8, bounds.bottom, "#a8b0bd", "right");
  const step = selectedStep();
  const x = points.left + step * cellWidth;
  const y = bounds.bottom - gradients[step] / maximum * bounds.height;
  ctx.fillStyle = "#ffd447";
  ctx.fillRect(x - 4, y - 4, 8, 8);
}

function draw({ width, height }) {
  if (!inspection || width < 120 || height < 160) return;
  ctx.clearRect(0, 0, width, height);
  const bounds = { left: 52, top: 67, right: width - 16, bottom: height - 45, width: width - 68, height: height - 112 };
  const { tokens } = selectedSample();
  const cellWidth = bounds.width / tokens.length;
  if (activeView === "gradients") drawGradients(bounds, cellWidth);
  else drawStates(bounds, cellWidth);

  const focusedStep = selectedStep();
  tokens.forEach((token, index) => {
    const x = bounds.left + (index + 0.5) * cellWidth;
    const color = index === focusedStep ? "#ffd447" : "#eff4f8";
    writeLabel(symbols[token], x, bounds.top - 19, color);
    writeLabel(String(index + 1), x, bounds.bottom + 15, color);
  });
  ctx.strokeStyle = "#ffd447";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(bounds.left + focusedStep * cellWidth, bounds.top - 33, cellWidth, bounds.height + 33);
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
    { element: samplePicker, event: "change", handler: () => { inspectSample(); controller.render(); } },
    { element: stepPicker, event: "change", handler: () => { updateReadout(); controller.render(); } },
  ],
});

controller.start();
