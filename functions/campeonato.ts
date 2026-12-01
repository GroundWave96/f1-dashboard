/**
 * /campeonato?piloto=ID: a mesma página estática, com a prévia de link do piloto (posição, pontos e
 * vitórias na imagem) para quando alguém manda o link no WhatsApp ou numa rede social.
 */
import type { CacheEnv } from "../server/cache";
import { personalize } from "../server/og/meta";
import { driverShare } from "../server/og/share";

export const onRequestGet: PagesFunction<CacheEnv> = async ({ request, env, next }) => {
  const id = new URL(request.url).searchParams.get("piloto");
  if (!id || !/^[a-z0-9_]{2,40}$/.test(id)) return next();
  return personalize(next, () => driverShare(env, id));
};
