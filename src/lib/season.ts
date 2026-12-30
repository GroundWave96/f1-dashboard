/**
 * Qual temporada mostrar. Para a Jolpica, "current" é o ano do relógio: em 1º de janeiro ela passa a
 * responder a temporada nova, ainda vazia, e até a primeira corrida (março) o site ficaria sem calendário,
 * classificação e resultados. Aqui fica a regra única, usada por todas as páginas:
 * - resultados e classificação: a temporada mais recente que já teve corrida;
 * - calendário: a temporada em andamento e, com ela encerrada, também a seguinte.
 */
import type { Race } from "../types/f1";
import { apiGet } from "./api";
import { loadOpenF1Calendar } from "./openf1";
import { isWeekendOver, getRaceSessions } from "./sessions";

let resultsSeason: Promise<{ key: string; year: string }> | null = null;

/** Temporada mais recente com resultados. `key` = como pedir à API ("current" ou o ano). */
export function latestResultsSeason() {
  resultsSeason ??= (async () => {
    const data = await apiGet("current/driverStandings.json?limit=100");
    const year = data.StandingsTable?.season ?? String(new Date().getUTCFullYear());
    if (data.StandingsTable?.StandingsLists[0]) return { key: "current", year };
    const previous = String(Number(year) - 1);
    return { key: previous, year: previous };
  })();
  resultsSeason.catch(() => (resultsSeason = null));
  return resultsSeason;
}

export interface SeasonCalendar {
  year: string;
  races: Race[];
}

export interface Seasons {
  // Temporada em andamento ou a que vem; null = a atual acabou e o calendário seguinte ainda não saiu
  upcoming: SeasonCalendar | null;
  // Última temporada encerrada; null durante uma temporada que já começou
  finished: SeasonCalendar | null;
  testing: { start: string; end: string } | null;
}

const jolpicaRaces = async (season: string) => {
  const data = await apiGet(`${season}.json`);
  return { races: data.RaceTable?.Races ?? [], year: data.RaceTable?.season ?? season };
};

async function nextCalendar(year: string) {
  const [official, openf1] = await Promise.all([
    jolpicaRaces(year).then((r) => r.races).catch(() => [] as Race[]),
    loadOpenF1Calendar(Number(year)).catch(() => ({ races: [] as Race[], testing: null })),
  ]);
  const races = official.length ? official : openf1.races;
  return { upcoming: races.length ? { year, races } : null, testing: openf1.testing };
}

let seasons: Promise<Seasons> | null = null;

export function loadSeasons(): Promise<Seasons> {
  seasons ??= (async (): Promise<Seasons> => {
    const now = Date.now();
    const current = await jolpicaRaces("current");
    const year = current.year === "current" ? String(new Date(now).getUTCFullYear()) : current.year;

    // Virada do ano: a temporada nova ainda está vazia na Jolpica
    if (!current.races.length) {
      const previous = String(Number(year) - 1);
      const [next, finished] = await Promise.all([nextCalendar(year), jolpicaRaces(previous)]);
      return { ...next, finished: finished.races.length ? { year: previous, races: finished.races } : null };
    }
    // Temporada encerrada
    if (current.races.every((race) => isWeekendOver(race, now))) {
      return { ...(await nextCalendar(String(Number(year) + 1))), finished: { year, races: current.races } };
    }
    // Calendário publicado, primeira etapa ainda não começou: a anterior continua à mão
    const first = getRaceSessions(current.races[0])[0];
    if (first && first.start.getTime() > now) {
      const previous = String(Number(year) - 1);
      const [finished, openf1] = await Promise.all([jolpicaRaces(previous).catch(() => null), loadOpenF1Calendar(Number(year)).catch(() => null)]);
      return {
        upcoming: { year, races: current.races },
        finished: finished?.races.length ? { year: previous, races: finished.races } : null,
        testing: openf1?.testing ?? null,
      };
    }
    return { upcoming: { year, races: current.races }, finished: null, testing: null };
  })();
  seasons.catch(() => (seasons = null));
  return seasons;
}
