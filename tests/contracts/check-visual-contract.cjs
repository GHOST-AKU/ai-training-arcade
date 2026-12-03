const assert = require("assert");
const fs = require("fs");
const vm = require("vm");

const manifestContext = {};
manifestContext.globalThis = manifestContext;
vm.createContext(manifestContext);
vm.runInContext(fs.readFileSync("core/lab-manifest.js", "utf8"), manifestContext, {
  filename: "core/lab-manifest.js",
});

const manifest = manifestContext.LabManifest;
assert(Array.isArray(manifest), "manifest: LabManifest must be an array");
assert.strictEqual(new Set(manifest.map((lab) => lab.id)).size, manifest.length, "manifest: ids must be unique");
assert.strictEqual(new Set(manifest.map((lab) => lab.href)).size, manifest.length, "manifest: hrefs must be unique");

const labs = manifest.filter((lab) => lab.model);
assert.strictEqual(labs.length, 13, "manifest: both attention labs are registered");
assert.strictEqual(labs.find((lab) => lab.id === "cnn")?.world, "deep-learning", "cnn: must belong to Deep Learning");
assert.strictEqual(labs.find((lab) => lab.id === "rnn")?.world, "deep-learning", "rnn: must belong to Deep Learning");
assert.strictEqual(labs.find((lab) => lab.id === "lstm")?.world, "deep-learning", "lstm: must belong to Deep Learning");
assert.strictEqual(labs.find((lab) => lab.id === "attention")?.world, "deep-learning", "attention: must belong to Deep Learning");
assert.strictEqual(labs.find((lab) => lab.id === "transformer")?.world, "deep-learning", "transformer: must belong to Deep Learning");
assert(labs.find((lab) => lab.id === "transformer").smoke, "transformer: the trainable lab needs a known solution");
const bootstrap = fs.readFileSync("core/bootstrap.js", "utf8");
const assetVersionMatch = bootstrap.match(/const ASSET_VERSION = "([A-Za-z0-9._-]+)";/);
assert(assetVersionMatch, "bootstrap: missing a shared static asset version");
const assetVersion = assetVersionMatch[1];
const versioned = (source) => `${source}?v=${assetVersion}`;
const sharedScripts = ["./core/lab-manifest.js", "./core/bootstrap.js"].map(versioned);

function scriptsIn(html) {
  return [...html.matchAll(/<script\s+src="([^"]+)"[^>]*><\/script>/g)].map((match) => match[1]);
}

const index = fs.readFileSync("index.html", "utf8");
assert(index.includes('data-lab="home"'), "index: body must identify the home route");
assert.deepStrictEqual(scriptsIn(index), sharedScripts, "index: script assembly must use only manifest + bootstrap");
assert(index.includes(`href="./styles.css?v=${assetVersion}"`), "index: stylesheet must use the shared asset version");
const machineLearning = fs.readFileSync("machine-learning.html", "utf8");
assert(index.includes('href="./machine-learning.html"'), "index: machine learning section must be reachable");
assert.deepStrictEqual(scriptsIn(machineLearning), sharedScripts, "machine-learning: use shared bootstrap");
const deepLearningRoute = manifest.find((route) => route.id === "deep-learning");
assert(deepLearningRoute && !deepLearningRoute.model, "deep-learning: must load as a world page");
assert(index.includes(`href="${deepLearningRoute.href}"`), "index: deep learning section must be reachable");
const deepLearning = fs.readFileSync(deepLearningRoute.href, "utf8");
assert(deepLearning.includes('data-lab="deep-learning"'), "deep-learning: body route id missing");
assert.deepStrictEqual(scriptsIn(deepLearning), sharedScripts, "deep-learning: use shared bootstrap");
labs.forEach((definition) => {
  const world = definition.world === "deep-learning" ? deepLearning : machineLearning;
  const occurrences = world.split(`href="${definition.href}"`).length - 1;
  assert.strictEqual(occurrences, 1, `${definition.id}: must appear exactly once in its world's game list`);
});

