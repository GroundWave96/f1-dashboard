/**
 * /sessao?s=KEY: a mesma página estática, com a prévia de link da sessão (título, resultado e imagem
 * com os 3 primeiros) para quando alguém manda o link no WhatsApp ou numa rede social.
 */
import type { CacheEnv } from "../server/cache";
import { personalize } from "../server/og/meta";
import { sessionShare } from "../server/og/share";

export const onRequestGet: PagesFunction<CacheEnv> = async ({ request, env, next }) => {
  const key = new URL(request.url).searchParams.get("s");
  if (!key || !/^\d{1,7}$/.test(key)) return next();
  return personalize(next, () => sessionShare(env, Number(key)));
};
