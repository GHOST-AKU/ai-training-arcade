const assert = require('assert');
const fs = require('fs');
const vm = require('vm');
const { createGame, loadManifest, moveToLevel, play, playTree } = require('../support/game-harness.cjs');
const views = { linear: 'loss', gbm: 'model', svm: 'boundary', kmeans: 'territory', forest: 'vote', nn: 'boundary', cnn: 'features', rnn: 'gradients', lstm: 'memory', transformer: 'embedding' };

function ranges(id) {
  return [...fs.readFileSync(`${id}.html`, 'utf8').matchAll(/<input id="([^"]+)" type="range" min="([^"]+)" max="([^"]+)" value="[^"]+" step="([^"]+)"/g)]
    .map((m) => ({ selector: `#${m[1]}`, min: Number(m[2]), max: Number(m[3]), step: Number(m[4]) }));
}
function read(game, source) { return vm.runInContext(source, game.context); }
function clear(game) { return game.element('#outcomeLabel').dataset.cleared === 'true'; }
function setValues(game, values) {
  for (const [selector, value] of Object.entries(values)) {
    const input = game.element(selector);
    input.value = String(value);
    input.listeners.input?.({ target: input });
  }
}
function budget(game, level) { return read(game, `levels[${level}].maxRounds || levels[${level}].maxTrees || levels[${level}].maxActions`); }
function run(game, definition, level, values) {
  // Fresh same-level run. No accidental reuse of prior round/work state.
  read(game, 'resetGame()');
  setValues(game, values);
  for (let turn = 0; turn < budget(game, level); turn += 1) {
    game.element(definition.smoke.step).listeners.click();
    if (clear(game)) return true;
  }
  return false;
}
const report = [];
for (const definition of loadManifest().filter((d) => d.smoke)) {
  const inputs = ranges(definition.id);
  const game = createGame(definition);
  // Model-only tests do not need to rasterize fields; all event handlers still run.
  read(game, 'controller.render = () => {}');
  const levelCount = read(game, 'levels.length');
  let allMaxClearsEveryChallenge = true;
  for (let level = 0; level < levelCount; level += 1) {
    if (level) game.element('#nextLevelBtn').listeners.click();
    const values = definition.smoke.levelValues?.[level] || definition.smoke.values || {};
    for (const input of inputs) {
      if (!(input.selector in values)) continue;
      const value = Number(values[input.selector]);
      assert(value >= input.min && value <= input.max, `${definition.id}: solution is inside slider range`);
      assert(Math.abs((value - input.min) / input.step - Math.round((value - input.min) / input.step)) < 1e-7,
        `${definition.id}: solution is reachable with slider step`);
    }
    if (definition.id === 'tree') {
      read(game, 'resetGame()');
      assert(playTree(game, level).cleared, `tree L${level + 1}: manual sequence must clear`);
      assert(clear(game), 'tree: persistent success indicator');
      report.push({ lab: 'tree', level: level + 1, witness: true, sampling: 'manual four-cut sequence tested separately' });
      continue;
    }
    assert(run(game, definition, level, values), `${definition.id} L${level + 1}: reachable witness`);
    const solved = read(game, 'JSON.stringify(state)');
    read(game, 'setView(' + JSON.stringify(views[definition.id] || 'prob') + ')');
    assert.strictEqual(read(game, 'JSON.stringify(state)'), solved, 'views must not modify the model');
    assert(clear(game), 'changing view must preserve success indicator');

    // Retry keeps the chosen controls, while clearing training and work.
    game.element('#resetBtn').listeners.click();
    for (const [selector, value] of Object.entries(values)) assert.strictEqual(Number(game.element(selector).value), Number(value));
    assert.strictEqual(read(game, 'state.round'), 0);
    assert.strictEqual(read(game, 'state.work || 0'), 0);
    assert(!clear(game));
    const initialModel = read(game, 'JSON.stringify(state.net || state.predictions || state.centroids || state.alpha || [state.w,state.b])');
    game.element(definition.smoke.step).listeners.click();
    game.element('#undoBtn').listeners.click();
    assert.strictEqual(read(game, 'state.round'), 0, 'undo refunds round');
    assert.strictEqual(read(game, 'state.work || 0'), 0, 'undo refunds work');
    assert.strictEqual(read(game, 'JSON.stringify(state.net || state.predictions || state.centroids || state.alpha || [state.w,state.b])'), initialModel, 'undo restores model');

    const maxima = Object.fromEntries(inputs.map((input) => [input.selector, input.max]));
    const maxClears = run(game, definition, level, maxima);
    if (level > 0 && !maxClears) allMaxClearsEveryChallenge = false;
    // Deterministic, equally spaced samples on the actual input grid. This is
    // parameter-space coverage, not an estimate of human player success rates.
    const grid = inputs.map((input) => {
      const count = Math.round((input.max - input.min) / input.step) + 1;
      const stride = Math.ceil(count / 18);
      return Array.from({ length: count }, (_, i) => +(input.min + i * input.step).toFixed(8))
        .filter((_, i) => i % stride === 0 || i === count - 1);
    });
    let candidates = [{}];
    for (const [index, samples] of grid.entries()) {
      const { selector } = inputs[index];
      candidates = candidates.flatMap((candidate) => samples.map((value) => ({ ...candidate, [selector]: value })));
    }
    let wins = 0;
    const trials = candidates.length;
    for (const values of candidates) {
      if (run(game, definition, level, values)) wins += 1;
    }
    if (level > 0) {
      assert(wins > 0, `${definition.id} L${level + 1}: grid contains a solution`);
      assert(wins / trials < 0.75, `${definition.id} L${level + 1}: too many arbitrary settings clear`);
    }
    report.push({ lab: definition.id, level: level + 1, witness: true, wins, trials, fraction: +(wins / trials).toFixed(3), maxClears });
  }
  if (definition.id !== 'tree') assert(!allMaxClearsEveryChallenge, `${definition.id}: max sliders must not solve all challenges`);
}
// Resource rejection must leave the model and remaining work untouched.
for (const id of ['gbm', 'linear', 'nn', 'forest']) {
  const definition = loadManifest().find((d) => d.id === id);
  const game = createGame(definition);
  read(game, 'controller.render = () => {}; state.work = workLimits[0]');
  const before = read(game, 'JSON.stringify(state)');
  game.element('#stepBtn').listeners.click();
  assert.strictEqual(read(game, 'JSON.stringify(state)'), before, `${id}: rejected step is atomic`);
  assert(game.element('#toast').textContent.includes('计算预算不足'));
  read(game, 'controller.autoTrainer.start()');
  assert.strictEqual(read(game, 'JSON.stringify(state)'), before, `${id}: automatic training uses the same budget`);
  assert.strictEqual(read(game, 'controller.isAutoRunning()'), false);
}
const cnnDefinition = loadManifest().find((definition) => definition.id === 'cnn');
assert(cnnDefinition, 'cnn: a playable level is registered');
const cnn = createGame(cnnDefinition);
const untrained = read(cnn, 'JSON.stringify(state)');
cnn.element('#stepBtn').listeners.click();
assert.notStrictEqual(read(cnn, 'state.baselineTrain.loss'), JSON.parse(untrained).baselineTrain.loss,
  'cnn: training updates the fully connected model alongside the CNN');
