import { Hono, type Context } from "hono";
import { cors } from "hono/cors";
import type { Env } from "./env";
import { mcpHandler } from "./mcp";
import { areaPage, directoryHome, metroPage, placePage, sitemapAreas, sitemapIndex, sitemapPlaces, SITE } from "./directory";
import { PAGE } from "./page";
import { ATTRIBUTION, getPlace, SearchError, searchPlaces } from "./search";

export const app = new Hono<{ Bindings: Env }>();

app.use("*", cors({ origin: "*", allowHeaders: ["content-type", "authorization", "mcp-protocol-version", "mcp-session-id"], exposeHeaders: ["mcp-session-id"] }));

app.get("/", (c) =>
  (c.req.header("accept") ?? "").includes("text/html")
    ? c.html(PAGE)
    : c.json({
    service: "Lokadex",
    about: "An open index of places and their offerings for AI agents. Free for everyone. A Lokand project: https://lokand.com",
    endpoints: {
      search: "/v1/places/search?q=sushi&near=Kadıköy",
      place: "/v1/places/{id}",
      mcp: "/mcp",
    },
    coverage: ["istanbul"],
    attribution: ATTRIBUTION,
  }),
);

app.get("/health", (c) => c.json({ ok: true, service: "lokadex", by: "Lokand" }));

const num = (v: string | undefined) => (v !== undefined && v.trim() !== "" && Number.isFinite(+v) ? +v : undefined);

app.get("/v1/places/search", async (c) => {
  const q = c.req.query();
  try {
    const result = await searchPlaces(c.env, {
      q: q.q,
      near: q.near,
      lat: num(q.lat),
      lng: num(q.lng),
      radiusM: num(q.radius_m),
      openNow: q.open_now === "true" || q.open_now === "1",
      limit: num(q.limit),
    });
    return c.json(result, 200, { "cache-control": "public, max-age=60" });
  } catch (e) {
    if (e instanceof SearchError) return c.json({ error: e.code, message: e.message }, 400);
    throw e;
  }
});

app.get("/v1/places/:id", async (c) => {
  const place = await getPlace(c.env, c.req.param("id"));
  return place ? c.json(place, 200, { "cache-control": "public, max-age=60" }) : c.json({ error: "not_found" }, 404);
});

app.all("/mcp", (c) => mcpHandler(c.env, c.req.raw));

// Directory pages change only when the index is rebuilt, so the edge keeps
// them for an hour and serves them stale for a day while refreshing.
const PAGE_CACHE = "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400";

async function cached(c: Context<{ Bindings: Env }>, render: () => Promise<Response>): Promise<Response> {
  const cache = (caches as unknown as { default: Cache }).default;
  const key = new Request(c.req.url, { method: "GET" });
  const hit = await cache.match(key);
  if (hit) return hit;
  const res = await render();
  if (res.status === 200) c.executionCtx.waitUntil(cache.put(key, res.clone()));
  return res;
}

const html = (body: string | null) =>
  body === null
    ? new Response("Not found", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } })
    : new Response(body, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": PAGE_CACHE } });
const xml = (body: string) => new Response(body, { headers: { "content-type": "application/xml; charset=utf-8", "cache-control": PAGE_CACHE } });

app.get("/robots.txt", (c) => c.text(`User-agent: *\nAllow: /\nDisallow: /v1/\nDisallow: /mcp\n\nSitemap: ${SITE}/sitemap.xml\n`));
app.get("/sitemap.xml", (c) => cached(c, async () => xml(await sitemapIndex(c.env))));
app.get("/sitemap-areas.xml", (c) => cached(c, async () => xml(await sitemapAreas(c.env))));
app.get("/:file{sitemap-places-[0-9]+\\.xml}", (c) =>
  cached(c, async () => xml(await sitemapPlaces(c.env, Number(/\d+/.exec(c.req.param("file"))![0])))),
);
app.get("/places/", () => html(directoryHome()));
app.get("/p/:id", (c) => cached(c, async () => html(await placePage(c.env, c.req.param("id")))));
app.get("/:metro{[a-z-]+}/", (c) => cached(c, async () => html(await metroPage(c.env, c.req.param("metro")))));
app.get("/:metro{[a-z-]+}/:area{[a-z0-9-]+}/", (c) =>
  cached(c, async () => html(await areaPage(c.env, c.req.param("metro"), c.req.param("area")))),
);

app.notFound((c) => c.json({ error: "not_found" }, 404));
