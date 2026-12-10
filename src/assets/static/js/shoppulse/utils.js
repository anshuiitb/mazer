/**
 * Shared helpers for the ShopPulse pages: formatting, safe HTML, URL state,
 * loading / error states and theme awareness for charts.
 */

const LOCALE = "en-US";
const CURRENCY = "USD";

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------
const currencyFmt = new Intl.NumberFormat(LOCALE, { style: "currency", currency: CURRENCY });
const currencyCompactFmt = new Intl.NumberFormat(LOCALE, {
  style: "currency",
  currency: CURRENCY,
  notation: "compact",
  maximumFractionDigits: 1,
});
const numberFmt = new Intl.NumberFormat(LOCALE);
const dateFmt = new Intl.DateTimeFormat(LOCALE, { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const dateTimeFmt = new Intl.DateTimeFormat(LOCALE, {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "UTC",
});

export const fmt = {
  money: (n) => currencyFmt.format(n ?? 0),
  moneyCompact: (n) => currencyCompactFmt.format(n ?? 0),
  number: (n) => numberFmt.format(n ?? 0),
  percent: (n, digits = 1) => `${(n ?? 0).toFixed(digits)}%`,
  date: (iso) => dateFmt.format(new Date(iso)),
  dateTime: (iso) => dateTimeFmt.format(new Date(iso)),
  /** Compact age for tight spaces: "5h", "3d", "2mo", "1y". */
  ago(iso, reference) {
    const hours = (new Date(reference) - new Date(iso)) / 3600000;
    if (hours < 1) return "now";
    if (hours < 24) return `${Math.round(hours)}h`;
    const days = hours / 24;
    if (days < 30) return `${Math.round(days)}d`;
    if (days < 365) return `${Math.round(days / 30)}mo`;
    return `${Math.round(days / 365)}y`;
  },
  /** "3 days ago", relative to a reference date (the dataset's "now"). */
  relative(iso, reference) {
    const diff = (new Date(reference) - new Date(iso)) / 1000;
    const rtf = new Intl.RelativeTimeFormat(LOCALE, { numeric: "auto" });
    const steps = [
      [60, "second"],
      [3600, "minute", 60],
      [86400, "hour", 3600],
      [86400 * 30, "day", 86400],
      [86400 * 365, "month", 86400 * 30],
      [Infinity, "year", 86400 * 365],
    ];
    for (const [limit, unit, div = 1] of steps) {
      if (diff < limit) return rtf.format(-Math.round(diff / div), unit);
    }
    return "";
  },
};

// ---------------------------------------------------------------------------
// Safe HTML
// ---------------------------------------------------------------------------
const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

/** Escape any value before it goes into innerHTML. */
export const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ESCAPES[c]);

/**
 * Tagged template that escapes every interpolated value unless it was
 * produced by `html` itself (or wrapped with `raw`). Arrays are joined.
 *   html`<td>${order.customer.name}</td>`
 */
class SafeHtml {
  constructor(value) {
    this.value = value;
  }
  toString() {
    return this.value;
  }
}
export const raw = (value) => new SafeHtml(String(value));
export function html(strings, ...values) {
  const render = (v) => {
    if (v instanceof SafeHtml) return v.value;
    if (Array.isArray(v)) return v.map(render).join("");
    if (v === false || v === null || v === undefined) return "";
    return esc(v);
  };
  return new SafeHtml(strings.reduce((out, str, i) => out + str + (i < values.length ? render(values[i]) : ""), ""));
}

// ---------------------------------------------------------------------------
// Domain display helpers
// ---------------------------------------------------------------------------
export const ORDER_STATUS = {
  Pending: { color: "warning", icon: "hourglass-split" },
  Processing: { color: "info", icon: "gear" },
  Shipped: { color: "primary", icon: "truck" },
  Delivered: { color: "success", icon: "check2-circle" },
  Cancelled: { color: "secondary", icon: "x-circle" },
  Refunded: { color: "danger", icon: "arrow-counterclockwise" },
};

/** `responsive: true` shows only the icon on phones (status stays in title + a11y label). */
export const statusBadge = (status, { responsive = false } = {}) => {
  const meta = ORDER_STATUS[status] ?? { color: "secondary", icon: "circle" };
  const label = responsive ? html`<span class="d-none d-sm-inline">${status}</span>` : status;
  return html`<span class="badge sp-badge sp-badge-${meta.color}" title="${status}" aria-label="${status}"><i class="bi bi-${meta.icon}" aria-hidden="true"></i>${label}</span>`;
};

export const SEGMENT = {
  VIP: { color: "primary", icon: "gem" },
  Loyal: { color: "success", icon: "heart" },
  New: { color: "info", icon: "stars" },
  "At risk": { color: "danger", icon: "exclamation-circle" },
  Occasional: { color: "secondary", icon: "person" },
};

export const segmentBadge = (segment) => {
  const meta = SEGMENT[segment] ?? SEGMENT.Occasional;
  return html`<span class="badge sp-badge sp-badge-${meta.color}"><i class="bi bi-${meta.icon}"></i>${segment}</span>`;
};

export const initials = (name) =>
  name
    .split(/\s+/)
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

export const avatar = (customer, size = "md") =>
  html`<span class="sp-avatar sp-avatar-${size}" style="--sp-avatar:${customer.avatarColor}" aria-hidden="true">${initials(customer.name)}</span>`;

export const deltaBadge = (delta, { invert = false } = {}) => {
  if (delta === null || delta === undefined || !isFinite(delta)) {
    return html`<span class="sp-delta text-muted">—</span>`;
  }
  const up = delta >= 0;
  const good = invert ? !up : up;
  return html`<span class="sp-delta ${good ? "sp-delta-up" : "sp-delta-down"}" title="vs. previous period">
      <i class="bi bi-arrow-${up ? "up" : "down"}-right"></i>${Math.abs(delta).toFixed(1)}%</span>`;
};

// ---------------------------------------------------------------------------
// DOM helpers, loading and error states
// ---------------------------------------------------------------------------
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function setHTML(el, content) {
  if (typeof el === "string") el = $(el);
  if (el) el.innerHTML = String(content);
}

export function debounce(fn, wait = 250) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), wait);
  };
}