cnn.element('#undoBtn').listeners.click();
assert.strictEqual(read(cnn, 'JSON.stringify(state)'), untrained, 'cnn: undo restores both models and their metrics');
read(cnn, 'setView("features")');
const samplePicker = cnn.element('#samplePicker');
const firstSample = cnn.element('#inspectReadout').textContent;
samplePicker.value = "2";
samplePicker.listeners.change();
assert.notStrictEqual(cnn.element('#inspectReadout').textContent, firstSample, 'cnn: the feature view follows the selected test sample');
assert.strictEqual(read(cnn, 'JSON.stringify(state)'), untrained, 'cnn: inspecting examples leaves both models untouched');
read(cnn, 'state.work = levels[0].maxRounds * epochsPerStep');
const noBudget = read(cnn, 'JSON.stringify(state)');
cnn.element('#stepBtn').listeners.click();
assert.strictEqual(read(cnn, 'JSON.stringify(state)'), noBudget, 'cnn: an exhausted budget leaves both models untouched');
assert(cnn.element('#toast').textContent.includes('计算预算不足'), 'cnn: budget rejection is explained');
read(cnn, 'controller.autoTrainer.start()');
assert.strictEqual(read(cnn, 'controller.isAutoRunning()'), false, 'cnn: auto training stops at the budget');

