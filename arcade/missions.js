/* Each turn resolves from the same numbers shown on the playfield. */
(function registerMissions(global) {
  "use strict";
  const pair = (zh, en) => [zh, en];
  const pct = (n) => (n * 100).toFixed(1) + "%";
  const letter = (key) => "ABC"[key];
  const kernels = [
    [1, 4, 7],
    [3, 4, 5],
    [0, 4, 8],
  ];
  const specs = {
    cnn: {
      name: "Pixel Scope",
      model: "CNN",
      title: pair("像素取景器", "Pixel scope"),
      lesson: pair(
        "同一组核权重可以在图像的每个位置检测笔画。",
        "The same kernel weights detect a stroke anywhere in the image.",
      ),
      levels: [
        {
          name: pair("锁定竖线", "Lock the vertical"),
          goal: pair(
            "锁定完整的三像素竖线。选方向，再点图中笔画的中心，使响应达到 3。",
            "Lock the full three-pixel vertical. Pick a kernel and aim at the stroke’s center for a response of 3.",
          ),
          strokes: [
            [4, 2],
            [4, 3],
            [4, 4],
            [1, 6],
            [2, 6],
            [6, 1],
          ],
          filter: 0,
          budget: 3,
        },
        {
          name: pair("平移捕获", "Shift capture"),
          goal: pair(
            "斜线换了位置。在两处不同的斜线中心各命中一次，两次使用同一个斜向核。",
            "Capture both diagonal centers in different locations using the same diagonal kernel.",
          ),
          strokes: [
            [1, 1],
            [2, 2],
            [3, 3],
            [4, 3],
            [5, 4],
            [6, 5],
            [1, 5],
            [2, 5],
          ],
          centers: [18, 37],
          filter: 2,
          budget: 3,
        },
      ],
      initial: () => ({ aim: 9, filter: 1, caught: [] }),
      inspect(level, s) {
        const pixels = new Uint8Array(64);
        level.strokes.forEach(([x, y]) => {
          pixels[y * 8 + x] = 1;
        });
        const weights = Array.from({ length: 9 }, (_, i) => (kernels[s.filter].includes(i) ? 1 : -1));
        const { map } = global.CnnModel.convolve(pixels, { weights, bias: 0 }, true);
        const x = s.aim % 8,
          y = Math.floor(s.aim / 8);
        return { pixels, map, score: map[(y - 1) * 6 + x - 1], weights };
      },
      step(level, s) {
        const { score } = this.inspect(level, s);
        const valid =
          score === 3 && s.filter === level.filter && (!level.centers || level.centers.includes(s.aim));
        if (valid && !s.caught.includes(s.aim)) s.caught.push(s.aim);
        const won = s.caught.length === (level.centers ? 2 : 1);
        const note = valid
          ? pair(
              "已捕获。卷积核在这里与笔画完全对齐。",
              "Captured. The kernel lines up with the stroke here.",
            )
          : pair(
              `响应 ${score}/3。亮点落在负权重格上会抵消得分，检查方向和中心。`,
              `Response ${score}/3. Lit pixels under negative weights cancel matches. Check orientation and center.`,
            );
        if (valid && !won)
          return {
            note: pair(
              "第一处已捕获。把同一个核移到另一处斜线的中心。",
              "First capture. Move the same kernel to the center of the other diagonal.",
            ),
          };
        return { won, note };
      },
    },
    rnn: {
      name: "Echo Run",
      model: "RNN",
      title: pair("回声接力", "Echo relay"),
      lesson: pair(
        "同一个循环权重既决定旧信号能传多远，也决定新输入有多难覆盖它。",
        "One recurrent weight controls both how far a signal travels and how hard it is to overwrite.",
      ),
      levels: [
        {
          name: pair("穿过空拍", "Cross the silence"),
          goal: pair(
            "第一个输入是 +1。调反馈系数，让末拍隐藏状态仍高于 +0.50。",
            "The first input is +1. Set feedback so the final hidden state stays above +0.50.",
          ),
          seq: [1, 0, 0, 0, 0],
          target: 0.5,
          budget: 3,
        },
        {
          name: pair("让新信号接管", "Let the new signal win"),
          goal: pair(
            "末拍来了 −0.6。让末态低于 −0.40，避免开头的正信号压住新输入。",
            "A −0.6 arrives on the last beat. Get below −0.40 so the old positive signal does not drown it out.",
          ),
          seq: [1, 0, 0, -0.6],
          target: -0.4,
          budget: 3,
        },
      ],
      initial: () => ({ gain: 0.8 }),
      inspect(level, s) {
        let h = 0;
        return level.seq.map((x) => (h = Math.tanh(s.gain * h + x)));
      },
      step(level, s) {
        const end = this.inspect(level, s).at(-1);
        const won = level.target > 0 ? end > level.target : end < level.target;
        return {
          won,
          note: pair(
            `末态 ${end.toFixed(2)}。${level.target > 0 ? "反馈较弱时，旧信号逐拍衰减。" : "反馈较强时，旧信号会抵消负输入。"}`,
            `Final state ${end.toFixed(2)}. ${level.target > 0 ? "Weak feedback lets the old signal decay each beat." : "Strong feedback lets the old signal cancel the negative input."}`,
          ),
        };
      },
    },
    lstm: {
      name: "Gate Keeper",
      model: "LSTM",
      title: pair("记忆守门员", "Memory keeper"),
      lesson: pair(
        "遗忘门控制旧记忆，输入门控制写入，输出门决定哪一拍能读出。这里手动把门开到 1 或关到 0。",
        "The forget gate retains memory, the input gate writes it, and the output gate exposes it. Here the gates are manually set to 0 or 1.",
      ),
      levels: [
        {
          name: pair("守住首拍", "Hold the first beat"),
          goal: pair(
            "记住首拍 +1，跳过干扰，在标有 OUT 的最后一拍读出正信号。其余拍保持静默。",
            "Keep the opening +1 through noise. Emit a positive signal only on the final OUT beat.",
          ),
          seq: [1, -1, 0, 0],
          reads: { 3: 1 },
          budget: 4,
        },
        {
          name: pair("中途改写", "Rewrite midstream"),
          goal: pair(
            "先存 +1，并在第一个 OUT 读出。再用 −1 改写，在第二个 OUT 读出负信号。",
            "Store +1 for the first OUT. Then overwrite it with −1 and emit the negative signal on the next OUT.",
          ),
          seq: [1, 0, -1, 1, 0],
          reads: { 1: 1, 4: -1 },
          budget: 5,
        },
      ],
      initial: () => ({ time: 0, cell: 0, out: 0, gate: "hold", trace: [] }),
      step(level, s) {
        const i = Number(s.gate === "write"),
          f = 1 - i,
          o = Number(s.gate === "read");
        s.cell = f * s.cell + i * level.seq[s.time];
        s.out = o * Math.tanh(s.cell);
        const expected = level.reads[s.time] || 0;
        s.trace.push({ cell: s.cell, out: s.out, gate: s.gate });
        s.time += 1;
        if (expected !== Math.sign(s.out) || !!o !== !!expected)
          return {
            lost: true,
            note: expected
              ? pair(
                  "OUT 没读到目标信号。回看记忆槽，确认写入后一直保留，到 OUT 再读出。",
                  "OUT missed its target. Check the cell, hold the written value, and read on OUT.",
                )
              : pair(
                  "提前开启了输出门。这一拍要把信息留在记忆槽里。",
                  "The output gate opened early. Keep the signal inside the cell on this beat.",
                ),
          };
        return {
          won: s.time === level.seq.length,
          note: pair(
            `第 ${s.time} 拍完成。记忆 c = ${s.cell}，输出 h = ${s.out.toFixed(2)}。`,
            `Beat ${s.time} complete. Cell c = ${s.cell}, output h = ${s.out.toFixed(2)}.`,
          ),
        };
      },
    },
    attention: {
      name: "Signal Mixer",
      model: "SELF-ATTENTION",
      title: pair("注意力混音台", "Attention mixer"),
      lesson: pair(
        "Q 与 K 的匹配决定权重，温度改变权重的集中程度，遮罩决定可见范围。输出是这些权重对 V 的加权和。",
        "Q–K matches set the weights, temperature controls their spread, and the mask limits visibility. The output is the weighted sum of V.",
      ),
      levels: [
        {
          name: pair("单路聚焦", "Single-channel lock"),
          goal: pair(
            "B=7 表示键 B 携带值 7。改变查询字母和温度，让这条记录收到至少 90% 的权重。",
            "B=7 means key B carries value 7. Tune the query letter and temperature to give this record at least 90% of the weight.",
          ),
          records: [
            [0, 2],
            [1, 7],
            [2, 4],
            [-1, null],
          ],
          row: 3,
          targets: [1],
          min: 0.9,
          budget: 3,
        },
        {
          name: pair("一查双收", "Split the signal"),
          goal: pair(
            "让两条 A 记录各收到至少 40%。同一个查询可以混合多个位置的值。",
            "Give both A records at least 40% each. A single query can mix values from several positions.",
          ),
          records: [
            [0, 2],
            [2, 1],
            [0, 4],
            [1, 7],
            [-1, null],
          ],
          row: 4,
          targets: [0, 2],
          min: 0.4,
          budget: 3,
        },
        {
          name: pair("封住未来", "Block the future"),
          goal: pair(
            "查询移到中间。让过去的 C=4 拿到至少 90%，并让未来的 C=7 权重严格为零。",
            "The query is now in the middle. Send at least 90% to past C=4 and exactly zero to future C=7.",
          ),
          records: [
            [2, 4],
            [0, 2],
            [-1, null],
            [2, 7],
          ],
          row: 2,
          targets: [0],
          min: 0.9,
          budget: 3,
        },
      ],
      initial: () => ({ query: 0, temp: 1, mask: false }),
      inspect(level, s) {
        const tokens = level.records.map(([key, value]) => ({ key: key === -1 ? s.query : key, value }));
        const result = global.AttentionModel.inspect(tokens, s.mask, s.temp);
        return { tokens, weights: result.weights[level.row], mixed: result.output[level.row] };
      },
      step(level, s) {
        const { weights } = this.inspect(level, s);
        const future = weights.slice(level.row + 1).reduce((a, b) => a + b, 0);
        const won = level.targets.every((i) => weights[i] >= level.min) && future === 0;
        const reached = level.targets.map((i) => pct(weights[i])).join(" / ");
        const note =
          future > 0
            ? pair(
                `未来仍收到 ${pct(future)}；打开因果遮罩，再观察右侧记录。`,
                `Future positions still get ${pct(future)}. Enable the causal mask and check the records on the right.`,
              )
            : pair(
                `目标权重 ${reached}。同名键匹配 Q；降低温度会放大高分键的优势。`,
                `Target weights: ${reached}. Same-letter keys match Q. Lower temperature makes high scores stand out.`,
              );
        return { won, note };
      },
    },
    transformer: {
      name: "Token Relay",
      model: "TRANSFORMER",
      title: pair("词元接线台", "Token switchboard"),
      lesson: pair(
        "模型权重始终固定。两个头从上下文混合不同的信息，残差与前馈层继续加工，最后一行的读出层给出下一项概率。",
        "The model weights stay fixed. Two heads mix information from the context, the residual and feed-forward layers process it, and the final row produces next-token probabilities.",
      ),
      levels: [
        {
          name: pair("改写下一项", "Change the next token"),
          goal: pair(
            "让查询 ?A 的下一项从 2 变成 7。选两条记录交换它们的值，再运行解码器。",
            "Make query ?A predict 7 instead of 2. Select a pair of records to swap their values, then run the decoder.",
          ),
          values: [2, 4, 7],
          targets: [[0, 7]],
          budget: 2,
        },
        {
          name: pair("双路接线", "Two-query relay"),
          goal: pair(
            "用两次交换同时修好两路：?A 要预测 7，?B 要预测 2。切换查询能检查同一上下文的两组输出。",
            "In two swaps, make ?A predict 7 and ?B predict 2. Switch query to inspect the two outputs of the same context.",
          ),
          values: [2, 4, 7],
          targets: [
            [0, 7],
            [1, 2],
          ],
          budget: 2,
        },
        {
          name: pair("修复一次误判", "Repair a misread"),
          goal: pair(
            "B 已经存着 2，模型却预测 7。只交换旁边两条记录，保持 B=2，让 ?B 恢复预测 2。",
            "B already holds 2, yet the model predicts 7. Swap its two neighbors, keep B=2, and get ?B to predict 2.",
          ),
          values: [4, 2, 7],
          targets: [[1, 2]],
          fixedKey: 1,
          budget: 1,
        },
      ],
      initial: (level) => ({ values: level.values.slice(), query: level.targets[0][0], swap: "01" }),
      inspect(level, s, query = s.query) {
        const tokens = s.values.map((value, key) => ({ key, value })).concat({ key: query, value: null });
        const { probabilities, heads } = global.TransformerModel.inspect(
          { tokens },
          global.ArcadeDecoderWeights,
        );
        const next = global.TransformerModel.values[probabilities.indexOf(Math.max(...probabilities))];
        return { tokens, probabilities, next, heads: heads.map((head) => head.weights.at(-1)) };
      },
      step(level, s) {
        const [a, b] = s.swap.split("").map(Number);
        [s.values[a], s.values[b]] = [s.values[b], s.values[a]];
        const outputs = level.targets.map(([q]) => this.inspect(level, s, q).next);
        const held =
          level.fixedKey === undefined || s.values[level.fixedKey] === level.values[level.fixedKey];
        const won = held && level.targets.every(([, goal], i) => goal === outputs[i]);
        const run = level.targets.map(([q], i) => "?" + letter(q) + " → " + outputs[i]).join(" / ");
        if (level.fixedKey !== undefined)
          return {
            won,
            note: won
              ? pair(
                  "B 的值仍是 2。仅仅交换 A 和 C，两个头混入的信息就变了，错误的预测也随之翻转。",
                  "B still holds 2. Swapping only A and C changed what the two heads mixed and reversed the misprediction.",
                )
              : pair(
                  "检查 B=2 是否仍在原处。要验证上下文的影响，这一轮只能交换 A 和 C。",
                  "Check whether B still holds 2. To isolate the context effect, swap only A and C.",
                ),
          };
        return {
          won,
          note: pair(
            `本轮预测 ${run}。交换只改了上下文，各头的权重和输出概率已重新计算。`,
            `Predictions: ${run}. Swapping changed only the context. Attention and output probabilities were recomputed.`,
          ),
        };
      },
    },
  };
  global.ArcadeMissions = specs;
})(window);
