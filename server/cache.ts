/**
 * Cópia das APIs de F1 (Jolpica e OpenF1) no banco D1 da Cloudflare.
 * Usada pela API do site (functions/) e pelo Worker de sincronização (worker/).
 *
 * Fluxo: dado válido no banco → devolve na hora; vencido ou ausente → busca na fonte e grava;
 * fonte fora do ar → devolve o último dado guardado, mesmo vencido. Assim o site continua
 * funcionando quando a Jolpica ou o OpenF1 caem ou limitam as requisições.
 *
 * A terceira fonte, "fia", são os documentos dos comissários de cada etapa (server/fia.ts).
 */
import { FiaError, fetchFiaDecision, fetchFiaEvent } from "./fia";

export type Source = "jolpica" | "openf1" | "fia";

export interface CacheEnv {
  DB: D1Database;
}

export interface CacheRequest {
  source: Source;
  path: string; // "current/driverStandings.json" ou "laps"
  query: string; // parâmetros já validados e em ordem fixa ("limit=100&offset=0")
}

export interface CachedResponse {
  body: string;
  state: "hit" | "miss" | "stale";
  expiresAt: number;
  immutable: boolean;
}

interface Row {
  body: string;
  expires_at: number;
  immutable: number;
  last_access: number;
}

interface Policy {
  ttl: number;
  immutable: boolean;
}

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

const UPSTREAM: Record<Exclude<Source, "fia">, string> = {
  jolpica: "https://api.jolpi.ca/ergast/f1/",
  openf1: "https://api.openf1.org/v1/",
};

// O D1 aceita no máximo 2 MB por linha; respostas maiores passam direto, sem guardar
const MAX_BODY_BYTES = 1_900_000;

/**
 * Dados que ainda mudam depois da sessão: resultado, grid e mensagens da direção de prova (decisões dos
 * comissários saem horas ou dias depois) e as paradas (o OpenF1 completa o tempo com o carro parado
 * horas depois). Continuam sendo renovados até RULINGS_SETTLE depois do fim.
 */
export const RULINGS_ENDPOINTS = new Set(["session_result", "starting_grid", "race_control", "pit"]);
export const RULINGS_SETTLE = 4 * DAY;

/**
 * Voltas, pneus, posições e ultrapassagens: o OpenF1 às vezes publica incompleto e corrige nos dias
 * seguintes (em Abu Dhabi 2026 faltava o primeiro trecho de pneu de quase todos). Renovados a cada 6 horas
 * até RULINGS_SETTLE; aí ficam definitivos.
 */
const CORRECTED_ENDPOINTS = new Set(["laps", "stints", "position", "overtakes", "drivers"]);

const OPENF1_ENDPOINTS = new Set([
  "car_data", "championship_drivers", "championship_teams", "drivers", "intervals", "laps", "location",
  "meetings", "overtakes", "pit", "position", "race_control", "sessions", "session_result",
  "starting_grid", "stints", "team_radio", "weather",
]);
// Telemetria (~3,7 leituras por segundo): sem filtro por piloto uma sessão passa de dezenas de MB
const OPENF1_NEEDS_DRIVER = new Set(["car_data", "location"]);

export class UpstreamError extends Error {
  constructor(public status: number) {
    super(`Fonte respondeu ${status}`);
  }
}

export class BadRequestError extends Error {}

/**
 * Valida o pedido vindo do site e monta a forma canônica (parâmetros em ordem alfabética),
 * para "a=1&b=2" e "b=2&a=1" usarem a mesma linha do banco.
 */
