/**
 * ShopPulse API client.
 *
 * Pages never touch data.json directly. They call `api.get(path, params)`
 * against REST-style endpoints:
 *
 *   GET /summary?range=30d
 *   GET /orders?q=&status=&channel=&sort=placedAt&dir=desc&page=1&pageSize=10
 *   GET /orders/:id
 *   GET /customers?q=&segment=&sort=spent
 *   GET /customers/:id
 *   GET /products?q=&category=&stock=&sort=revenue
 *
 * Two interchangeable adapters implement that contract:
 *
 *   MockAdapter — loads /data/data.json once and answers the routes in the
 *                 browser, with simulated network latency. This is the default.
 *   HttpAdapter — forwards the same calls to a real backend with fetch().
 *
 * Choose the adapter without touching page code:
 *   - set window.SHOPPULSE_CONFIG = { apiBase: "https://api.example.com" }
 *     before the page scripts load, or
 *   - add ?apiBase=https://api.example.com to the page URL.
 *
 * Demo switches for the mock (handy when reviewing loading / error states):
 *   ?latency=0      no artificial delay
 *   ?latency=2000   slow network
 *   ?mock=fail      every request fails, so error states and "Try again" show
 */

export class ApiError extends Error {
  constructor(message, status = 500) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

const pageParams = new URLSearchParams(location.search);
const config = {
  apiBase: pageParams.get("apiBase") ?? window.SHOPPULSE_CONFIG?.apiBase ?? null,
  dataUrl: window.SHOPPULSE_CONFIG?.dataUrl ?? new URL("data/data.json", document.baseURI).href,
  latency: pageParams.has("latency") ? Number(pageParams.get("latency")) : null,
  fail: pageParams.get("mock") === "fail",
};

const DAY_MS = 86400000;
const NON_REVENUE = new Set(["Cancelled", "Refunded"]);
const RANGES = { "7d": 7, "30d": 30, "90d": 90, "12m": 365 };

const sum = (arr, fn) => arr.reduce((s, x) => s + fn(x), 0);
const round2 = (n) => Math.round(n * 100) / 100;
const pctChange = (cur, prev) => (prev ? ((cur - prev) / prev) * 100 : null);
const dayKey = (iso) => iso.slice(0, 10);
const includesText = (haystack, needle) => haystack.toLowerCase().includes(needle);

function paginate(items, page, pageSize) {
  const size = Math.min(Math.max(Number(pageSize) || 10, 1), 100);
  const pages = Math.max(1, Math.ceil(items.length / size));
  const current = Math.min(Math.max(Number(page) || 1, 1), pages);
  return {
    items: items.slice((current - 1) * size, current * size),
    total: items.length,
    page: current,
    pageSize: size,
    pages,
  };
}

function sortBy(items, accessor, dir = "desc") {
  const factor = dir === "asc" ? 1 : -1;
  return [...items].sort((a, b) => {
    const x = accessor(a);
    const y = accessor(b);
    if (typeof x === "string") return x.localeCompare(y) * factor;
    return (x - y) * factor;
  });
}

// ---------------------------------------------------------------------------
// Mock adapter
// ---------------------------------------------------------------------------
class MockAdapter {
  constructor({ dataUrl, latency, fail }) {
    this.dataUrl = dataUrl;
    this.latency = latency;
    this.fail = fail;
    this.db = null;
    // [pattern, handler(params, db, ...captures)]
    this.routes = [
      [/^\/summary$/, (p, db) => this.summary(p, db)],
      [/^\/orders$/, (p, db) => this.listOrders(p, db)],
      [/^\/orders\/([\w-]+)$/, (p, db, id) => this.getOrder(id, db)],
      [/^\/customers$/, (p, db) => this.listCustomers(p, db)],
      [/^\/customers\/([\w-]+)$/, (p, db, id) => this.getCustomer(id, db)],
      [/^\/products$/, (p, db) => this.listProducts(p, db)],
    ];
  }

  async get(path, params = {}) {
    await new Promise((r) => setTimeout(r, this.latency ?? 250 + Math.random() * 350));
    if (this.fail) throw new ApiError("The mock API is set to fail (?mock=fail). Remove it from the URL to recover.", 503);
    const db = await this.load();
    for (const [pattern, handler] of this.routes) {
      const match = path.match(pattern);
      // Clone so callers can't mutate the in-memory "database".
      if (match) return structuredClone(handler(params, db, ...match.slice(1)));
    }
    throw new ApiError(`No mock route for GET ${path}`, 404);
  }

