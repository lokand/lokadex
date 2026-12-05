import { env, SELF } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { fold, geohash } from "@lokadex/core";

const MODA = { lat: 40.9839, lng: 29.0255 };

async function place(id: string, name: string, opts: { label?: string; phone?: string; website?: string; hours?: object; lat?: number; category?: string } = {}) {
  const lat = opts.lat ?? MODA.lat + 0.001;
  const lng = MODA.lng;
  await env.PLACES_TR.prepare(
    `INSERT INTO place (id, metro, name, name_folded, lat, lng, cell5, cell7, street, locality, category, phone, website, hours, timezone, label, updated_at)
     VALUES (?, 'istanbul', ?, ?, ?, ?, ?, ?, 'Moda Cd. 1', 'Kadıköy', ?, ?, ?, ?, 'Europe/Istanbul', ?, ?)`,
  )
    .bind(id, name, fold(name), lat, lng, geohash(lat, lng, 5), geohash(lat, lng, 7), opts.category ?? "restaurant", opts.phone ?? null, opts.website ?? null, opts.hours ? JSON.stringify(opts.hours) : null, opts.label ?? "listed", Date.now())
    .run();
}

beforeAll(async () => {
  await env.CORE.prepare(
    "INSERT INTO area (id, metro, name, name_folded, kind, lat, lng, radius_m) VALUES ('moda', 'istanbul', 'Moda', 'moda', 'neighbourhood', ?, ?, 900)",
  )
    .bind(MODA.lat, MODA.lng)
    .run();
  await place("d-pub", "Koala Kaktüs", { label: "published", website: "https://koalakaktus.com/" });
  await place("d-rich", "Moda Balıkçısı", { phone: "902161234567", hours: { mon: { open: "10:00", close: "22:00" } } });
  await place("d-thin", "Bilinmeyen Büfe");
  await place("d-far", "Uzak Lokanta", { phone: "902160000000", website: "https://uzak.example/", lat: MODA.lat + 0.05 });
  await place("d-salon", "Moda Kuaför", { phone: "902161111111", website: "https://kuafor.example/", category: "hair_salon" });
  await env.PLACES_TR.prepare(
    "INSERT INTO offering (id, place_id, source, section, name, name_folded, price, currency, updated_at) VALUES ('do1', 'd-pub', 'publisher:lokand.com', 'Kahvaltı', 'Menemen <b>', 'menemen', 180, 'TRY', 1)",
  ).run();
});

const get = (path: string) => SELF.fetch(`https://lokadex.test${path}`);

describe("directory", () => {
  it("lists an area's food places worth a visit, published ones first", async () => {
    const res = await get("/istanbul/moda/");
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body.indexOf("Koala Kaktüs")).toBeGreaterThan(-1);
    expect(body.indexOf("Koala Kaktüs")).toBeLessThan(body.indexOf("Moda Balıkçısı"));
    for (const name of ["Bilinmeyen Büfe", "Uzak Lokanta", "Moda Kuaför"]) expect(body).not.toContain(name);
    expect(body).toContain('href="/p/d-rich"');
  });

  it("links the metro page to its areas and 404s unknown ones", async () => {
    expect(await (await get("/istanbul/")).text()).toContain('href="/istanbul/moda/"');
    expect((await get("/atlantis/")).status).toBe(404);
    expect((await get("/istanbul/atlantis/")).status).toBe(404);
  });

  it("shows a published place's menu, escaped, and links its own site", async () => {
    const body = await (await get("/p/d-pub")).text();
    expect(body).toContain('href="https://koalakaktus.com/"');
    expect(body).toContain("Menemen &lt;b&gt;");
    expect(body).not.toContain('name="robots"');
  });

  it("keeps thin places out of search", async () => {
    expect(await (await get("/p/d-thin")).text()).toContain('<meta name="robots" content="noindex">');
    expect((await get("/p/nope")).status).toBe(404);
  });

  it("serves sitemaps of rich places and areas", async () => {
    expect(await (await get("/sitemap.xml")).text()).toContain("/sitemap-places-0.xml");
    const places = await (await get("/sitemap-places-0.xml")).text();
    expect(places).toContain("/p/d-pub");
    expect(places).toContain("/p/d-rich");
    expect(places).not.toContain("/p/d-thin");
    expect(await (await get("/sitemap-areas.xml")).text()).toContain("/istanbul/moda/");
    expect(await (await get("/robots.txt")).text()).toContain("Sitemap: https://lokadex.org/sitemap.xml");
  });
});
