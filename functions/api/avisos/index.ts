/**
 * /api/avisos: ativar (POST) ou desativar (DELETE) os avisos de largada deste navegador.
 * Corpo: { endpoint, scope: "principais" | "tudo", lang: "pt" | "en" }. Ver server/push.ts.
 */
import { type PushEnv, validEndpoint } from "../../../server/push";

const reply = (status: number, data: unknown = { ok: status < 300 }) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

async function readBody(request: Request) {
  if (Number(request.headers.get("content-length") ?? 0) > 4000) return null;
  try {
    return (await request.json()) as { endpoint?: unknown; scope?: unknown; lang?: unknown };
  } catch {
    return null;
  }
}

export const onRequestPost: PagesFunction<PushEnv> = async ({ request, env }) => {
  const body = await readBody(request);
  if (!body || !validEndpoint(body.endpoint)) return reply(400, { error: "Endereço de aviso inválido" });
  const scope = body.scope === "tudo" ? "tudo" : "principais";
  const lang = body.lang === "en" ? "en" : "pt";
  await env.DB.prepare(
    "INSERT INTO push_subscriptions (endpoint, scope, lang, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(endpoint) DO UPDATE SET scope = excluded.scope, lang = excluded.lang",
  )
    .bind(body.endpoint, scope, lang, Date.now())
    .run();
  return reply(200);
};

export const onRequestDelete: PagesFunction<PushEnv> = async ({ request, env }) => {
  const body = await readBody(request);
  if (!body || !validEndpoint(body.endpoint)) return reply(400, { error: "Endereço de aviso inválido" });
  await env.DB.prepare("DELETE FROM push_subscriptions WHERE endpoint = ?").bind(body.endpoint).run();
  return reply(200);
};
