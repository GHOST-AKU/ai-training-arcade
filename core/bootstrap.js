(function bootstrapLab(global) {
  "use strict";

  const document = global.document;
  const manifest = global.LabManifest;
  const ASSET_VERSION = "20261203-2";
  if (!document || !manifest) throw new Error("bootstrap.js requires lab-manifest.js");

  function versionAsset(source) {
    const separator = source.includes("?") ? "&" : "?";
    return `${source}${separator}v=${ASSET_VERSION}`;
  }

  function loadScripts(sources) {
    return Promise.all(sources.map((source) => new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = versionAsset(source);
      script.async = false;
      script.addEventListener("load", resolve, { once: true });
      script.addEventListener("error", () => reject(new Error(`Unable to load ${source}`)), { once: true });
      document.head.append(script);
    })));
  }

  async function start() {
    const id = document.body?.dataset.lab || "home";
    const definition = manifest.find((lab) => lab.id === id);
    if (!definition) throw new Error(`Unknown lab id: ${id}`);

    await loadScripts(["./core/translations.js", "./core/i18n.js"]);
    const game = document.getElementById("cartridgeGame");
    const workbench = document.querySelector("[data-workbench]");
    const playing = game && new URLSearchParams(global.location.search).get("mode") !== "lab";
    if (playing) workbench.remove();
    else if (game) game.remove();
    if (workbench && !playing) {
      workbench.hidden = false;
      const back = document.createElement("a");
      back.href = definition.href;
      back.className = "mode-back";
      back.textContent = "← 返回街机关卡";
      workbench.before(back);
    }
    const sources = ["./core/lab-runtime.js"];
    if (document.querySelector(".selector-shell")) sources.push("./arcade/floor.js");
    if (definition.model) {
      sources.unshift("./models/model-core.js", definition.model);
      if (playing) {
        if (id === "transformer") sources.push("./arcade/decoder-weights.js");
        sources.push("./arcade/missions.js", "./arcade/player.js");
      } else {
        if (definition.renderer) sources.push(definition.renderer);
        sources.push(definition.lab);
      }
    }
    if (definition.model) sources.push("./arcade/play-keys.js");
    await loadScripts(sources);
    if (global.location.protocol === "file:") {
      const kit = document.querySelector(".pack-link");
      const guide = document.querySelector(".kit-guide");
      if (kit && guide) { kit.hidden = true; guide.hidden = false; }
    }
    const review = document.querySelector("[data-review-view]");
    review?.addEventListener("click", () => {
      const view = document.querySelector(`#viewPicker [data-view="${review.dataset.reviewView}"]`);
      view.click();
      view.focus({ preventScroll: true });
      global.ArcadeCamera?.reveal(view);
    });
    if (global.ResizeObserver && global.matchMedia) await loadScripts(["./arcade/camera.js"]);
    global.LabI18n.start();
  }

  start().catch((error) => {
    console.error(error);
    const status = document.createElement("p");
    status.setAttribute("role", "alert");
    status.textContent = global.LabI18n?.t("训练场加载失败") || "训练场加载失败";
    document.body.prepend(status);
  });
})(window);
