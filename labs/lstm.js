const runtime = window.LabRuntime;
const $ = runtime.query;
const model = window.LstmModel;
const canvas = $("#chart");
const ctx = canvas.getContext("2d");
const rate = $("#learningRate");
const samplePicker = $("#samplePicker");
const stepPicker = $("#stepPicker");
const unitPicker = $("#unitPicker");
const history = runtime.createHistory();

const symbols = ["A", "B", "·", "+"];
const epochsPerStep = 6;
const initialNet = model.makeNetwork(41);
const levels = [
  {
    shortName: "延迟记忆",
    length: 16,
    seed: 37,
    learningRate: "0.35",
    maxRounds: 12,
    target: 0.9,
    description: "读完 16 步后，报告开头的 A 或 B。中途的 · 和 + 是干扰符号。",
  },
  {
    shortName: "更新记忆",
    length: 24,
    seed: 83,
    rewriteSteps: [11, 14, 17],
    learningRate: "0.50",
    maxRounds: 14,
    target: 0.9,
    description: "序列有 24 步。A 或 B 会在中途再次出现，读完后要报告最近一次的信号。",
  },
];
const viewNotes = {
  gates: "三个门在每个时间步取 0 到 1 的值。观察信号出现时，各门怎样响应。",
  memory: "细胞状态等于保留的旧状态加上新的写入。输出门控制隐藏状态如何从细胞状态读出。",
};
const styles = {
  input: { color: "#22f0a4" },
  forget: { color: "#3bd7ff", dash: [7, 4] },
  output: { color: "#a8b0bd", dash: [2, 4] },
};

let levelIndex = 0;
let activeView = "gates";
let data;
let state;
let inspection;

const percent = (value) => `${(100 * value).toFixed(1)}%`;
const valueLabel = (value) => value.toFixed(3);
const workLimit = () => levels[levelIndex].maxRounds * epochsPerStep;
const isCleared = () => state.round > 0 && state.testAccuracy >= levels[levelIndex].target;
const selectedSample = () => data.test[Number(samplePicker.value)];