labs.forEach((definition) => {
  assert(definition.model === `./models/${definition.id}-model.js`, `${definition.id}: model path must follow convention`);
  assert(definition.lab === `./labs/${definition.id}.js`, `${definition.id}: lab path must follow convention`);
  if (definition.smoke) assert(definition.smoke.step && definition.smoke.next, `${definition.id}: smoke contract missing`);
  if (definition.renderer) assert(fs.existsSync(definition.renderer), `${definition.id}: renderer missing`);
  assert(fs.existsSync(definition.model), `${definition.id}: model file missing`);
  assert(fs.existsSync(definition.lab), `${definition.id}: lab file missing`);

  const html = fs.readFileSync(`${definition.id}.html`, "utf8");
  assert(html.includes(`data-lab="${definition.id}"`), `${definition.id}: body route id missing`);
  assert(/<nav class="lab-switch" aria-label="切换训练场"><\/nav>/.test(html), `${definition.id}: nav must be an empty shared mount`);
  assert(html.includes('class="panel-block shape-card"'), `${definition.id}: missing shape readout`);
  assert(html.includes('class="shape-readout"'), `${definition.id}: missing shape readout body`);
  assert(html.includes("data-shape-context"), `${definition.id}: shape readout must explain the active view`);
  if (definition.smoke) {
    assert(html.includes("data-training-log"), `${definition.id}: missing shared training-log mount`);
    assert(html.includes("data-empty-message"), `${definition.id}: shared log needs its lab-specific empty message`);
    assert(html.includes('id="levelPicker"') && /id="levelPicker"[^>]+aria-label=/.test(html), `${definition.id}: level picker needs aria-label`);
  }
  assert(!html.includes('id="roundLog"') && !html.includes('id="logOverlay"'), `${definition.id}: duplicated log DOM must not live in page HTML`);
  assert(html.includes('id="viewPicker"') && /id="viewPicker"[^>]+aria-label=/.test(html), `${definition.id}: view picker needs aria-label`);
  const canvas = html.match(/<canvas[^>]*id="chart"[^>]*>([\s\S]*?)<\/canvas>/);
  assert(canvas && canvas[1].trim().length > 20, `${definition.id}: canvas needs useful fallback text`);
  assert.deepStrictEqual(scriptsIn(html), sharedScripts, `${definition.id}: script assembly must use only manifest + bootstrap`);
  assert(html.includes(`href="./styles.css?v=${assetVersion}"`), `${definition.id}: stylesheet must use the shared asset version`);

  const source = fs.readFileSync(definition.lab, "utf8");
  assert(source.includes("createLabController"), `${definition.id}: must mount through the shared controller`);
  assert(source.includes("const $ = runtime.query"), `${definition.id}: DOM access must use the shared query entrypoint`);
  assert(!source.includes("document.querySelector"), `${definition.id}: direct DOM queries would fork the shared access pattern`);
  const gridRenderer = ["cnn", "attention"].includes(definition.id) ? "runtime.drawGrid" : "runtime.drawAxes";
  assert(source.includes(gridRenderer), `${definition.id}: chart geometry must use the shared renderer`);
  if (["gbm", "svm", "kmeans", "linear", "logistic", "nn", "forest"].includes(definition.id)) {
    assert(source.includes("runtime.drawSeries"), `${definition.id}: chart series must use the shared renderer`);
  }
  ["createTrainingLog", "createAutoTrainer", "makeCanvasFitter", 'addEventListener("resize"'].forEach((pattern) => {
    assert(!source.includes(pattern), `${definition.id}: duplicated runtime behavior found: ${pattern}`);
  });
});

