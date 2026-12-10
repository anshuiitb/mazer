# ShopPulse Admin, a data-driven customization of Mazer

ShopPulse is a sales and inventory admin panel for a fictional electronics store.
It is built on top of [Mazer](https://github.com/zuramai/mazer), the open-source
Bootstrap 5 admin template. Mazer's build system, layout, sidebar and components
are kept. Its static demo dashboard is replaced by four pages that load their
data through an API client: by default a mocked API that reads `data.json`, or a
real backend if you configure one.

| Overview (dark) | Orders: search + filter + sort |
| --- | --- |
| ![Overview](docs/screenshots/overview-dark.jpg) | ![Orders](docs/screenshots/orders-filtered.jpg) |
| **Order detail modal** | **Customer profile panel** |
| ![Order detail](docs/screenshots/order-detail.jpg) | ![Customer profile](docs/screenshots/customer-profile.jpg) |
| **Products & inventory** | **Mobile (375 px, light)** |
| ![Products](docs/screenshots/products.jpg) | <img src="docs/screenshots/mobile-overview.jpg" alt="Mobile overview" width="260"> |

---

## Contents

1. [Quick start](#quick-start)
2. [What changed](#what-changed)
3. [How the data flows](#how-the-data-flows)
4. [The API contract](#the-api-contract)
5. [Pages](#pages)
6. [Theming and responsiveness](#theming-and-responsiveness)
7. [Project structure](#project-structure)
8. [Testing notes](#testing-notes)
9. [Known limitations](#known-limitations)
10. [Credits](#credits)

---

## Quick start

Requirements: **Node.js 18+** (tested on Node 24) and npm.

```bash
npm run setup      # install dependencies (see the note below)
npm run dev        # http://localhost:5173
npm run build      # production build in dist/
```

**Why `npm run setup` instead of `npm install`?** Mazer's dependency tree as
published has two install problems:

- an old peer-dependency conflict, which needs `--legacy-peer-deps`;
- `summernote@0.8.20` runs a broken `postinstall` (`husky install`), which needs
  `--ignore-scripts`. esbuild does need its own install step, so the script runs
  `npm rebuild esbuild` afterwards.

`npm run setup` wraps all of that in one command.

Open the built site with any static server, for example
`npx serve dist` or `python -m http.server -d dist`. Pages fetch `data/data.json`,
so open them over HTTP, not `file://`.

> If you add a new page while `npm run dev` is running, restart the dev server.
> Mazer's `vite.config.js` builds its per-page template variables once, at startup.

### Useful URL switches

| URL | Effect |
| --- | --- |
| `?latency=0` | no simulated network delay |
| `?latency=2000` | slow network: shows the loading skeletons |
| `?mock=fail` | every API call fails: shows the error state and **Try again** |
| `?apiBase=https://api.example.com` | use a real backend instead of the mock |

Every filter on every page is also stored in the URL, for example
`orders.html?status=Shipped&sort=total&page=2` or `customers.html?segment=VIP&id=C019`,
so a view can be bookmarked or shared.

---

## What changed

### New

| Area | Files |
| --- | --- |
| Sample data and its generator | `scripts/generate-data.mjs`, `src/static/data/data.json` |
| API client (mock + HTTP adapters) | `src/assets/static/js/shoppulse/api.js` |
| Shared helpers (formatting, safe HTML, URL state, CSV, theme) | `src/assets/static/js/shoppulse/utils.js` |
| Overview page | `src/index.html`, `src/assets/static/js/shoppulse/dashboard.js` |
| Orders page | `src/orders.html`, `src/assets/static/js/shoppulse/orders.js` |
| Customers page | `src/customers.html`, `src/assets/static/js/shoppulse/customers.js` |
| Products page | `src/products.html`, `src/assets/static/js/shoppulse/products.js` |
| Page styles | `src/assets/scss/pages/shoppulse.scss` |
| Screenshots | `docs/screenshots/` |

### Modified Mazer files

| File | Change |
| --- | --- |
| `src/assets/scss/_variables.scss` | New brand palette: primary `#5b5bd6`, heading/sidebar ink `#26235c`, softer body background, auth-page gradient |
| `src/assets/scss/themes/dark/_variables-dark.scss` | Same primary color in dark mode |
| `src/sidebar-items.json` | New **Store** section (Overview, Orders, Customers, Products); the original menu kept under **Mazer Template** |
| `src/index.html` | Replaced with the ShopPulse overview |
| `src/template-dashboard.html` | The original Mazer dashboard, kept for reference |
| `src/partials/footer.html` | ShopPulse footer that keeps the Mazer credit |
| `src/assets/static/images/logo/logo.svg`, `favicon.svg` | New ShopPulse logo |
| `vite.config.js` | Site title → "ShopPulse Admin" |
| `package.json` | `setup` and `generate-data` scripts; fixed `prettify` quoting so `npm run build` also works on Windows |
| `README.md` | This file. The original is now `README_MAZER.md` |

All other Mazer pages (components, forms, tables, and so on) are unchanged and
still reachable from the sidebar.

---

## How the data flows

```
 data.json ──fetch once──▶ MockAdapter ──┐
                                         ├──▶ api.get(path, params) ──▶ page script ──▶ DOM / ApexCharts
 real REST backend ───────▶ HttpAdapter ─┘          (api.js)            (dashboard.js, orders.js, …)
```

1. **Pages never read `data.json` directly.** Each page script calls the API
   client, for example `api.getOrders({ status: "Shipped", page: 2 })`.
2. **`api.js` picks an adapter.** It uses `HttpAdapter` when an API base URL is
   configured, and `MockAdapter` otherwise.
3. **`MockAdapter` behaves like a server.** It loads `data.json` once, builds
   indexes (customers and products by ID, orders newest first), and answers each
   route with server-side style logic: filtering, sorting, pagination, and
   aggregates such as KPIs and period-over-period deltas. It adds 250–600 ms of
   random latency, so loading states actually appear. Responses are cloned, so a
   page cannot change the in-memory "database".
4. **Every page handles three states:**
   - *Loading*: Bootstrap 5 `placeholder-glow` skeletons.
   - *Error*: a message and a working **Try again** button.
   - *Empty*: a friendly no-results message.
5. **Stale responses are dropped.** Each refresh gets a request ID; if you click
   filters quickly, an older response that arrives late is ignored.
6. **Everything is escaped.** Data goes into the DOM through a small `html`
   tagged template (`utils.js`) that escapes every interpolated value, so
   customer names, search text and similar values can never inject markup.

### Switching to a real backend

```html
<script>
  window.SHOPPULSE_CONFIG = { apiBase: "https://api.example.com" };
</script>
```

Add that before the page scripts, or append `?apiBase=…` to any page URL. The
`HttpAdapter` then sends the same `GET` requests with the same query parameters.
The backend only has to return the JSON shapes described below. The header pill
on the Overview changes from **Mock API** to **Live API**.

### The sample data

`npm run generate-data` (re)creates `src/static/data/data.json` from a seeded
random generator, so the output is the same on every run:

- 18 products in 5 categories, with prices, costs, stock levels and reorder
  levels. Some are deliberately low or out of stock, so those UI states appear.
- 64 customers.
- About 1,450 orders over 365 days, with month-on-month growth, busier weekends,
  a November–December holiday peak, discounts and free shipping over $100. The
  last few days' orders are still pending, processing or shipped.
- Daily visitor counts, used for the conversion rate.
- Monthly revenue targets. The current, partial month is projected to a full
  month before the target is set.

All dates are relative to the dataset's own "now" (`meta.generatedAt`,
2026-12-10), not the viewer's clock, so the dashboard never goes stale.
Change the dataset with `node scripts/generate-data.mjs --seed 7 --anchor 2027-03-31`.

The file is written one record per line. It stays easy to read, and a
regenerated file produces a clean diff.

---

## The API contract

All endpoints are `GET` and return JSON.

| Endpoint | Query parameters | Returns |
| --- | --- | --- |
| `/summary` | `range` = `7d` \| `30d` \| `90d` \| `12m` | `kpis` (revenue, orders, avgOrderValue, conversionRate, each `{ value, previous, delta }`), `series` (daily, or monthly with `target`), `categories`, `topProducts`, `channels`, `pipeline`, `lowStock`, `recentOrders`, `period`, `now` |
| `/orders` | `q`, `status`, `channel`, `sort` (`placedAt`/`total`/`id`/`customer`/`status`), `dir`, `page`, `pageSize` (max 100) | `items`, `total`, `page`, `pages`, `pageSize`, `statusCounts`, `totalRevenue`, `exportRows` |
| `/orders/:id` | none | order with `items[]` (name, sku, category, line total), `customer`, `subtotal`, `discount`, `shipping`, `total` (404 if unknown) |
| `/customers` | `q`, `segment`, `sort` (`spent`/`orders`/`recent`/`name`) | `items` (with derived stats and segment), `total`, `segmentCounts`, `now` |
| `/customers/:id` | none | customer with stats, `favoriteCategory`, `recentOrders` (404 if unknown) |
| `/products` | `q`, `category`, `stock` (`in`/`low`/`out`), `sort` | `items` (with `unitsSold`, `unitsSold30d`, `revenue`, `margin`, `stockStatus`, `daysOfCover`), `categories`, `totals` |

### Business rules

- **Revenue** counts orders that are not *Cancelled* or *Refunded*. It is the
  order total: line items, minus discount, plus shipping.
- **Deltas** compare the selected window with the window of the same length just
  before it. The 12-month view has no earlier year in the data, so it shows "—"
  instead of a misleading number.
- **Conversion rate** = revenue-bearing orders ÷ visitors in the window.
- **Sales by category** uses line-item revenue (before discounts and shipping).
  That's why its total is slightly lower than the revenue KPI.
- **Customer segments** are derived from order history:

  | Segment | Rule |
  | --- | --- |
  | VIP | top 15% by lifetime spend |
  | New | joined in the last 60 days |
  | At risk | no order in 90+ days |
  | Loyal | 20+ orders |
  | Occasional | everyone else |

  Rules apply in that order; the first match wins.
- **Stock status:** *out* when stock is 0, *low* when stock ≤ reorder level,
  otherwise *in*. **Days of cover** = stock ÷ average daily units sold over the
  last 30 days. It is shown as "90+" above 90.

---

## Pages

**Overview** (`index.html`)
- Range switcher (7D / 30D / 90D / 12M).
- Four KPI cards with period-over-period deltas.
- Revenue chart:
  - daily view: revenue area plus orders line, on two axes;
  - 12M view: monthly revenue columns against a dashed target line. The current
    month is marked "MTD" and gets a pro-rated target.
- Sales-by-category donut with a legend.
- Recent orders: rows link to the order detail.
- Orders-by-channel split.
- Order pipeline: links to filtered order lists.
- Top products.
- Low-stock alerts.

**Orders** (`orders.html`)
- Debounced search across order ID, customer name and email.
- Status filter chips with live counts that follow the current search.
- Channel filter, page size, and sortable columns (with `aria-sort`).
- Windowed pagination (`1 … 4 5 [6] 7 8 … 146`).
- CSV export of exactly the filtered, sorted set.
- Clicking a row (or pressing Enter on it) opens a detail modal with a status
  timeline, line items, totals and a link to the customer. The open order is
  stored in the URL (`?id=SP-10738`), so it reopens on reload.

**Customers** (`customers.html`)
- Card grid with search, segment chips (hover a chip to see its rule) and sort.
- Clicking a card opens a Bootstrap **offcanvas** profile: lifetime stats,
  favourite category, recent orders that link to the Orders page, and a
  "See all" link that filters orders by the customer's email.

**Products** (`products.html`)
- Inventory totals: SKUs, inventory value at cost, low and out-of-stock counts.
- Product table with search plus category, stock and sort filters. Category
  options come from the data, not the markup.
- Stock bar, margin, 30-day units sold, lifetime revenue and rating.

---

## Theming and responsiveness

- **Brand palette.** The palette is changed in Mazer's own SCSS variables, so
  the whole template, original pages included, uses the new primary color.
- **Light and dark mode both work.** Mazer re-imports its whole stylesheet under
  `html[data-bs-theme="dark"]`, and those rules outrank plain class selectors.
  The ShopPulse styles are therefore scoped under Mazer's `#app` shell, and
  buttons are themed through Bootstrap's own `--bs-btn-*` variables, so both
  themes render the same components.
- **Charts follow the theme.** A `MutationObserver` on `data-bs-theme` rebuilds
  the ApexCharts when you flip the sidebar toggle, so axes, grid and tooltips
  match the new theme.
- **Responsive.** It's Bootstrap 5 grid and display utilities throughout:
  - KPI cards are 2-up on phones and 4-up on desktop.
  - Table columns drop out in order of importance as the screen narrows.
  - On phones, the customer name moves under the order ID and status badges
    become icon-only, keeping the status as a tooltip and screen-reader label.
  - KPI values scale with `clamp()` so currency never wraps mid-number.
  - Filter chips scroll horizontally.
  - Tested at 375 px, 800 px and 1440 px.
- **Accessibility.**
  - Clickable rows and cards are focusable and work with Enter or Space.
  - Sort state is exposed with `aria-sort`.
  - Toggle buttons use `aria-pressed`, and progress bars have labels.
  - Data regions are `aria-live`, so screen readers hear updates.
  - Card hover motion respects `prefers-reduced-motion`.

---

## Project structure

```
scripts/
  generate-data.mjs            seeded sample-data generator
src/
  static/data/data.json        sample dataset (served at /data/data.json)
  index.html                   Overview         ─┐
  orders.html                  Orders            │ Nunjucks pages that extend
  customers.html               Customers         │ Mazer's layouts/master.html
  products.html                Products          │
  template-dashboard.html      original Mazer dashboard
  sidebar-items.json           sidebar menu (Store + Mazer Template)
  assets/
    scss/pages/shoppulse.scss  ShopPulse page styles
    static/js/shoppulse/
      api.js                   API client: MockAdapter + HttpAdapter
      utils.js                 formatting, html``, URL state, CSV, theme helpers
      dashboard.js             Overview page
      orders.js                Orders page
      customers.js             Customers page
      products.js              Products page
docs/screenshots/              images used in this README
```

The page scripts are ES modules (`<script type="module">`). Vite serves them
as-is in development and bundles them into `dist/assets/compiled/js/` for
production. They share one `utils` chunk, and ApexCharts and Bootstrap come
from Mazer's existing globals.

---

## Testing notes

I checked these by hand in a browser, in both `npm run dev` and the production
`dist/` build:

- All four pages load with no console errors, in light and dark mode, at 375 px,
  800 px and 1440 px.
- Search, status, sort and pagination combine correctly, and the URL updates.
  Reloading restores the same view.
- The order modal and the customer offcanvas open, load their data, close with
  Escape, and remove `id` from the URL.
- `?mock=fail` shows the error state on every widget, and **Try again** works.
- Flipping the theme toggle re-themes the charts without a reload.
- The mock API was also run headlessly in Node against every route, including a
  404 for an unknown order ID.

---

## Known limitations

- There's no automated test suite. The checks above were manual.
- The **HttpAdapter** follows the documented contract but hasn't been run against
  a real backend; none exists for this exercise.
- The **CSV export** wasn't clicked through in the automated browser, because that
  would download a file. The code path is small (`downloadCSV` in `utils.js`).
- The mock does all its work in the browser on about 1,450 orders, which is
  instant. A real store would do this server-side, which is what the adapter
  split allows.
- The horizontal-menu and RTL demo layouts still show Mazer's original demo
  dashboard content. Only the default sidebar layout was customized.

---

## Credits

- **[Mazer](https://github.com/zuramai/mazer)** by Ahmad Saugi (zuramai), MIT
  License. The original README is kept as [README_MAZER.md](README_MAZER.md).
- Charts: [ApexCharts](https://apexcharts.com/). Icons:
  [Bootstrap Icons](https://icons.getbootstrap.com/).
- All store, customer and order data is synthetic. Email addresses use the
  reserved `example.com` domain.
