/**
 * Avisos de largada (notificações no celular e no computador), sem custo e sem manutenção:
 *
 * - Quem ativa no site fica guardado no banco (tabela push_subscriptions: só o endereço de entrega que o
 *   navegador gera, nada pessoal).
 * - O robô (worker, a cada 10 minutos) vê no calendário se alguma sessão começa nos próximos 20 minutos e
 *   manda um "toque" para cada inscrito, uma vez por sessão (tabela push_sent).
 * - O toque vai vazio (sem conteúdo criptografado): o programa de fundo do site (public/sw.js) recebe,
 *   pergunta a /api/avisos/agora qual sessão está para começar e mostra a notificação.
 * - Endereços que o serviço de notificação diz que não existem mais (a pessoa desinstalou, bloqueou)
 *   saem do banco sozinhos.
 *
 * A autenticação com os serviços de notificação (Apple, Google, Mozilla, Microsoft) usa o par de chaves
 * VAPID: a pública fica no site (src/lib/push.ts) e aqui; a privada é um segredo do worker (VAPID_PRIVATE_JWK).
 */
import { type CacheEnv, getOrFetch } from "./cache";

export const VAPID_PUBLIC_KEY = "BOFnnMYja2MCEGHfAdrEPXg5dwutD-XgCGQquDZg5v8HTvaxA3Fldo3iw4mZ3ycfqJw0S3DpRARaSQ8jCIwWZQk";

export interface PushEnv extends CacheEnv {
  VAPID_PRIVATE_JWK?: string;
  // O próprio worker (para dividir envios grandes em várias execuções, cada uma com seu limite)
  SELF?: Fetcher;
  PUSH_TOKEN?: string;
}

const MINUTE = 60_000;
// O aviso sai quando a sessão está a menos de 20 minutos (o robô roda a cada 10: chega entre 10 e 20 antes)
const LEAD = 20 * MINUTE;
// Por execução, no máximo isto de envios (o plano gratuito permite 50 requisições externas)
const BATCH = 35;

// Serviços de notificação conhecidos: o banco só aceita endereços deles (nada de mandar requisições a
// qualquer lugar)
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^web\.push\.apple\.com$/, /\.notify\.windows\.com$/, /^android\.googleapis\.com$/];

export function validEndpoint(endpoint: unknown): endpoint is string {
  if (typeof endpoint !== "string" || endpoint.length > 1000) return false;
  try {
    const url = new URL(endpoint);
    return url.protocol === "https:" && PUSH_HOSTS.some((host) => host.test(url.hostname));
  } catch {
    return false;
  }
}

// ---- Calendário: sessões com horário ----

interface Moment {
  date: string;
  time?: string;
}

interface Race extends Moment {
  season: string;
  round: string;
  raceName: string;
  FirstPractice?: Moment;
  SecondPractice?: Moment;
  ThirdPractice?: Moment;
  SprintQualifying?: Moment;
  Sprint?: Moment;
  Qualifying?: Moment;
}

export interface ScheduledSession {
  id: string;
  start: number;
  main: boolean;
  raceName: string;
  name: { pt: string; en: string };
}

const SESSIONS = [
  { key: "FirstPractice", id: "fp1", main: false, name: { pt: "Treino Livre 1", en: "Practice 1" } },
  { key: "SecondPractice", id: "fp2", main: false, name: { pt: "Treino Livre 2", en: "Practice 2" } },
  { key: "ThirdPractice", id: "fp3", main: false, name: { pt: "Treino Livre 3", en: "Practice 3" } },
  { key: "SprintQualifying", id: "sq", main: true, name: { pt: "Qualificação Sprint", en: "Sprint Qualifying" } },
  { key: "Sprint", id: "sprint", main: true, name: { pt: "Sprint", en: "Sprint" } },
  { key: "Qualifying", id: "quali", main: true, name: { pt: "Classificação", en: "Qualifying" } },
] as const;

