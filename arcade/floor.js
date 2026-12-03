/* Cabinet labels follow the physical order of the two banks. */
(function () {
  const cabinets = [
    ["linear", "LINE FIT", "线性回归", "调整步幅，让直线穿过点云中心。", "machine-learning"],
    ["logistic", "SIGMOID GATE", "逻辑回归", "移动概率边界，分开两类样本。", "machine-learning"],
    ["kmeans", "CLUSTER SHIFT", "K-Means 聚类", "移动质心，让样本找到自己的组。", "machine-learning"],
    ["tree", "SPLIT DECISION", "决策树", "选轴、下刀，让每块区域里的样本更纯。", "machine-learning"],
    ["svm", "MARGIN RUN", "支持向量机", "在两类样本之间撑开间隔。", "machine-learning"],
    ["forest", "FOREST VOTE", "随机森林", "用多棵树的投票抵抗噪声。", "machine-learning"],
    ["gbm", "RESIDUAL RUSH", "梯度提升", "让下一棵树专门修补上一轮的误差。", "machine-learning"],
    ["nn", "NEURAL CIRCUIT", "神经网络", "训练隐藏层，弯折决策边界。", "machine-learning"],
    ["cnn", "PIXEL SCOPE", "卷积神经网络", "移动取景框，用同一枚卷积核搜寻笔画。", "deep-learning"],
    ["rnn", "ECHO RUN", "循环神经网络", "调节反馈，让讯号穿过一串空拍。", "deep-learning"],
    ["lstm", "GATE KEEPER", "长短期记忆", "逐拍开关记忆门，守住信号，放过干扰。", "deep-learning"],
    ["attention", "SIGNAL MIXER", "Self-Attention", "调谐查询，把注意力权重送到目标键。", "deep-learning"],
    [
      "transformer",
      "TOKEN RELAY",
      "Transformer",
      "交换上下文里的值，改写解码器的下一项预测。",
      "deep-learning",
    ],
  ];
  const room = document.querySelector(".floor-room");
  const bank = document.body.dataset.section;
  const lineup = cabinets.filter((c) => !bank || c[4] === bank);
  const canvas = document.getElementById("hall");
  const ctx = canvas.getContext("2d");
  const next = document.getElementById("nextCabinet");
  const prev = document.getElementById("previousCabinet");
  const start = document.getElementById("startCabinet");
  const motion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  const requested = new URLSearchParams(location.search).get("cabinet") || "attention";
  let position = Math.max(
    0,
    lineup.findIndex((c) => c[0] === requested),
  );
  let destination = position;
  let frame = 0,
    lastDraw = -Infinity,
    hitboxes = [];
  const wrap = (i) => ((i % lineup.length) + lineup.length) % lineup.length;
  const palette = ["#f6bc79", "#93dfd0", "#c9b1f0", "#d2eb85", "#ed98a8"];
  function rect(x, y, w, h, c) {
    ctx.fillStyle = c;
    ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  }
  function polygon(points, c) {
    ctx.fillStyle = c;
    ctx.beginPath();
    points.forEach(([x, y], i) =>
      i ? ctx.lineTo(Math.round(x), Math.round(y)) : ctx.moveTo(Math.round(x), Math.round(y)),
    );
    ctx.closePath();
    ctx.fill();
  }
  function line(x, y, u, v, c, w = 1) {
    const steps = Math.max(Math.abs(u - x), Math.abs(v - y), 1);
    for (let i = 0; i <= steps; i++) rect(x + ((u - x) * i) / steps, y + ((v - y) * i) / steps, w, w, c);
  }
  function type(value, x, y, size, color, align = "left") {
    ctx.font = size + 'px "Arcade Pixel", monospace';
    ctx.textAlign = align;
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  }
  function demo(id, t, phosphor) {
    const dim = "#416661",
      light = "#f8edcc",
      amber = "#ffac76";
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, 122, 64);
    ctx.clip();
    rect(0, 0, 122, 64, "#102624");
    for (let i = 2; i < 122; i += 8) for (let j = 2; j < 64; j += 8) rect(i, j, 1, 1, "#38504b");
    if (id === "attention" || id === "transformer") {
      const sources = id === "attention" ? [32] : [17, 46];
      sources.forEach((sy, j) => {
        for (let i = 0; i < 4; i++) {
          const y = 8 + i * 15,
            hot = i === Math.floor(t / 20 + j) % 4;
          line(21, sy, 96, y, hot ? phosphor : dim, hot ? 2 : 1);
          if (hot) {
            const a = (t % 20) / 20;
            rect(21 + 75 * a, sy + (y - sy) * a, 4, 3, light);
          }
          rect(97, y - 4, 16, 9, hot ? phosphor : dim);
          type("ABCD"[i], 105, y + 3, 8, "#172723", "center");
        }
        rect(5, sy - 5, 17, 12, amber);
        type("Q", 14, sy + 4, 10, "#30252a", "center");
      });
    } else if (["cnn", "nn", "lstm", "rnn"].includes(id)) {
      if (id === "cnn") {
        const x = 14 + (Math.floor(t / 6) % 12) * 4;
        for (let r = 0; r < 7; r++)
          for (let c = 0; c < 12; c++)
            rect(15 + c * 7, 7 + r * 7, 6, 6, c === 4 || (r === 4 && c > 3 && c < 9) ? light : dim);
        for (let i = 0; i < 2; i++) {
          line(x, 13 + i * 21, x + 21, 13 + i * 21, amber, 2);
          line(x + i * 21, 13, x + i * 21, 34, amber, 2);
        }
      } else if (id === "nn") {
        for (let i = 0; i < 3; i++)
          for (let j = 0; j < 4; j++) {
            line(16, i * 19 + 12, 61, j * 14 + 10, dim);
            line(61, j * 14 + 10, 104, i * 19 + 12, dim);
          }
        for (let j = 0; j < 3; j++)
          for (let i = 0; i < (j === 1 ? 4 : 3); i++)
            rect(
              12 + j * 45,
              8 + i * (j === 1 ? 14 : 19),
              8,
              8,
              Math.floor(t / 6 + j + i) % 4 === 0 ? amber : phosphor,
            );
      } else {
        for (let i = 0; i < 5; i++) {
          const x = 5 + i * 23;
          line(x, 33, x + 23, 33, dim, 2);
          rect(x, 25, 15, 16, Math.floor(t / 10) % 5 === i ? amber : phosphor);
          type(id === "rnn" ? "h" : "c", x + 7, 37, 10, "#20312c", "center");
          line(x + 7, 24, x + 7, 10, dim);
          line(x + 7, 10, x + 19, 10, dim);
          line(x + 19, 10, x + 19, 33, dim);
          if (id === "lstm") rect(x + 5, 45, 6, 6, amber);
        }
      }
    } else if (["tree", "forest"].includes(id)) {
      for (let i = 0; i < 4; i++) {
        const x = 14 + i * 31,
          parent = i < 2 ? 31 : 91;
        line(parent, 28, x, 49, dim, 2);
        rect(x - 4, 47, 8, 8, phosphor);
      }
      [31, 91].forEach((x) => {
        line(61, 10, x, 28, phosphor, 2);
        rect(x - 4, 24, 8, 8, amber);
      });
      rect(57, 6, 8, 8, light);
    } else {
      for (let i = 0; i < 22; i++) {
        const x = 7 + ((i * 37) % 107);
        const y = id === "kmeans" ? (i % 3) * 14 + ((i * 7) % 14) + 6 : 52 - x * 0.37 + Math.sin(i * 8) * 9;
        rect(x, y, 3, 3, id === "kmeans" ? [phosphor, amber, light][i % 3] : light);
      }
      if (id === "gbm") {
        for (let i = 0; i < 5; i++) {
          line(6 + i * 22, 51 - i * 9, 27 + i * 22, 51 - i * 9, phosphor, 2);
          if (i < 4) line(27 + i * 22, 51 - i * 9, 27 + i * 22, 42 - i * 9, phosphor, 2);
        }
      } else if (id !== "kmeans") {
        line(6, 51 + Math.sin(t / 12) * 3, 117, 10, phosphor, 2);
        if (id === "svm") line(6, 60, 117, 20, dim);
      }
    }
    ctx.restore();
  }
  function machine(offset, t) {
    const ix = wrap(Math.round(position) + offset);
    const distance = Math.round(position) + offset - position;
    const depth = Math.min(2, Math.abs(distance));
    const size = 1 - depth * 0.13;
    const x = canvas.width / 2 + distance * 155,
      y = 220 - depth * 14;
    const [id, alias] = lineup[ix],
      tint = palette[ix % palette.length];
    ctx.save();
    ctx.translate(Math.round(x), Math.round(y));
    ctx.scale(size, size);
    polygon(
      [
        [-75, 1],
        [64, 1],
        [86, 10],
        [59, 15],
        [-86, 10],
      ],
      "#10131b",
    );
    const silhouette = [
      [-72, -189],
      [-66, -200],
      [61, -200],
      [72, -188],
      [69, -164],
      [60, -159],
      [58, -96],
      [73, -76],
      [72, -61],
      [61, -55],
      [58, 0],
      [-60, 0],
      [-65, -55],
      [-74, -62],
      [-75, -78],
      [-62, -96],
      [-65, -160],
      [-72, -165],
    ];
    polygon(silhouette, "#110f1c");
    polygon(
      [
        [-70, -188],
        [-64, -197],
        [58, -197],
        [68, -187],
        [65, -166],
        [-67, -166],
      ],
      tint,
    );
    rect(-64, -191, 125, 20, "#201c2c");
    type(alias, 0, -177, 12, tint, "center");
    polygon(
      [
        [-62, -164],
        [63, -164],
        [57, -94],
        [-58, -94],
      ],
      "#4a4352",
    );
    rect(-57, -161, 113, 63, "#13121c");
    ctx.save();
    ctx.translate(-51, -158);
    ctx.scale(0.83, 0.86);
    demo(id, t, tint);
    ctx.restore();
    polygon(
      [
        [-58, -94],
        [56, -94],
        [69, -76],
        [-71, -76],
      ],
      "#8c7e82",
    );
    polygon(
      [
        [-70, -76],
        [70, -76],
        [68, -68],
        [-70, -68],
      ],
      tint,
    );
    rect(-51, -85, 18, 4, "#393140");
    rect(-44, -92, 4, 9, "#312c35");
    rect(-48, -99, 11, 8, "#ef917d");
    for (let i = 0; i < 3; i++) {
      rect(18 + 12 * i, -84 - (i % 2) * 3, 8, 4, "#3c2e37");
      rect(18 + 12 * i, -86 - (i % 2) * 3, 8, 3, i === 0 ? amberColor : tint);
    }
    polygon(
      [
        [-60, -66],
        [60, -66],
        [55, -4],
        [-55, -4],
      ],
      "#35303d",
    );
    for (let i = 0; i < 3; i++)
      polygon(
        [
          [-56, -56 + i * 8],
          [-20, -66 + i * 8],
          [-7, -66 + i * 8],
          [-55, -48 + i * 8],
        ],
        i === 1 ? tint : "#776982",
      );
    rect(16, -56, 23, 34, "#191823");
    rect(20, -52, 15, 12, "#756b70");
    rect(25, -49, 4, 7, "#211d2a");
    rect(24, -34, 7, 4, "#e6a76c");
    rect(-51, -11, 102, 4, "#181823");
    if (depth > 0.01) {
      ctx.globalAlpha = Math.min(0.66, depth * 0.4);
      polygon(silhouette, "#101021");
    }
    ctx.restore();
    hitboxes.push({ ix, distance, x, y, w: 145 * size, h: 200 * size });
  }
  const amberColor = "#ffbb77";
  function draw(time) {
    const width = Math.max(252, Math.round((canvas.clientWidth * 240) / (canvas.clientHeight || 240)));
    if (canvas.width !== width || canvas.height !== 240) {
      canvas.width = width;
      canvas.height = 240;
    }
    const w = canvas.width;
    ctx.imageSmoothingEnabled = false;
    rect(0, 0, w, 240, "#171625");
    rect(0, 40, w, 120, "#2e253b");
    rect(0, 74, w, 78, "#372d41");
    for (let x = 0; x < w; x += 32) {
      rect(x, 48, 1, 108, "#272334");
      rect(x, 0, 2, 34, "#393044");
    }
    for (let x = -25; x < w; x += 110) {
      polygon(
        [
          [x, 0],
          [x + 34, 0],
          [x + 51, 10],
          [x + 12, 10],
        ],
        "#39313e",
      );
      rect(x + 10, 9, 39, 2, "#7c646d");
      rect(x + 13, 10, 32, 2, "#f3cfa5");
    }
    rect(0, 107, w, 3, "#b797aa");
    rect(0, 112, w, 1, "#6c5165");
    rect(0, 151, w, 89, "#292431");
    for (let k = -15; k < 16; k++) line(w / 2 + k * 22, 151, w / 2 + k * 72, 240, "#453947");
    [157, 167, 183, 208, 237].forEach((y) => rect(0, y, w, 1, "#534354"));
    hitboxes = [];
    const range = Math.ceil(w / 300) + 1;
    const ordered = Array.from({ length: 2 * range + 1 }, (_, i) => i - range).sort(
      (a, b) => Math.abs(b + Math.round(position) - position) - Math.abs(a + Math.round(position) - position),
    );
    for (const offset of ordered) machine(offset, Math.floor(time / 125));
    const mid = w / 2;
    polygon(
      [
        [mid - 4, 228],
        [mid, 223],
        [mid + 4, 228],
      ],
      "#e1ffc2",
    );
  }
  function tick(now) {
    if (document.hidden || room.hidden) {
      frame = 0;
      return;
    }
    if (now - lastDraw >= (position === destination ? 125 : 40) || lastDraw === -Infinity) {
      position += (destination - position) * 0.35;
      if (Math.abs(destination - position) < 0.015 || motion?.matches) position = destination;
      draw(motion?.matches ? 0 : now);
      lastDraw = now;
    }
    frame = motion?.matches && position === destination ? 0 : requestAnimationFrame(tick);
  }
  function wake() {
    lastDraw = -Infinity;
    if (!frame) frame = requestAnimationFrame(tick);
  }
  function select(value) {
    destination = value;
    const i = wrap(value),
      c = lineup[i];
    document.getElementById("bayNumber").textContent =
      (c[4] === "deep-learning" ? "DL" : "ML") +
      "　" +
      String(i + 1).padStart(2, "0") +
      " / " +
      String(lineup.length).padStart(2, "0");
    document.getElementById("cabinetTitle").textContent = c[2];
    document.getElementById("cabinetGoal").textContent = c[3];
    start.href = "./" + c[0] + ".html";
    wake();
  }
  prev.onclick = () => select(destination - 1);
  next.onclick = () => select(destination + 1);
  canvas.onclick = (e) => {
    const box = canvas.getBoundingClientRect(),
      x = ((e.clientX - box.left) * canvas.width) / box.width,
      y = ((e.clientY - box.top) * 240) / box.height;
    const hit = hitboxes
      .slice()
      .reverse()
      .find((h) => Math.abs(x - h.x) < h.w / 2 && y < h.y && y > h.y - h.h);
    if (!hit) return;
    const value = Math.round(position + hit.distance);
    if (value === destination) start.click();
    else select(value);
  };
  document.addEventListener("keydown", (e) => {
    if (
      room.hidden ||
      e.altKey ||
      e.ctrlKey ||
      e.metaKey ||
      e.target.closest("input,select,textarea") ||
      e.defaultPrevented
    )
      return;
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      select(destination + (e.key === "ArrowRight" ? 1 : -1));
      start.focus({ preventScroll: true });
    }
    if (e.key === "Enter" && !e.repeat && !e.target.closest("a,button,summary")) {
      e.preventDefault();
      start.click();
    }
  });
  document
    .querySelector('.bank-switch a[href="./' + (bank || "index") + '.html"]')
    ?.setAttribute("aria-current", "page");
  new MutationObserver(wake).observe(room, { attributes: true, attributeFilter: ["hidden"] });
  globalThis.addEventListener("resize", wake);
  document.addEventListener("visibilitychange", wake);
  document.fonts?.ready.then(wake);
  motion?.addEventListener("change", wake);
  select(position);
})();
