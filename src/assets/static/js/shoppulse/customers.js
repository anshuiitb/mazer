/**
 * Customers page (customers.html): searchable, segment-filtered card grid via
 * GET /customers and a profile panel (Bootstrap offcanvas) via GET /customers/:id.
 * Segments are derived by the API from order history (see api.js).
 */
import { api } from "./api.js";
import {
  $, html, raw, fmt, setHTML, skeleton, errorState, emptyState, debounce,
  readQuery, writeQuery, avatar, segmentBadge, statusBadge, SEGMENT,
} from "./utils.js";

const DEFAULTS = { q: "", segment: "", sort: "spent", id: "" };
const state = readQuery(DEFAULTS);
let requestId = 0;
let dataNow = null; // the dataset's "today", for relative dates

const SEGMENT_HELP = {
  VIP: "Top 15% by lifetime spend",
  Loyal: "20+ orders",
  New: "Joined in the last 60 days",
  "At risk": "No order in 90+ days",
  Occasional: "Everyone else",
};

function renderSegments(counts) {
  const options = [["", "All", counts.all ?? 0], ...Object.keys(SEGMENT).map((s) => [s, s, counts[s] ?? 0])];
  setHTML(
    "#segment-filter",
    html`${options.map(
      ([value, label, count]) => html`<button type="button" class="btn ${state.segment === value ? "active" : ""}"
          data-segment="${value}" aria-pressed="${state.segment === value}" title="${SEGMENT_HELP[value] ?? "All customers"}">
          ${label}<span class="sp-count">${count}</span></button>`
    )}`
  );
}

function renderGrid(result) {
  if (!result.items.length) {
    setHTML("#customer-grid", html`<div class="col-12"><div class="card"><div class="card-body">${emptyState("No customers match", "Try another search or segment.")}</div></div></div>`);
    return;
  }
  setHTML(
    "#customer-grid",
    html`${result.items.map(
      (c) => html`<div class="col-12 col-md-6 col-xxl-4">
          <article class="card sp-customer-card" tabindex="0" role="button" data-customer-id="${c.id}" aria-label="Open profile for ${c.name}">
            <div class="card-body">
              <div class="d-flex align-items-start justify-content-between gap-2">
                <div class="sp-person">
                  ${avatar(c)}
                  <div class="text-truncate">
                    <div class="sp-person-name text-truncate">${c.name}</div>
                    <div class="sp-person-sub"><i class="bi bi-geo-alt"></i> ${c.city}, ${c.country}</div>
                  </div>
                </div>
                ${segmentBadge(c.segment)}
              </div>
              <div class="sp-customer-stats">
                <div><strong>${fmt.moneyCompact(c.totalSpent)}</strong><span>Spent</span></div>
                <div><strong>${c.ordersCount}</strong><span>Orders</span></div>
                <div><strong>${c.lastOrderAt && dataNow ? fmt.ago(c.lastOrderAt, dataNow) : "—"}</strong><span>Last order</span></div>
              </div>
            </div>
          </article>
        </div>`
    )}`
  );
}

async function refresh() {
  const id = ++requestId;
  writeQuery(state, DEFAULTS);
  setHTML("#customer-grid", html`${Array.from({ length: 8 }, () => html`<div class="col-12 col-md-6 col-xxl-4"><div class="card sp-customer-card"><div class="card-body">${skeleton(4)}</div></div></div>`)}`);
  try {
    const { id: _ignored, ...params } = state;
    const result = await api.getCustomers(params);
    if (id !== requestId) return;
    dataNow = result.now;
    renderSegments(result.segmentCounts);
    renderGrid(result);
    const spend = result.items.reduce((s, c) => s + c.totalSpent, 0);
    setHTML("#customers-summary", html`${result.total} customers ${raw("&middot;")} ${fmt.money(spend)} lifetime spend`);
  } catch (err) {
    if (id !== requestId) return;
    console.error(err);
    setHTML("#customer-grid", html`<div class="col-12"><div class="card"><div class="card-body">${errorState(err)}</div></div></div>`);
    $("#customer-grid [data-retry]").addEventListener("click", refresh);
  }
}

// ---------------------------------------------------------------------------
// Profile panel
// ---------------------------------------------------------------------------
const panelEl = $("#customer-panel");
const panel = () => bootstrap.Offcanvas.getOrCreateInstance(panelEl);