  /** Fetch data.json once and build indexes + derived fields. */
  load() {
    this.db ??= fetch(this.dataUrl)
      .then((res) => {
        if (!res.ok) throw new ApiError(`Could not load ${this.dataUrl} (HTTP ${res.status})`, res.status);
        return res.json();
      })
      .then((data) => this.index(data))
      .catch((err) => {
        this.db = null; // allow a retry after a failed load
        throw err instanceof ApiError ? err : new ApiError(`Could not load sample data: ${err.message}`);
      });
    return this.db;
  }

  index(data) {
    const now = new Date(data.meta.generatedAt);
    const productById = new Map(data.products.map((p) => [p.id, p]));
    const customerById = new Map(data.customers.map((c) => [c.id, c]));
    const categoryById = new Map(data.categories.map((c) => [c.id, c]));

    // Orders newest first, with customer attached.
    const orders = data.orders
      .map((o) => ({ ...o, customer: customerById.get(o.customerId) }))
      .sort((a, b) => b.placedAt.localeCompare(a.placedAt));

    // Customer aggregates and segmentation.
    const statsByCustomer = new Map();
    for (const o of orders) {
      const s = statsByCustomer.get(o.customerId) ?? { ordersCount: 0, paidCount: 0, totalSpent: 0, lastOrderAt: null, categories: {} };
      s.ordersCount++;
      if (!NON_REVENUE.has(o.status)) {
        s.totalSpent += o.total;
        s.paidCount++;
        for (const it of o.items) {
          const cat = productById.get(it.productId).category;
          s.categories[cat] = (s.categories[cat] ?? 0) + it.qty * it.price;
        }
      }
      if (!s.lastOrderAt || o.placedAt > s.lastOrderAt) s.lastOrderAt = o.placedAt;
      statsByCustomer.set(o.customerId, s);
    }
    const spends = [...statsByCustomer.values()].map((s) => s.totalSpent).sort((a, b) => b - a);
    const vipThreshold = spends[Math.floor(spends.length * 0.15)] ?? Infinity; // top 15%

    const customers = data.customers.map((c) => {
      const s = statsByCustomer.get(c.id) ?? { ordersCount: 0, paidCount: 0, totalSpent: 0, lastOrderAt: null, categories: {} };
      const daysSinceOrder = s.lastOrderAt ? (now - new Date(s.lastOrderAt)) / DAY_MS : Infinity;
      const daysSinceJoin = (now - new Date(c.joined)) / DAY_MS;
      const segment =
        s.totalSpent >= vipThreshold && s.ordersCount > 0 ? "VIP"
        : daysSinceJoin <= 60 ? "New"
        : daysSinceOrder > 90 ? "At risk"
        : s.ordersCount >= 20 ? "Loyal"
        : "Occasional";
      const favoriteId = Object.entries(s.categories).sort((a, b) => b[1] - a[1])[0]?.[0];
      return {
        ...c,
        ordersCount: s.ordersCount,
        totalSpent: round2(s.totalSpent),
        // spend excludes cancelled/refunded orders, so divide by the orders that count
        avgOrderValue: s.paidCount ? round2(s.totalSpent / s.paidCount) : 0,
        lastOrderAt: s.lastOrderAt,
        segment,
        favoriteCategory: favoriteId ? categoryById.get(favoriteId) : null,
      };
    });
    const customerStats = new Map(customers.map((c) => [c.id, c]));
    for (const o of orders) o.customer = customerStats.get(o.customerId);

    return { ...data, now, orders, customers, productById, customerById: customerStats, categoryById };
  }

