/**
 * Overview page (index.html): KPIs, revenue + category charts, recent orders,
 * pipeline, top products and low stock — all from GET /summary.
 */
import { api } from "./api.js";
import {
  $, $$, html, raw, fmt, setHTML, skeleton, errorState, readQuery, writeQuery,
  statusBadge, avatar, deltaBadge, ORDER_STATUS, chartTheme, onThemeChange, BRAND, emptyState,
} from "./utils.js";

const DEFAULTS = { range: "30d" };
const state = readQuery(DEFAULTS);
const RANGE_LABELS = { "7d": "last 7 days", "30d": "last 30 days", "90d": "last 90 days", "12m": "last 12 months" };
const charts = { revenue: null, category: null };
let lastSummary = null;

// ---------------------------------------------------------------------------
// Renderers
// ---------------------------------------------------------------------------
const KPI_CARDS = [
  { key: "revenue", label: "Revenue", icon: "cash-coin", color: "indigo", format: fmt.money },
  { key: "orders", label: "Orders", icon: "bag-check", color: "teal", format: fmt.number },
  { key: "avgOrderValue", label: "Avg. order value", icon: "receipt", color: "amber", format: fmt.money },
  { key: "conversionRate", label: "Conversion rate", icon: "graph-up-arrow", color: "pink", format: (v) => fmt.percent(v, 2) },
];

function renderKpis(summary) {
  const cards = KPI_CARDS.map(({ key, label, icon, color, format }) => {
    const k = summary.kpis[key];
    const foot = k.delta === null ? "No data for the previous period" : html`vs. ${format(k.previous)} previous period`;
    return html`<div class="col-6 col-xl-3">
        <div class="card sp-kpi">
          <div class="card-body">
            <div class="sp-kpi-top">
              <div class="stats-icon ${color}"><i class="bi bi-${icon}"></i></div>
              ${deltaBadge(k.delta)}
            </div>
            <div>
              <p class="sp-kpi-label">${label}</p>
              <p class="sp-kpi-value">${format(k.value)}</p>
            </div>
            <div class="sp-kpi-foot d-none d-sm-block">${foot}</div>
          </div>
        </div>
      </div>`;
  });
  setHTML("#kpis", html`${cards}`);
}

function kpiSkeleton() {
  setHTML(
    "#kpis",
    html`${KPI_CARDS.map(
      () => html`<div class="col-6 col-xl-3"><div class="card sp-kpi"><div class="card-body">${skeleton(3)}</div></div></div>`
    )}`
  );
}

