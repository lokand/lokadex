import { distanceMeters, fold, metroById, METROS, type Hours } from "@lokadex/core";
import type { Env } from "./env";
import { ATTRIBUTION } from "./search";

// The public directory: plain HTML pages a person or a search engine can
// browse — a metro, its districts and neighbourhoods, and one page per place.
// Places a publisher describes (a Lokand site, say) link to that site.

export const SITE = "https://lokadex.org";
const AREA_LIMIT = 150;
const SITEMAP_CHUNK = 20_000;

const FOOD = [
  "restaurant", "fast_food", "cafe", "bar", "wine_bar", "pub", "diner", "tea_house", "street_food",
  "pizzeria", "meyhane", "ice_cream", "food_truck", "dessert_shop", "brewery", "breakfast", "bakery",
];

const CATEGORY_TR: Record<string, string> = {
  restaurant: "Restoran", fast_food: "Fast food", cafe: "Kafe", bar: "Bar", wine_bar: "Şarap barı", pub: "Pub",
  diner: "Lokanta", tea_house: "Çay evi", street_food: "Sokak lezzeti", pizzeria: "Pizzacı", meyhane: "Meyhane",
  ice_cream: "Dondurmacı", food_truck: "Yemek kamyonu", dessert_shop: "Tatlıcı", brewery: "Bira evi",
  breakfast: "Kahvaltıcı", bakery: "Fırın", beauty_salon: "Güzellik salonu", hair_salon: "Kuaför",
  barbershop: "Berber", nail_salon: "Tırnak salonu", spa: "Spa", massage: "Masaj",
};

export const slugOf = (name: string) => fold(name).replace(/\s+/g, "-");
const categoryName = (c: string | null) => (c ? (CATEGORY_TR[c] ?? c.replace(/_/g, " ")) : "Mekân");

// Rich enough to be worth a search result: a publisher describes it, or open
// data gives at least two ways to reach or plan a visit.
const RICH_SQL =
  "(label = 'published' OR ((phone IS NOT NULL) + (website IS NOT NULL) + (hours IS NOT NULL)) >= 2)";

