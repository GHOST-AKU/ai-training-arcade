(function registerSignalViews(global) {
  "use strict";

  const document = global.document || globalThis.document;
  const { clamp } = global.ModelCore;
  const tokenLabel = ({ key, value }) => {
    const letter = String.fromCharCode(65 + key);
    return value === null ? `?${letter}` : `${letter}=${value}`;
  };
  const percent = (value) => `${(value * 100).toFixed(1)}%`;
  const number = (value) => (Number.isFinite(value) ? value.toFixed(2) : "−∞");

  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function options(select, labels) {
    select.textContent = "";
    labels.forEach((label, index) => {
      const option = element("option", label);
      option.value = String(index);
      select.append(option);
    });
    select.value = "0";
  }

  function tokenStrip(container, choose) {
    let signature;
    let buttons = [];
    return (tokens, selected) => {
      const labels = tokens.map(tokenLabel);
      const next = labels.join(",");
      if (next !== signature) {
        container.textContent = "";
        buttons = labels.map((label, index) => {
          const button = element("button", label, "signal-token");
          button.type = "button";
          button.addEventListener("click", () => choose(index));
          container.append(button);
          return button;
        });
        signature = next;
      }
      buttons.forEach((button, index) => button.setAttribute("aria-pressed", String(index === selected)));
    };
  }

  function heat(value) {
    const position = Math.sqrt(clamp(value, 0, 1));
    const teal = [0, 148, 120];
    const left = position < 0.58 ? [19, 38, 32] : teal;
    const right = position < 0.58 ? teal : [197, 244, 114];
    const mix = position < 0.58 ? position / 0.58 : (position - 0.58) / 0.42;
    return `rgb(${left.map((channel, index) => Math.round(channel + (right[index] - channel) * mix)).join(",")})`;
  }

  function matrix(container, choose, name) {
    let signature;
    let cells;
    let rows;
    let selectors;
    const movements = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };

    function build(labels) {
      container.textContent = "";
      const table = element("table", undefined, "signal-matrix");
      table.setAttribute("aria-label", name);
      const header = element("thead");
      const heading = element("tr");
      heading.append(element("td"));
      selectors = labels.map((label) => {
        const cell = element("th", label);
        cell.scope = "col";
        heading.append(cell);
        return cell;
      });
      header.append(heading);
      const body = element("tbody");
      rows = labels.map((label) => {
        const row = element("tr");
        const heading = element("th", label);
        heading.scope = "row";
        row.append(heading);
        body.append(row);
        return row;
      });
      cells = rows.map((row, rowIndex) => labels.map((_, column) => {
        const cell = element("td");
        const button = element("button", undefined, "signal-cell");
        button.type = "button";
        button.addEventListener("click", () => choose(rowIndex, column));
        button.addEventListener("keydown", (event) => {
          const movement = movements[event.key];
          if (!movement) return;
          event.preventDefault();
          const nextRow = clamp(rowIndex + movement[0], 0, labels.length - 1);
          const nextColumn = clamp(column + movement[1], 0, labels.length - 1);
          choose(nextRow, nextColumn);
          cells[nextRow][nextColumn].focus();
        });
        cell.append(button);
        row.append(cell);
        return button;
      }));
      table.append(header, body);
      container.append(table);
    }

    return ({ tokens, scores, weights, row, column, mode = "weights", active = true }) => {
      const labels = tokens.map(tokenLabel);
      const next = labels.join(",");
      if (next !== signature) {
        build(labels);
        signature = next;
      }
      const largest = mode === "scores"
        ? Math.max(1, ...scores.flat().filter(Number.isFinite).map(Math.abs)) : 1;
      selectors.forEach((selector, index) => { selector.dataset.current = String(active && index === column); });
      cells.forEach((buttons, rowIndex) => {
        rows[rowIndex].dataset.query = String(rowIndex === row);
        buttons.forEach((button, key) => {
          const masked = !Number.isFinite(scores[rowIndex][key]);
          const value = mode === "scores" ? scores[rowIndex][key] : weights[rowIndex][key];
          const selected = rowIndex === row && key === column;
          const strength = Math.abs(value) / largest;
          button.style.backgroundColor = masked ? "" : value < 0
            ? `rgb(${Math.round(32 + strength * 105)}, ${Math.round(29 + strength * 30)}, 49)` : heat(strength);
          button.dataset.masked = String(masked);
          button.dataset.selected = String(selected && active);
          button.dataset.bright = String(strength > 0.28 && !masked && value >= 0);
          button.tabIndex = selected ? 0 : -1;
          button.setAttribute("aria-pressed", String(selected && active));
          const shown = number(value);
          if (button.textContent !== shown) button.textContent = shown;
          button.setAttribute("aria-label", `${labels[rowIndex]} → ${labels[key]} · ${shown}`);
        });
      });
    };
  }

  global.SignalViews = { element, heat, matrix, number, options, percent, tokenLabel, tokenStrip };
})(typeof window === "undefined" ? globalThis : window);
