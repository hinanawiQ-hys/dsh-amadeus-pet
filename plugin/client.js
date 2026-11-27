// 由 tools/build-client.mjs 生成，请勿手改
// 源码：plugin/client.src.ts
window.__ModuleLoader__.load({
  id: "dsh-amadeus-pet",
  factory: (require) => {
    const module = { exports: {} }
    const exports = module.exports
    ;(function (module, exports, require) {
"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// plugin/client.src.ts
var client_src_exports = {};
__export(client_src_exports, {
  apply: () => apply
});
module.exports = __toCommonJS(client_src_exports);

// src/core/machine.ts
function reduce(snapshot, event, ctx) {
  switch (event.kind) {
    // ---- 指针在人物上 ----
    case "character/enter": {
      if (snapshot.phase !== "hidden") {
        return { snapshot, effects: [] };
      }
      const quote = ctx.pickQuote();
      return {
        snapshot: {
          ...snapshot,
          phase: "quote",
          quote,
          info: null,
          status: "idle",
          message: null,
          quoteCount: snapshot.quoteCount + 1
        },
        effects: []
      };
    }
    case "character/leave": {
      if (snapshot.phase !== "quote") return { snapshot, effects: [] };
      return { snapshot, effects: [{ kind: "schedule-hide" }] };
    }
    // ---- 指针在气泡上 ----
    case "bubble/enter": {
      if (snapshot.phase !== "quote") return { snapshot, effects: [] };
      return { snapshot, effects: [{ kind: "cancel-hide" }] };
    }
    case "bubble/leave": {
      if (snapshot.phase !== "quote") return { snapshot, effects: [] };
      return { snapshot, effects: [{ kind: "schedule-hide" }] };
    }
    // ---- 点击 ----
    case "character/click": {
      return { snapshot, effects: [] };
    }
    case "bubble/click": {
      if (snapshot.phase === "quote") {
        return {
          snapshot: {
            ...snapshot,
            phase: "info",
            info: null,
            status: "loading",
            message: null
          },
          effects: [{ kind: "load-info" }]
        };
      }
      if (snapshot.phase === "info") {
        return {
          snapshot: {
            ...snapshot,
            phase: "hidden",
            quote: null,
            info: null,
            status: "idle",
            message: null
          },
          effects: [{ kind: "cancel-hide" }]
        };
      }
      return { snapshot, effects: [] };
    }
    // ---- 异步数据 ----
    case "data/loaded": {
      if (snapshot.phase !== "info") return { snapshot, effects: [] };
      const warnings = event.info.warnings;
      const partial = warnings !== null && warnings.length > 0;
      const bothFailed = event.info.balance === null && event.info.tokens === null;
      return {
        snapshot: {
          ...snapshot,
          info: event.info,
          status: bothFailed ? "failed" : partial ? "partial" : "ready",
          message: bothFailed ? warnings?.join("\uFF1B") ?? "\u6570\u636E\u83B7\u53D6\u5931\u8D25" : partial ? warnings?.join("\uFF1B") ?? null : null
        },
        effects: []
      };
    }
    case "data/failed": {
      if (snapshot.phase !== "info") return { snapshot, effects: [] };
      return {
        snapshot: {
          ...snapshot,
          info: null,
          status: "failed",
          message: event.message
        },
        effects: []
      };
    }
    // ---- 超时与外部收起 ----
    case "hide-timeout": {
      if (snapshot.phase !== "quote") return { snapshot, effects: [] };
      return {
        snapshot: {
          ...snapshot,
          phase: "hidden",
          quote: null,
          info: null,
          status: "idle",
          message: null
        },
        effects: []
      };
    }
    case "dismiss": {
      if (snapshot.phase === "hidden") return { snapshot, effects: [] };
      return {
        snapshot: {
          ...snapshot,
          phase: "hidden",
          quote: null,
          info: null,
          status: "idle",
          message: null
        },
        effects: [{ kind: "cancel-hide" }]
      };
    }
    default: {
      const never = event;
      throw new Error(`dsh-amadeus-pet: \u672A\u5904\u7406\u7684\u4E8B\u4EF6 ${JSON.stringify(never)}`);
    }
  }
}

// src/core/quotes.ts
var KURISU_QUOTES = Object.freeze([
  { id: "not-christina", jp: "\u30AF\u30EA\u30B9\u30C6\u30A3\u30FC\u30CA\u3063\u3066\u547C\u3076\u306A\uFF01", cn: "\u4E0D\u8981\u53EB\u6211\u514B\u91CC\u65AF\u8482\u5A1C\uFF01" },
  { id: "not-assistant", jp: "\u52A9\u624B\u3058\u3083\u306A\u3044\uFF01", cn: "\u6211\u4E0D\u662F\u52A9\u624B\uFF01" },
  { id: "not-tsundere", jp: "\u30C4\u30F3\u30C7\u30EC\u3058\u3083\u306A\u3044\uFF01", cn: "\u6211\u624D\u4E0D\u662F\u50B2\u5A07\uFF01" },
  { id: "are-you-stupid", jp: "\u30D0\u30AB\u306A\u306E\uFF1F", cn: "\u4F60\u662F\u7B28\u86CB\u5417\uFF1F" },
  { id: "el-psy-kongroo", jp: "\u30A8\u30EB\u30FB\u30D7\u30B5\u30A4\u30FB\u30B3\u30F3\u30B0\u30EB\u30A5", cn: "El Psy Kongroo." },
  { id: "shut-up", jp: "\u3046\u308B\u3055\u3044", cn: "\u70E6\u4E0D\u70E6\u554A\u3002" },
  { id: "dont-get-me-wrong", jp: "\u52D8\u9055\u3044\u3057\u306A\u3044\u3067\u3088\u306D", cn: "\u4F60\u3001\u522B\u8BEF\u4F1A\u4E86\uFF01" },
  { id: "oh-you", jp: "\u3042\u3093\u305F\u306D\u3047\u2026", cn: "\u4F60\u554A\u2026\u2026\u771F\u662F\u7684\u3002" },
  { id: "not-crying", jp: "\u6CE3\u3044\u3066\u306A\u3044\uFF01", cn: "\u6211\u624D\u6CA1\u54ED\uFF01" },
  { id: "stop-it", jp: "\u3061\u3087\u3063\u3068\u3001\u3084\u3081\u3066\u3088", cn: "\u5582\uFF0C\u522B\u95F9\u4E86\u3002" }
]);
function createQuotePicker(quotes = KURISU_QUOTES, random = Math.random) {
  if (quotes.length === 0) throw new Error("dsh-amadeus-pet: \u53F0\u8BCD\u6C60\u4E3A\u7A7A");
  let lastId = null;
  return () => {
    if (quotes.length === 1) return quotes[0];
    const pool = lastId === null ? quotes : quotes.filter((q) => q.id !== lastId);
    const index = Math.min(pool.length - 1, Math.floor(random() * pool.length));
    const picked = pool[index];
    lastId = picked.id;
    return picked;
  };
}

// src/core/state.ts
var INITIAL_SNAPSHOT = Object.freeze({
  phase: "hidden",
  quote: null,
  info: null,
  status: "idle",
  message: null,
  quoteCount: 0
});

// src/data/aggregate.ts
function errorText(error) {
  return error instanceof Error ? error.message : String(error);
}
function cancelReason(signal) {
  const reason = signal?.reason;
  if (reason instanceof Error && reason.message !== "" && !/aborted/i.test(reason.message)) {
    return reason;
  }
  return new Error("\u5DF2\u53D6\u6D88");
}
function bounded(label, run, timeoutMs, signal) {
  if (signal?.aborted) return Promise.reject(signal.reason ?? new Error("\u5DF2\u53D6\u6D88"));
  return new Promise((resolve, reject) => {
    const controller = new AbortController();
    let done = false;
    const finish = (error, value) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
      if (error !== void 0) reject(error);
      else resolve(value);
    };
    const cancel = () => {
      const reason = cancelReason(signal);
      finish(reason);
      controller.abort(reason);
    };
    const timer = setTimeout(() => {
      const error = new Error(`${label} \u8D85\u65F6\uFF08${timeoutMs}ms\uFF09`);
      finish(error);
      controller.abort(error);
    }, timeoutMs);
    signal?.addEventListener("abort", cancel, { once: true });
    Promise.resolve().then(() => {
      if (signal?.aborted) throw cancelReason(signal);
      return run(controller.signal);
    }).then((value) => finish(void 0, value), (error) => finish(error ?? new Error(String(error))));
  });
}
async function loadPetInfo(ports2, options = {}) {
  const timeoutMs = options.timeoutMs ?? 8e3;
  async function query(port, missing) {
    if (!port) return [null, missing];
    try {
      return [await bounded(port.label, (signal) => port.query({ signal }), timeoutMs, options.signal), null];
    } catch (error) {
      return [null, `${port.label}: ${errorText(error)}`];
    }
  }
  const [[balance, balanceWarning], [tokens, tokensWarning]] = await Promise.all([
    query(ports2.balance, "\u672A\u914D\u7F6E\u4F59\u989D\u6570\u636E\u6E90"),
    query(ports2.tokens, "\u672A\u914D\u7F6E\u5269\u4F59 token \u6570\u636E\u6E90")
  ]);
  const warnings = [balanceWarning, tokensWarning].filter((s) => s !== null);
  return { balance, tokens, warnings: warnings.length ? warnings : null };
}

// src/pet-controller.ts
var PetController = class {
  #snapshot = INITIAL_SNAPSHOT;
  #listeners = /* @__PURE__ */ new Set();
  #ports;
  #hideDelayMs;
  #loadTimeoutMs;
  #pickQuote;
  #hideTimer = null;
  #loadController = null;
  #disposed = false;
  constructor(options) {
    this.#ports = options.ports;
    this.#hideDelayMs = options.hideDelayMs ?? 400;
    this.#loadTimeoutMs = options.loadTimeoutMs ?? 8e3;
    this.#pickQuote = createQuotePicker(void 0, options.random);
  }
  /** 当前快照。 */
  get snapshot() {
    return this.#snapshot;
  }
  /** 订阅快照变化；返回取消订阅函数。 */
  subscribe(listener) {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }
  /** 把事件喂给状态机，并执行它要求的副作用。 */
  dispatch(event) {
    if (this.#disposed) return this.#snapshot;
    const { snapshot, effects } = reduce(this.#snapshot, event, { pickQuote: this.#pickQuote });
    const changed = snapshot !== this.#snapshot;
    this.#snapshot = snapshot;
    if (changed) this.#emit();
    for (const effect of effects) {
      switch (effect.kind) {
        case "schedule-hide":
          this.#scheduleHide();
          break;
        case "cancel-hide":
          this.#cancelHide();
          break;
        case "load-info":
          void this.#loadInfo();
          break;
      }
    }
    return this.#snapshot;
  }
  /** 停止计时器、取消在途请求。 */
  dispose() {
    this.#disposed = true;
    this.#cancelHide();
    this.#loadController?.abort();
    this.#loadController = null;
    this.#listeners.clear();
  }
  async #loadInfo() {
    this.#loadController?.abort();
    const controller = new AbortController();
    this.#loadController = controller;
    try {
      const info = await loadPetInfo(this.#ports, {
        timeoutMs: this.#loadTimeoutMs,
        signal: controller.signal
      });
      if (controller.signal.aborted || this.#disposed) return;
      this.dispatch({ kind: "data/loaded", info });
    } catch (error) {
      if (controller.signal.aborted || this.#disposed) return;
      this.dispatch({ kind: "data/failed", message: error.message });
    } finally {
      if (this.#loadController === controller) this.#loadController = null;
    }
  }
  #scheduleHide() {
    this.#cancelHide();
    this.#hideTimer = setTimeout(() => {
      this.#hideTimer = null;
      this.dispatch({ kind: "hide-timeout" });
    }, this.#hideDelayMs);
    this.#hideTimer.unref?.();
  }
  #cancelHide() {
    if (this.#hideTimer !== null) {
      clearTimeout(this.#hideTimer);
      this.#hideTimer = null;
    }
  }
  #emit() {
    for (const listener of this.#listeners) {
      try {
        listener(this.#snapshot);
      } catch {
      }
    }
  }
};

// src/core/format.ts
var CURRENCY_SYMBOL = {
  CNY: "\xA5",
  USD: "$",
  EUR: "\u20AC"
};
function formatCount(value) {
  if (!Number.isFinite(value)) return "\u2014";
  const sign = value < 0 ? "-" : "";
  const digits = Math.round(Math.abs(value)).toString();
  return sign + digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}
function formatCompact(value) {
  if (!Number.isFinite(value)) return "\u2014";
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "";
  if (abs < 1e4) return formatCount(value);
  if (abs < 1e8) return `${sign}${trimZero(abs / 1e4)}\u4E07`;
  return `${sign}${trimZero(abs / 1e8)}\u4EBF`;
}
function trimZero(value) {
  return value.toFixed(1).replace(/\.0$/, "");
}
function formatMoney(amount, currency) {
  const symbol = CURRENCY_SYMBOL[currency.toUpperCase()];
  const rounded = toTwoDecimals(amount);
  const shown = rounded === null ? amount.trim() === "" ? "\u2014" : amount : rounded.text;
  const body = symbol ? `${symbol}${shown}` : `${currency} ${shown}`;
  return rounded !== null && rounded.negative ? `-${body}` : body;
}
function toTwoDecimals(raw) {
  const text = raw.trim();
  const matched = /^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d+))?$/.exec(text);
  if (matched === null) return null;
  const [, sign = "", intPart = "", fracPartA, fracPartB, expPart] = matched;
  const fraction = fracPartA ?? fracPartB ?? "";
  const digits = `${intPart}${fraction}`.replace(/^0+(?=\d)/, "");
  const exponent = expPart === void 0 ? 0 : Number(expPart);
  let scaled = BigInt(digits === "" ? "0" : digits);
  let power = exponent - fraction.length + 2;
  if (power >= 0) {
    scaled *= 10n ** BigInt(power);
  } else {
    const divisor = 10n ** BigInt(-power);
    const quotient = scaled / divisor;
    const remainder = scaled % divisor;
    scaled = remainder * 2n >= divisor ? quotient + 1n : quotient;
  }
  const negative = sign === "-" && scaled !== 0n;
  const cents = scaled.toString().padStart(3, "0");
  const integer = cents.slice(0, -2);
  const decimals = cents.slice(-2);
  const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return { text: `${grouped}.${decimals}`, negative };
}
function formatBalance(balance) {
  if (balance === null || balance.wallets.length === 0) return "\u4F59\u989D\u4E0D\u53EF\u7528";
  return balance.wallets.map((w) => formatMoney(w.total, w.currency)).join(" \xB7 ");
}
function formatTokens(tokens) {
  if (tokens === null) return "\u4E0D\u53EF\u7528";
  if (tokens.remaining === null) return "\u4E0D\u53EF\u7528";
  return formatCompact(tokens.remaining);
}
function formatInfoLines(balance, tokens) {
  return {
    balance: formatBalance(balance),
    tokens: formatTokens(tokens)
  };
}

// src/core/poses.ts
var ALL_POSES = Object.freeze([
  "pose-01-idle",
  "pose-02-talk",
  "pose-03-tsundere",
  "pose-04-pat",
  "pose-05-info",
  "pose-06-sleepy"
]);
function poseForSnapshot(snapshot) {
  switch (snapshot.phase) {
    case "quote":
      return "pose-02-talk";
    case "info":
      if (snapshot.status === "failed") return "pose-03-tsundere";
      return "pose-05-info";
    case "hidden":
    default:
      return "pose-01-idle";
  }
}

// plugin/client.src.ts
var PORT_BASE = 38571;
var PORT_TRIES = 10;
var baseUrl = null;
async function resolveBase() {
  if (baseUrl !== null) return baseUrl;
  const forced = typeof window !== "undefined" ? window.__AMADEUS_PET_BASE__ : void 0;
  if (typeof forced === "string" && forced !== "") {
    baseUrl = forced;
    return forced;
  }
  for (let offset = 0; offset < PORT_TRIES; offset += 1) {
    const candidate = `http://127.0.0.1:${PORT_BASE + offset}`;
    try {
      const res = await fetch(`${candidate}/pet/health`, { signal: AbortSignal.timeout(800) });
      if (!res.ok) continue;
      const info = await res.json();
      if (info.ok === true && info.pet === 2) {
        baseUrl = candidate;
        return candidate;
      }
    } catch {
    }
  }
  return null;
}
var inflight = null;
async function fetchInfo() {
  if (inflight !== null) return inflight;
  inflight = (async () => {
    try {
      const base = await resolveBase();
      if (base === null) throw new Error("\u672A\u8FDE\u63A5\u5230\u684C\u5BA0\u63D2\u4EF6\uFF08\u5BBF\u4E3B\u6CA1\u6709\u542F\u52A8\uFF09");
      const res = await fetch(`${base}/pet/info`, { headers: { accept: "application/json" } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } finally {
      queueMicrotask(() => {
        inflight = null;
      });
    }
  })();
  return inflight;
}
function warningFor(info, keyword) {
  return info.warnings?.find((w) => w.includes(keyword)) ?? `${keyword}\u4E0D\u53EF\u7528`;
}
var ports = {
  balance: {
    label: "\u4F59\u989D",
    async query() {
      const info = await fetchInfo();
      if (info.balance === null) throw new Error(warningFor(info, "\u4F59\u989D"));
      return info.balance;
    }
  },
  tokens: {
    label: "token",
    async query() {
      const info = await fetchInfo();
      if (info.tokens === null) throw new Error(warningFor(info, "token"));
      return info.tokens;
    }
  }
};
var CSS = `
.ap-pet{position:fixed;right:24px;bottom:20px;z-index:2147483000;display:flex;flex-direction:column;align-items:center;
  font-family:"PingFang SC","Hiragino Sans GB",system-ui,sans-serif;user-select:none;-webkit-user-select:none;pointer-events:none}
.ap-pet *{box-sizing:border-box}
.ap-char{pointer-events:auto;cursor:grab;width:150px;line-height:0}
.ap-char:active{cursor:grabbing}
.ap-char img{width:100%;height:auto;display:block;filter:drop-shadow(0 6px 10px rgba(40,20,30,.22))}
.ap-bubble{pointer-events:auto;cursor:pointer;order:-1;margin-bottom:8px;max-width:240px;padding:9px 11px 10px;
  background:rgba(252,250,255,.97);color:#2a1d28;border:1.5px solid rgba(150,92,122,.55);border-radius:14px;
  box-shadow:0 10px 26px rgba(60,20,40,.26);font-size:13px;line-height:1.5;
  animation:ap-in .14s ease-out}
.ap-bubble[hidden]{display:none}
.ap-bubble:hover{border-color:#a8335b}
.ap-quote-cn{display:block;font-weight:600;color:#a8335b}
.ap-quote-jp{display:block;margin-top:3px;font-size:11.5px;opacity:.72}
.ap-row{display:flex;justify-content:space-between;gap:14px;padding:2px 0}
.ap-row+.ap-row{border-top:1px dashed rgba(150,92,122,.25)}
.ap-label{color:rgba(42,29,40,.62)}
.ap-value{font-weight:600}
.ap-value.warn{color:#b3261e;font-weight:500}
.ap-note{margin-top:6px;padding-top:6px;border-top:1px dashed rgba(150,92,122,.25);font-size:11px;color:#8a5a2b}
.ap-hint{margin-top:6px;font-size:10.5px;opacity:.5;text-align:right}
.ap-loading{opacity:.6}
@keyframes ap-in{from{opacity:0;transform:translateY(5px) scale(.97)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){.ap-bubble{animation:none}}
`;
function esc(text) {
  return text.replace(
    /[&<>"']/g,
    (ch) => ch === "&" ? "&amp;" : ch === "<" ? "&lt;" : ch === ">" ? "&gt;" : ch === '"' ? "&quot;" : "&#39;"
  );
}
function apply(ctx = {}) {
  if (typeof document === "undefined") return;
  if (document.querySelector(".ap-pet") !== null) return;
  const style = document.createElement("style");
  style.textContent = CSS;
  const root = document.createElement("div");
  root.className = "ap-pet";
  root.innerHTML = `
    <div class="ap-bubble" hidden>
      <div class="ap-body"></div>
      <div class="ap-hint"></div>
    </div>
    <div class="ap-char"><img alt="\u7267\u6FD1\u7EA2\u8389\u6816" draggable="false"></div>
  `;
  const char = root.querySelector(".ap-char");
  const img = root.querySelector(".ap-char img");
  const bubble = root.querySelector(".ap-bubble");
  const body = root.querySelector(".ap-body");
  const hint = root.querySelector(".ap-hint");
  const pet = new PetController({ ports, hideDelayMs: 420 });
  let poseBase = "";
  function render(snap) {
    const pose = poseForSnapshot(snap);
    const src = `${poseBase}/${pose}.png`;
    if (img.dataset.pose !== pose) {
      img.dataset.pose = pose;
      img.src = src;
    }
    if (snap.phase === "hidden") {
      bubble.hidden = true;
      body.innerHTML = "";
      hint.textContent = "";
      return;
    }
    bubble.hidden = false;
    if (snap.phase === "quote" && snap.quote !== null) {
      body.innerHTML = `<span class="ap-quote-cn">${esc(snap.quote.cn)}</span><span class="ap-quote-jp">${esc(snap.quote.jp)}</span>`;
      hint.textContent = "\u70B9\u6C14\u6CE1\u770B\u4F59\u989D";
      return;
    }
    if (snap.phase === "info") {
      if (snap.status === "loading") {
        body.innerHTML = '<span class="ap-loading">\u6B63\u5728\u67E5\u8BE2\u2026</span>';
        hint.textContent = "";
        return;
      }
      const lines = formatInfoLines(snap.info?.balance ?? null, snap.info?.tokens ?? null);
      const parts = [
        `<div class="ap-row"><span class="ap-label">\u4F59\u989D</span><span class="ap-value${snap.info?.balance == null ? " warn" : ""}">${esc(lines.balance)}</span></div>`,
        `<div class="ap-row"><span class="ap-label">token</span><span class="ap-value${snap.info?.tokens == null ? " warn" : ""}">${esc(lines.tokens)}</span></div>`
      ];
      if (snap.message !== null) parts.push(`<div class="ap-note">${esc(snap.message)}</div>`);
      body.innerHTML = parts.join("");
      hint.textContent = "\u518D\u70B9\u4E00\u4E0B\u6536\u8D77";
    }
  }
  pet.subscribe(render);
  const onCharEnter = () => pet.dispatch({ kind: "character/enter" });
  const onCharLeave = () => pet.dispatch({ kind: "character/leave" });
  const onCharClick = () => pet.dispatch({ kind: "character/click" });
  const onBubbleEnter = () => pet.dispatch({ kind: "bubble/enter" });
  const onBubbleLeave = () => pet.dispatch({ kind: "bubble/leave" });
  const onBubbleClick = (event) => {
    event.stopPropagation();
    pet.dispatch({ kind: "bubble/click" });
  };
  char.addEventListener("pointerenter", onCharEnter);
  char.addEventListener("pointerleave", onCharLeave);
  char.addEventListener("click", onCharClick);
  bubble.addEventListener("pointerenter", onBubbleEnter);
  bubble.addEventListener("pointerleave", onBubbleLeave);
  bubble.addEventListener("click", onBubbleClick);
  document.head.appendChild(style);
  document.body.appendChild(root);
  void resolveBase().then((base) => {
    if (base === null) return;
    poseBase = `${base}/pet/pose`;
    img.dataset.pose = "";
    render(pet.snapshot);
  });
  render(pet.snapshot);
  const cleanup = () => {
    pet.dispose();
    char.removeEventListener("pointerenter", onCharEnter);
    char.removeEventListener("pointerleave", onCharLeave);
    char.removeEventListener("click", onCharClick);
    bubble.removeEventListener("pointerenter", onBubbleEnter);
    bubble.removeEventListener("pointerleave", onBubbleLeave);
    bubble.removeEventListener("click", onBubbleClick);
    root.remove();
    style.remove();
  };
  if (typeof ctx.effect === "function") {
    ctx.effect(() => cleanup);
  }
}

    })(module, exports, require)
    return module.exports
  },
})