const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const safeUrl = (u: unknown) => {
  if (typeof u !== "string") return null;
  try {
    const url = new URL(u.startsWith("http") ? u : `https://${u}`);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
};

type Area = { name: string; kind: string; lat: number; lng: number; radius_m: number };

async function areasOf(env: Env, metro: string): Promise<Area[]> {
  const { results } = await env.CORE.prepare(
    "SELECT name, kind, lat, lng, radius_m FROM area WHERE metro = ? AND kind IN ('district', 'neighbourhood') ORDER BY name",
  )
    .bind(metro)
    .all<Area>();
  return results;
}

function layout(o: { title: string; description: string; path: string; body: string; noindex?: boolean; jsonLd?: object }) {
  return `<!doctype html>
<html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(o.title)}</title>
<meta name="description" content="${esc(o.description)}">
<link rel="canonical" href="${SITE}${esc(o.path)}">
${o.noindex ? '<meta name="robots" content="noindex">' : ""}
${o.jsonLd ? `<script type="application/ld+json">${JSON.stringify(o.jsonLd).replace(/</g, "\\u003c")}</script>` : ""}
<style>
:root{--bg:#fafaf9;--fg:#1c1917;--muted:#78716c;--line:#e7e5e4;--card:#fff;--accent:#c2410c}
@media (prefers-color-scheme:dark){:root{--bg:#0c0a09;--fg:#f5f5f4;--muted:#a8a29e;--line:#292524;--card:#1c1917;--accent:#fb923c}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.5 system-ui,sans-serif}
main{max-width:760px;margin:0 auto;padding:24px 16px 48px}a{color:var(--accent)}
nav.crumbs{font-size:14px;color:var(--muted);margin-bottom:16px}nav.crumbs a{color:inherit}
h1{font-size:28px;margin:0 0 8px}h2{font-size:20px;margin:28px 0 8px}.m{color:var(--muted);font-size:14px}
ul.list{list-style:none;padding:0;margin:0;display:grid;gap:8px}ul.list li{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:10px 14px}
ul.cols{columns:2 220px;padding-left:18px}.tag{display:inline-block;font-size:12px;border:1px solid var(--line);border-radius:6px;padding:0 6px;margin-right:4px}
table{border-collapse:collapse;width:100%}td{padding:6px 0;border-bottom:1px solid var(--line);vertical-align:top}td.p{text-align:right;white-space:nowrap}
footer{color:var(--muted);font-size:13px;margin-top:40px}footer a{color:inherit}
</style></head><body><main>
${o.body}
<footer><a href="/">Lokadex</a> · <a href="/istanbul/">İstanbul</a> · Lokadex is a <a href="https://lokand.com/">Lokand</a> project · ${esc(ATTRIBUTION)}</footer>
</main></body></html>`;
}

export function directoryHome(): string {
  const links = METROS.map((m) => `<li><a href="/${m.id}/">${esc(m.name)}</a></li>`).join("");
  return layout({
    title: "Lokadex — places, menus and opening hours",
    description: "An open directory of restaurants, cafes and bars with menus, prices and opening hours. İstanbul for now.",
    path: "/places/",
    body: `<h1>Places</h1><p>Restaurants, cafes and bars by city and neighbourhood.</p><ul class="list">${links}</ul>`,
  });
}

export async function metroPage(env: Env, metroId: string): Promise<string | null> {
  const metro = metroById(metroId);
  if (!metro) return null;
  const areas = await areasOf(env, metro.id);
  const section = (kind: string, heading: string) => {
    const list = areas.filter((a) => a.kind === kind);
    return list.length
      ? `<h2>${heading}</h2><ul class="cols">${list.map((a) => `<li><a href="/${metro.id}/${slugOf(a.name)}/">${esc(a.name)}</a></li>`).join("")}</ul>`
      : "";
  };
  return layout({
    title: `${metro.name} restoranları, kafeleri ve barları — semt semt | Lokadex`,
    description: `${metro.name}'daki restoran, kafe ve barlar semt semt: adres, telefon, çalışma saatleri ve menüler.`,
    path: `/${metro.id}/`,
    body: `<nav class="crumbs"><a href="/">Lokadex</a></nav><h1>${esc(metro.name)}</h1>
<p>Restaurants, cafes and bars in ${esc(metro.name)}, by district and neighbourhood.</p>
${section("district", "İlçeler")}${section("neighbourhood", "Semtler")}`,
  });
}

type ListRow = {
  id: string; name: string; lat: number; lng: number; street: string | null; category: string | null;
  cuisines: string | null; label: string; phone: string | null; website: string | null; hours: string | null;
};

export async function areaPage(env: Env, metroId: string, slug: string): Promise<string | null> {
  const metro = metroById(metroId);
  if (!metro) return null;
  const area = (await areasOf(env, metro.id)).find((a) => slugOf(a.name) === slug);
  if (!area) return null;
  const radius = Math.min(area.radius_m, 2500);
  const dLat = radius / 111_320;
  const dLng = radius / (111_320 * Math.cos((area.lat * Math.PI) / 180));
  const { results } = await env.PLACES_TR.prepare(
    `SELECT id, name, lat, lng, street, category, cuisines, label, phone, website, hours FROM place
     WHERE status = 'active' AND lat BETWEEN ? AND ? AND lng BETWEEN ? AND ?
       AND category IN (${FOOD.map(() => "?").join(", ")}) AND ${RICH_SQL}
     ORDER BY label = 'published' DESC, quality DESC LIMIT ?`,
  )
    .bind(area.lat - dLat, area.lat + dLat, area.lng - dLng, area.lng + dLng, ...FOOD, AREA_LIMIT * 2)
    .all<ListRow>();
  const places = results.filter((p) => distanceMeters(area, p) <= radius).slice(0, AREA_LIMIT);

  const byCategory = new Map<string, ListRow[]>();
  for (const p of places) {
    const key = p.category ?? "restaurant";
    byCategory.set(key, [...(byCategory.get(key) ?? []), p]);
  }
  const groups = [...byCategory.entries()].sort((a, b) => b[1].length - a[1].length);
  const item = (p: ListRow) =>
    `<li><a href="/p/${encodeURIComponent(p.id)}"><strong>${esc(p.name)}</strong></a>${p.label === "published" ? ' <span class="tag">menü</span>' : ""}
<div class="m">${esc([p.street, p.cuisines?.replace(/_/g, " ").split(" ").join(", ")].filter(Boolean).join(" · "))}</div></li>`;
  const body = groups.length
    ? groups.map(([cat, list]) => `<h2>${esc(categoryName(cat))}</h2><ul class="list">${list.map(item).join("")}</ul>`).join("")
    : "<p>No places listed here yet.</p>";
  return layout({
    title: `${area.name} restoranları, kafeleri ve barları | Lokadex`,
    description: `${area.name}, ${metro.name}: ${places.length} restoran, kafe ve bar. Adres, telefon, çalışma saatleri ve menüler.`,
    path: `/${metro.id}/${slug}/`,
    noindex: places.length < 3,
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "ItemList",
      name: `${area.name} — restoranlar`,
      itemListElement: places.slice(0, 50).map((p, i) => ({ "@type": "ListItem", position: i + 1, url: `${SITE}/p/${p.id}`, name: p.name })),
    },
    body: `<nav class="crumbs"><a href="/">Lokadex</a> › <a href="/${metro.id}/">${esc(metro.name)}</a></nav>
<h1>${esc(area.name)}</h1><p class="m">${places.length} places with an address and a way to reach them. Places marked “menü” publish their menu.</p>${body}`,
  });
}