  // ----- /summary ---------------------------------------------------------
  summary({ range = "30d" }, db) {
    const days = RANGES[range] ?? 30;
    const end = db.now.getTime();
    const start = end - days * DAY_MS;
    const prevStart = start - days * DAY_MS;
    const inWindow = (o, from, to) => {
      const t = new Date(o.placedAt).getTime();
      return t > from && t <= to;
    };

    const current = db.orders.filter((o) => inWindow(o, start, end));
    const previous = db.orders.filter((o) => inWindow(o, prevStart, start));
    const revenueOf = (list) => sum(list.filter((o) => !NON_REVENUE.has(o.status)), (o) => o.total);
    const visitorsOf = (from, to) =>
      sum(db.traffic.filter((t) => {
        const ts = new Date(`${t.date}T12:00:00Z`).getTime();
        return ts > from && ts <= to;
      }), (t) => t.visitors);

    const kpi = (cur, prev) => ({ value: round2(cur), previous: round2(prev), delta: pctChange(cur, prev) });
    const revenue = revenueOf(current);
    const prevRevenue = revenueOf(previous);
    const visitors = visitorsOf(start, end);
    const prevVisitors = visitorsOf(prevStart, start);
    const validCount = current.filter((o) => !NON_REVENUE.has(o.status)).length;
    const prevValidCount = previous.filter((o) => !NON_REVENUE.has(o.status)).length;

    // Time series: daily for short ranges, monthly for 12 months.
    const monthly = days > 90;
    const buckets = new Map();
    const bucketKey = (iso) => (monthly ? iso.slice(0, 7) : dayKey(iso));
    for (let t = start + DAY_MS; t <= end; t += DAY_MS) {
      const key = bucketKey(new Date(t).toISOString());
      if (!buckets.has(key)) buckets.set(key, { key, revenue: 0, orders: 0 });
    }
    for (const o of current) {
      const b = buckets.get(bucketKey(o.placedAt));
      if (!b || NON_REVENUE.has(o.status)) continue;
      b.revenue += o.total;
      b.orders++;
    }
    const targets = new Map(db.targets.map((t) => [t.month, t.revenueTarget]));
    const nowKey = dayKey(db.now.toISOString());
    const daysInMonth = new Date(Date.UTC(db.now.getUTCFullYear(), db.now.getUTCMonth() + 1, 0)).getUTCDate();
    let series = [...buckets.values()].map((b) => {
      const partial = monthly && b.key === nowKey.slice(0, 7);
      const target = monthly ? targets.get(b.key) ?? null : null;
      return {
        ...b,
        revenue: round2(b.revenue),
        partial,
        // Current month is month-to-date, so compare it with a pro-rated target.
        target: target && partial ? Math.round((target * db.now.getUTCDate()) / daysInMonth) : target,
      };
    });
    // A 365-day window touches 13 calendar months; keep the last 12 whole buckets.
    if (monthly) series = series.slice(-12);

    // Category and product breakdown (line-item revenue).
    const byCategory = new Map(db.categories.map((c) => [c.id, { ...c, revenue: 0, units: 0 }]));
    const byProduct = new Map();
    for (const o of current) {
      if (NON_REVENUE.has(o.status)) continue;
      for (const it of o.items) {
        const p = db.productById.get(it.productId);
        const line = it.qty * it.price;
        const cat = byCategory.get(p.category);
        cat.revenue += line;
        cat.units += it.qty;
        const entry = byProduct.get(p.id) ?? { id: p.id, name: p.name, category: db.categoryById.get(p.category), revenue: 0, units: 0 };
        entry.revenue += line;
        entry.units += it.qty;
        byProduct.set(p.id, entry);
      }
    }

    const channels = {};
    for (const o of current) channels[o.channel] = (channels[o.channel] ?? 0) + 1;

    const pipeline = ["Pending", "Processing", "Shipped"].map((status) => ({
      status,
      count: db.orders.filter((o) => o.status === status).length,
    }));

    const lowStock = db.products
      .filter((p) => p.stock <= p.reorderLevel)
      .sort((a, b) => a.stock - b.stock)
      .map((p) => ({ ...p, category: db.categoryById.get(p.category) }));

    return {
      range,
      days,
      now: db.now.toISOString(),
      period: { from: new Date(start + DAY_MS).toISOString(), to: db.now.toISOString() },
      kpis: {
        revenue: kpi(revenue, prevRevenue),
        orders: kpi(validCount, prevValidCount),
        avgOrderValue: kpi(validCount ? revenue / validCount : 0, prevValidCount ? prevRevenue / prevValidCount : 0),
        conversionRate: kpi(visitors ? (validCount / visitors) * 100 : 0, prevVisitors ? (prevValidCount / prevVisitors) * 100 : 0),
      },
      series,
      granularity: monthly ? "month" : "day",
      categories: [...byCategory.values()].map((c) => ({ ...c, revenue: round2(c.revenue) })),
      topProducts: [...byProduct.values()]
        .sort((a, b) => b.revenue - a.revenue)
        .slice(0, 5)
        .map((p) => ({ ...p, revenue: round2(p.revenue) })),
      channels,
      pipeline,
      lowStock,
      recentOrders: db.orders.slice(0, 7).map((o) => this.orderRow(o)),
    };
  }

