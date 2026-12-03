const runtime = window.LabRuntime;
const $ = runtime.query;
const model = window.AttentionModel;
const views = window.SignalViews;
const canvas = $("#chart");
const ctx = canvas.getContext("2d");
const mask = $("#causalMask");
const temperatureField = $("#temperature");
const examplePicker = $("#examplePicker");
const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)");

let tokens;
let result;
let queryRow = 0;
let keyColumn = 0;
let temperature = 1;
let mode = "weights";
let pulseStart;

const vector = (values) => `[${Array.from(values, views.number).join(", ")}]`;
const renderMatrix = views.matrix($("#attentionMatrix"), choosePath, "注意力矩阵");
const renderTokens = views.tokenStrip($("#tokenStrip"), chooseQuery);
const descriptions = {
  weights: "每行权重之和为 1。颜色越亮，查询分给这个键的权重越大。",
  scores: "分数来自 Q 与 K 的缩放点积。温度作用于随后计算的 Softmax。",
};

function updateView() {
  const labels = tokens.map(views.tokenLabel);
  const score = views.number(result.scores[queryRow][keyColumn]);
  const weight = views.number(result.weights[queryRow][keyColumn]);
  renderTokens(tokens, queryRow);
  renderMatrix({ tokens, ...result, row: queryRow, column: keyColumn, mode });
  runtime.setTexts({
    "#focusWeight": weight,
    "#pathQuery": labels[queryRow],
    "#pathKey": labels[keyColumn],
    "#pathScore": score,
    "#pathWeight": weight,
    "#pathStatus": `${labels[queryRow]} → ${labels[keyColumn]} · 权重 ${weight}`,
    "#queryVector": vector(result.queries[queryRow]),
    "#keyVector": vector(result.keys[keyColumn]),
    "#valueVector": vector(result.values[keyColumn]),
    "#mixedVector": vector(result.output[queryRow]),
  });
  runtime.setShapeContext(descriptions[mode]);
}

function strongestKey() {
  const row = result.weights[queryRow];
  return row.indexOf(Math.max(...row));
}

function choosePath(row, column) {
  queryRow = row;
  keyColumn = column;
  pulseStart = reducedMotion?.matches ? undefined : window.performance?.now();
  updateView();
  controller.render();
}

function chooseQuery(row) {
  queryRow = row;
  choosePath(row, strongestKey());
}

function recalculate() {
  result = model.inspect(tokens, mask.checked, temperature);
}

function chooseExample() {
  tokens = model.examples[Number(examplePicker.value)].tokens;
  queryRow = tokens.length - 1;
  recalculate();
  keyColumn = strongestKey();
  updateView();
  controller.render();
}

function setTemperature() {
  const numeric = Number(temperatureField.value);
  if (temperatureField.value && Number.isFinite(numeric)) temperature = window.ModelCore.clamp(numeric, 0.5, 2);
  recalculate();
  updateView();
  controller.render();
}

function drawToken(text, x, y, width, active, selected) {
  ctx.fillStyle = active ? "#c5f472" : "#142019";
  ctx.fillRect(x, y - 16, width, 32);
  ctx.strokeStyle = selected ? "#c5f472" : "#556c5e";
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y - 15.5, width - 1, 31);
  ctx.fillStyle = active ? "#142019" : "#f0f2e8";
  ctx.font = "600 13px ui-monospace, monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, x + width / 2, y);
}

function draw({ width, height }) {
  if (!result || width < 145 || height < 165) return;
  ctx.clearRect(0, 0, width, height);
  ctx.save();
  const chip = width < 320 ? 45 : 59;
  const source = chip + 7;
  const keyX = width - chip - (width < 320 ? 43 : 57);
  const tip = keyX - 7;
  const center = height / 2;
  const top = 27;
  const spacing = (height - 54) / (tokens.length - 1);
  const row = result.weights[queryRow];
  runtime.drawGrid(ctx, { left: source, top, width: Math.max(1, tip - source), height: height - 2 * top },
    { columns: 6, rows: tokens.length - 1, color: "#759e851c", lineWidth: 1 });
  const cp1 = source + (tip - source) * 0.4;
  const cp2 = source + (tip - source) * 0.61;

  row.forEach((weight, index) => {
    const y = top + index * spacing;
    if (weight > 0) {
      const highlighted = index === keyColumn;
      const color = highlighted ? "#c5f472" : weight > 0.25 ? "#84d88c" : "#48887a";
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = 1 + weight * 10;
      ctx.beginPath();
      ctx.moveTo(source, center);
      ctx.bezierCurveTo(cp1, center, cp2, y, tip - 4, y);
      ctx.stroke();
      const arrow = 3 + 6 * weight;
      ctx.beginPath();
      ctx.moveTo(tip + 1, y);
      ctx.lineTo(tip - 6, y - arrow);
      ctx.lineTo(tip - 6, y + arrow);
      ctx.closePath();
      ctx.fill();
    }
    drawToken(views.tokenLabel(tokens[index]), keyX, y, chip, false, index === keyColumn);
    ctx.fillStyle = index === keyColumn ? "#c5f472" : "#a8baae";
    ctx.font = `600 ${width < 320 ? 10 : 13}px ui-monospace, monospace`;
    ctx.textAlign = "right";
    ctx.fillText(views.number(weight), width - 3, y);
  });
  drawToken(views.tokenLabel(tokens[queryRow]), 7, center, chip, true, true);

  if (pulseStart !== undefined && !reducedMotion?.matches && row[keyColumn] > 0) {
    const time = (window.performance.now() - pulseStart) / 390;
    if (time < 1) {
      const u = 1 - time;
      const y = top + keyColumn * spacing;
      const coefficient = 3 * u * time ** 2 + time ** 3;
      const x = u ** 3 * source + 3 * u ** 2 * time * cp1 + 3 * u * time ** 2 * cp2 + time ** 3 * (tip - 4);
      ctx.fillStyle = "#f0f2e8";
      ctx.beginPath();
      ctx.arc(x, center + (y - center) * coefficient, 3, 0, 2 * Math.PI);
      ctx.fill();
      controller.render();
    }
  }
  ctx.restore();
}

const controller = runtime.createLabController({
  canvas, context: ctx, draw, trainingLog: false,
  reset: chooseExample,
  setView: (view) => { mode = view; updateView(); },
  inputs: [
    { element: examplePicker, event: "change", handler: chooseExample },
    { element: mask, event: "change", handler: setTemperature },
    { element: temperatureField, handler: setTemperature },
    { element: temperatureField, event: "change", handler: () => { temperatureField.value = temperature.toFixed(1); } },
  ],
});

views.options(examplePicker, model.examples.map(({ name }) => name));
controller.start();