export function parseRequest(source: string, path: string, rawQuery: string): CacheRequest {
  // Partes cruas: o OpenF1 usa filtros como "date>=2026-11-07T15:00:00" (o operador fica no nome)
  const parts = rawQuery.replace(/^\?/, "").split("&").filter(Boolean);
  for (const part of parts) {
    if (!/^[\w.:<>=+%-]+$/.test(part)) throw new BadRequestError(`Parâmetro inválido: ${part}`);
  }
  const query = parts.sort().join("&");

  if (source === "jolpica") {
    if (!/^[\w/]+\.json$/.test(path) || path.includes("..")) throw new BadRequestError("Caminho inválido");
    if (parts.some((part) => !/^(limit|offset)=\d+$/.test(part))) throw new BadRequestError("Só limit e offset são aceitos");
    return { source, path, query };
  }

  if (source === "openf1") {
    if (!OPENF1_ENDPOINTS.has(path)) throw new BadRequestError("Endpoint desconhecido");
    if (OPENF1_NEEDS_DRIVER.has(path) && !parts.some((part) => part.startsWith("driver_number="))) {
      throw new BadRequestError("Telemetria exige driver_number");
    }
    return { source, path, query };
  }

  if (source === "fia" && path === "decision") {
    // "decision?file=<nome do PDF>": a decisão de um documento (lida do PDF)
    const file = parts.length === 1 && parts[0].startsWith("file=") ? safeDecode(parts[0].slice(5)) : null;
    if (!file || file.length > 250 || !/^[\w.%()'-]+\.pdf$/i.test(file)) throw new BadRequestError("Documento inválido");
    return { source, path, query };
  }

  if (source === "fia") {
    // Só "documents?event=<nome da etapa>&year=<ano>"
    const event = parts.find((part) => part.startsWith("event="));
    const year = parts.find((part) => /^year=20\d\d$/.test(part));
    if (path !== "documents" || parts.length !== 2 || !event || !year || event.length > 120) throw new BadRequestError("Pedido inválido");
    try {
      decodeURIComponent(event.slice(6));
    } catch {
      throw new BadRequestError("Nome da etapa inválido");
    }
    return { source, path, query };
  }

  throw new BadRequestError("Fonte desconhecida");
}

function safeDecode(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

export const cacheKey = (req: CacheRequest) => `${req.source}:${req.path}${req.query ? `?${req.query}` : ""}`;

/** Caminho inverso: transforma uma chave do banco de volta em pedido (usado pelo Worker). */
export function requestFromKey(key: string): CacheRequest {
  const [source, rest] = [key.slice(0, key.indexOf(":")), key.slice(key.indexOf(":") + 1)];
  const [path, query = ""] = rest.split("?");
  return { source: source as Source, path, query };
}

const upstreamUrl = (req: CacheRequest) => `${UPSTREAM[req.source as Exclude<Source, "fia">]}${req.path}${req.query ? `?${req.query}` : ""}`;

async function fetchFia(req: CacheRequest): Promise<string> {
  const params = new URLSearchParams(req.query);
  try {
    if (req.path === "decision") return JSON.stringify({ decision: await fetchFiaDecision(params.get("file") ?? "") });
    const event = await fetchFiaEvent(Number(params.get("year")), params.get("event") ?? "");
    return JSON.stringify(event ?? { page: null, docs: [] });
  } catch (error) {
    throw new UpstreamError(error instanceof FiaError ? error.status : 504);
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Os servidores da Cloudflare são compartilhados com outros sites, então a Jolpica às vezes
// responde 429 (limite de requisições) mesmo com pouco uso nosso: vale insistir algumas vezes
const RETRY_DELAYS = [800, 1600];

async function fetchUpstream(req: CacheRequest): Promise<string> {
  if (req.source === "fia") return fetchFia(req);
  let status = 504;
  for (let attempt = 0; ; attempt++) {
    let retryAfter = 0;
    try {
      const res = await fetch(upstreamUrl(req), {
        headers: { accept: "application/json", "user-agent": "f1dash (https://f1dash.pages.dev)" },
        signal: AbortSignal.timeout(12_000),
      });
      if (res.ok) return await res.text();
      // O OpenF1 responde 404 quando a consulta não tem resultados (ex.: sessão que ainda não aconteceu)
      if (res.status === 404 && req.source === "openf1") return "[]";
      status = res.status;
      // 429 = limite de requisições; 5xx = instabilidade. Outros erros não adianta repetir.
      if (status !== 429 && status < 500) break;
      // OpenF1 gratuito: o limite é por minuto (30), então insistir em segundos só gera mais recusas;
      // quem tenta de novo, com mais intervalo, é o navegador
      if (status === 429 && req.source === "openf1") break;
      retryAfter = Number(res.headers.get("retry-after")) * 1000 || 0;
    } catch {
      status = 504;
    }
    if (attempt >= RETRY_DELAYS.length) break;
    await sleep(Math.min(Math.max(retryAfter, RETRY_DELAYS[attempt]), 3000));
  }
  throw new UpstreamError(status);
}

/** Fim (epoch ms) das sessões de uma resposta de /sessions ou /meetings. */
export function sessionEnds(body: string): number[] {
  try {
    return (JSON.parse(body) as { date_end?: string }[]).map((s) => Date.parse(s.date_end ?? "")).filter(Number.isFinite);
  } catch {
    return [];
  }
}

/**
 * Por quanto tempo o dado vale. Temporadas e sessões encerradas não mudam mais (30 dias);
 * dados da temporada atual e de sessões recentes são renovados em minutos.
 */
async function policyFor(env: CacheEnv, req: CacheRequest, body: string, now: number, sessionEnd?: number): Promise<Policy> {
  const currentYear = new Date(now).getUTCFullYear();
  const done: Policy = { ttl: 30 * DAY, immutable: true };

  if (req.source === "jolpica") {
    const year = Number(req.path.match(/^(\d{4})(?:\/|\.json)/)?.[1]);
    if (year && year < currentYear) return done;
    if (req.path.startsWith("current") || year === currentYear) return { ttl: 10 * MINUTE, immutable: false };
    // Histórico de pilotos e circuitos: muda no máximo uma vez por fim de semana
    return { ttl: 12 * HOUR, immutable: false };
  }

  const params = new Map(req.query.split("&").map((part) => part.split("=") as [string, string]));
  const year = Number(params.get("year"));
  if (year && year < currentYear) return done;

  // Decisão de um documento: não muda (correções saem como documento novo)
  if (req.source === "fia" && req.path === "decision") return done;
  if (req.source === "fia") {
    // Novos documentos saem durante o fim de semana e até alguns dias depois; aí a lista não muda mais
    const dates = ((JSON.parse(body) as { docs?: { date: string | null }[] }).docs ?? []).map((d) => Date.parse(d.date ?? "")).filter(Number.isFinite);
    if (dates.length && Math.max(...dates) + RULINGS_SETTLE < now) return done;
    return { ttl: HOUR, immutable: false };
  }
  // Consulta sem resultado: pode ser uma sessão que ainda não aconteceu, então tenta de novo logo
  if (body.trim() === "[]") return { ttl: 5 * MINUTE, immutable: false };

  if (req.path === "sessions" || req.path === "meetings") {
    const ends = sessionEnds(body);
    if (ends.length && Math.max(...ends) + 2 * HOUR < now) return done;
    return { ttl: req.query.includes("latest") ? 3 * MINUTE : HOUR, immutable: false };
  }

  // Dados de uma sessão: o que vale é o fim dela
  let end = sessionEnd;
  if (end === undefined) {
    const sessionKey = params.get("session_key");
    const meetingKey = params.get("meeting_key");
    const lookup = sessionKey && /^\d+$/.test(sessionKey) ? `session_key=${sessionKey}` : meetingKey && /^\d+$/.test(meetingKey) ? `meeting_key=${meetingKey}` : null;
    if (lookup) {
      const sessions = await getOrFetch(env, { source: "openf1", path: "sessions", query: lookup }).catch(() => null);
      const ends = sessions ? sessionEnds(sessions.body) : [];
      if (ends.length) end = Math.max(...ends);
    }
  }
  if (end !== undefined && CORRECTED_ENDPOINTS.has(req.path)) {
    if (end + RULINGS_SETTLE < now) return done;
    if (end + 90 * MINUTE < now) return { ttl: 6 * HOUR, immutable: false };
  } else if (end !== undefined && RULINGS_ENDPOINTS.has(req.path)) {
    if (end + RULINGS_SETTLE < now) return done;
    if (end + 90 * MINUTE < now) return { ttl: HOUR, immutable: false };
  } else if (end !== undefined && end + 90 * MINUTE < now) {
    // Telemetria, clima, rádio etc.: depois de 1h30 do fim o OpenF1 já consolidou tudo
    return done;
  }
  return { ttl: (req.query.includes("latest") ? 3 : 10) * MINUTE, immutable: false };
}

// Visitante pedindo um dado que venceu há menos disso: recebe na hora e o banco atualiza em segundo plano
// (sem isso, quem abre uma aba depois de alguns minutos sem visitas espera a Jolpica, ~10 s)
const STALE_WHILE_REVALIDATE = DAY;

interface FetchOptions {
  // Ignora o dado guardado mesmo que ainda esteja válido
  force?: boolean;
  // Pedido de um visitante (conta como "acesso recente"); o Worker passa false
  touch?: boolean;
  // Fim da sessão já conhecido, para não precisar consultá-lo de novo
  sessionEnd?: number;
  // Tarefas que podem terminar depois da resposta (ctx.waitUntil)
  defer?: (promise: Promise<unknown>) => void;
}

export async function getOrFetch(env: CacheEnv, req: CacheRequest, options: FetchOptions = {}): Promise<CachedResponse> {
  const { force = false, touch = true, defer } = options;
  const key = cacheKey(req);
  const now = Date.now();
  const row = await env.DB.prepare("SELECT body, expires_at, immutable, last_access FROM cache WHERE key = ?").bind(key).first<Row>();

  if (row && !force && row.expires_at > now) {
    // Marca o acesso no máximo 1x por hora, para não gastar escritas no banco a cada visita
    if (touch && now - row.last_access > HOUR) {
      const update = env.DB.prepare("UPDATE cache SET last_access = ? WHERE key = ?").bind(now, key).run();
      if (defer) defer(update);
      else await update;
    }
    return { body: row.body, state: "hit", expiresAt: row.expires_at, immutable: row.immutable === 1 };
  }

  // Cada pedido faz a própria busca. Compartilhar a busca entre pedidos diferentes não funciona na
  // Cloudflare: se o visitante que começou a busca desiste (troca de sessão), ela é cancelada junto e
  // quem estava esperando por ela recebe erro 500.
  const pending = refresh(env, req, row, { ...options, touch });
  // A busca termina e é guardada no banco mesmo que o visitante desista no meio
  defer?.(pending.catch(() => null));

  if (row && !force && defer && now - row.expires_at < STALE_WHILE_REVALIDATE) {
    defer(pending.catch(() => null));
    return { body: row.body, state: "stale", expiresAt: row.expires_at, immutable: false };
  }
  return pending;
}

async function refresh(env: CacheEnv, req: CacheRequest, row: Row | null, options: FetchOptions): Promise<CachedResponse> {
  const key = cacheKey(req);
  const now = Date.now();

  let body: string;
  try {
    body = await fetchUpstream(req);
  } catch (error) {
    if (!row) throw error;
    // Fonte fora do ar: devolve o último dado e espera um pouco antes de tentar de novo.
    // No plano gratuito o OpenF1 bloqueia tudo (401) durante as sessões ao vivo, que duram até ~2h.
    const retryIn = error instanceof UpstreamError && error.status === 401 ? 10 * MINUTE : 2 * MINUTE;
    await env.DB.prepare("UPDATE cache SET expires_at = ? WHERE key = ?").bind(now + retryIn, key).run();
    return { body: row.body, state: "stale", expiresAt: now + retryIn, immutable: false };
  }

  const policy = await policyFor(env, req, body, now, options.sessionEnd);
  const expiresAt = now + policy.ttl;
  if (new TextEncoder().encode(body).length <= MAX_BODY_BYTES) {
    const lastAccess = options.touch ? now : (row?.last_access ?? now);
    await env.DB.prepare(
      `INSERT INTO cache (key, body, fetched_at, expires_at, immutable, last_access) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET body = excluded.body, fetched_at = excluded.fetched_at,
         expires_at = excluded.expires_at, immutable = excluded.immutable,
         last_access = MAX(cache.last_access, excluded.last_access)`,
    )
      .bind(key, body, now, expiresAt, policy.immutable ? 1 : 0, lastAccess)
      .run();
  }
  return { body, state: "miss", expiresAt, immutable: policy.immutable };
}