function renderProfile(c) {
  $("#customer-panel-title").textContent = c.name;
  setHTML(
    "#customer-panel-body",
    html`<div class="text-center mb-4">
        ${avatar(c, "lg")}
        <h5 class="mt-3 mb-1">${c.name}</h5>
        <div class="text-muted small mb-2">${c.email}</div>
        ${segmentBadge(c.segment)}
      </div>
      <div class="sp-stat-grid mb-4">
        <div><span>Lifetime spend</span><strong>${fmt.money(c.totalSpent)}</strong></div>
        <div><span>Orders</span><strong>${c.ordersCount}</strong></div>
        <div><span>Avg. order</span><strong>${fmt.money(c.avgOrderValue)}</strong></div>
        <div><span>Customer since</span><strong>${fmt.date(c.joined)}</strong></div>
      </div>
      <dl class="row small mb-4">
        <dt class="col-5 text-muted fw-normal">Location</dt><dd class="col-7 text-end">${c.city}, ${c.country}</dd>
        <dt class="col-5 text-muted fw-normal">Favourite category</dt>
        <dd class="col-7 text-end">${c.favoriteCategory
          ? html`<i class="bi bi-${c.favoriteCategory.icon}" style="color:${c.favoriteCategory.color}"></i> ${c.favoriteCategory.name}`
          : "—"}</dd>
        <dt class="col-5 text-muted fw-normal">Last order</dt>
        <dd class="col-7 text-end">${c.lastOrderAt ? fmt.relative(c.lastOrderAt, c.now) : "Never"}</dd>
      </dl>
      <div class="d-flex justify-content-between align-items-center mb-2">
        <h6 class="mb-0">Recent orders</h6>
        <a class="small fw-bold" href="orders.html?q=${encodeURIComponent(c.email)}">See all</a>
      </div>
      ${c.recentOrders.length
        ? html`<div class="list-group list-group-flush">${c.recentOrders.map(
            (o) => html`<a class="list-group-item list-group-item-action d-flex justify-content-between align-items-center gap-2 px-0"
                href="orders.html?id=${encodeURIComponent(o.id)}">
                <div>
                  <div class="fw-bold">${o.id}</div>
                  <small class="text-muted">${fmt.date(o.placedAt)} ${raw("&middot;")} ${o.itemCount} item${o.itemCount === 1 ? "" : "s"}</small>
                </div>
                <div class="text-end">
                  <div class="fw-bold">${fmt.money(o.total)}</div>
                  ${statusBadge(o.status)}
                </div>
              </a>`
          )}</div>`
        : emptyState("No orders yet")}`
  );
}

async function openCustomer(customerId) {
  state.id = customerId;
  writeQuery(state, DEFAULTS);
  setHTML("#customer-panel-body", skeleton(8));
  panel().show();
  try {
    const customer = await api.getCustomer(customerId);
    if (state.id === customerId) renderProfile(customer);
  } catch (err) {
    if (state.id !== customerId) return;
    setHTML("#customer-panel-body", errorState(err, { compact: true }));
    $("#customer-panel-body [data-retry]")?.addEventListener("click", () => openCustomer(customerId));
  }
}

panelEl.addEventListener("hidden.bs.offcanvas", () => {
  state.id = "";
  writeQuery(state, DEFAULTS);
});

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------
$("#search").addEventListener(
  "input",
  debounce((e) => {
    state.q = e.target.value.trim();
    refresh();
  }, 250)
);
$("#sort").addEventListener("change", (e) => {
  state.sort = e.target.value;
  refresh();
});
$("#segment-filter").addEventListener("click", (e) => {
  const btn = e.target.closest("[data-segment]");
  if (!btn) return;
  state.segment = btn.dataset.segment;
  refresh();
});
$("#customer-grid").addEventListener("click", (e) => {
  const card = e.target.closest("[data-customer-id]");
  if (card) openCustomer(card.dataset.customerId);
});
$("#customer-grid").addEventListener("keydown", (e) => {
  const card = e.target.closest("[data-customer-id]");
  if (card && (e.key === "Enter" || e.key === " ")) {
    e.preventDefault();
    openCustomer(card.dataset.customerId);
  }
});

$("#search").value = state.q;
$("#sort").value = state.sort;
refresh();
if (state.id) openCustomer(state.id);
