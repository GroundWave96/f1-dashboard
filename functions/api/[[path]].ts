/**
 * API do site (Cloudflare Pages Functions), em f1dash.pages.dev/api/...
 *
 *   /api/jolpica/current/driverStandings.json?limit=100  → Jolpica (história, campeonato, calendário)
 *   /api/openf1/laps?session_key=11407                   → OpenF1 (voltas, setores, telemetria...)
 *   /api/status                                          → situação do banco e da sincronização
 *   /api/agenda.ics?tipo=principais&lang=en              → agenda da temporada para assinar (server/agenda.ts)
 *   /api/radio?session_key=11420                         → textos do rádio da sessão (server/radio.ts)
 *   /api/og/sessao/11420.png                             → imagem de prévia de link (server/og)
 *
 * Responde a partir do banco D1 (server/cache.ts) e guarda uma cópia curta na borda da Cloudflare,
 * perto do visitante, para as próximas visitas nem precisarem consultar o banco.
 */
import { buildAgenda } from "../../server/agenda";
import { BadRequestError, type CacheEnv, DAY, getOrFetch, parseRequest, UpstreamError } from "../../server/cache";
import { shareImage } from "../../server/og/share";
import { sessionTranscripts } from "../../server/radio";

const json = (data: unknown, status = 200, cacheControl = "no-store") =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": cacheControl },
  });

async function status(env: CacheEnv) {
  const [totals, runs] = await env.DB.batch([
    env.DB.prepare("SELECT COUNT(*) AS entries, SUM(immutable) AS immutable, MAX(fetched_at) AS last_fetch FROM cache"),
    env.DB.prepare("SELECT started_at, finished_at, fetched, failed, note FROM sync_runs ORDER BY id DESC LIMIT 5"),
  ]);
  return json({ cache: totals.results[0], lastSyncRuns: runs.results });
}

// Agenda para assinar (Google Agenda, iPhone, Outlook): os aplicativos consultam sozinhos de tempos em tempos
async function agenda(env: CacheEnv, url: URL, waitUntil: (promise: Promise<unknown>) => void) {
  const edgeKey = new Request(`${url.origin}/api/agenda.ics?lang=${url.searchParams.get("lang") === "en" ? "en" : "pt"}&tipo=${url.searchParams.get("tipo") === "principais" ? "principais" : "tudo"}`);
  const fromEdge = await caches.default.match(edgeKey);
  if (fromEdge) return fromEdge;
  try {
    const response = new Response(await buildAgenda(env, url), {
      headers: {
        "content-type": "text/calendar; charset=utf-8",
        "content-disposition": 'inline; filename="f1dash.ics"',
        "cache-control": "public, max-age=3600",
      },
    });
    waitUntil(caches.default.put(edgeKey, response.clone()));
    return response;
  } catch {
    return new Response("Agenda indisponível no momento", { status: 503, headers: { "retry-after": "600", "cache-control": "no-store" } });
  }
}

// Imagem de prévia de link (server/og): desenhada uma vez, guardada no banco e na borda da Cloudflare
async function ogImage(env: CacheEnv, url: URL, kind: string, file: string, waitUntil: (promise: Promise<unknown>) => void) {
  const id = file.replace(/\.png$/, "");
  const edgeKey = new Request(`${url.origin}/api/og/${kind}/${id}.png?v=${url.searchParams.get("v") ?? ""}`);
  const fromEdge = await caches.default.match(edgeKey);
  if (fromEdge) return fromEdge;
  const image = await shareImage(env, kind, id).catch(() => null);
  if (!image) return Response.redirect(`${url.origin}/opengraph-image.png`, 302);
  const response = new Response(image.png, {
    headers: { "content-type": "image/png", "cache-control": `public, max-age=${image.settled ? 30 * 86_400 : 3600}` },
  });
  waitUntil(caches.default.put(edgeKey, response.clone()));
  return response;
}

export const onRequestGet: PagesFunction<CacheEnv> = async ({ request, env, params, waitUntil }) => {
  const segments = (params.path as string[] | undefined) ?? [];
  if (segments[0] === "status") return status(env);

  const url = new URL(request.url);
  if (segments.length === 1 && segments[0] === "agenda.ics") return agenda(env, url, waitUntil);
  if (segments.length === 3 && segments[0] === "og") return ogImage(env, url, segments[1], segments[2], waitUntil);
  if (segments.length === 1 && segments[0] === "radio") {
    // Textos do rádio de uma sessão (transcrição e tradução feitas pelo robô; vão chegando aos poucos)
    const key = url.searchParams.get("session_key") ?? "";
    if (!/^\d{1,7}$/.test(key)) return json({ error: "Sessão inválida" }, 400);
    return json(await sessionTranscripts(env, Number(key)).catch(() => ({})), 200, "public, max-age=300");
  }
  const [source = "", ...rest] = segments;
  let req;
  try {
    req = parseRequest(source, rest.join("/"), url.search);
  } catch (error) {
    if (error instanceof BadRequestError) return json({ error: error.message }, 400);
    throw error;
  }

  const edgeCache = caches.default;
  const edgeKey = new Request(`${url.origin}/api/${req.source}/${req.path}${req.query ? `?${req.query}` : ""}`);
  const fromEdge = await edgeCache.match(edgeKey);
  if (fromEdge) {
    const response = new Response(fromEdge.body, fromEdge);
    response.headers.set("x-f1dash-cache", "edge");
    return response;
  }

  try {
    const result = await getOrFetch(env, req, { defer: (promise) => waitUntil(promise) });
    // Dado definitivo fica 1 dia no navegador; dado "vivo" no máximo 5 minutos
    const secondsLeft = Math.floor((result.expiresAt - Date.now()) / 1000);
    const maxAge = result.state === "stale" ? 30 : result.immutable ? DAY / 1000 : Math.max(30, Math.min(300, secondsLeft));
    const response = new Response(result.body, {
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": `public, max-age=${maxAge}`,
        "x-f1dash-cache": result.state,
      },
    });
    if (result.state !== "stale") waitUntil(edgeCache.put(edgeKey, response.clone()));
    return response;
  } catch (error) {
    if (error instanceof UpstreamError) return json({ error: "Fonte de dados indisponível", status: error.status }, 502, "public, max-age=15");
    throw error;
  }
};