  // ----- /orders ----------------------------------------------------------
  orderRow(o) {
    return {
      id: o.id,
      placedAt: o.placedAt,
      status: o.status,
      total: o.total,
      channel: o.channel,
      payment: o.payment,
      itemCount: sum(o.items, (it) => it.qty),
      customer: { id: o.customer.id, name: o.customer.name, email: o.customer.email, avatarColor: o.customer.avatarColor },
    };
  }

  listOrders({ q = "", status = "", channel = "", sort = "placedAt", dir = "desc", page = 1, pageSize = 10 }, db) {
    const needle = q.trim().toLowerCase();
    const searched = db.orders.filter(
      (o) =>
        (!needle ||
          includesText(o.id, needle) ||
          includesText(o.customer.name, needle) ||
          includesText(o.customer.email, needle)) &&
        (!channel || o.channel === channel)
    );
    // Counts per status reflect the search, so filter chips show what you'd get.
    const statusCounts = { all: searched.length };
    for (const o of searched) statusCounts[o.status] = (statusCounts[o.status] ?? 0) + 1;

    const filtered = status ? searched.filter((o) => o.status === status) : searched;
    const accessors = {
      placedAt: (o) => o.placedAt,
      total: (o) => o.total,
      id: (o) => o.id,
      customer: (o) => o.customer.name,
      status: (o) => o.status,
    };
    const sorted = sortBy(filtered, accessors[sort] ?? accessors.placedAt, dir);
    const result = paginate(sorted, page, pageSize);
    return {
      ...result,
      items: result.items.map((o) => this.orderRow(o)),
      statusCounts,
      totalRevenue: round2(sum(filtered.filter((o) => !NON_REVENUE.has(o.status)), (o) => o.total)),
      // Full filtered set (light rows) so the page can export exactly what is shown.
      exportRows: sorted.map((o) => this.orderRow(o)),
    };
  }

  getOrder(id, db) {
    const o = db.orders.find((x) => x.id === id);
    if (!o) throw new ApiError(`Order ${id} was not found`, 404);
    return {
      ...this.orderRow(o),
      subtotal: o.subtotal,
      discount: o.discount,
      shipping: o.shipping,
      customer: {
        id: o.customer.id,
        name: o.customer.name,
        email: o.customer.email,
        city: o.customer.city,
        country: o.customer.country,
        avatarColor: o.customer.avatarColor,
        segment: o.customer.segment,
        ordersCount: o.customer.ordersCount,
      },
      items: o.items.map((it) => {
        const p = db.productById.get(it.productId);
        return { ...it, name: p.name, sku: p.sku, category: db.categoryById.get(p.category), lineTotal: round2(it.qty * it.price) };
      }),
    };
  }

  // ----- /customers -------------------------------------------------------
  listCustomers({ q = "", segment = "", sort = "spent" }, db) {
    const needle = q.trim().toLowerCase();
    const searched = db.customers.filter(
      (c) => !needle || includesText(c.name, needle) || includesText(c.email, needle) || includesText(`${c.city} ${c.country}`, needle)
    );
    const segmentCounts = { all: searched.length };
    for (const c of searched) segmentCounts[c.segment] = (segmentCounts[c.segment] ?? 0) + 1;
    const filtered = segment ? searched.filter((c) => c.segment === segment) : searched;
    const sorters = {
      spent: [(c) => c.totalSpent, "desc"],
      orders: [(c) => c.ordersCount, "desc"],
      recent: [(c) => c.lastOrderAt ?? "", "desc"],
      name: [(c) => c.name, "asc"],
    };
    const [accessor, dir] = sorters[sort] ?? sorters.spent;
    return { items: sortBy(filtered, accessor, dir), total: filtered.length, segmentCounts, now: db.now.toISOString() };
  }

