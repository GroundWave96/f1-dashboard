/**
 * Worker f1dash-sync: roda sozinho a cada 10 minutos (Cron Trigger da Cloudflare) e mantém o banco
 * do site atualizado. Também manda os avisos de largada (server/push.ts) e transcreve o rádio das
 * equipes (server/radio.ts).
 * Não tem endereço público; o site lê os dados pela própria API (functions/). O único pedido que ele
 * aceita vem dele mesmo (ligação SELF), para dividir envios grandes de avisos em várias execuções.
 */
import { type PushEnv, sendBatch, sendStartAlerts } from "../../server/push";
import { type RadioEnv, transcribePending } from "../../server/radio";
import { runSync } from "../../server/sync";

type Env = PushEnv & RadioEnv;

export default {
  async scheduled(_controller, env, ctx) {
    ctx.waitUntil(
      (async () => {
        // Avisos primeiro: são os que têm hora marcada. Se saiu algum, a sincronização busca menos nesta rodada
        const alerts = await sendStartAlerts(env).catch((error) => {
          console.error("avisos", error);
          return "";
        });
        // Rádio: poucos áudios por rodada (cada um é uma requisição externa); numa rodada com avisos, nenhum
        const radio = await transcribePending(env, alerts ? 0 : 3).catch((error) => {
          console.error("rádio", error);
          return "";
        });
        const note = [alerts, radio].filter(Boolean).join("; ");
        await runSync(env, { ...(alerts ? { maxFetches: 3 } : {}), ...(note ? { note } : {}) });
      })(),
    );
  },

  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method !== "POST" || url.pathname !== "/push" || !env.PUSH_TOKEN || request.headers.get("x-push-token") !== env.PUSH_TOKEN) {
      return new Response("Não encontrado", { status: 404 });
    }
    const { sessionId, main, offset, limit } = (await request.json()) as { sessionId: string; main: boolean; offset: number; limit: number };
    const result = await sendBatch(env, String(sessionId), Boolean(main), Math.max(0, Number(offset) || 0), Math.min(35, Math.max(1, Number(limit) || 35)));
    return Response.json(result);
  },
} satisfies ExportedHandler<Env>;
