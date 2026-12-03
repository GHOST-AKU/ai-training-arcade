const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const context = vm.createContext({});
context.window = context;
for (const path of [
  "models/model-core.js",
  "models/cnn-model.js",
  "models/attention-model.js",
  "models/transformer-model.js",
  "arcade/decoder-weights.js",
  "arcade/missions.js",
]) {
  vm.runInContext(fs.readFileSync(path, "utf8"), context, { filename: path });
}

const missions = context.ArcadeMissions;
const solutions = {
  cnn: [[{ aim: 28, filter: 0 }], [{ aim: 18, filter: 2 }, { aim: 37 }]],
  rnn: [[{ gain: 1.4 }], [{ gain: 0.2 }]],
  lstm: [
    [{ gate: "write" }, { gate: "hold" }, { gate: "hold" }, { gate: "read" }],
    [{ gate: "write" }, { gate: "read" }, { gate: "write" }, { gate: "hold" }, { gate: "read" }],
  ],
  attention: [[{ query: 1, temp: 0.5 }], [{ query: 0, temp: 0.5 }], [{ query: 2, temp: 0.5, mask: true }]],
  transformer: [[{ swap: "02" }], [{ swap: "02" }, { swap: "12" }], [{ swap: "02" }]],
};

let rounds = 0;
for (const [id, game] of Object.entries(missions)) {
  assert.equal(game.levels.length, solutions[id].length);
  for (const [index, level] of game.levels.entries()) {
    const initial = game.initial(level);
    const actions = solutions[id][index];
    assert(actions.length <= level.budget);
    let state = structuredClone(initial);
    for (const [i, action] of actions.entries()) {
      Object.assign(state, action);
      const result = game.step(level, state);
      assert(!result.lost, id + " solution lost early");
      assert.equal(!!result.won, i === actions.length - 1, id + " clear condition");
      assert(result.note.every((text) => typeof text === "string" && text.length));
    }
    assert.deepEqual(game.initial(level), initial, id + " retry restores starting state");
    rounds++;
  }
}
const attention = missions.attention,
  final = attention.levels[2];
const open = { query: 2, temp: 0.5, mask: false };
assert(attention.inspect(final, open).weights.at(-1) > 0.4);
assert(!attention.step(final, open).won);
assert.equal(attention.inspect(final, { ...open, mask: true }).weights.at(-1), 0);

const cnn = missions.cnn;
const second = cnn.levels[1],
  repeat = cnn.initial(second);
Object.assign(repeat, { aim: 18, filter: 2 });
assert(!cnn.step(second, repeat).won);
assert(!cnn.step(second, repeat).won, "scanning one position twice cannot win");
const gate = missions.lstm;
assert(gate.step(gate.levels[0], { ...gate.initial(), gate: "read" }).lost);

const repair = missions.transformer.levels[2],
  decoder = missions.transformer;
const original = decoder.initial(repair);
assert.equal(decoder.inspect(repair, original).next, 7, "known model misread");
const fixed = structuredClone(original);
fixed.swap = "02";
assert(decoder.step(repair, fixed).won);
assert.equal(fixed.values[1], original.values[1], "intervention holds the queried record fixed");
assert.equal(decoder.inspect(repair, fixed).next, 2, "context intervention changes actual prediction");
console.log(
  `${rounds} cartridge rounds solved within budget, including masking, shared kernels, gate timing and the decoder counterfactual.`,
);