  getCustomer(id, db) {
    const c = db.customerById.get(id);
    if (!c) throw new ApiError(`Customer ${id} was not found`, 404);
    const orders = db.orders.filter((o) => o.customerId === id);
    return { ...c, now: db.now.toISOString(), recentOrders: orders.slice(0, 8).map((o) => this.orderRow(o)) };
  }

  // ----- /products --------------------------------------------------------
  listProducts({ q = "", category = "", stock = "", sort = "revenue" }, db) {
    const since30 = db.now.getTime() - 30 * DAY_MS;
    const stats = new Map(db.products.map((p) => [p.id, { units: 0, units30: 0, revenue: 0 }]));
    for (const o of db.orders) {
      if (NON_REVENUE.has(o.status)) continue;
      const recent = new Date(o.placedAt).getTime() > since30;
      for (const it of o.items) {
        const s = stats.get(it.productId);
        s.units += it.qty;
        s.revenue += it.qty * it.price;
        if (recent) s.units30 += it.qty;
      }
    }
    const all = db.products.map((p) => {
      const s = stats.get(p.id);
      const stockStatus = p.stock === 0 ? "out" : p.stock <= p.reorderLevel ? "low" : "in";
      return {
        ...p,
        category: db.categoryById.get(p.category),
        unitsSold: s.units,
        unitsSold30d: s.units30,
        revenue: round2(s.revenue),
        margin: round2(((p.price - p.cost) / p.price) * 100),
        stockStatus,
        // rough days of cover based on the last 30 days of sales
        daysOfCover: s.units30 ? Math.round(p.stock / (s.units30 / 30)) : null,
      };
    });

    const needle = q.trim().toLowerCase();
    const filtered = all.filter(
      (p) =>
        (!needle || includesText(p.name, needle) || includesText(p.sku, needle)) &&
        (!category || p.category.id === category) &&
        (!stock || p.stockStatus === stock)
    );
    const sorters = {
      revenue: [(p) => p.revenue, "desc"],
      units: [(p) => p.unitsSold30d, "desc"],
      stock: [(p) => p.stock, "asc"],
      price: [(p) => p.price, "desc"],
      rating: [(p) => p.rating, "desc"],
      name: [(p) => p.name, "asc"],
    };
    const [accessor, dir] = sorters[sort] ?? sorters.revenue;
    return {
      items: sortBy(filtered, accessor, dir),
      total: filtered.length,
      categories: db.categories,
      totals: {
        skus: all.length,
        inventoryValue: round2(sum(all, (p) => p.cost * p.stock)),
        low: all.filter((p) => p.stockStatus === "low").length,
        out: all.filter((p) => p.stockStatus === "out").length,
      },
    };
  }
}

// ---------------------------------------------------------------------------
// HTTP adapter — same contract, real network
// ---------------------------------------------------------------------------
class HttpAdapter {
  constructor({ apiBase }) {
    this.base = apiBase.replace(/\/$/, "");
  }

  async get(path, params = {}) {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== "" && v != null)).toString();
    let res;
    try {
      res = await fetch(`${this.base}${path}${qs ? `?${qs}` : ""}`, { headers: { Accept: "application/json" } });
    } catch (err) {
      throw new ApiError(`Network error: ${err.message}`, 0);
    }
    if (!res.ok) throw new ApiError(`GET ${path} failed with HTTP ${res.status}`, res.status);
    return res.json();
  }
}

const adapter = config.apiBase ? new HttpAdapter(config) : new MockAdapter(config);

export const api = {
  mode: config.apiBase ? "http" : "mock",
  get: (path, params) => adapter.get(path, params),
  getSummary: (range) => adapter.get("/summary", { range }),
  getOrders: (params) => adapter.get("/orders", params),
  getOrder: (id) => adapter.get(`/orders/${encodeURIComponent(id)}`),
  getCustomers: (params) => adapter.get("/customers", params),
  getCustomer: (id) => adapter.get(`/customers/${encodeURIComponent(id)}`),
  getProducts: (params) => adapter.get("/products", params),
};
