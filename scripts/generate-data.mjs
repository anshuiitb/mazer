#!/usr/bin/env node
/**
 * Generates src/static/data/data.json — the sample dataset that powers the
 * ShopPulse dashboard.
 *
 * The generator is deterministic (seeded PRNG), so running it twice gives the
 * same file. Change SEED or ANCHOR_DATE to get a different dataset.
 *
 *   npm run generate-data
 *   node scripts/generate-data.mjs --seed 7 --anchor 2026-12-10
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_FILE = path.resolve(__dirname, "../src/static/data/data.json");

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, cur, i, arr) => {
    if (cur.startsWith("--")) acc.push([cur.slice(2), arr[i + 1]]);
    return acc;
  }, [])
);

const SEED = Number(args.seed ?? 42);
const ANCHOR_DATE = args.anchor ?? "2026-12-10"; // last day that has data
const DAYS = 365;

// ---------------------------------------------------------------------------
// Seeded random helpers (mulberry32)
// ---------------------------------------------------------------------------
function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(SEED);
const randInt = (min, max) => Math.floor(rand() * (max - min + 1)) + min;
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const weighted = (entries) => {
  const total = entries.reduce((s, [, w]) => s + w, 0);
  let r = rand() * total;
  for (const [value, w] of entries) {
    if ((r -= w) <= 0) return value;
  }
  return entries[entries.length - 1][0];
};
const round2 = (n) => Math.round(n * 100) / 100;

const DAY_MS = 86400000;
const anchor = new Date(`${ANCHOR_DATE}T00:00:00Z`);
const dayOffset = (d) => new Date(anchor.getTime() - d * DAY_MS);
const isoDate = (d) => d.toISOString().slice(0, 10);

// ---------------------------------------------------------------------------
// Catalogue
// ---------------------------------------------------------------------------
const categories = [
  { id: "audio", name: "Audio", icon: "headphones", color: "#5b5bd6" },
  { id: "wearables", name: "Wearables", icon: "smartwatch", color: "#0ea5a4" },
  { id: "home", name: "Smart Home", icon: "house-gear", color: "#f59e0b" },
  { id: "accessories", name: "Accessories", icon: "usb-plug", color: "#ec4899" },
  { id: "computing", name: "Computing", icon: "laptop", color: "#3b82f6" },
];

const productSeed = [
  ["Aurora Wireless Earbuds", "audio", 79],
  ["Nimbus Over-Ear Headphones", "audio", 189],
  ["Pulse Mini Speaker", "audio", 49],
  ["Studio Desk Microphone", "audio", 129],
  ["Stride Fitness Band", "wearables", 59],
  ["Orbit Smartwatch S2", "wearables", 249],
  ["Vital Ring", "wearables", 299],
  ["Glow Smart Bulb (4-pack)", "home", 39],
  ["Sentinel Indoor Camera", "home", 89],
  ["Breeze Smart Plug", "home", 25],
  ["Halo Video Doorbell", "home", 149],
  ["Volt 65W USB-C Charger", "accessories", 45],
  ["Braided USB-C Cable (2m)", "accessories", 15],
  ["Dock Hub 8-in-1", "accessories", 69],
  ["MagSafe Power Bank 10K", "accessories", 55],
  ["Forge Mechanical Keyboard", "computing", 139],
  ["Glide Wireless Mouse", "computing", 39],
  ["Vista 27\" 4K Monitor", "computing", 399],
];

const products = productSeed.map(([name, category, price], i) => {
  const reorderLevel = randInt(10, 30);
  // A few products are deliberately low or out of stock so the UI has states to show.
  const stock = i % 7 === 3 ? 0 : i % 5 === 2 ? randInt(2, reorderLevel - 1) : randInt(reorderLevel + 5, 260);
  return {
    id: `P${String(i + 1).padStart(3, "0")}`,
    sku: `SP-${category.slice(0, 3).toUpperCase()}-${String(1000 + i * 37).slice(-4)}`,
    name,
    category,
    price,
    cost: round2(price * (0.45 + rand() * 0.2)),
    stock,
    reorderLevel,
    rating: round2(3.6 + rand() * 1.4),
    reviews: randInt(12, 940),
    // popularity weight used when building orders (cheaper items sell more)
    _weight: Math.max(1, Math.round(400 / Math.sqrt(price)) + randInt(0, 6)),
  };
});

// ---------------------------------------------------------------------------
// Customers
// ---------------------------------------------------------------------------
const firstNames = ["Aarav", "Maya", "Liam", "Sofia", "Noah", "Zara", "Ethan", "Isha", "Lucas", "Amara", "Kai", "Elena", "Omar", "Priya", "Mateo", "Hana", "Leo", "Chloe", "Ravi", "Nina", "Felix", "Aisha", "Theo", "Mei", "Arjun", "Lena", "Diego", "Yuki", "Samuel", "Ananya"];
const lastNames = ["Sharma", "Lopez", "Nguyen", "Okafor", "Fischer", "Patel", "Rossi", "Kim", "Haddad", "Silva", "Novak", "Mensah", "Tanaka", "Ivanova", "Reyes", "Singh", "Larsen", "Dubois", "Costa", "Ahmed"];
const locations = [
  ["Mumbai", "India"], ["Bengaluru", "India"], ["Delhi", "India"], ["London", "United Kingdom"],
  ["Manchester", "United Kingdom"], ["Berlin", "Germany"], ["Toronto", "Canada"], ["Austin", "United States"],
  ["Seattle", "United States"], ["New York", "United States"], ["Sydney", "Australia"], ["Singapore", "Singapore"],
  ["Dubai", "United Arab Emirates"], ["Amsterdam", "Netherlands"],
];
const avatarColors = ["#5b5bd6", "#0ea5a4", "#f59e0b", "#ec4899", "#3b82f6", "#10b981", "#8b5cf6", "#ef4444"];

const usedNames = new Set();
const customers = Array.from({ length: 64 }, (_, i) => {
  let name;
  do name = `${pick(firstNames)} ${pick(lastNames)}`;
  while (usedNames.has(name));
  usedNames.add(name);
  const [city, country] = pick(locations);
  const joinedDaysAgo = randInt(5, 720);
  return {
    id: `C${String(i + 1).padStart(3, "0")}`,
    name,
    email: `${name.toLowerCase().replace(/\s+/g, ".")}@example.com`,
    city,
    country,
    joined: isoDate(dayOffset(joinedDaysAgo)),
    avatarColor: pick(avatarColors),
    // how likely this customer is to place an order on any given order slot
    _affinity: weighted([[1, 6], [3, 3], [8, 1]]),
    _joinedDaysAgo: joinedDaysAgo,
  };
});

// ---------------------------------------------------------------------------
// Orders — one year, with growth trend, weekly rhythm and holiday peak
// ---------------------------------------------------------------------------
const statuses = ["Pending", "Processing", "Shipped", "Delivered", "Cancelled", "Refunded"];
const orders = [];
const traffic = [];
let orderNo = 10234;

for (let d = DAYS - 1; d >= 0; d--) {
  const date = dayOffset(d);
  const month = date.getUTCMonth();
  const weekday = date.getUTCDay();
  const growth = 1 + ((DAYS - d) / DAYS) * 0.6; // ~60% growth over the year
  const weekly = weekday === 0 || weekday === 6 ? 1.25 : 1;
  const holiday = month === 10 ? 1.45 : month === 11 ? 1.6 : 1; // Nov / Dec peak
  const expected = 2.6 * growth * weekly * holiday;
  const count = Math.max(0, Math.round(expected + (rand() - 0.5) * 3));

  // visitors: conversion rate drifts between ~1.8% and ~3.2%
  const conversion = 0.018 + rand() * 0.014;
  traffic.push({ date: isoDate(date), visitors: Math.round((count || 1) / conversion) });

  const eligible = customers.filter((c) => c._joinedDaysAgo >= d);
  if (!eligible.length) continue;

  for (let n = 0; n < count; n++) {
    const customer = weighted(eligible.map((c) => [c, c._affinity]));
    const lineCount = weighted([[1, 6], [2, 3], [3, 1]]);
    const items = [];
    for (let l = 0; l < lineCount; l++) {
      const product = weighted(products.map((p) => [p, p._weight]));
      if (items.some((it) => it.productId === product.id)) continue;
      items.push({ productId: product.id, qty: weighted([[1, 8], [2, 2], [3, 1]]), price: product.price });
    }
    const subtotal = round2(items.reduce((s, it) => s + it.qty * it.price, 0));
    const discount = rand() < 0.18 ? round2(subtotal * pick([0.05, 0.1, 0.15])) : 0;
    const shipping = subtotal - discount >= 100 ? 0 : 6.99;
    const total = round2(subtotal - discount + shipping);

    // Recent orders are still moving through the pipeline; older ones are done.
    const status =
      d <= 1 ? weighted([["Pending", 5], ["Processing", 4], ["Cancelled", 0.3]])
      : d <= 4 ? weighted([["Processing", 3], ["Shipped", 6], ["Cancelled", 0.4]])
      : d <= 8 ? weighted([["Shipped", 4], ["Delivered", 6], ["Cancelled", 0.4], ["Refunded", 0.2]])
      : weighted([["Delivered", 92], ["Cancelled", 4], ["Refunded", 4]]);

    const minutes = randInt(7 * 60, 23 * 60 + 40);
    const placedAt = new Date(date.getTime() + minutes * 60000);

    orders.push({
      id: `SP-${orderNo++}`,
      placedAt: placedAt.toISOString(),
      customerId: customer.id,
      items,
      subtotal,
      discount,
      shipping,
      total,
      status,
      payment: weighted([["Card", 6], ["PayPal", 2], ["UPI", 2], ["Cash on Delivery", 1]]),
      channel: weighted([["Web", 5], ["Mobile App", 4], ["Marketplace", 2]]),
    });
  }
}

if (!statuses.length) throw new Error("unreachable");

// Monthly revenue targets: slightly above the trend so some months miss.
const monthlyTargets = {};
for (const o of orders) {
  if (["Cancelled", "Refunded"].includes(o.status)) continue;
  const key = o.placedAt.slice(0, 7);
  monthlyTargets[key] = (monthlyTargets[key] || 0) + o.total;
}
// The anchor month is incomplete, so project its revenue to a full month first.
const anchorMonth = ANCHOR_DATE.slice(0, 7);
const daysInAnchorMonth = new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth() + 1, 0)).getUTCDate();
const targets = Object.entries(monthlyTargets).map(([month, revenue]) => {
  const fullMonth = month === anchorMonth ? (revenue * daysInAnchorMonth) / anchor.getUTCDate() : revenue;
  return { month, revenueTarget: Math.round((fullMonth * (0.92 + rand() * 0.18)) / 100) * 100 };
});

// ---------------------------------------------------------------------------
// Write file: top-level keys pretty-printed, one record per line (diff friendly)
// ---------------------------------------------------------------------------
const strip = (o) => Object.fromEntries(Object.entries(o).filter(([k]) => !k.startsWith("_")));
const data = {
  meta: {
    store: "ShopPulse Electronics",
    currency: "USD",
    locale: "en-US",
    generatedAt: new Date(`${ANCHOR_DATE}T23:59:59Z`).toISOString(),
    seed: SEED,
    description: "Synthetic sample data for the ShopPulse dashboard. Generated by scripts/generate-data.mjs.",
  },
  categories,
  products: products.map(strip),
  customers: customers.map(strip),
  orders,
  traffic,
  targets,
};

const lines = ["{"];
const keys = Object.keys(data);
keys.forEach((key, ki) => {
  const value = data[key];
  const comma = ki < keys.length - 1 ? "," : "";
  if (Array.isArray(value)) {
    lines.push(`  "${key}": [`);
    value.forEach((row, i) => lines.push(`    ${JSON.stringify(row)}${i < value.length - 1 ? "," : ""}`));
    lines.push(`  ]${comma}`);
  } else {
    lines.push(`  "${key}": ${JSON.stringify(value, null, 2).replace(/\n/g, "\n  ")}${comma}`);
  }
});
lines.push("}");

fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
fs.writeFileSync(OUT_FILE, lines.join("\n") + "\n");
JSON.parse(fs.readFileSync(OUT_FILE, "utf8")); // sanity check

console.log(
  `Wrote ${path.relative(process.cwd(), OUT_FILE)}: ${products.length} products, ${customers.length} customers, ` +
    `${orders.length} orders, ${traffic.length} days of traffic (seed ${SEED}, anchor ${ANCHOR_DATE}).`
);
