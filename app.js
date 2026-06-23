/* ============================================================
   Calc — a beautiful calculator
   Safe expression evaluation (whitelist sanitized, no raw eval)
   ============================================================ */

const els = {
  expression: document.getElementById("expression"),
  result: document.getElementById("result"),
  keypad: document.getElementById("keypad"),
  historyList: document.getElementById("historyList"),
  historyEmpty: document.getElementById("historyEmpty"),
  memoryFlag: document.getElementById("memoryFlag"),
  app: document.querySelector(".app"),
};

const state = {
  expr: "",          // raw expression (JS/Math syntax)
  justEvaluated: false,
  angleMode: "RAD",  // RAD | DEG
  memory: 0,
  hasMemory: false,
  history: load("calc-history", []),
};

/* ---------- Display formatting ---------- */
// Map raw operators/tokens to pretty symbols for the expression line.
const PRETTY = [
  [/Math\.sin\(/g, "sin("],
  [/Math\.cos\(/g, "cos("],
  [/Math\.tan\(/g, "tan("],
  [/Math\.log10\(/g, "log("],
  [/Math\.log\(/g, "ln("],
  [/Math\.sqrt\(/g, "√("],
  [/Math\.PI/g, "π"],
  [/Math\.E/g, "e"],
  [/\*\*/g, "^"],
  [/\*/g, "×"],
  [/\//g, "÷"],
  [/-/g, "−"],
  [/\/100/g, "%"],
];

function prettify(raw) {
  let s = raw;
  for (const [re, sym] of PRETTY) s = s.replace(re, sym);
  return s;
}

function formatNumber(n) {
  if (!isFinite(n)) return n > 0 ? "∞" : "-∞";
  if (Number.isNaN(n)) return "Error";
  // Round away floating point noise, keep up to 12 significant digits.
  const rounded = parseFloat(n.toPrecision(12));
  if (Math.abs(rounded) >= 1e15 || (rounded !== 0 && Math.abs(rounded) < 1e-9)) {
    return rounded.toExponential(6).replace(/\.?0+e/, "e");
  }
  return rounded.toLocaleString("en-US", { maximumFractionDigits: 10 });
}

function render() {
  els.expression.textContent = prettify(state.expr);
  els.memoryFlag.classList.toggle("on", state.hasMemory);
}

/* ---------- Safe evaluation ---------- */
function factorial(x) {
  if (x < 0 || !Number.isInteger(x)) return NaN;
  let r = 1;
  for (let i = 2; i <= x; i++) r *= i;
  return r;
}

function evaluate(raw) {
  // Convert factorial: 5! or (..)! -> factorial(5)
  let expr = raw.replace(/(\d+\.?\d*|\([^()]*\)|Math\.(?:PI|E))!/g, "factorial($1)");

  // Whitelist check: strip known tokens, nothing unexpected may remain.
  const stripped = expr
    .replace(/Math\.(?:PI|E|sin|cos|tan|log10|log|sqrt|abs)/g, "")
    .replace(/factorial/g, "");
  if (/[^0-9+\-*/().,\s]/.test(stripped)) {
    throw new Error("Invalid expression");
  }

  // Angle-aware trig wrappers.
  const toRad = state.angleMode === "DEG" ? (x) => (x * Math.PI) / 180 : (x) => x;
  const scope = {
    Math,
    factorial,
    __sin: (x) => Math.sin(toRad(x)),
    __cos: (x) => Math.cos(toRad(x)),
    __tan: (x) => Math.tan(toRad(x)),
  };
  expr = expr
    .replace(/Math\.sin\(/g, "__sin(")
    .replace(/Math\.cos\(/g, "__cos(")
    .replace(/Math\.tan\(/g, "__tan(");

  // eslint-disable-next-line no-new-func
  const fn = new Function(...Object.keys(scope), `"use strict"; return (${expr});`);
  const value = fn(...Object.values(scope));
  if (typeof value !== "number") throw new Error("Invalid result");
  return value;
}

/* ---------- Actions ---------- */
function insert(token) {
  if (state.justEvaluated) {
    // Continue from result if an operator is pressed; otherwise start fresh.
    if (/^[+\-*/]|^\*\*/.test(token)) {
      // keep current expr (it holds the last result)
    } else {
      state.expr = "";
    }
    state.justEvaluated = false;
  }
  state.expr += token;
  render();
}

function clearAll() {
  state.expr = "";
  state.justEvaluated = false;
  els.result.textContent = "0";
  els.result.classList.remove("error");
  render();
}

function backspace() {
  if (state.justEvaluated) return clearAll();
  // Remove a whole Math.* token if it ends the expression.
  const m = state.expr.match(/(Math\.(?:PI|E|sin|cos|tan|log10|log|sqrt|abs)\(?|\*\*|\/100)$/);
  state.expr = m ? state.expr.slice(0, -m[0].length) : state.expr.slice(0, -1);
  render();
}

function negate() {
  // Wrap current expression in (-1 * ...) toggling.
  if (!state.expr) return;
  if (state.expr.startsWith("(-(") && state.expr.endsWith("))")) {
    state.expr = state.expr.slice(3, -2);
  } else {
    state.expr = `(-(${state.expr}))`;
  }
  render();
}

function equals() {
  if (!state.expr.trim()) return;
  try {
    const value = evaluate(state.expr);
    const formatted = formatNumber(value);
    if (formatted === "Error") throw new Error("NaN");
    addHistory(prettify(state.expr), formatted);
    els.result.textContent = formatted;
    els.result.classList.remove("error");
    flash();
    state.expr = String(value);
    state.justEvaluated = true;
    render();
  } catch (e) {
    els.result.textContent = "Error";
    els.result.classList.add("error");
    flash();
  }
}

function flash() {
  els.result.classList.remove("flash");
  void els.result.offsetWidth; // reflow to restart animation
  els.result.classList.add("flash");
}

/* ---------- Memory ---------- */
function currentValue() {
  try {
    return evaluate(state.expr || els.result.textContent.replace(/,/g, ""));
  } catch {
    return 0;
  }
}
const memory = {
  mc() { state.memory = 0; state.hasMemory = false; render(); },
  mr() { insert(String(state.memory)); },
  ms() { state.memory = currentValue(); state.hasMemory = true; render(); },
  mplus() { state.memory += currentValue(); state.hasMemory = true; render(); },
  mminus() { state.memory -= currentValue(); state.hasMemory = true; render(); },
};

/* ---------- History ---------- */
function addHistory(expr, res) {
  state.history.unshift({ expr, res });
  if (state.history.length > 50) state.history.pop();
  save("calc-history", state.history);
  renderHistory();
}

function renderHistory() {
  els.historyList.innerHTML = "";
  for (const item of state.history) {
    const li = document.createElement("li");
    li.className = "history-item";
    li.innerHTML = `<div class="h-expr">${escapeHtml(item.expr)} =</div><div class="h-res">${escapeHtml(item.res)}</div>`;
    li.addEventListener("click", () => {
      state.expr = item.res.replace(/,/g, "");
      state.justEvaluated = true;
      els.result.textContent = item.res;
      render();
    });
    els.historyList.appendChild(li);
  }
  els.historyEmpty.style.display = state.history.length ? "none" : "block";
}

/* ---------- Functions table ---------- */
const fns = {
  clear: clearAll,
  backspace,
  negate,
  equals,
  fact: () => insert("!"),
  rad: () => {
    state.angleMode = state.angleMode === "RAD" ? "DEG" : "RAD";
    radBtn.textContent = state.angleMode;
  },
  ...memory,
};

/* ---------- Wiring ---------- */
const radBtn = document.querySelector('[data-fn="rad"]');

els.keypad.addEventListener("click", (e) => {
  const btn = e.target.closest(".key");
  if (!btn) return;
  ripple(btn);
  if (btn.dataset.insert !== undefined) insert(btn.dataset.insert);
  else if (btn.dataset.fn) fns[btn.dataset.fn]?.();
});

function ripple(btn) {
  btn.classList.remove("rippling");
  void btn.offsetWidth;
  btn.classList.add("rippling");
  setTimeout(() => btn.classList.remove("rippling"), 420);
}

/* ---------- Keyboard ---------- */
const KEY_INSERT = {
  "0": "0", "1": "1", "2": "2", "3": "3", "4": "4",
  "5": "5", "6": "6", "7": "7", "8": "8", "9": "9",
  ".": ".", "+": "+", "-": "-", "*": "*", "/": "/",
  "(": "(", ")": ")", "%": "/100", "^": "**", "!": "!",
};

document.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === "=") { e.preventDefault(); equals(); flashKey('[data-fn="equals"]'); return; }
  if (e.key === "Escape") { clearAll(); flashKey('[data-fn="clear"]'); return; }
  if (e.key === "Backspace") { backspace(); flashKey('[data-fn="backspace"]'); return; }
  if (KEY_INSERT[e.key] !== undefined) {
    insert(KEY_INSERT[e.key]);
    flashKey(`[data-insert="${KEY_INSERT[e.key]}"]`);
  }
});

function flashKey(selector) {
  const btn = document.querySelector(selector);
  if (btn) ripple(btn);
}

/* ---------- Toggles ---------- */
document.getElementById("toggleScientific").addEventListener("click", (e) => {
  els.keypad.classList.toggle("collapsed");
  e.currentTarget.setAttribute("aria-pressed", String(!els.keypad.classList.contains("collapsed")));
});

document.getElementById("toggleHistory").addEventListener("click", () => {
  els.app.classList.toggle("history-hidden");
});

document.getElementById("toggleTheme").addEventListener("click", () => {
  const root = document.documentElement;
  const next = root.dataset.theme === "dark" ? "light" : "dark";
  root.dataset.theme = next;
  save("calc-theme", next);
});

document.getElementById("clearHistory").addEventListener("click", () => {
  state.history = [];
  save("calc-history", state.history);
  renderHistory();
});

/* ---------- Persistence helpers ---------- */
function save(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
}
function load(key, fallback) {
  try {
    const v = localStorage.getItem(key);
    return v ? JSON.parse(v) : fallback;
  } catch { return fallback; }
}
function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

/* ---------- Init ---------- */
(function init() {
  const savedTheme = load("calc-theme", "dark");
  document.documentElement.dataset.theme = savedTheme;
  radBtn.textContent = state.angleMode;
  renderHistory();
  render();
})();
