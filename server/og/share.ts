/**
 * Prévias de link personalizadas (o cartão que aparece ao mandar um link no WhatsApp ou numa rede
 * social): título, descrição e imagem de cada sessão e de cada piloto do campeonato.
 *
 * Os dados vêm do banco (os mesmos que o site usa). A imagem é desenhada só na primeira vez que alguém
 * pede e fica guardada no banco; o endereço dela leva uma "versão" calculada dos dados, então se o
 * resultado mudar (punição depois da corrida, nova etapa no campeonato) sai uma imagem nova.
 */
import { raceName } from "../../src/lib/raceNames";
import { type CacheEnv, getOrFetch } from "../cache";
import { driverCard, type DriverCardData, sessionCard, type SessionCardData } from "./cards";

export interface Share {
  title: string;
  description: string;
  image: string;
  alt: string;
  url: string;
}

const SITE = "https://f1dash.pages.dev";
const SITE_NAME = "F1 Dashboard";
const DAY = 86_400_000;

const SESSION_NAMES: Record<string, string> = {
  "practice 1": "Treino Livre 1",
  "practice 2": "Treino Livre 2",
  "practice 3": "Treino Livre 3",
  "sprint qualifying": "Qualificação Sprint",
  "sprint shootout": "Qualificação Sprint",
  sprint: "Sprint",
  qualifying: "Qualificação",
  race: "Corrida",
};

async function data<T>(env: CacheEnv, source: "openf1" | "jolpica", path: string, query: string): Promise<T> {
  const result = await getOrFetch(env, { source, path, query });
  return JSON.parse(result.body) as T;
}

