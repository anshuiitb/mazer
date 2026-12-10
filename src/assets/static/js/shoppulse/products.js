/**
 * Products page (products.html): inventory totals and a filterable product
 * table via GET /products. Stock status, margin and days of cover are derived
 * by the API from the catalogue and order history.
 */
import { api } from "./api.js";
import { $, html, fmt, setHTML, skeleton, errorState, emptyState, debounce, readQuery, writeQuery } from "./utils.js";

const DEFAULTS = { q: "", category: "", stock: "", sort: "revenue" };
const state = readQuery(DEFAULTS);
let requestId = 0;
let categoriesFilled = false;

const STOCK = {
  in: { label: "In stock", color: "success" },
  low: { label: "Low stock", color: "warning" },
  out: { label: "Out of stock", color: "danger" },
};

function renderTotals(t) {
  const tiles = [
    { label: "Products", value: fmt.number(t.skus), icon: "box-seam", color: "indigo", href: "products.html" },
    { label: "Inventory value (cost)", value: fmt.money(t.inventoryValue), icon: "cash-stack", color: "teal" },
    { label: "Low stock", value: fmt.number(t.low), icon: "exclamation-triangle", color: "amber", href: "products.html?stock=low" },
    { label: "Out of stock", value: fmt.number(t.out), icon: "x-octagon", color: "pink", href: "products.html?stock=out" },
  ];
  setHTML(
    "#inventory-totals",
    html`${tiles.map(
      (t) => html`<div class="col-6 col-xl-3">
          <div class="card sp-kpi">
            <div class="card-body">
              <div class="sp-kpi-top">
                <div class="stats-icon ${t.color}"><i class="bi bi-${t.icon}"></i></div>
                ${t.href ? html`<a href="${t.href}" class="small fw-bold">View</a>` : ""}
              </div>
              <div>
                <p class="sp-kpi-label">${t.label}</p>
                <p class="sp-kpi-value">${t.value}</p>
              </div>
            </div>
          </div>
        </div>`
    )}`
  );
}

function stars(rating) {
  return html`<span class="sp-rating" title="${rating.toFixed(1)} out of 5">
      <i class="bi bi-star-fill"></i> ${rating.toFixed(1)}</span>`;
}

function stockCell(p) {
  const meta = STOCK[p.stockStatus];
  // Bar is scaled to 4× the reorder level, so "full" means comfortably stocked.
  const pct = Math.min(100, (p.stock / (p.reorderLevel * 4)) * 100);
  const cover = p.daysOfCover === null ? "no recent sales" : p.stock === 0 ? "restock now" : p.daysOfCover > 90 ? "90+ days of cover" : `~${p.daysOfCover} days of cover`;
  return html`<div class="sp-stock">
      <div class="d-flex justify-content-between gap-2">
        <span class="fw-bold">${fmt.number(p.stock)}</span>
        <span class="badge sp-badge sp-badge-${meta.color}">${meta.label}</span>
      </div>
      <div class="progress sp-progress" role="progressbar" aria-label="Stock level" aria-valuenow="${Math.round(pct)}" aria-valuemin="0" aria-valuemax="100">
        <div class="progress-bar bg-${meta.color}" style="width:${pct.toFixed(0)}%"></div>
      </div>
      <small>${cover}</small>
    </div>`;
}

function renderTable(result) {
  if (!result.items.length) {
    setHTML("#products-table", emptyState("No products match", "Try another search or filter."));
    return;
  }
  setHTML(
    "#products-table",
    html`<div class="table-responsive">
      <table class="table sp-table">
        <thead><tr>
          <th scope="col">Product</th>
          <th scope="col" class="sp-num">Price</th>
          <th scope="col" class="sp-num d-none d-lg-table-cell">Margin</th>
          <th scope="col">Stock</th>
          <th scope="col" class="sp-num d-none d-md-table-cell">Sold (30d)</th>
          <th scope="col" class="sp-num d-none d-xl-table-cell">Revenue</th>
          <th scope="col" class="d-none d-sm-table-cell">Rating</th>
        </tr></thead>
        <tbody>${result.items.map(
          (p) => html`<tr>
              <td>
                <div class="sp-person">
                  <span class="sp-cat-icon sp-cat-icon-lg" style="--sp-cat:${p.category.color}"><i class="bi bi-${p.category.icon}"></i></span>
                  <div class="text-truncate">
                    <div class="sp-person-name text-truncate">${p.name}</div>
                    <div class="sp-person-sub">${p.sku} · ${p.category.name}</div>
                  </div>
                </div>
              </td>
              <td class="sp-num fw-bold">${fmt.money(p.price)}</td>
              <td class="sp-num d-none d-lg-table-cell">${fmt.percent(p.margin, 0)}</td>
              <td>${stockCell(p)}</td>
              <td class="sp-num d-none d-md-table-cell">${fmt.number(p.unitsSold30d)}</td>
              <td class="sp-num d-none d-xl-table-cell">${fmt.money(p.revenue)}</td>
              <td class="d-none d-sm-table-cell">${stars(p.rating)}<div class="small text-muted">${fmt.number(p.reviews)} reviews</div></td>
            </tr>`
        )}</tbody>
      </table>
    </div>`
  );
}

async function refresh() {
  const id = ++requestId;
  writeQuery(state, DEFAULTS);
  setHTML("#products-table", skeleton(8));
  try {
    const result = await api.getProducts(state);
    if (id !== requestId) return;
    if (!categoriesFilled) {
      // Category options come from the data, not hard-coded markup.
      $("#category").insertAdjacentHTML(
        "beforeend",
        String(html`${result.categories.map((c) => html`<option value="${c.id}">${c.name}</option>`)}`)
      );
      $("#category").value = state.category;
      categoriesFilled = true;
    }
    renderTotals(result.totals);
    renderTable(result);
  } catch (err) {
    if (id !== requestId) return;
    console.error(err);
    setHTML("#products-table", errorState(err));
    $("#products-table [data-retry]").addEventListener("click", refresh);
  }
}

$("#search").addEventListener(
  "input",
  debounce((e) => {
    state.q = e.target.value.trim();
    refresh();
  }, 250)
);
for (const key of ["category", "stock", "sort"]) {
  $(`#${key}`).addEventListener("change", (e) => {
    state[key] = e.target.value;
    refresh();
  });
}

$("#search").value = state.q;
$("#stock").value = state.stock;
$("#sort").value = state.sort;
refresh();