const css = fs.readFileSync("styles.css", "utf8");
["--viz-positive", "--viz-negative", "--viz-focus", "--viz-error", "--viz-previous"].forEach((token) => {
  assert(css.includes(token), `styles: missing ${token}`);
});
assert(css.includes('html[data-theme="light"]'), "styles: missing global light theme");
assert(css.includes(".theme-toggle"), "styles: missing global theme toggle styling");
assert(css.includes("--ui-accent"), "styles: UI accent must be separate from model-positive green");
assert(!css.includes("radial-gradient") && !css.includes("decor-glow"), "styles: no decorative color glows");
assert(!/body::before\s*\{/.test(css), "styles: never place scanlines over the full page");
const cabinetCss = fs.readFileSync("arcade/cabinet.css", "utf8");
assert(cabinetCss.includes(".cartridge") && cabinetCss.includes(".world-ticket"), "library and world covers share the cabinet stylesheet");
for (const page of [index, machineLearning, deepLearning, ...labs.map(def => fs.readFileSync(def.href, "utf8"))]) {
  assert(page.includes(versioned("./arcade/cabinet.css")), "every playable route needs the shared cabinet design");
}
assert(!/html\[data-theme="light"\]\s+\.canvas-wrap\s*\{/.test(css), "styles: canvas must keep its dark plotting surface in light mode");
const genericButtonHover = css.match(/button:hover:not\(:disabled\)[^{]*\{([^}]*)\}/);
assert(genericButtonHover && !/(?:^|;)\s*color\s*:/.test(genericButtonHover[1]), "styles: generic button hover must preserve component text colors");
assert(css.includes("prefers-reduced-motion"), "styles: missing reduced-motion support");
assert(css.includes("overflow-x: hidden"), "styles: sidebar must never expose a horizontal scrollbar");
assert(css.includes("grid-auto-rows: max-content"), "styles: scrollable sidebar cards must keep their content height");
assert(/\.log-current\s*\{[\s\S]*?position:\s*absolute;[\s\S]*?clip-path:\s*inset\(50%\);/.test(css), "training log: live status must not duplicate the visible latest entry");
[".kmeans-page", ".tree-page", ".compact-lab-page", ".linear-page", ".logistic-page", ".forest-page"].forEach((selector) => {
  assert(!css.includes(selector), `styles: shared layout must not fork through ${selector}`);
});

const runtime = fs.readFileSync("core/lab-runtime.js", "utf8");
[
  "global.LabManifest",
  "createLabController",
  "createTrainingLog",
  "createCanvasSurface",
  "createFieldRenderer",
  "createHistory",
  "drawAxes",
  "drawSeries",
  "query",
  "ResizeObserver",
  "DEFAULT_MAX_DPR",
].forEach((contract) => assert(runtime.includes(contract), `runtime: missing ${contract}`));
assert(runtime.includes("entries.unshift"), "runtime: shared training log must be the single append-only store");
assert(runtime.includes("fullLogDirty"), "runtime: full log must render lazily");
assert(!runtime.includes("setInterval(step"), "runtime: auto training must not use an overlapping fixed interval");

assert(bootstrap.includes("definition.model") && bootstrap.includes("definition.lab"), "bootstrap: model/lab loading must come from manifest");
assert(bootstrap.includes("./models/model-core.js"), "bootstrap: shared model core must load before model adapters");
assert(bootstrap.includes("script.src = versionAsset(source)"), "bootstrap: dynamically loaded scripts must use the shared asset version");
assert(runtime.includes('textContent: "AI ARCADE"'), "navigation: preserve the AI arcade identity and mascot");

const treeModel = fs.readFileSync("models/tree-model.js", "utf8");
const forestModel = fs.readFileSync("models/forest-model.js", "utf8");
assert(treeModel.includes("bestBinarySplit") && forestModel.includes("bestBinarySplit"), "tree models must share the split kernel");
assert(forestModel.includes("createStabilityAccumulator") && forestModel.includes("oobEstimate"), "forest ensemble logic must live in the pure model");
assert(fs.readFileSync("models/logistic-model.js", "utf8").includes("binaryClassificationStats"), "logistic model must share binary metrics");
assert(fs.readFileSync("models/nn-model.js", "utf8").includes("binaryClassificationStats"), "neural model must share binary metrics");
assert(fs.readFileSync("models/svm-model.js", "utf8").includes("createKernelMatrix"), "svm model must expose reusable kernel computation");

const neuralNetwork = fs.readFileSync("labs/nn.js", "utf8");
assert(neuralNetwork.includes("drawNetworkPanel(b.panel)"), "nn: network panel must keep its dedicated canvas region");
assert(neuralNetwork.includes("drawWeightLabels"), "nn: dense weight labels need collision-aware layout");
assert(neuralNetwork.includes("labelBlockers"), "nn: weight labels must avoid nodes and panel copy");

console.log(`Architecture and visual contract passed for ${labs.length} labs.`);