const DAYS: [string, string][] = [["mon", "Pzt"], ["tue", "Sal"], ["wed", "Çar"], ["thu", "Per"], ["fri", "Cum"], ["sat", "Cmt"], ["sun", "Paz"]];

function hoursHtml(raw: unknown): string {
  if (typeof raw !== "string") return "";
  let hours: Hours;
  try {
    hours = JSON.parse(raw) as Hours;
  } catch {
    return "";
  }
  const rows = DAYS.map(([k, label]) => {
    const d = hours[k as keyof Hours];
    if (!d) return null;
    const text = d.closed ? "Kapalı" : d.open && d.close ? `${d.open}–${d.close}` : null;
    return text ? `<tr><td>${label}</td><td class="p">${esc(text)}</td></tr>` : null;
  }).filter(Boolean);
  return rows.length ? `<h2>Çalışma saatleri</h2><table>${rows.join("")}</table>` : "";
}

export async function placePage(env: Env, id: string): Promise<string | null> {
  const db = env.PLACES_TR;
  const p = await db.prepare("SELECT * FROM place WHERE id = ? AND status = 'active'").bind(id).first<Record<string, unknown>>();
  if (!p) return null;
  const metro = metroById(String(p.metro));
  const [{ results: offerings }, { results: sources }] = await Promise.all([
    db.prepare("SELECT menu, section, name, description, price, currency FROM offering WHERE place_id = ? AND sold_out = 0 LIMIT 300")
      .bind(id)
      .all<{ menu: string | null; section: string | null; name: string; description: string | null; price: number | null; currency: string | null }>(),
    db.prepare("SELECT source, profile_url FROM place_source WHERE place_id = ? AND attached = 1").bind(id).all<{ source: string; profile_url: string | null }>(),
  ]);
  const name = String(p.name);
  const website = safeUrl(p.website);
  const address = [p.street, p.locality, metro?.name].filter(Boolean).map(String).join(", ");
  const published = p.label === "published";
  const publisherSite = published ? (website ?? safeUrl(sources.find((s) => s.profile_url)?.profile_url)) : null;
  const rich = published || [p.phone, p.website, p.hours].filter(Boolean).length >= 2;

  const sections = new Map<string, typeof offerings>();
  for (const o of offerings) {
    const key = o.section ?? o.menu ?? "Menü";
    sections.set(key, [...(sections.get(key) ?? []), o]);
  }
  const price = (o: (typeof offerings)[number]) =>
    o.price == null ? "" : new Intl.NumberFormat("tr-TR", { style: "currency", currency: o.currency ?? "TRY", maximumFractionDigits: 2 }).format(o.price);
  const menu = offerings.length
    ? `<h2>Menü</h2>${[...sections.entries()]
        .map(([s, list]) => `<h3>${esc(s)}</h3><table>${list.map((o) => `<tr><td>${esc(o.name)}${o.description ? `<div class="m">${esc(o.description)}</div>` : ""}</td><td class="p">${esc(price(o))}</td></tr>`).join("")}</table>`)
        .join("")}`
    : "";

  const facts = [
    address && `<li>${esc(address)}</li>`,
    p.phone && `<li><a href="tel:+${esc(p.phone)}">+${esc(p.phone)}</a></li>`,
    website && `<li><a href="${esc(website)}" rel="noopener">${esc(new URL(website).host)}</a></li>`,
  ].filter(Boolean).join("");
  const kind = categoryName((p.category as string) ?? null);

  return layout({
    title: `${name} — ${kind}${p.locality ? `, ${p.locality}` : ""} | Lokadex`,
    description: `${name}: ${kind.toLocaleLowerCase("tr")}${address ? `, ${address}` : ""}.${offerings.length ? " Menü ve fiyatlar." : ""}${p.hours ? " Çalışma saatleri." : ""}`,
    path: `/p/${id}`,
    noindex: !rich,
    jsonLd: {
      "@context": "https://schema.org",
      "@type": (FOOD.includes(String(p.category)) ? "Restaurant" : "LocalBusiness"),
      name,
      ...(address ? { address: { "@type": "PostalAddress", streetAddress: p.street ?? undefined, addressLocality: p.locality ?? undefined, addressCountry: p.country ?? undefined } } : {}),
      geo: { "@type": "GeoCoordinates", latitude: p.lat, longitude: p.lng },
      ...(p.phone ? { telephone: `+${p.phone}` } : {}),
      ...(website ? { url: website } : {}),
    },
    body: `<nav class="crumbs"><a href="/">Lokadex</a>${metro ? ` › <a href="/${metro.id}/">${esc(metro.name)}</a>` : ""}</nav>
<h1>${esc(name)}</h1><p class="m">${esc(kind)}${p.cuisines ? ` · ${esc(String(p.cuisines).replace(/_/g, " ").split(" ").join(", "))}` : ""}</p>
${publisherSite ? `<p><a href="${esc(publisherSite)}"><strong>Menü ve web sitesi →</strong></a></p>` : ""}
<ul class="list">${facts}</ul>${hoursHtml(p.hours)}${menu}
<p class="m">${published ? "This place publishes its own details and menu." : "Listed from open data. Owners can publish their menu and hours through any Lokadex publisher, such as Lokand."}</p>`,
  });
}

