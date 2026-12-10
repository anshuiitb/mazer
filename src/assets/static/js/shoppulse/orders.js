/**
 * Orders page (orders.html): server-style list with search, filters, sorting
 * and pagination via GET /orders, plus a detail modal via GET /orders/:id.
 * Every filter lives in the URL, so a filtered view can be bookmarked or shared.
 */
import { api } from "./api.js";
import {
  $, html, raw, fmt, setHTML, skeleton, errorState, emptyState, debounce,
  readQuery, writeQuery, statusBadge, avatar, ORDER_STATUS, downloadCSV,
} from "./utils.js";

const DEFAULTS = { q: "", status: "", channel: "", sort: "placedAt", dir: "desc", page: 1, pageSize: 10, id: "" };
const state = readQuery(DEFAULTS);
let lastResult = null;
let requestId = 0;

const COLUMNS = [
  { key: "id", label: "Order", sortable: true },
  // On phones the customer name moves under the order ID (see renderTable).
  { key: "customer", label: "Customer", sortable: true, className: "d-none d-sm-table-cell" },
  { key: "placedAt", label: "Placed", sortable: true, className: "d-none d-md-table-cell" },
  { key: "channel", label: "Channel", className: "d-none d-lg-table-cell" },
  { key: "items", label: "Items", className: "d-none d-xl-table-cell sp-num" },
  { key: "status", label: "Status", sortable: true },
  { key: "total", label: "Total", sortable: true, className: "sp-num" },
];

// ---------------------------------------------------------------------------
// List
// ---------------------------------------------------------------------------
function syncControls() {
  $("#search").value = state.q;
  $("#channel").value = state.channel;
  $("#page-size").value = String(state.pageSize);
}

function renderStatusFilter(counts) {
  const options = [["", "All", counts.all ?? 0], ...Object.keys(ORDER_STATUS).map((s) => [s, s, counts[s] ?? 0])];
  setHTML(
    "#status-filter",
    html`${options.map(
      ([value, label, count]) => html`<button type="button" class="btn ${state.status === value ? "active" : ""}"
          data-status="${value}" aria-pressed="${state.status === value}">${label}<span class="sp-count">${fmt.number(count)}</span></button>`
    )}`
  );
}

function sortHeader(col) {
  if (!col.sortable) return html`<th scope="col" class="${col.className ?? ""}">${col.label}</th>`;
  const active = state.sort === col.key;
  const icon = !active ? "arrow-down-up" : state.dir === "asc" ? "sort-up" : "sort-down";
  const aria = active ? (state.dir === "asc" ? "ascending" : "descending") : "none";
  return html`<th scope="col" class="${col.className ?? ""}" aria-sort="${aria}">
      <button type="button" class="sp-sort ${active ? "active" : ""}" data-sort="${col.key}">${col.label}<i class="bi bi-${icon}"></i></button>
    </th>`;
}

function renderTable(result) {
  if (!result.items.length) {
    setHTML("#orders-table", emptyState("No orders match these filters", "Try a different search or clear the status filter."));
    return;
  }
  const rows = result.items.map(
    (o) => html`<tr data-order-id="${o.id}" tabindex="0" aria-label="Open order ${o.id}">
        <td>
          <span class="fw-bold text-primary">${o.id}</span>
          <div class="d-sm-none small text-muted">${o.customer.name}</div>
        </td>
        <td class="d-none d-sm-table-cell">
          <div class="sp-person">
            ${avatar(o.customer, "sm")}
            <div class="text-truncate">
              <div class="sp-person-name">${o.customer.name}</div>
              <div class="sp-person-sub d-none d-sm-block">${o.customer.email}</div>
            </div>
          </div>
        </td>
        <td class="d-none d-md-table-cell">${fmt.dateTime(o.placedAt)}</td>
        <td class="d-none d-lg-table-cell">${o.channel}</td>
        <td class="d-none d-xl-table-cell sp-num">${o.itemCount}</td>
        <td>${statusBadge(o.status, { responsive: true })}</td>
        <td class="sp-num fw-bold">${fmt.money(o.total)}</td>
      </tr>`
  );
  setHTML(
    "#orders-table",
    html`<div class="table-responsive">
      <table class="table sp-table">
        <thead><tr>${COLUMNS.map(sortHeader)}</tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`
  );
}

/** Page numbers with ellipses: 1 … 4 5 [6] 7 8 … 20 */
function pageList(current, pages) {
  const set = new Set([1, pages, current - 1, current, current + 1].filter((p) => p >= 1 && p <= pages));
  if (current <= 3) [2, 3, 4].forEach((p) => p <= pages && set.add(p));
  if (current >= pages - 2) [pages - 1, pages - 2, pages - 3].forEach((p) => p >= 1 && set.add(p));
  const sorted = [...set].sort((a, b) => a - b);
  return sorted.flatMap((p, i) => (i && p - sorted[i - 1] > 1 ? ["…", p] : [p]));
}