export async function scheduledSessions(env: CacheEnv): Promise<ScheduledSession[]> {
  const result = await getOrFetch(env, { source: "jolpica", path: "current.json", query: "" }, { touch: false });
  const races = (JSON.parse(result.body) as { MRData?: { RaceTable?: { Races?: Race[] } } }).MRData?.RaceTable?.Races ?? [];
  const out: ScheduledSession[] = [];
  for (const race of races) {
    const list = [
      ...SESSIONS.map((s) => ({ moment: race[s.key] as Moment | undefined, id: s.id, main: s.main, name: s.name })),
      { moment: race as Moment, id: "race", main: true, name: { pt: "Corrida", en: "Race" } },
    ];
    for (const s of list) {
      if (!s.moment?.date || !s.moment.time) continue;
      const start = Date.parse(`${s.moment.date}T${s.moment.time}`);
      if (Number.isFinite(start)) out.push({ id: `${race.season}-${race.round}-${s.id}`, start, main: s.main, raceName: race.raceName, name: s.name });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

/** Texto da notificação da sessão mais próxima (o programa de fundo do site pede isto ao receber o toque). */
export async function upcomingNotice(env: CacheEnv, now = Date.now()) {
  const sessions = await scheduledSessions(env);
  const session = sessions.find((s) => s.start > now - 10 * MINUTE && s.start - now <= LEAD + 15 * MINUTE);
  if (!session) return null;
  const minutes = Math.max(0, Math.round((session.start - now) / MINUTE));
  const isRace = session.id.endsWith("-race") || session.id.endsWith("-sprint");
  return {
    id: session.id,
    url: "/",
    pt: {
      title: `${isRace ? "🏁" : "⏱️"} ${session.name.pt} ${minutes > 0 ? `em ${minutes} min` : "começando"}`,
      body: `${session.raceName}. Toque para acompanhar.`,
    },
    en: {
      title: `${isRace ? "🏁" : "⏱️"} ${session.name.en} ${minutes > 0 ? `in ${minutes} min` : "starting"}`,
      body: `${session.raceName}. Tap to follow along.`,
    },
  };
}

// ---- Envio ----

const base64url = (bytes: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

let signingKey: CryptoKey | null = null;

async function vapidHeader(env: PushEnv, endpoint: string, cache: Map<string, string>) {
  const audience = new URL(endpoint).origin;
  const known = cache.get(audience);
  if (known) return known;
  if (!signingKey) {
    signingKey = await crypto.subtle.importKey("jwk", JSON.parse(env.VAPID_PRIVATE_JWK!), { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  }
  const encode = (value: unknown) => base64url(new TextEncoder().encode(JSON.stringify(value)));
  const unsigned = `${encode({ typ: "JWT", alg: "ES256" })}.${encode({ aud: audience, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: "https://f1dash.pages.dev/sobre" })}`;
  const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, signingKey, new TextEncoder().encode(unsigned));
  const header = `vapid t=${unsigned}.${base64url(signature)}, k=${VAPID_PUBLIC_KEY}`;
  cache.set(audience, header);
  return header;
}

/** Manda o toque para um lote de inscritos; devolve quantos foram entregues. */
export async function sendBatch(env: PushEnv, sessionId: string, main: boolean, offset: number, limit: number) {
  const { results } = await env.DB.prepare(
    `SELECT endpoint FROM push_subscriptions WHERE ${main ? "1 = 1" : "scope = 'tudo'"} ORDER BY created_at LIMIT ? OFFSET ?`,
  )
    .bind(limit, offset)
    .all<{ endpoint: string }>();
  const headers = new Map<string, string>();
  const gone: string[] = [];
  let delivered = 0;
  await Promise.all(
    results.map(async ({ endpoint }) => {
      try {
        const res = await fetch(endpoint, {
          method: "POST",
          headers: {
            authorization: await vapidHeader(env, endpoint, headers),
            ttl: "900",
            urgency: "high",
            topic: sessionId.replace(/[^\w-]/g, "").slice(0, 32),
            "content-length": "0",
          },
        });
        if (res.status === 404 || res.status === 410) gone.push(endpoint);
        else if (res.ok) delivered++;
      } catch {
        // Falha passageira: tenta de novo só na próxima sessão
      }
    }),
  );
  if (gone.length) {
    await env.DB.prepare(`DELETE FROM push_subscriptions WHERE endpoint IN (${gone.map(() => "?").join(",")})`).bind(...gone).run();
  }
  return { delivered, count: results.length };
}

/** Chamado pelo robô a cada execução: avisa das sessões que começam nos próximos 20 minutos. */
export async function sendStartAlerts(env: PushEnv, now = Date.now()) {
  if (!env.VAPID_PRIVATE_JWK) return "";
  const sessions = await scheduledSessions(env);
  const due = sessions.filter((s) => s.start > now && s.start - now <= LEAD);
  const notes: string[] = [];
  for (const session of due) {
    // Uma vez por sessão: quem marca primeiro manda
    const claim = await env.DB.prepare("INSERT OR IGNORE INTO push_sent (session_id, sent_at) VALUES (?, ?)").bind(session.id, now).run();
    if (!claim.meta.changes) continue;
    const total =
      (await env.DB.prepare(`SELECT COUNT(*) AS n FROM push_subscriptions WHERE ${session.main ? "1 = 1" : "scope = 'tudo'"}`).first<{ n: number }>())?.n ?? 0;
    if (!total) continue;
    // Primeiro lote aqui; os seguintes em execuções separadas do próprio worker (cada uma com seu limite)
    const first = await sendBatch(env, session.id, session.main, 0, BATCH);
    const extra: Promise<unknown>[] = [];
    for (let offset = BATCH; offset < total; offset += BATCH) {
      if (!env.SELF || !env.PUSH_TOKEN) break;
      extra.push(
        env.SELF.fetch("https://f1dash-sync/push", {
          method: "POST",
          headers: { "content-type": "application/json", "x-push-token": env.PUSH_TOKEN },
          body: JSON.stringify({ sessionId: session.id, main: session.main, offset, limit: BATCH }),
        }).catch(() => null),
      );
    }
    await Promise.all(extra);
    notes.push(`avisos ${session.id}: ${first.delivered}/${total}`);
  }
  // Limpeza: marcas de envio com mais de 30 dias
  if (due.length) await env.DB.prepare("DELETE FROM push_sent WHERE sent_at < ?").bind(now - 30 * 24 * 60 * MINUTE).run();
  return notes.join("; ");
}
