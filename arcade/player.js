(function playCartridge(global) {
  "use strict";
  const root = document.getElementById("cartridgeGame");
  const id = document.body.dataset.lab;
  const game = global.ArcadeMissions[id];
  const choose = (zh, en) => (global.LabI18n.getLanguage() === "en" ? en : zh);
  const tr = (pair) => choose(...pair);
  const pct = (x) => (x * 100).toFixed(1) + "%";
  const num = (x) => (Number.isInteger(x) ? String(x) : x.toFixed(2));
  const letter = (i) => "ABC"[i];
  const storageKey = "arcade-clears-v1-" + id;
  let best = {};
  try {
    const saved = JSON.parse(global.localStorage.getItem(storageKey));
    if (saved && typeof saved === "object" && !Array.isArray(saved)) best = saved;
  } catch {
    /* Optional on classroom devices. */
  }
  let index = 0,
    state,
    level,
    turns,
    history,
    result,
    status;
  const number = (n) => String(n).padStart(2, "0");
  const issue = { cnn: "01", rnn: "02", lstm: "03", attention: "04", transformer: "05" }[id];
  const modelStrip = {
    cnn: "3 × 3 / ReLU",
    rnn: "hₜ = tanh(g·hₜ₋₁ + xₜ)",
    lstm: "cₜ = f·cₜ₋₁ + i·gₜ",
    attention: "softmax(QKᵀ / (√d · T)) V",
    transformer: "CONTEXT → 2 HEADS → FFN → TOKEN",
  }[id];
  function reset(next = index) {
    index = next;
    level = game.levels[index];
    state = game.initial(level);
    turns = 0;
    history = [];
    result = null;
    status = "live";
  }
  function group(label, buttons) {
    return '<fieldset class="dial"><legend>' + label + "</legend><div>" + buttons + "</div></fieldset>";
  }
  function btn(key, value, label, active, extra = "") {
    return `<button type="button" data-input="${key}" data-value="${value}" aria-pressed="${active}" ${extra}>${label}</button>`;
  }
  function meter(label, value, highlight = false) {
    return `<div class="meter-channel ${highlight ? "target-channel" : ""}"><strong>${pct(value)}</strong><div class="meter-well"><i style="height:${value * 100}%"></i></div><span>${label}</span></div>`;
  }
  function bar(label, value) {
    return `<div class="prob-row"><b>${label}</b><span><i style="width:${100 * value}%"></i></span><em>${pct(value)}</em></div>`;
  }
  function tokenDeck(tokens) {
    return (
      '<div class="token-deck">' +
      tokens
        .map(
          (t) =>
            `<span class="${t.value === null ? "q-token" : ""}">${t.value === null ? "?" + letter(t.key) : letter(t.key) + "=" + t.value}</span>`,
        )
        .join("") +
      "</div>"
    );
  }
  function cnn() {
    const { pixels, weights, score } = game.inspect(level, state);
    const x = state.aim % 8,
      y = Math.floor(state.aim / 8);
    const board = Array.from(pixels, (v, k) => {
      const col = k % 8,
        row = Math.floor(k / 8);
      const inside = Math.abs(x - col) <= 1 && Math.abs(y - row) <= 1;
      const klass = [
        v ? "lit" : "",
        inside ? "scope" : "",
        k === state.aim ? "aim" : "",
        state.caught.includes(k) ? "caught" : "",
      ].join(" ");
      if (col === 0 || row === 0 || col === 7 || row === 7) return `<span class="${klass}"></span>`;
      const label = choose("取景中心", "Aim at") + " " + (col + 1) + ", " + (row + 1) + (v ? " ●" : " ○");
      return btn(
        "aim",
        k,
        v ? "▪" : "·",
        k === state.aim,
        `class="${klass}" tabindex="${k === state.aim ? 0 : -1}" aria-label="${label}"`,
      );
    }).join("");
    return {
      board: `<div class="scope-layout"><div class="pixel-board" role="group" aria-label="${choose("像素取景框，方向键移动", "Pixel scope, move with arrow keys")}">${board}</div><div class="scope-data"><small>KERNEL</small><div class="kernel">${weights.map((w) => `<i class="${w > 0 ? "plus" : ""}">${w > 0 ? "+1" : "−1"}</i>`).join("")}</div><small>ReLU</small><strong>${score}<em>/3</em></strong></div></div>`,
      controls: group(
        choose("卷积核方向", "Kernel direction"),
        ["│", "─", "╲"]
          .map((g, i) =>
            btn(
              "filter",
              i,
              g + " " + [choose("竖", "Vertical"), choose("横", "Horizontal"), choose("斜", "Diagonal")][i],
              state.filter === i,
            ),
          )
          .join(""),
      ),
      action: choose("扫描此处", "Scan this patch"),
    };
  }
  function rnn() {
    const trace = game.inspect(level, state);
    const groupBars = trace
      .map(
        (h, i) =>
          `<div class="echo-beat"><b>${num(h)}</b><div class="signed-meter"><i style="${h >= 0 ? "bottom" : "top"}:50%;height:${Math.abs(h) * 50}%"></i></div><span>x = ${num(level.seq[i])}</span></div>`,
      )
      .join("");
    return {
      board: `<div class="instrument-label">${choose("各拍隐藏状态", "Hidden state per beat")} <span>hₜ</span></div><div class="echo-bank">${groupBars}</div><div class="screen-foot">h₀ = 0 <b>g = ${state.gain.toFixed(1)}</b></div>`,
      controls: group(
        choose("反馈系数 g", "Feedback gain g"),
        [0.2, 0.8, 1.4].map((k) => btn("gain", k, k.toFixed(1), state.gain === k)).join(""),
      ),
      action: choose("发送序列", "Send sequence"),
    };
  }
  function lstm() {
    const tape = level.seq
      .map(
        (x, i) =>
          `<div class="beat ${i === state.time ? "now" : i < state.time ? "past" : ""}"><small>${number(i + 1)}</small><b>${x > 0 ? "+" : ""}${x}</b><span>${level.reads[i] ? "OUT" : "·"}</span></div>`,
      )
      .join("");
    const presets = { write: [0, 1, 0], hold: [1, 0, 0], read: [1, 0, 1] };
    const gateLabels = {
      write: choose("写入", "Write"),
      hold: choose("保持", "Hold"),
      read: choose("读出", "Read"),
    };
    return {
      board: `<div class="instrument-label">${choose("输入带", "Input tape")} <span>xₜ</span></div><div class="beat-tape">${tape}</div><div class="cell-pair"><div><small>${choose("记忆槽", "Memory cell")} · c</small><b>${num(state.cell)}</b></div><div><small>${choose("输出", "Output")} · h</small><b>${state.out.toFixed(2)}</b></div></div><div class="screen-foot">f · i · o <b>${presets[state.gate].join(" / ")}</b></div>`,
      controls: group(
        choose("门控操作", "Gate operation"),
        Object.keys(presets)
          .map((k) => btn("gate", k, gateLabels[k], state.gate === k))
          .join(""),
      ),
      action: choose("推进一拍", "Advance one beat"),
    };
  }
  function attention() {
    const { tokens, weights, mixed } = game.inspect(level, state);
    const channels = tokens
      .map((t, i) =>
        meter(
          t.value === null ? "?" + letter(t.key) : letter(t.key) + "=" + t.value,
          weights[i],
          level.targets.includes(i),
        ),
      )
      .join("");
    return {
      board: `<div class="instrument-label">${choose("注意力分配", "Attention mix")} <span>Q = ${letter(state.query)}</span></div><div class="meter-bank">${channels}</div><div class="mix-row"><small>${choose("混合输出", "Value mix")} · Σ αV</small><span>${global.AttentionModel.values.map((v, i) => v + " · " + pct(mixed[i])).join("　")}</span></div>`,
      controls:
        group(
          choose("查询 Q", "Query Q"),
          [0, 1, 2].map((k) => btn("query", k, letter(k), state.query === k)).join(""),
        ) +
        group(
          choose("温度 T", "Temperature T"),
          [0.5, 1, 2].map((k) => btn("temp", k, k.toFixed(1), state.temp === k)).join(""),
        ) +
        group(
          choose("因果遮罩", "Causal mask"),
          [false, true]
            .map((v) => btn("mask", v, v ? choose("开启", "On") : choose("关闭", "Off"), state.mask === v))
            .join(""),
        ),
      action: choose("提交路由", "Commit route"),
    };
  }
  function transformer() {
    const { tokens, heads, probabilities } = game.inspect(level, state);
    const charts = heads
      .map(
        (weights, h) =>
          `<div class="head-line"><small>H${h + 1}</small>${Array.from(weights, (w, k) => `<span title="${pct(w)}" style="--heat:${Math.round(14 + w * 86)}%">${k === 3 ? "?" : letter(k)} <b>${Math.round(w * 100)}%</b></span>`).join("")}</div>`,
      )
      .join("");
    const forecast = global.TransformerModel.values.map((v, i) => bar(v, probabilities[i])).join("");
    return {
      board: `<div class="instrument-label">${choose("当前上下文", "Current context")} <span>DECODER / 2H</span></div>${tokenDeck(tokens)}<div class="head-map">${charts}</div><div class="instrument-label">${choose("下一项概率", "Next-token probabilities")} <span>P(token)</span></div><div class="prob-bank">${forecast}</div>`,
      controls:
        group(
          choose("观察查询", "Inspect query"),
          [0, 1, 2].map((k) => btn("query", k, "?" + letter(k), k === state.query)).join(""),
        ) +
        group(
          choose("交换记录的值", "Swap record values"),
          ["01", "02", "12"]
            .map((v) => btn("swap", v, letter(v[0]) + "↔" + letter(v[1]), v === state.swap))
            .join(""),
        ),
      action: choose("交换并解码", "Swap & decode"),
    };
  }
  const renderGame = { cnn, rnn, lstm, attention, transformer }[id];
  function render(focus) {
    const view = renderGame(),
      done = status !== "live";
    const note = result
      ? tr(result)
      : choose("调好控制台后，提交你的第一步。", "Set the controls and commit your first move.");
    const label =
      status === "won"
        ? choose("通关", "Cleared")
        : status === "lost"
          ? choose("本局结束", "Round over")
          : choose("回合反馈", "Turn feedback");
    root.innerHTML = `<div class="game-heading"><div><small>DL·${issue} &nbsp;/&nbsp; ${game.model}</small><h1>${tr(game.title)}</h1></div><a class="mode-link" href="./${id}.html?mode=lab">${choose("打开实验台", "Open workbench")} ↗</a></div>
      <div class="mission-grid"><section class="instrument"><header class="monitor-head"><span>● &nbsp;${game.name.toUpperCase()}</span><span>${number(index + 1)} / ${number(game.levels.length)}</span></header>
      <div class="monitor-body">${view.board}</div><footer class="deck-caption"><span>${modelStrip}</span><i aria-hidden="true"></i></footer></section>
      <section class="command"><div class="round-strip"><small>${choose("选择关卡", "Select round")}</small><div>${game.levels.map((_, i) => `<button data-level="${i}" aria-pressed="${index === i}">${number(i + 1)}${best[i] ? " ✓" : ""}</button>`).join("")}</div></div>
      <h2>${tr(level.name)}</h2><p class="objective">${tr(level.goal)}</p>
      <div class="controls-bank" ${done ? "inert" : ""}>${view.controls}</div>
      <div class="turn-count"><span>${choose("剩余回合", "Turns left")}</span><b>${level.budget - turns} / ${level.budget}</b></div>
      <button class="mission-primary" id="commitTurn" ${done ? "disabled" : ""}>▶ &nbsp;${view.action}</button>
      <div class="minor-controls"><button id="rewindTurn" ${!history.length ? "disabled" : ""}>↶ ${choose("撤回一步", "Undo turn")}</button><button id="retryRound">↺ ${choose("重试", "Retry")}</button></div></section></div>
      <section class="turn-result ${status}" ${!result ? "hidden" : ""}><span class="result-mark" aria-hidden="true">${status === "won" ? "★" : status === "lost" ? "×" : "▸"}</span><div><h2>${label}</h2><p>${note}</p>${status === "won" ? "<p>" + tr(game.lesson) + "</p>" : ""}</div>
      ${status === "won" ? (index < game.levels.length - 1 ? `<button id="advanceRound">${choose("下一关", "Next round")} →</button>` : `<a class="mode-link" href="./deep-learning.html">${choose("换一台机", "Pick a cabinet")} →</a>`) : ""}</section>`;
    if (focus) root.querySelector(focus)?.focus({ preventScroll: true });
  }
  const announcement = document.createElement("p");
  announcement.className = "sr-feedback";
  announcement.setAttribute("role", "status");
  root.after(announcement);
  function commit() {
    if (status !== "live") return;
    history.push({ state: structuredClone(state), result });
    const outcome = game.step(level, state);
    turns++;
    status = outcome.won ? "won" : outcome.lost || turns >= level.budget ? "lost" : "live";
    result = outcome.note;
    if (status === "won") {
      best[index] = Math.min(Number(best[index]) || Infinity, turns);
      try {
        global.localStorage.setItem(storageKey, JSON.stringify(best));
      } catch {
        /* Play still works without storage. */
      }
    }
    announcement.textContent =
      (status === "won"
        ? choose("通关。", "Cleared. ")
        : status === "lost"
          ? choose("本局结束。", "Round over. ")
          : "") + tr(result);
    render(
      status === "live" ? "#commitTurn" : status === "lost" ? "#rewindTurn" : "#advanceRound, .turn-result a",
    );
    if (status !== "live") global.ArcadeCamera?.reveal(root.querySelector(".turn-result"));
  }
  root.addEventListener("click", (event) => {
    const b = event.target.closest("button");
    if (!b || b.disabled) return;
    if (b.dataset.level !== undefined) {
      reset(Number(b.dataset.level));
      render('[data-level="' + index + '"]');
      return;
    }
    const key = b.dataset.input;
    if (key && status === "live") {
      const raw = b.dataset.value;
      state[key] = key === "mask" ? raw === "true" : key === "gate" || key === "swap" ? raw : Number(raw);
      render('[data-input="' + key + '"][data-value="' + raw + '"]');
      return;
    }
    if (b.id === "commitTurn") commit();
    else if (b.id === "rewindTurn" && history.length) {
      const old = history.pop();
      state = old.state;
      result = old.result;
      turns--;
      status = "live";
      render("#commitTurn");
    } else if (b.id === "retryRound") {
      reset();
      render("#commitTurn");
    } else if (b.id === "advanceRound" && status === "won" && index + 1 < game.levels.length) {
      reset(index + 1);
      render('[data-level="' + index + '"]');
      global.ArcadeCamera?.reveal(root.querySelector(".game-heading"));
    }
  });
  root.addEventListener("keydown", (event) => {
    if (status !== "live" || event.target.dataset.input !== "aim") return;
    const offset = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!offset) return;
    event.preventDefault();
    const inside = (n) => Math.max(1, Math.min(6, n));
    state.aim = inside(Math.floor(state.aim / 8) + offset[1]) * 8 + inside((state.aim % 8) + offset[0]);
    render('[data-input="aim"][data-value="' + state.aim + '"]');
  });
  global.addEventListener("languagechange", () => render());
  root.className = "mission-shell";
  root.hidden = false;
  reset();
  render();
})(window);