function renderFoot(result) {
  if (!result.total) return setHTML("#orders-foot", "");
  const from = (result.page - 1) * result.pageSize + 1;
  const to = Math.min(result.page * result.pageSize, result.total);
  const item = (label, page, { disabled = false, active = false, aria } = {}) =>
    html`<li class="page-item ${disabled ? "disabled" : ""} ${active ? "active" : ""}">
        <button type="button" class="page-link" data-page="${page}" ${raw(disabled ? "disabled" : "")}
          ${raw(active ? 'aria-current="page"' : "")} aria-label="${aria ?? `Page ${page}`}">${label}</button>
      </li>`;
  setHTML(
    "#orders-foot",
    html`<span>Showing <strong>${from}–${to}</strong> of <strong>${fmt.number(result.total)}</strong> orders</span>
      <nav aria-label="Orders pages">
        <ul class="pagination pagination-primary pagination-sm">
          ${item(raw('<i class="bi bi-chevron-left"></i>'), result.page - 1, { disabled: result.page === 1, aria: "Previous page" })}
          ${pageList(result.page, result.pages).map((p) =>
            p === "…"
              ? html`<li class="page-item disabled d-none d-sm-block"><span class="page-link">…</span></li>`
              : item(p, p, { active: p === result.page })
          )}
          ${item(raw('<i class="bi bi-chevron-right"></i>'), result.page + 1, { disabled: result.page === result.pages, aria: "Next page" })}
        </ul>
      </nav>`
  );
}

async function refresh() {
  const id = ++requestId;
  writeQuery(state, DEFAULTS);
  if (!lastResult) setHTML("#orders-table", skeleton(8));
  $("#orders-table").style.opacity = lastResult ? "0.55" : "";
  $("#export-csv").disabled = true;
  try {
    const { id: _ignored, ...params } = state;
    const result = await api.getOrders(params);
    if (id !== requestId) return;
    lastResult = result;
    state.page = result.page; // the API clamps out-of-range pages
    writeQuery(state, DEFAULTS);
    renderStatusFilter(result.statusCounts);
    renderTable(result);
    renderFoot(result);
    setHTML(
      "#orders-summary",
      html`${fmt.number(result.total)} orders ${raw("&middot;")} ${fmt.money(result.totalRevenue)} revenue (excl. cancelled &amp; refunded)`
    );
    $("#export-csv").disabled = !result.total;
  } catch (err) {
    if (id !== requestId) return;
    console.error(err);
    lastResult = null;
    setHTML("#orders-table", errorState(err));
    setHTML("#orders-foot", "");
    $("#orders-table [data-retry]").addEventListener("click", refresh);
  } finally {
    if (id === requestId) $("#orders-table").style.opacity = "";
  }
}

// ---------------------------------------------------------------------------
// Detail modal
// ---------------------------------------------------------------------------
const FLOW = ["Pending", "Processing", "Shipped", "Delivered"];

function timeline(status) {
  if (!FLOW.includes(status)) {
    const meta = ORDER_STATUS[status];
    return html`<div class="alert alert-light-${meta.color === "secondary" ? "secondary" : "danger"} d-flex align-items-center gap-2 mb-0">
        <i class="bi bi-${meta.icon}"></i>This order was ${status.toLowerCase()}.</div>`;
  }
  const reached = FLOW.indexOf(status);
  return html`<div class="sp-pipeline" style="grid-template-columns:repeat(4,1fr)">${FLOW.map((step, i) => {
    const meta = ORDER_STATUS[step];
    const done = i <= reached;
    return html`<div class="sp-pipe ${done ? "" : "opacity-50"}">
        <i class="bi bi-${done ? meta.icon : "circle"} ${done ? `text-${meta.color}` : ""}"></i>
        <span class="sp-pipe-label d-block">${step}</span>
      </div>`;
  })}</div>`;
}