function revenueOptions(summary) {
  const monthly = summary.granularity === "month";
  const labels = summary.series.map((b) =>
    monthly
      ? new Date(`${b.key}-01T00:00:00Z`).toLocaleDateString("en-US", { month: "short", timeZone: "UTC" }) + (b.partial ? " (MTD)" : "")
      : new Date(`${b.key}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })
  );
  const base = chartTheme();
  // Daily: revenue (area, left axis) + order count (line, right axis).
  // Monthly: revenue (columns) vs. target (dashed line) on one shared money axis.
  const series = monthly
    ? [
        { name: "Revenue", type: "column", data: summary.series.map((b) => b.revenue) },
        { name: "Target", type: "line", data: summary.series.map((b) => b.target) },
      ]
    : [
        { name: "Revenue", type: "area", data: summary.series.map((b) => b.revenue) },
        { name: "Orders", type: "line", data: summary.series.map((b) => b.orders) },
      ];

  return {
    ...base,
    chart: { ...base.chart, height: 320, type: "line", zoom: { enabled: false } },
    series,
    labels,
    colors: monthly ? [BRAND.primary, BRAND.amber] : [BRAND.primary, BRAND.teal],
    stroke: { width: monthly ? [0, 2.5] : [2.5, 2], curve: "smooth", dashArray: monthly ? [0, 6] : [0, 0] },
    fill: monthly ? { opacity: [0.9, 1] } : { type: ["gradient", "solid"], gradient: { opacityFrom: 0.35, opacityTo: 0.02 } },
    plotOptions: { bar: { columnWidth: "55%", borderRadius: 6 } },
    dataLabels: { enabled: false },
    markers: { size: 0, hover: { size: 4 } },
    legend: { position: "top", horizontalAlign: "right" },
    xaxis: {
      categories: labels,
      tickAmount: monthly ? undefined : Math.min(10, labels.length),
      labels: { rotate: 0, hideOverlappingLabels: true },
      axisBorder: { show: false },
      axisTicks: { show: false },
    },
    yaxis: monthly
      ? { min: 0, labels: { formatter: (v) => fmt.moneyCompact(v) } }
      : [
          { min: 0, labels: { formatter: (v) => fmt.moneyCompact(v) } },
          { min: 0, opposite: true, labels: { formatter: (v) => Math.round(v) } },
        ],
    tooltip: {
      ...base.tooltip,
      shared: true,
      intersect: false,
      y: {
        formatter: (v, { seriesIndex }) =>
          v === null || v === undefined ? "—" : !monthly && seriesIndex === 1 ? `${v} orders` : fmt.money(v),
      },
    },
    noData: { text: "No orders in this period" },
  };
}

function renderRevenue(summary) {
  const total = summary.series.reduce((s, b) => s + b.revenue, 0);
  const caption = summary.granularity === "month"
    ? "Monthly revenue against target (the current month is month-to-date, with a pro-rated target)"
    : `${fmt.money(total)} over the ${RANGE_LABELS[summary.range]}, by day`;
  setHTML("#revenue-caption", html`${caption}`);
  charts.revenue?.destroy();
  setHTML("#revenue-chart", "");
  charts.revenue = new ApexCharts($("#revenue-chart"), revenueOptions(summary));
  charts.revenue.render();
}

function renderCategories(summary) {
  const cats = summary.categories.filter((c) => c.revenue > 0).sort((a, b) => b.revenue - a.revenue);
  const total = cats.reduce((s, c) => s + c.revenue, 0);
  charts.category?.destroy();
  setHTML("#category-chart", "");
  if (!cats.length) {
    setHTML("#category-chart", emptyState("No sales in this period"));
    setHTML("#category-legend", "");
    return;
  }
  const base = chartTheme();
  charts.category = new ApexCharts($("#category-chart"), {
    ...base,
    chart: { ...base.chart, type: "donut", height: 240 },
    series: cats.map((c) => c.revenue),
    labels: cats.map((c) => c.name),
    colors: cats.map((c) => c.color),
    legend: { show: false },
    dataLabels: { enabled: false },
    stroke: { width: 2, colors: [getComputedStyle(document.body).backgroundColor] },
    plotOptions: {
      pie: {
        donut: {
          size: "72%",
          labels: {
            show: true,
            total: { show: true, label: "Product sales", formatter: () => fmt.moneyCompact(total) },
            value: { formatter: (v) => fmt.moneyCompact(Number(v)) },
          },
        },
      },
    },
    tooltip: { ...base.tooltip, y: { formatter: (v) => `${fmt.money(v)} (${((v / total) * 100).toFixed(1)}%)` } },
  });
  charts.category.render();

  setHTML(
    "#category-legend",
    html`${cats.map(
      (c) => html`<li>
          <span class="sp-dot" style="background:${c.color}"></span>
          <span>${c.name}</span>
          <span class="text-muted small">${fmt.number(c.units)} units</span>
          <span class="sp-legend-value">${fmt.percent((c.revenue / total) * 100)}</span>
        </li>`
    )}`
  );
}

function renderRecentOrders(summary) {
  const rows = summary.recentOrders.map(
    (o) => html`<tr data-href="orders.html?id=${encodeURIComponent(o.id)}" tabindex="0">
        <td>
          <a href="orders.html?id=${encodeURIComponent(o.id)}" class="fw-bold">${o.id}</a>
          <div class="d-sm-none small text-muted">${o.customer.name}</div>
        </td>
        <td class="d-none d-sm-table-cell">
          <div class="sp-person">
            ${avatar(o.customer, "sm")}
            <div class="sp-person-name">${o.customer.name}</div>
          </div>
        </td>
        <td class="d-none d-md-table-cell text-muted">${fmt.relative(o.placedAt, summary.now)}</td>
        <td class="d-none d-xxl-table-cell">${o.channel}</td>
        <td>${statusBadge(o.status, { responsive: true })}</td>
        <td class="sp-num fw-bold">${fmt.money(o.total)}</td>
      </tr>`
  );
  setHTML(
    "#recent-orders",
    html`<div class="table-responsive">
      <table class="table sp-table">
        <thead><tr>
          <th scope="col">Order</th><th scope="col" class="d-none d-sm-table-cell">Customer</th>
          <th scope="col" class="d-none d-md-table-cell">Placed</th>
          <th scope="col" class="d-none d-xxl-table-cell">Channel</th>
          <th scope="col">Status</th><th scope="col" class="sp-num">Total</th>
        </tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`
  );
  // Whole row is clickable (keyboard too), the link stays for semantics.
  $$("#recent-orders tr[data-href]").forEach((tr) => {
    const go = (e) => {
      if (e.target.closest("a")) return;
      location.href = tr.dataset.href;
    };
    tr.addEventListener("click", go);
    tr.addEventListener("keydown", (e) => e.key === "Enter" && go(e));
  });
}

const CHANNEL_META = {
  Web: { icon: "globe2", color: BRAND.primary },
  "Mobile App": { icon: "phone", color: BRAND.teal },
  Marketplace: { icon: "shop", color: BRAND.amber },
};

function renderChannels(summary) {
  const entries = Object.entries(summary.channels).sort((a, b) => b[1] - a[1]);
  const total = entries.reduce((s, [, n]) => s + n, 0);
  if (!total) return setHTML("#channels", emptyState("No orders in this period"));
  setHTML(
    "#channels",
    html`<div class="row g-3">${entries.map(([name, count]) => {
      const meta = CHANNEL_META[name] ?? { icon: "bag", color: BRAND.muted };
      const share = (count / total) * 100;
      return html`<div class="col-12 col-md-4">
          <div class="sp-rank-row d-flex align-items-center gap-2 mb-2">
            <span class="sp-cat-icon" style="--sp-cat:${meta.color}"><i class="bi bi-${meta.icon}"></i></span>
            <div>
              <div class="fw-bold">${name}</div>
              <small class="text-muted">${fmt.number(count)} orders</small>
            </div>
            <span class="ms-auto fw-bold">${fmt.percent(share, 0)}</span>
          </div>
          <div class="progress sp-progress" role="progressbar" aria-label="${name} share of orders" aria-valuenow="${Math.round(share)}" aria-valuemin="0" aria-valuemax="100">
            <div class="progress-bar" style="width:${share.toFixed(1)}%;background:${meta.color}"></div>
          </div>
        </div>`;
    })}</div>`
  );
}

function renderPipeline(summary) {
  setHTML(
    "#pipeline",
    html`<div class="sp-pipeline">${summary.pipeline.map(({ status, count }) => {
      const meta = ORDER_STATUS[status];
      return html`<a class="sp-pipe text-decoration-none" href="orders.html?status=${status}">
          <i class="bi bi-${meta.icon} text-${meta.color}"></i>
          <span class="sp-pipe-count">${count}</span>
          <span class="sp-pipe-label">${status}</span>
        </a>`;
    })}</div>`
  );
}

function renderTopProducts(summary) {
  if (!summary.topProducts.length) return setHTML("#top-products", emptyState("No sales in this period"));
  const max = summary.topProducts[0].revenue;
  setHTML(
    "#top-products",
    html`<ul class="sp-rank-list">${summary.topProducts.map(
      (p) => html`<li>
          <div class="sp-rank-row">
            <span class="sp-cat-icon" style="--sp-cat:${p.category.color}"><i class="bi bi-${p.category.icon}"></i></span>
            <div class="text-truncate">
              <div class="sp-rank-name">${p.name}</div>
              <small class="text-muted">${fmt.number(p.units)} sold</small>
            </div>
            <span class="sp-rank-value">${fmt.money(p.revenue)}</span>
          </div>
          <div class="progress" role="progressbar" aria-label="${p.name} share of top seller" aria-valuenow="${Math.round((p.revenue / max) * 100)}" aria-valuemin="0" aria-valuemax="100">
            <div class="progress-bar" style="width:${((p.revenue / max) * 100).toFixed(1)}%;background:${p.category.color}"></div>
          </div>
        </li>`
    )}</ul>`
  );
}

function renderLowStock(summary) {
  if (!summary.lowStock.length) return setHTML("#low-stock", emptyState("All products are well stocked"));
  setHTML(
    "#low-stock",
    html`<ul class="sp-rank-list">${summary.lowStock.map(
      (p) => html`<li>
          <div class="sp-rank-row mb-0">
            <span class="sp-cat-icon" style="--sp-cat:${p.category.color}"><i class="bi bi-${p.category.icon}"></i></span>
            <div class="text-truncate">
              <div class="sp-rank-name">${p.name}</div>
              <small class="text-muted">${p.sku} &middot; reorder at ${p.reorderLevel}</small>
            </div>
            <span class="sp-rank-value">${p.stock === 0
              ? html`<span class="badge sp-badge sp-badge-danger">Out of stock</span>`
              : html`<span class="badge sp-badge sp-badge-warning">${p.stock} left</span>`}</span>
          </div>
        </li>`
    )}</ul>`
  );
}

// ---------------------------------------------------------------------------
// Data flow
// ---------------------------------------------------------------------------
function render(summary) {
  lastSummary = summary;
  const { from, to } = summary.period;
  setHTML("#period-label", html`${fmt.date(from)} – ${fmt.date(to)} ${raw("&middot;")} ${RANGE_LABELS[summary.range]}`);
  renderKpis(summary);
  renderRevenue(summary);
  renderCategories(summary);
  renderRecentOrders(summary);
  renderChannels(summary);
  renderPipeline(summary);
  renderTopProducts(summary);
  renderLowStock(summary);
}

const SECONDARY = ["#recent-orders", "#channels", "#pipeline", "#top-products", "#low-stock", "#category-legend"];
let requestId = 0;

/** One GET /summary feeds every widget on the page. */
async function refresh() {
  const id = ++requestId; // responses from superseded requests are ignored
  $$("#range-picker [data-range]").forEach((b) => {
    const active = b.dataset.range === state.range;
    b.classList.toggle("active", active);
    b.setAttribute("aria-pressed", active);
  });

  charts.revenue?.destroy();
  charts.category?.destroy();
  charts.revenue = charts.category = null;
  kpiSkeleton();
  setHTML("#revenue-chart", skeleton(8));
  setHTML("#category-chart", skeleton(5));
  SECONDARY.forEach((sel) => setHTML(sel, skeleton(3)));
  $("#refresh").disabled = true;

  try {
    const summary = await api.getSummary(state.range);
    if (id !== requestId) return;
    render(summary);
  } catch (err) {
    if (id !== requestId) return;
    console.error(err);
    lastSummary = null;
    setHTML("#period-label", "Data unavailable");
    setHTML("#kpis", "");
    setHTML("#category-chart", "");
    SECONDARY.forEach((sel) => setHTML(sel, '<p class="text-muted small mb-0">Unavailable</p>'));
    setHTML("#revenue-chart", errorState(err));
    $("#revenue-chart [data-retry]").addEventListener("click", refresh);
  } finally {
    if (id === requestId) $("#refresh").disabled = false;
  }
}

$("#range-picker").addEventListener("click", (e) => {
  const btn = e.target.closest("[data-range]");
  if (!btn || btn.dataset.range === state.range) return;
  state.range = btn.dataset.range;
  writeQuery(state, DEFAULTS);
  refresh();
});
$("#refresh").addEventListener("click", refresh);

setHTML("#api-mode", api.mode === "mock" ? html`<i class="bi bi-database"></i> Mock API` : html`<i class="bi bi-cloud"></i> Live API`);

// Charts read colours at creation time, so rebuild them when the theme flips.
onThemeChange(() => {
  if (!lastSummary) return;
  renderRevenue(lastSummary);
  renderCategories(lastSummary);
});

refresh();