export async function sitemapIndex(env: Env): Promise<string> {
  const max = (await env.PLACES_TR.prepare("SELECT MAX(rowid) AS m FROM place").first<{ m: number | null }>())?.m ?? 0;
  const chunks = Math.ceil(max / SITEMAP_CHUNK);
  const urls = [`${SITE}/sitemap-areas.xml`, ...Array.from({ length: chunks }, (_, i) => `${SITE}/sitemap-places-${i}.xml`)];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map((u) => `<sitemap><loc>${u}</loc></sitemap>`).join("")}</sitemapindex>`;
}

const urlset = (urls: string[]) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map((u) => `<url><loc>${esc(u)}</loc></url>`).join("")}</urlset>`;

export async function sitemapAreas(env: Env): Promise<string> {
  const urls: string[] = [];
  for (const m of METROS) {
    urls.push(`${SITE}/${m.id}/`);
    for (const a of await areasOf(env, m.id)) urls.push(`${SITE}/${m.id}/${slugOf(a.name)}/`);
  }
  return urlset(urls);
}

export async function sitemapPlaces(env: Env, chunk: number): Promise<string> {
  const { results } = await env.PLACES_TR.prepare(
    `SELECT id FROM place WHERE rowid > ? AND rowid <= ? AND status = 'active' AND ${RICH_SQL}`,
  )
    .bind(chunk * SITEMAP_CHUNK, (chunk + 1) * SITEMAP_CHUNK)
    .all<{ id: string }>();
  return urlset(results.map((r) => `${SITE}/p/${encodeURIComponent(r.id)}`));
}