const rnn = createGame(loadManifest().find((definition) => definition.id === 'rnn'));
read(rnn, 'setView("gradients")');
const initialMemory = read(rnn, 'JSON.stringify(state)');
const firstGradient = rnn.element('#inspectReadout').textContent;
rnn.element('#stepPicker').value = "4";
rnn.element('#stepPicker').listeners.change();
assert.notStrictEqual(rnn.element('#inspectReadout').textContent, firstGradient, 'rnn: selecting a step changes the gradient readout');
const firstSequence = rnn.element('#predictionLine').textContent;
rnn.element('#samplePicker').value = "1";
rnn.element('#samplePicker').listeners.change();
assert.notStrictEqual(rnn.element('#predictionLine').textContent, firstSequence, 'rnn: selecting a sample updates the prediction');
assert.strictEqual(read(rnn, 'JSON.stringify(state)'), initialMemory, 'rnn: inspecting sequences leaves training intact');
read(rnn, 'state.work = workLimit()');
const exhaustedRnn = read(rnn, 'JSON.stringify(state)');
read(rnn, 'controller.autoTrainer.start()');
assert.strictEqual(read(rnn, 'JSON.stringify(state)'), exhaustedRnn, 'rnn: no weights change after the budget is exhausted');
assert.strictEqual(read(rnn, 'controller.isAutoRunning()'), false, 'rnn: automatic training stops at the budget');

for (const row of report) console.log(`${row.lab} L${row.level}: ${row.wins ?? 'manual'}/${row.trials ?? 'witness'}; maximum settings ${row.maxClears ?? 'n/a'}`);
if (process.argv.includes('--report')) {
  fs.mkdirSync('docs/reports', { recursive: true });
  fs.writeFileSync('docs/reports/playability-report.json', JSON.stringify({ methodology: `Deterministic on-grid parameter sampling, plus witnessed solutions for all ${report.length} levels. Not human playtest statistics.`, results: report }, null, 2) + '\n');
}
console.log(`${report.length} levels reachable; retry, undo, budgets and parameter-space checks passed.`);
// Geometry-only checks for the two split canvases. No image rendering.
for (const id of ['nn', 'forest']) {
  const game = createGame(loadManifest().find((d) => d.id === id));
  for (const [width, height] of [[320,600], [500,600], [900,480]]) {
    game.element('#chart').getBoundingClientRect = () => ({ width, height, left: 0, top: 0 });
    const b = read(game, id === 'nn' ? 'layout()' : 'bounds()');
    const panel = b.panel;
    const x = panel.x ?? panel.left, y = panel.y ?? panel.top;
    const w = panel.w ?? panel.width, h = panel.h ?? panel.height;
    assert(b.width > 0 && b.height > 0 && w > 0 && h > 0);
    assert(x >= b.right || y >= b.bottom, `${id}: chart and detail panel must not overlap`);
    assert(x + w <= width && y + h <= height, `${id}: panel must fit canvas bounds`);
  }
}
