const runtime = window.LabRuntime;
const $ = runtime.query;
const model = window.TransformerModel;
const views = window.SignalViews;
const canvas = $("#chart");
const ctx = canvas.getContext("2d");
const rate = $("#learningRate");
const samplePicker = $("#samplePicker");
const history = runtime.createHistory();
const initialNet = model.makeNetwork(19);
const epochsPerStep = 4;
const levels = [
  { shortName: "三个键", keys: 3, seed: 52, rate: "1.00", maxRounds: 16, target: 0.9,
    description: "读入三组键值对。预测查询键对应的下一个值。" },
  { shortName: "四个键", keys: 4, seed: 83, rate: "0.80", maxRounds: 22, target: 0.9,
    description: "增加一个键，有些值会重复。训练模型从四条记录里找对键。" },
];
const notes = {
  embedding: "每个输入向量包含键、值、查询标记和位置特征。",
  attention: "两个头独立计算 Q、K、V。因果遮罩把未来位置的权重设为零。",
  residual: "注意力和前馈网络各有一条残差连接，随后进行层归一化。",
  prediction: "分类头读取最后一个 token 的表示，将三个 logit 转成概率。",
};
const renderTokens = views.tokenStrip($("#tokenStrip"), chooseQuery);
const renderHeads = [
  views.matrix($("#headOne"), (row, column) => selectPath(0, row, column), "注意力头 1"),
  views.matrix($("#headTwo"), (row, column) => selectPath(1, row, column), "注意力头 2"),
];

let levelIndex = 0;
let activeView = "attention";
let data;
let state;
let inspection;
let queryRow = 0;
let keyColumn = 0;
let headIndex = 0;

const currentSample = () => data.test[Number(samplePicker.value)];
const workLimit = () => levels[levelIndex].maxRounds * epochsPerStep;
const isCleared = () => state.round > 0 && state.accuracy >= levels[levelIndex].target;

function measure(net) {
  return {
    loss: model.evaluate(data.train, net).loss,
    accuracy: model.evaluate(data.test, net).accuracy,
  };
}

function vectorRow(label, values) {
  const line = views.element("div", undefined, "signal-vector-row");
  const entries = views.element("ul", undefined, "signal-vector-values");
  const scale = Math.max(1, ...Array.from(values, Math.abs));
  for (const value of values) {
    const entry = views.element("li", views.number(value));
    entry.style.backgroundColor = value < 0 ? "#20313b" : views.heat(0.55 * value / scale);
    entries.append(entry);
  }
  line.append(views.element("span", label), entries);
  return line;
}

function renderVectors() {
  const target = $("#componentVectors");
  target.textContent = "";
  if (activeView === "embedding") {
    runtime.setText($("#componentHeading"), "输入向量");
    target.append(vectorRow(views.tokenLabel(currentSample().tokens[queryRow]), inspection.embeddings[queryRow]));
  } else if (activeView === "residual") {
    runtime.setText($("#componentHeading"), "逐步表示");
    target.append(
      vectorRow("注意力后", inspection.attended[queryRow].values),
      vectorRow("FFN 更新量", inspection.feedForward[queryRow]),
      vectorRow("归一化后", inspection.output[queryRow].values),
    );
  } else {
    runtime.setText($("#componentHeading"), "预测分数");
    target.append(vectorRow("Logits · 2 / 4 / 7", inspection.logits),
      vectorRow("Softmax · 2 / 4 / 7", inspection.probabilities));
  }
}

function renderInspection() {
  const { tokens, label } = currentSample();
  const probabilities = inspection.probabilities;
  const prediction = model.values[probabilities.indexOf(Math.max(...probabilities))];
  const inAttention = activeView === "attention";
  $("#headStage").hidden = !inAttention;
  $("#vectorStage").hidden = inAttention;
  renderTokens(tokens, queryRow);
  if (inAttention) {
    renderHeads.forEach((render, index) => render({
      tokens, ...inspection.heads[index], row: queryRow, column: keyColumn, active: index === headIndex,
    }));
  } else {
    renderVectors();
  }
  const selected = inspection.heads[headIndex].weights[queryRow][keyColumn];
  runtime.setTexts({
    "#predictedToken": prediction,
    "#predictionStatus": `目标 ${model.values[label]} · 预测 ${prediction}`,
    "#probabilityReadout": Array.from(probabilities, (value, index) =>
      `P(${model.values[index]}) = ${views.percent(value)}`).join(" · "),
    "#transformerSelection": inAttention
      ? `头 ${headIndex + 1} · ${views.tokenLabel(tokens[queryRow])} → ${views.tokenLabel(tokens[keyColumn])} · 权重 ${views.number(selected)}`
      : notes[activeView],
  });
  runtime.setShapeContext(notes[activeView]);
}

function inspectSample() {
  inspection = model.inspect(currentSample(), state.net);
  renderInspection();
}

function selectPath(head, row, column) {
  headIndex = head;
  queryRow = row;
  keyColumn = column;
  renderInspection();
  controller.render();
}

function chooseQuery(row) {
  const weights = inspection.heads[headIndex].weights[row];
  selectPath(headIndex, row, weights.indexOf(Math.max(...weights)));
}