function renderOrder(order) {
  $("#order-modal-title").textContent = `Order ${order.id}`;
  setHTML(
    "#order-modal-body",
    html`<div class="d-flex flex-wrap justify-content-between gap-3 mb-3">
        <div>
          <div class="text-muted small">Placed ${fmt.dateTime(order.placedAt)} UTC</div>
          <div class="mt-1">${statusBadge(order.status)} <span class="badge sp-badge sp-badge-secondary ms-1">${order.channel}</span>
            <span class="badge sp-badge sp-badge-secondary ms-1">${order.payment}</span></div>
        </div>
        <a class="sp-person text-decoration-none" href="customers.html?id=${encodeURIComponent(order.customer.id)}">
          ${avatar(order.customer)}
          <div>
            <div class="sp-person-name">${order.customer.name}</div>
            <div class="sp-person-sub">${order.customer.city}, ${order.customer.country} ${raw("&middot;")} ${order.customer.ordersCount} orders</div>
          </div>
        </a>
      </div>
      ${timeline(order.status)}
      <h6 class="mt-4 mb-2">Items</h6>
      <div class="sp-order-lines">${order.items.map(
        (it) => html`<div class="sp-line">
            <span class="sp-cat-icon" style="--sp-cat:${it.category.color}"><i class="bi bi-${it.category.icon}"></i></span>
            <div class="flex-grow-1 text-truncate">
              <div class="fw-bold">${it.name}</div>
              <small class="text-muted">${it.sku} ${raw("&middot;")} ${it.qty} × ${fmt.money(it.price)}</small>
            </div>
            <span class="fw-bold">${fmt.money(it.lineTotal)}</span>
          </div>`
      )}</div>
      <dl class="row sp-totals mt-3 mb-0 ms-auto" style="max-width:320px">
        <dt class="col-7">Subtotal</dt><dd class="col-5">${fmt.money(order.subtotal)}</dd>
        ${order.discount ? html`<dt class="col-7">Discount</dt><dd class="col-5 text-success">−${fmt.money(order.discount)}</dd>` : ""}
        <dt class="col-7">Shipping</dt><dd class="col-5">${order.shipping ? fmt.money(order.shipping) : "Free"}</dd>
        <dt class="col-7 sp-grand">Total</dt><dd class="col-5 sp-grand">${fmt.money(order.total)}</dd>
      </dl>`
  );
}

const modalEl = $("#order-modal");
// Created on first use so this module does not depend on script load order.
const modal = () => bootstrap.Modal.getOrCreateInstance(modalEl);

async function openOrder(orderId) {
  state.id = orderId;
  writeQuery(state, DEFAULTS);
  $("#order-modal-title").textContent = `Order ${orderId}`;
  setHTML("#order-modal-body", skeleton(6));
  modal().show();
  try {
    const order = await api.getOrder(orderId);
    if (state.id === orderId) renderOrder(order);
  } catch (err) {
    if (state.id !== orderId) return;
    setHTML("#order-modal-body", errorState(err, { compact: true }));
    $("#order-modal-body [data-retry]")?.addEventListener("click", () => openOrder(orderId));
  }
}

modalEl.addEventListener("hidden.bs.modal", () => {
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
    state.page = 1;
    refresh();
  }, 250)
);
$("#channel").addEventListener("change", (e) => {
  state.channel = e.target.value;
  state.page = 1;
  refresh();
});
$("#page-size").addEventListener("change", (e) => {
  state.pageSize = Number(e.target.value);
  state.page = 1;
  refresh();
});
$("#status-filter").addEventListener("click", (e) => {
  const btn = e.target.closest("[data-status]");
  if (!btn) return;
  state.status = btn.dataset.status;
  state.page = 1;
  refresh();
});
$("#orders-table").addEventListener("click", (e) => {
  const sortBtn = e.target.closest("[data-sort]");
  if (sortBtn) {
    const key = sortBtn.dataset.sort;
    // New column: sensible first direction (text A→Z, numbers/dates high→low).
    state.dir = state.sort === key ? (state.dir === "asc" ? "desc" : "asc") : ["id", "customer", "status"].includes(key) ? "asc" : "desc";
    state.sort = key;
    state.page = 1;
    refresh();
    return;
  }
  const row = e.target.closest("tr[data-order-id]");
  if (row) openOrder(row.dataset.orderId);
});
$("#orders-table").addEventListener("keydown", (e) => {
  const row = e.target.closest("tr[data-order-id]");
  if (row && (e.key === "Enter" || e.key === " ")) {
    e.preventDefault();
    openOrder(row.dataset.orderId);
  }
});
$("#orders-foot").addEventListener("click", (e) => {
  const btn = e.target.closest("[data-page]");
  if (!btn || btn.disabled) return;
  state.page = Number(btn.dataset.page);
  refresh();
  $("#orders-table").scrollIntoView({ behavior: "smooth", block: "start" });
});
$("#export-csv").addEventListener("click", () => {
  if (!lastResult) return;
  const rows = [
    ["Order ID", "Placed (UTC)", "Customer", "Email", "Channel", "Payment", "Items", "Status", "Total (USD)"],
    ...lastResult.exportRows.map((o) => [o.id, o.placedAt, o.customer.name, o.customer.email, o.channel, o.payment, o.itemCount, o.status, o.total.toFixed(2)]),
  ];
  const suffix = [state.status, state.channel, state.q].filter(Boolean).join("-").replace(/[^\w-]+/g, "_");
  downloadCSV(`shoppulse-orders${suffix ? `-${suffix}` : ""}.csv`, rows);
});

syncControls();
refresh();
if (state.id) openOrder(state.id);