// Versão curta dos dados (FNV-1a): muda quando o conteúdo da imagem muda
function version(value: unknown) {
  let hash = 0x811c9dc5;
  for (const char of JSON.stringify(value)) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

const lapTime = (seconds: number) => {
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${(seconds - minutes * 60).toFixed(3).padStart(6, "0")}`;
};

const raceTime = (seconds: number) => {
  const hours = Math.floor(seconds / 3600);
  const rest = seconds - hours * 3600;
  return hours ? `${hours}:${lapTime(rest).padStart(9, "0")}` : lapTime(rest);
};

const lastNumber = (value: unknown): number | null => {
  if (typeof value === "number") return value;
  if (Array.isArray(value)) {
    for (let i = value.length - 1; i >= 0; i--) if (typeof value[i] === "number" && value[i] > 0) return value[i];
  }
  return null;
};

const color = (hex: string | null | undefined) => (hex && /^#?[0-9a-f]{6}$/i.test(hex) ? `#${hex.replace("#", "")}` : "#71717a");

interface OF1Result {
  position: number | null;
  driver_number: number;
  duration: number | number[] | null;
  gap_to_leader: number | string | (number | null)[] | null;
}

interface OF1Driver {
  driver_number: number;
  name_acronym: string;
  first_name: string;
  last_name: string;
  team_colour: string | null;
}

/** Sessão: "Corrida · Las Vegas Grand Prix 2026", os 3 primeiros e o tempo/diferença de cada um. */
async function sessionContent(env: CacheEnv, sessionKey: number) {
  const [session] = await data<{ session_name: string; meeting_key: number; year: number; date_end: string }[]>(env, "openf1", "sessions", `session_key=${sessionKey}`);
  if (!session) return null;
  const [[meeting], results, drivers] = await Promise.all([
    data<{ meeting_name: string }[]>(env, "openf1", "meetings", `meeting_key=${session.meeting_key}`),
    data<OF1Result[]>(env, "openf1", "session_result", `session_key=${sessionKey}`),
    data<OF1Driver[]>(env, "openf1", "drivers", `session_key=${sessionKey}`),
  ]);
  const label = SESSION_NAMES[session.session_name.toLowerCase()] ?? session.session_name;
  const race = /^(race|sprint)$/i.test(session.session_name);
  const qualifying = /qualifying|shootout/i.test(session.session_name);
  const byNumber = new Map(drivers.map((d) => [d.driver_number, d]));
  const top = results
    .filter((r) => r.position && byNumber.has(r.driver_number))
    .sort((a, b) => a.position! - b.position!)
    .slice(0, 3);
  if (!top.length || !meeting) return null;

  const rows = top.map((r, i) => {
    const d = byNumber.get(r.driver_number)!;
    const time = lastNumber(r.duration);
    const gap = Array.isArray(r.gap_to_leader) ? lastNumber(r.gap_to_leader) : r.gap_to_leader;
    let value = "";
    if (i === 0) value = time ? (race ? raceTime(time) : lapTime(time)) : "";
    else if (typeof gap === "number") value = `+${gap.toFixed(3)}`;
    else if (typeof gap === "string") value = gap.replace(/LAPS?/i, (m) => (m.length > 3 ? "voltas" : "volta"));
    return { position: `${r.position}º`, acronym: d.name_acronym, name: `${d.first_name} ${d.last_name}`, value, color: color(d.team_colour) };
  });

  const gp = raceName(meeting.meeting_name, "pt");
  const names = top.map((r) => byNumber.get(r.driver_number)!.last_name);
  const card: SessionCardData = {
    meeting: gp,
    subtitle: `${label} · ${session.year}`,
    rows,
    footer: race ? "Pneus, posições volta a volta, ultrapassagens e rádio das equipes" : "Tempos, pneus, setores e comparação de voltas",
  };
  const description = race
    ? `Vitória de ${names[0]}${names[1] ? `, com ${names[1]} em 2º` : ""}${names[2] ? ` e ${names[2]} em 3º` : ""}. Veja pneus, posições volta a volta, ultrapassagens e o rádio das equipes.`
    : qualifying
      ? `Pole de ${names[0]}${rows[0].value ? ` (${rows[0].value})` : ""}${names[1] ? `, com ${names.slice(1).join(" e ")} logo atrás` : ""}. Veja tempos, setores e a comparação de voltas.`
      : `Mais rápido: ${names[0]}${rows[0].value ? ` (${rows[0].value})` : ""}. Veja tempos, pneus e a comparação de voltas.`;
  // Resultado ainda pode mudar (punições) nos primeiros dias; depois a imagem não muda mais
  const settled = Date.parse(session.date_end) + 4 * DAY < Date.now();
  return {
    card,
    settled,
    title: `${label} · ${gp} ${session.year}`,
    description,
    alt: `${label} do ${gp} ${session.year}: ${rows.map((r) => `${r.position} ${r.name}`).join(", ")}`,
  };
}

interface Standing {
  position: string;
  points: string;
  wins: string;
  Driver: { driverId: string; code?: string; givenName: string; familyName: string };
  Constructors: { name: string }[];
}

/** Piloto: posição, pontos, vitórias e distância para o líder no campeonato atual. */
async function driverContent(env: CacheEnv, driverId: string) {
  type Table = { MRData: { StandingsTable: { season: string; StandingsLists: { DriverStandings: Standing[] }[] } } };
  const load = async (season: string) => (await data<Table>(env, "jolpica", `${season}/driverStandings.json`, "limit=100")).MRData.StandingsTable;
  let table = await load("current");
  // Virada do ano: a temporada nova ainda não tem classificação; vale a anterior
  if (!table.StandingsLists[0]) table = await load(String(Number(table.season) - 1));
  const list = table.StandingsLists[0]?.DriverStandings ?? [];
  const entry = list.find((s) => s.Driver.driverId === driverId);
  if (!entry) return null;

  // Cor da equipe: a do piloto na sessão mais recente guardada (OpenF1)
  let teamColor = "#ef4444";
  try {
    const drivers = await data<OF1Driver[]>(env, "openf1", "drivers", "session_key=latest");
    const match = drivers.find((d) => d.name_acronym === entry.Driver.code);
    if (match?.team_colour) teamColor = color(match.team_colour);
  } catch {
    // Sem a cor, fica o vermelho do site
  }

  const name = `${entry.Driver.givenName} ${entry.Driver.familyName}`;
  const team = entry.Constructors[0]?.name ?? "";
  const leader = Number(list[0]?.points ?? 0);
  const behind = leader - Number(entry.points);
  const card: DriverCardData = {
    name,
    team,
    color: teamColor,
    eyebrow: `Campeonato ${table.season}`,
    tiles: [
      { value: `${entry.position}º`, label: "Posição" },
      { value: entry.points, label: "Pontos" },
      { value: entry.wins, label: entry.wins === "1" ? "Vitória" : "Vitórias" },
      { value: entry.position === "1" ? "—" : `−${behind}`, label: entry.position === "1" ? "Líder" : "Atrás do líder" },
    ],
    footer: "Carreira, duelo com o companheiro e evolução dos pontos",
  };
  return {
    card,
    title: `${name} · Campeonato ${table.season}`,
    description: `${entry.Driver.familyName} é o ${entry.position}º do campeonato ${table.season}, com ${entry.points} pontos e ${entry.wins} ${entry.wins === "1" ? "vitória" : "vitórias"}. Veja a carreira, o duelo com o companheiro e a evolução dos pontos.`,
    alt: `${name}, ${entry.position}º no campeonato ${table.season} com ${entry.points} pontos`,
  };
}

/** Prévia de /sessao?s=KEY (null = sessão sem resultado ainda: fica a prévia padrão do site). */
export async function sessionShare(env: CacheEnv, sessionKey: number): Promise<Share | null> {
  const content = await sessionContent(env, sessionKey).catch(() => null);
  if (!content) return null;
  return {
    title: `${content.title} | ${SITE_NAME}`,
    description: content.description,
    image: `${SITE}/api/og/sessao/${sessionKey}.png?v=${version(content.card)}`,
    alt: content.alt,
    url: `${SITE}/sessao?s=${sessionKey}`,
  };
}

/** Prévia de /campeonato?piloto=ID. */
export async function driverShare(env: CacheEnv, driverId: string): Promise<Share | null> {
  const content = await driverContent(env, driverId).catch(() => null);
  if (!content) return null;
  return {
    title: `${content.title} | ${SITE_NAME}`,
    description: content.description,
    image: `${SITE}/api/og/piloto/${encodeURIComponent(driverId)}.png?v=${version(content.card)}`,
    alt: content.alt,
    url: `${SITE}/campeonato?piloto=${encodeURIComponent(driverId)}`,
  };
}

// ---- Imagens guardadas no banco ----

const toBase64 = (bytes: Uint8Array) => {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192) as unknown as number[]);
  return btoa(binary);
};
const fromBase64 = (text: string) => {
  const binary = atob(text);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
};

