/**
 * Calendário para a agenda e os avisos: a temporada atual da Jolpica e, perto do fim dela (ou na virada do
 * ano, quando a Jolpica responde a temporada nova ainda vazia), também a seguinte. Se a Jolpica ainda não
 * publicou a seguinte, vale o calendário do OpenF1, que sai antes.
 */
import { type CalendarMeeting, type CalendarSession, racesFromOpenF1 } from "../src/lib/openf1Calendar";
import type { Race } from "../src/types/f1";
import { type CacheEnv, DAY, getOrFetch } from "./cache";

async function read<T>(env: CacheEnv, source: "jolpica" | "openf1", path: string, query = ""): Promise<T | null> {
  try {
    return JSON.parse((await getOrFetch(env, { source, path, query })).body) as T;
  } catch {
    return null;
  }
}

const jolpicaRaces = async (env: CacheEnv, path: string) =>
  (await read<{ MRData?: { RaceTable?: { Races?: Race[] } } }>(env, "jolpica", path))?.MRData?.RaceTable?.Races ?? [];

async function seasonRaces(env: CacheEnv, year: number): Promise<Race[]> {
  const official = await jolpicaRaces(env, `${year}.json`);
  if (official.length) return official;
  const [meetings, sessions] = await Promise.all([
    read<CalendarMeeting[]>(env, "openf1", "meetings", `year=${year}`),
    read<CalendarSession[]>(env, "openf1", "sessions", `year=${year}`),
  ]);
  return Array.isArray(meetings) && Array.isArray(sessions) ? racesFromOpenF1(meetings, sessions) : [];
}

export async function scheduledRaces(env: CacheEnv, now = Date.now()): Promise<Race[]> {
  const current = await jolpicaRaces(env, "current.json");
  if (!current.length) return seasonRaces(env, new Date(now).getUTCFullYear());
  const last = current[current.length - 1];
  // A partir de 60 dias antes da última corrida, o calendário seguinte (se já saiu) entra junto
  if (Date.parse(`${last.date}T${last.time || "12:00:00Z"}`) - 60 * DAY > now) return current;
  return [...current, ...(await seasonRaces(env, Number(last.season) + 1))];
}