/** Skeleton lines using Bootstrap 5 placeholders. */
export const skeleton = (lines = 3) =>
  html`<div class="placeholder-glow" aria-hidden="true">${Array.from(
    { length: lines },
    (_, i) => html`<span class="placeholder col-${[12, 9, 11, 7, 10][i % 5]} mb-2 d-block"></span>`
  )}</div>`;

export function errorState(err, { compact = false } = {}) {
  return html`<div class="sp-state ${compact ? "sp-state-compact" : ""}" role="alert">
      <i class="bi bi-wifi-off"></i>
      <p class="mb-1 fw-semibold">Couldn't load this data</p>
      <p class="text-muted small mb-3">${err?.message ?? "Unknown error"}</p>
      <button type="button" class="btn btn-sm btn-outline-primary" data-retry><i class="bi bi-arrow-repeat me-1"></i>Try again</button>
    </div>`;
}

export const emptyState = (title, hint = "") =>
  html`<div class="sp-state"><i class="bi bi-search"></i><p class="mb-1 fw-semibold">${title}</p>
    <p class="text-muted small mb-0">${hint}</p></div>`;

// ---------------------------------------------------------------------------
// URL state — filters survive reloads and can be shared as links
// ---------------------------------------------------------------------------
export function readQuery(defaults) {
  const params = new URLSearchParams(location.search);
  const state = { ...defaults };
  for (const key of Object.keys(defaults)) {
    if (!params.has(key)) continue;
    const value = params.get(key);
    state[key] = typeof defaults[key] === "number" ? Number(value) || defaults[key] : value;
  }
  return state;
}

export function writeQuery(state, defaults) {
  const params = new URLSearchParams(location.search);
  for (const [key, value] of Object.entries(state)) {
    if (value === defaults[key] || value === "" || value === null || value === undefined) params.delete(key);
    else params.set(key, value);
  }
  const qs = params.toString();
  history.replaceState(null, "", `${location.pathname}${qs ? `?${qs}` : ""}${location.hash}`);
}

// ---------------------------------------------------------------------------
// CSV export
// ---------------------------------------------------------------------------
export function downloadCSV(filename, rows) {
  const cell = (v) => {
    const s = String(v ?? "");
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = rows.map((r) => r.map(cell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// ---------------------------------------------------------------------------
// Theme awareness (Mazer toggles data-bs-theme on <html>)
// ---------------------------------------------------------------------------
export const isDark = () => document.documentElement.getAttribute("data-bs-theme") === "dark";

export function onThemeChange(callback) {
  new MutationObserver(() => callback(isDark())).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-bs-theme"],
  });
}

/** Base ApexCharts options that follow the current light / dark theme. */
export function chartTheme() {
  const dark = isDark();
  return {
    chart: {
      background: "transparent",
      foreColor: dark ? "#a3a8c3" : "#6b7089",
      fontFamily: "Nunito, sans-serif",
      toolbar: { show: false },
    },
    theme: { mode: dark ? "dark" : "light" },
    grid: { borderColor: dark ? "#2e3150" : "#eceef6", strokeDashArray: 4 },
    tooltip: { theme: dark ? "dark" : "light" },
  };
}

export const BRAND = {
  primary: "#5b5bd6",
  teal: "#0ea5a4",
  amber: "#f59e0b",
  muted: "#a5a6f6",
};
