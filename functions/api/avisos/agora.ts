/**
 * /api/avisos/agora: texto do aviso da sessão que está para começar. O programa de fundo do site
 * (public/sw.js) pede isto quando recebe o toque do robô e mostra a notificação.
 */
import { type PushEnv, upcomingNotice } from "../../../server/push";

export const onRequestGet: PagesFunction<PushEnv> = async ({ env }) => {
  const notice = await upcomingNotice(env).catch(() => null);
  return new Response(JSON.stringify(notice), {
    status: notice ? 200 : 404,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
};
