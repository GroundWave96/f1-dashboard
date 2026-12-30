/**
 * Calendário no formato da Jolpica montado com os dados do OpenF1. A Jolpica costuma demorar meses para
 * publicar o calendário do ano seguinte; o OpenF1 publica antes, já com o horário de cada sessão. Enquanto
 * a Jolpica não tiver a temporada, vale este. Usado pelo site e pelo servidor (agenda e avisos): sem nada
 * que dependa do navegador.
 */
import type { Race, Session } from "../types/f1";

export interface CalendarMeeting {
  meeting_key: number;
  meeting_name: string;
  location: string;
  country_name: string;
  circuit_key?: number;
  circuit_short_name?: string;
  date_start?: string;
  date_end?: string;
  year: number;
  is_cancelled?: boolean;
}

export interface CalendarSession {
  meeting_key: number;
  session_name: string;
  date_start: string;
  date_end: string;
  is_cancelled?: boolean;
}

// circuit_key do OpenF1 → [circuitId, nome, cidade] da Jolpica (o circuitId liga ao traçado e ao histórico).
// Pista fora da lista: aparece do mesmo jeito, só sem traçado e histórico até a Jolpica publicar.
const CIRCUITS: Record<number, [string, string, string]> = {
  2: ["silverstone", "Silverstone Circuit", "Silverstone"],
  4: ["hungaroring", "Hungaroring", "Budapest"],
  6: ["imola", "Autodromo Enzo e Dino Ferrari", "Imola"],
  7: ["spa", "Circuit de Spa-Francorchamps", "Spa"],
  9: ["americas", "Circuit of the Americas", "Austin"],
  10: ["albert_park", "Albert Park Grand Prix Circuit", "Melbourne"],
  12: ["sepang", "Sepang International Circuit", "Kuala Lumpur"],
  14: ["interlagos", "Autódromo José Carlos Pace", "São Paulo"],
  15: ["catalunya", "Circuit de Barcelona-Catalunya", "Barcelona"],
  19: ["red_bull_ring", "Red Bull Ring", "Spielberg"],
  22: ["monaco", "Circuit de Monaco", "Monte Carlo"],
  23: ["villeneuve", "Circuit Gilles Villeneuve", "Montreal"],
  39: ["monza", "Autodromo Nazionale di Monza", "Monza"],
  46: ["suzuka", "Suzuka Circuit", "Suzuka"],
  49: ["shanghai", "Shanghai International Circuit", "Shanghai"],
  55: ["zandvoort", "Circuit Park Zandvoort", "Zandvoort"],
  59: ["istanbul", "Istanbul Park", "Istanbul"],
  61: ["marina_bay", "Marina Bay Street Circuit", "Marina Bay"],
  63: ["bahrain", "Bahrain International Circuit", "Sakhir"],
  65: ["rodriguez", "Autódromo Hermanos Rodríguez", "Mexico City"],
  70: ["yas_marina", "Yas Marina Circuit", "Abu Dhabi"],
  144: ["baku", "Baku City Circuit", "Baku"],
  147: ["portimao", "Autódromo Internacional do Algarve", "Portimão"],
  149: ["jeddah", "Jeddah Corniche Circuit", "Jeddah"],
  150: ["losail", "Lusail International Circuit", "Lusail"],
  151: ["miami", "Miami International Autodrome", "Miami"],
  152: ["vegas", "Las Vegas Strip Street Circuit", "Las Vegas"],
  153: ["madring", "Madring", "Madrid"],
};

// Países que a Jolpica abrevia
const COUNTRIES: Record<string, string> = { "United States": "USA", "United Kingdom": "UK", "United Arab Emirates": "UAE" };

const SESSION_FIELDS: Record<string, keyof Race> = {
  "practice 1": "FirstPractice",
  "practice 2": "SecondPractice",
  "practice 3": "ThirdPractice",
  "sprint qualifying": "SprintQualifying",
  "sprint shootout": "SprintQualifying",
  sprint: "Sprint",
  qualifying: "Qualifying",
};

const moment = (iso: string): Session => {
  const utc = new Date(iso).toISOString();
  return { date: utc.slice(0, 10), time: `${utc.slice(11, 19)}Z` };
};

/** Etapas da temporada em ordem, numeradas a partir de 1 (sem testes nem etapas canceladas). */
export function racesFromOpenF1(meetings: CalendarMeeting[], sessions: CalendarSession[]): Race[] {
  const races: Omit<Race, "round">[] = [];
  for (const meeting of meetings) {
    if (meeting.is_cancelled) continue;
    const own = sessions.filter((s) => s.meeting_key === meeting.meeting_key && !s.is_cancelled);
    const main = own.find((s) => s.session_name.toLowerCase() === "race");
    if (!main) continue;
    const known = meeting.circuit_key === undefined ? undefined : CIRCUITS[meeting.circuit_key];
    const race: Omit<Race, "round"> = {
      season: String(meeting.year),
      raceName: meeting.meeting_name,
      Circuit: {
        circuitId: known?.[0] ?? `openf1_${meeting.circuit_key ?? meeting.meeting_key}`,
        circuitName: known?.[1] ?? meeting.circuit_short_name ?? meeting.location,
        Location: { locality: known?.[2] ?? meeting.location, country: COUNTRIES[meeting.country_name] ?? meeting.country_name },
      },
      ...moment(main.date_start),
    };
    for (const session of own) {
      const field = SESSION_FIELDS[session.session_name.toLowerCase()];
      if (field) Object.assign(race, { [field]: moment(session.date_start) });
    }
    races.push(race);
  }
  return races.sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`)).map((race, index) => ({ ...race, round: String(index + 1) }));
}

/** Testes de pré-temporada (primeiro e último dia), se já estiverem marcados. */
export function testingFromOpenF1(meetings: CalendarMeeting[]): { start: string; end: string } | null {
  const tests = meetings.filter((m) => /testing/i.test(m.meeting_name) && !m.is_cancelled && m.date_start && m.date_end);
  if (!tests.length) return null;
  return {
    start: tests.map((m) => m.date_start!).sort()[0],
    end: tests.map((m) => m.date_end!).sort().at(-1)!,
  };
}