async function stored(env: CacheEnv, prefix: string, card: unknown, render: () => Uint8Array) {
  const key = `${prefix}${version(card)}`;
  const row = await env.DB.prepare("SELECT body FROM cache WHERE key = ?").bind(key).first<{ body: string }>();
  if (row) return fromBase64(row.body);
  const png = render();
  const now = Date.now();
  // Linha "definitiva": o robô de sincronização não tenta renovar; versões antigas da mesma imagem saem
  await env.DB.batch([
    env.DB.prepare("INSERT OR REPLACE INTO cache (key, body, fetched_at, expires_at, immutable, last_access) VALUES (?, ?, ?, ?, 1, ?)").bind(key, toBase64(png), now, now + 365 * DAY, now),
    env.DB.prepare("DELETE FROM cache WHERE key LIKE ? AND key != ?").bind(`${prefix}%`, key),
  ]);
  return png;
}

/** PNG da prévia: kind "sessao" (id = session_key) ou "piloto" (id = driverId do campeonato). */
export async function shareImage(env: CacheEnv, kind: string, id: string): Promise<{ png: Uint8Array; settled: boolean } | null> {
  if (kind === "sessao" && /^\d{1,7}$/.test(id)) {
    const content = await sessionContent(env, Number(id)).catch(() => null);
    if (!content) return null;
    return { png: await stored(env, `og:sessao:${id}:`, content.card, () => sessionCard(content.card)), settled: content.settled };
  }
  if (kind === "piloto" && /^[a-z0-9_]{2,40}$/.test(id)) {
    const content = await driverContent(env, id).catch(() => null);
    if (!content) return null;
    return { png: await stored(env, `og:piloto:${id}:`, content.card, () => driverCard(content.card)), settled: false };
  }
  return null;
}