function chooseSample() {
  const tokens = currentSample().tokens;
  queryRow = tokens.length - 1;
  keyColumn = tokens.findIndex((token) => token.key === tokens[queryRow].key);
  headIndex = 0;
  inspectSample();
  controller.render();
}

function setView(view) {
  activeView = view;
  renderInspection();
}

function updateRate() {
  runtime.setText($("#rateLabel"), Number(rate.value).toFixed(2));
}

function updateHud() {
  const cleared = isCleared();
  const finished = cleared || state.work >= workLimit();
  runtime.setOutcome(cleared);
  runtime.setProgress($("#progressFill"), state.accuracy / levels[levelIndex].target);
  runtime.setWorkBudget(state.work, workLimit(), epochsPerStep);
  runtime.setTexts({
    "#scoreValue": views.percent(state.accuracy),
    "#roundValue": `批次 ${state.round}`,
    "#bestLabel": state.round ? `最佳 ${views.percent(state.best)}` : "等待开始",
  });
  $("#stepBtn").disabled = finished;
  $("#autoBtn").disabled = finished;
  $("#undoBtn").disabled = history.size === 0;
  $("#nextLevelBtn").hidden = !cleared || levelIndex === levels.length - 1;
  updateRate();
  inspectSample();
}

function resetGame(keepParameters = false) {
  const level = levels[levelIndex];
  data = model.makeDataset(level.keys, level.seed);
  state = { net: initialNet, round: 0, work: 0, best: 0, ...measure(initialNet) };
  if (!keepParameters) rate.value = level.rate;
  history.clear();
  views.options(samplePicker, data.test.map((sample, index) => `样本 ${index + 1} · ${views.tokenLabel(sample.tokens.at(-1))}`));
  const tokens = currentSample().tokens;
  queryRow = tokens.length - 1;
  headIndex = 0;
  keyColumn = tokens.findIndex((token) => token.key === tokens[queryRow].key);
  runtime.setTexts({
    "#targetLabel": `测试目标 ${views.percent(level.target)}`,
    "#missionText": level.description,
    "#toast": "",
  });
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
  state = { ...next, ...metrics, best: Math.max(state.best, metrics.accuracy) };
  const note = `第 ${state.round} 批 · 损失 ${state.loss.toFixed(3)} · 测试正确率 ${views.percent(state.accuracy)}`;
  controller.trainingLog.add(note);
  if (isCleared()) {
    runtime.setText($("#toast"), `通关！Transformer 在留出序列上的正确率达到 ${views.percent(state.accuracy)}。`);
    controller.stopAuto();
  } else if (state.work >= workLimit()) {
    runtime.setText($("#toast"), "预算耗尽。调整学习率后重试。");
    controller.stopAuto();
  } else {
    runtime.setText($("#toast"), note);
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

function draw({ width, height }) {
  if (!inspection || width < 96 || height < 100) return;
  ctx.clearRect(0, 0, width, height);
  ctx.save();
  const bounds = { left: 23, top: 8, right: width - 37, bottom: height - 26, width: width - 60, height: height - 34 };
  runtime.drawGrid(ctx, bounds, { columns: 5, rows: 3, color: "#8aae9a39", lineWidth: 1 });
  runtime.drawAxes(ctx, bounds, { xLabel: " ", yLabel: " ", strokeColor: "#7a9284", lineWidth: 1 });
  const peak = Math.max(...inspection.probabilities);
  const rowHeight = bounds.height / model.values.length;
  const barHeight = Math.min(35, rowHeight * 0.54);
  ctx.font = `600 ${width < 220 ? 10 : 13}px ui-monospace, monospace`;
  ctx.textBaseline = "middle";
  inspection.probabilities.forEach((probability, index) => {
    const middle = bounds.top + (index + 0.5) * rowHeight;
    const size = bounds.width * probability;
    ctx.fillStyle = probability === peak ? "#c5f472" : "#16b69a";
    ctx.fillRect(bounds.left, middle - barHeight / 2, size, barHeight);
    ctx.fillStyle = "#f0f2e8";
    ctx.textAlign = "left";
    ctx.fillText(String(model.values[index]), 0, middle);
    ctx.fillText(views.number(probability), bounds.left + size + 5, middle);
  });
  ctx.fillStyle = "#a8baae";
  ctx.textAlign = "center";
  for (const value of width < 240 ? [0, 0.5, 1] : [0, 0.2, 0.4, 0.6, 0.8, 1]) {
    ctx.fillText(value.toFixed(1), bounds.left + bounds.width * value, bounds.bottom + 14);
  }
  ctx.restore();
}

const controller = runtime.createLabController({
  canvas, context: ctx, draw, levels,
  getLevelIndex: () => levelIndex,
  setLevelIndex: (index) => { levelIndex = index; },
  setView,
  reset: resetGame,
  actions: { step: trainStep, undo },
  auto: { intervalMs: 340 },
  inputs: [
    { element: rate, handler: updateRate },
    { element: samplePicker, event: "change", handler: chooseSample },
  ],
});

controller.start();
