/* A single screen-space camera. Model coordinates stay in unscaled CSS pixels. */
(function mountCamera(global) {
  const doc = document;
  const main = doc.querySelector("main:not([hidden])");
  if (!main) return;
  const body = doc.body;
  const frame = doc.createElement("div");
  frame.className = "camera-frame";
  frame.tabIndex = 0;
  frame.setAttribute("aria-label", "街机画布");
  const world = doc.createElement("div");
  world.className = "camera-world";
  const dock = doc.createElement("div");
  dock.className = "camera-dock";
  dock.setAttribute("role", "group");
  dock.setAttribute("aria-label", "视角控制");
  const tools = doc.createElement("div");
  const actions = doc.createElement("div");
  dock.append(actions, tools);
  main.before(frame);
  frame.append(world);
  const back = doc.querySelector(".mode-back");
  if (back) world.append(back);
  world.append(main);
  body.append(dock);
  body.classList.add("camera-on");
  function button(parent, text, label, action) {
    const b = doc.createElement("button");
    b.type = "button";
    b.textContent = text;
    b.setAttribute("aria-label", label);
    b.title = label;
    b.onclick = action;
    parent.append(b);
    return b;
  }
  let scale = 1,
    fit = 1,
    x = 0,
    y = 0,
    tracking = true;
  const clamp = (n, low, high) => Math.max(low, Math.min(n, high));
  const center = () => ({ x: frame.clientWidth / 2, y: frame.clientHeight / 2 });
  function axis(offset, length, available) {
    return length <= available ? (available - length) / 2 : clamp(offset, available - length, 0);
  }
  function paint() {
    x = axis(x, world.offsetWidth * scale, frame.clientWidth);
    y = axis(y, world.offsetHeight * scale, frame.clientHeight);
    world.style.transform = "translate(" + x + "px," + y + "px) scale(" + scale + ")";
    meter.textContent = Math.round(scale * 100) + "%";
  }
  function measure() {
    fit = Math.min(
      1,
      frame.clientWidth / Math.max(1, world.offsetWidth),
      frame.clientHeight / Math.max(1, world.offsetHeight),
    );
    scale = tracking ? fit : clamp(scale, fit, Math.max(3, fit));
    paint();
  }
  function reset() {
    tracking = true;
    measure();
  }
  function zoom(next, point = center()) {
    const previous = scale;
    scale = clamp(next, fit, Math.max(3, fit));
    tracking = scale <= fit;
    x = point.x - ((point.x - x) * scale) / previous;
    y = point.y - ((point.y - y) * scale) / previous;
    paint();
  }
  function reveal(element) {
    if (!element || !world.contains(element)) return;
    if (main.dataset.pane === "controls" && main.querySelector(".stage")?.contains(element)) {
      pane = "stage";
      scenes();
    }
    if (tracking) return;
    const r = element.getBoundingClientRect(),
      f = frame.getBoundingClientRect();
    if (r.left < f.left || r.right > f.right) x += f.left + f.width / 2 - r.left - r.width / 2;
    if (r.top < f.top || r.bottom > f.bottom) y += f.top + f.height / 2 - r.top - r.height / 2;
    paint();
  }
  const meter = doc.createElement("output");
  const hint = doc.createElement("span");
  hint.className = "camera-hint";
  hint.textContent = "拖动画布 · 滚轮缩放";
  tools.append(hint);
  button(tools, "−", "缩小视角", () => zoom(scale / 1.25));
  tools.append(meter);
  button(tools, "+", "放大视角", () => zoom(scale * 1.25));
  button(tools, "全景", "适配整个场景", reset);
  const small = global.matchMedia("(max-width: 760px)");
  let pane = "stage",
    page = 0;
  const library = [...main.querySelectorAll(".cartridge")];
  function scenes() {
    actions.replaceChildren();
    if (main.classList.contains("lobby")) {
      const section = location.hash.slice(1);
      const selection = section === "machines",
        kit = section === "classroom";
      main.querySelector(".cover").hidden = selection || kit;
      main.querySelector(".collection").hidden = kit || (!selection && small.matches);
      main.querySelector(".classroom").hidden = !kit;
      if (selection || kit)
        button(actions, "← 大厅", "返回大厅", () => {
          location.hash = "lobby";
        });
      if (!kit)
        button(actions, "课堂版", "打开课堂版", () => {
          location.hash = "classroom";
        });
    } else if (library.length && small.matches) {
      const size = 3,
        pages = Math.ceil(library.length / size);
      library.forEach((card, i) => (card.hidden = Math.floor(i / size) !== page));
      button(actions, "◀", "上一组机台", () => {
        page--;
        scenes();
      }).disabled = page === 0;
      actions.append(page + 1 + " / " + pages);
      button(actions, "▶", "下一组机台", () => {
        page++;
        scenes();
      }).disabled = page === pages - 1;
    } else if (main.classList.contains("game-shell") && small.matches) {
      main.dataset.pane = pane;
      for (const [key, label] of [
        ["stage", "模型画面"],
        ["controls", "训练操作"],
      ]) {
        const b = button(actions, label, label, () => {
          pane = key;
          scenes();
        });
        b.setAttribute("aria-pressed", String(pane === key));
      }
    } else {
      delete main.dataset.pane;
      library.forEach((card) => (card.hidden = false));
    }
    reset();
  }
  // On the two editable plots a separate pan mode keeps dragging centroids
  // and placing cuts independent from moving the camera.
  let movePlot = false;
  if (["kmeans", "tree"].includes(body.dataset.lab)) {
    const hand = button(tools, "平移", "平移画布", () => {
      movePlot = !movePlot;
      body.classList.toggle("move-plot", movePlot);
      hand.setAttribute("aria-pressed", String(movePlot));
    });
    hand.setAttribute("aria-pressed", "false");
  }
  // Open the training log as its own camera scene, including long class runs.
  const log = doc.querySelector("#logOverlay");
  if (log)
    new MutationObserver(() => {
      if (!log.hidden) {
        world.append(log);
        main.hidden = true;
        if (back) back.hidden = true;
        log.querySelector("#closeLogBtn")?.focus({ preventScroll: true });
      } else {
        body.append(log);
        main.hidden = false;
        if (back) back.hidden = false;
        main.querySelector("#expandLogBtn")?.focus({ preventScroll: true });
      }
      reset();
    }).observe(log, { attributes: true, attributeFilter: ["hidden"] });
  const pointers = new Map();
  let gesture = null,
    start = null,
    dragged = false;
  function metrics() {
    const [a, b] = [...pointers.values()];
    return b
      ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) }
      : { ...a, d: 0 };
  }
  function point(e) {
    const r = frame.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  frame.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      zoom(scale * Math.exp(-clamp(e.deltaY * (e.deltaMode === 1 ? 16 : 1), -240, 240) * 0.002), point(e));
    },
    { passive: false },
  );
  frame.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || e.target.closest("input,select,textarea")) return;
    // The two classic picking canvases own their single-pointer input.
    if (e.target.closest("canvas") && ["kmeans", "tree"].includes(body.dataset.lab)) return;
    if (pointers.size >= 2) return;
    pointers.set(e.pointerId, point(e));
    gesture = metrics();
    start = gesture;
    dragged = pointers.size === 2;
    if (dragged) for (const id of pointers.keys()) frame.setPointerCapture(id);
  });
  frame.addEventListener("pointermove", (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, point(e));
    const m = metrics();
    if (!dragged && Math.hypot(m.x - start.x, m.y - start.y) < 5) return;
    if (!dragged) frame.setPointerCapture(e.pointerId);
    dragged = true;
    if (m.d && gesture.d) zoom((scale * m.d) / gesture.d, gesture);
    x += m.x - gesture.x;
    y += m.y - gesture.y;
    paint();
    gesture = m;
  });
  function finish(e) {
    pointers.delete(e.pointerId);
    if (pointers.size) {
      gesture = metrics();
      start = gesture;
    } else gesture = null;
  }
  global.addEventListener("pointerup", finish);
  global.addEventListener("pointercancel", finish);
  frame.addEventListener(
    "click",
    (e) => {
      if (dragged && e.detail) {
        e.preventDefault();
        e.stopImmediatePropagation();
        dragged = false;
      }
    },
    true,
  );
  frame.addEventListener("keydown", (e) => {
    if (e.target !== frame) return;
    const delta = { ArrowLeft: [70, 0], ArrowRight: [-70, 0], ArrowUp: [0, 70], ArrowDown: [0, -70] }[e.key];
    if (delta) {
      e.preventDefault();
      x += delta[0];
      y += delta[1];
      paint();
    } else if (e.key === "+" || e.key === "=") zoom(scale * 1.25);
    else if (e.key === "-") zoom(scale / 1.25);
    else if (e.key === "0") reset();
  });
  world.addEventListener("focusin", (e) => reveal(e.target));
  global.ArcadeCamera = { reveal };
  global.addEventListener("hashchange", scenes);
  small.addEventListener("change", scenes);
  new ResizeObserver(measure).observe(world);
  new ResizeObserver(measure).observe(frame);
  scenes();
})(window);
