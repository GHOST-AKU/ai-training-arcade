(function registerAttentionModel(global) {
  "use strict";

  const { scaledDotProductAttention } = global.ModelCore;
  const values = [1, 2, 4, 7];
  const examples = [
    { name: "重复的键", tokens: [[0, 2], [1, 7], [0, 4], [2, 1], [0, null]] },
    { name: "交换顺序", tokens: [[0, 4], [2, 1], [1, 7], [0, 2], [0, null]] },
    { name: "查询另一个键", tokens: [[0, 2], [1, 7], [0, 4], [2, 1], [1, null]] },
  ].map((example) => ({ ...example, tokens: example.tokens.map(([key, value]) => ({ key, value })) }));

  function inspect(tokens, causal, temperature) {
    // Three identity features and one position feature produce Q and K.
    // V selects the value channel of a record. A query carries no value.
    const feature = ({ key }, position, keyScale, positionScale) => {
      const vector = new Float64Array(4);
      vector[key] = keyScale;
      vector[3] = positionScale * (position + 1) / tokens.length;
      return vector;
    };
    const queries = tokens.map((token, index) => feature(token, index, 2.4, 1));
    const keys = tokens.map((token, index) => feature(token, index, token.value === null ? 0.2 : 1.9, 0.65));
    const projectedValues = tokens.map(({ value }) => Float64Array.from(values, (candidate) => Number(candidate === value)));
    return {
      queries,
      keys,
      values: projectedValues,
      ...scaledDotProductAttention(queries, keys, projectedValues, { causal, temperature }),
    };
  }

  global.AttentionModel = { examples, values, inspect };
})(typeof window === "undefined" ? globalThis : window);