function measure(net) {
  return {
    trainLoss: model.evaluate(data.train, net).loss,
    testAccuracy: model.evaluate(data.test, net).accuracy,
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

function updateReadout() {
  const time = Number(stepPicker.value);
  const unit = Number(unitPicker.value);
  const step = inspection.steps[time];
  const order = time + 1;
  if (activeView === "gates") {
    runtime.setText($("#inspectReadout"), `第 ${order} 步 · 输入门 ${valueLabel(step.input[unit])} · 遗忘门 ${valueLabel(step.forget[unit])} · 输出门 ${valueLabel(step.output[unit])}`);
  } else {
    const oldCell = inspection.steps[time - 1]?.cell[unit] ?? 0;
    const retained = step.forget[unit] * oldCell;
    const written = step.input[unit] * step.candidate[unit];
    runtime.setText($("#inspectReadout"), `第 ${order} 步 · 保留量 ${valueLabel(retained)} · 写入量 ${valueLabel(written)} · 细胞状态 ${valueLabel(step.cell[unit])} · 隐藏状态 ${valueLabel(step.hidden[unit])}`);
  }
}

function inspectSample() {
  const sample = selectedSample();
  inspection = model.trace(sample, state.net);
  const tokens = sample.tokens.map((token) => symbols[token]).join(" ");
  const target = symbols[sample.label];
  const prediction = symbols[Number(inspection.probability >= 0.5)];
  runtime.setText($("#predictionLine"), `输入 ${tokens} · 最近信号 ${target} · 末步预测 ${prediction} · P(B) ${percent(inspection.probability)}`);
  updateReadout();
}

function updateRate() {
  runtime.setText($("#rateLabel"), Number(rate.value).toFixed(2));
}

function updateHud() {
  const cleared = isCleared();
  const finished = cleared || state.work >= workLimit();
  runtime.setOutcome(cleared);
  runtime.setWorkBudget(state.work, workLimit(), epochsPerStep);
  runtime.setProgress($("#progressFill"), state.testAccuracy / levels[levelIndex].target);
  runtime.setTexts({
    "#scoreValue": percent(state.testAccuracy),
    "#roundValue": state.round,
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
  data = model.makeDataset(level.length, level.seed, level.rewriteSteps);
  state = { net: initialNet, round: 0, work: 0, best: 0, ...measure(initialNet) };
  history.clear();
  if (!keepParameters) rate.value = level.learningRate;
  fillOptions(samplePicker, data.test.map((sample, index) => `序列 ${index + 1} · 最近信号 ${symbols[sample.label]}`));
  fillOptions(stepPicker, Array.from({ length: level.length }, (_, index) => String(index + 1)));
  fillOptions(unitPicker, Array.from({ length: model.hiddenSize }, (_, index) => String(index + 1)));
  runtime.setTexts({
    "#targetLabel": `测试目标 ${percent(level.target)}`,
    "#missionText": level.description,
    "#toast": "训练一批，再选择时间步，检查模型保留和写入了多少信息。",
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
  const summary = `第 ${state.round} 批 · LSTM 训练损失 ${valueLabel(state.trainLoss)} · 测试正确率 ${percent(state.testAccuracy)}`;
  controller.trainingLog.add(summary);
  if (isCleared()) {
    runtime.setText($("#toast"), `通关！LSTM 在留出序列上的正确率达到 ${percent(state.testAccuracy)}。`);
    controller.stopAuto();
  } else if (state.work >= workLimit()) {
    runtime.setText($("#toast"), "预算耗尽。查看信号出现前后的细胞状态，调整学习率后重试。");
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
  $("#gateLegend").hidden = view !== "gates";
  $("#memoryLegend").hidden = view !== "memory";
  runtime.setShapeContext(viewNotes[view]);
  updateReadout();
}

function writeLabel(text, x, y, { color = "#a8b0bd", align = "center", size = 12 } = {}) {
  ctx.fillStyle = color;
  ctx.font = `${size}px 'Arcade Pixel', monospace`;
  ctx.textAlign = align;
  ctx.textBaseline = "middle";
  ctx.fillText(text, x, y);
}

function draw({ width, height }) {
  if (!inspection || width < 120 || height < 160) return;
  ctx.clearRect(0, 0, width, height);
  const bounds = { left: 48, top: 62, right: width - 18, bottom: height - 42, width: width - 66, height: height - 104 };
  const { tokens } = selectedSample();
  const unit = Number(unitPicker.value);
  const focus = Number(stepPicker.value);
  const stepWidth = bounds.width / (tokens.length - 1);
  const gates = activeView === "gates";
  const fields = gates ? ["input", "forget", "output"] : ["cell", "hidden"];
  const lines = fields.map((field) => inspection.steps.map((step) => step[field][unit]));
  const maximum = gates ? 1 : Math.max(0.25, ...lines.flat().map(Math.abs));
  const minimum = gates ? 0 : -maximum;
  const yAt = (value) => bounds.bottom - (value - minimum) * bounds.height / (maximum - minimum);
  const xAt = (index) => bounds.left + index * stepWidth;

  runtime.drawGrid(ctx, bounds, { columns: 8, rows: 4, lineWidth: 1 });
  runtime.drawAxes(ctx, bounds, { xLabel: "时间步", yLabel: gates ? "门值" : "状态值", xOffset: -29, yOffset: -38, lineWidth: 1 });
  writeLabel(gates ? "1" : maximum.toFixed(2), bounds.left - 6, bounds.top, { align: "right" });
  writeLabel(gates ? "0" : minimum.toFixed(2), bounds.left - 6, bounds.bottom, { align: "right" });
  if (!gates) writeLabel("0", bounds.left - 6, yAt(0), { align: "right" });

  const lineStyles = [styles.input, styles.forget, styles.output];
  lines.forEach((values, index) => {
    runtime.drawSeries(ctx, values, bounds, { min: minimum, max: maximum, lineWidth: 2, ...lineStyles[index] });
  });
  ctx.strokeStyle = "#ffd447";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(xAt(focus), bounds.top - 8);
  ctx.lineTo(xAt(focus), bounds.bottom);
  ctx.stroke();
  lines.forEach((values, index) => {
    ctx.fillStyle = lineStyles[index].color;
    ctx.fillRect(xAt(focus) - 3, yAt(values[focus]) - 3, 6, 6);
  });

  tokens.forEach((token, index) => {
    const color = index === focus ? "#ffd447" : token < 2 ? "#eff4f8" : "#a8b0bd";
    writeLabel(symbols[token], xAt(index), bounds.top - 19, { color, size: stepWidth < 12 ? 10 : 12 });
  });
  writeLabel("1", bounds.left, bounds.bottom + 13);
  writeLabel(String(tokens.length), bounds.right, bounds.bottom + 13);
}

function selectStepOrUnit() {
  updateReadout();
  controller.render();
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
    { element: stepPicker, event: "change", handler: selectStepOrUnit },
    { element: unitPicker, event: "change", handler: selectStepOrUnit },
  ],
});

controller.start();
