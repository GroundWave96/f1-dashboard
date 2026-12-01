/**
 * Agenda da temporada para assinar no Google Agenda, no calendário do iPhone/Mac ou no Outlook
 * (f1dash.pages.dev/api/agenda.ics). O aplicativo da pessoa consulta este endereço sozinho de tempos
 * em tempos; os horários vêm do calendário guardado no banco (Jolpica), que o robô mantém atualizado.
 * Se a FIA mudar um horário, a agenda acompanha. Quando sair o calendário do ano seguinte, ele entra junto.
 *
 * Opções: ?tipo=principais (só classificações, sprints e corridas) e ?lang=en.
 */
import { type CacheEnv, getOrFetch } from "./cache";

interface Moment {
  date: string;
  time?: string;
}

interface Race extends Moment {
  season: string;
  round: string;
  raceName: string;
  Circuit: { circuitName: string; Location: { locality: string; country: string } };
  FirstPractice?: Moment;
  SecondPractice?: Moment;
  ThirdPractice?: Moment;
  SprintQualifying?: Moment;
  Sprint?: Moment;
  Qualifying?: Moment;
}

type Lang = "pt" | "en";

const SITE = "https://f1dash.pages.dev";
const MINUTE = 60_000;

// Sessões do fim de semana: nome, duração prevista e se é uma das principais (com aviso no celular)
const SESSIONS = [
  { key: "FirstPractice", id: "fp1", minutes: 60, main: false, name: { pt: "Treino Livre 1", en: "Practice 1" } },
  { key: "SecondPractice", id: "fp2", minutes: 60, main: false, name: { pt: "Treino Livre 2", en: "Practice 2" } },
  { key: "ThirdPractice", id: "fp3", minutes: 60, main: false, name: { pt: "Treino Livre 3", en: "Practice 3" } },
  { key: "SprintQualifying", id: "sq", minutes: 45, main: true, name: { pt: "Qualificação Sprint", en: "Sprint Qualifying" } },
  { key: "Sprint", id: "sprint", minutes: 60, main: true, name: { pt: "Sprint", en: "Sprint" } },
  { key: "Qualifying", id: "quali", minutes: 60, main: true, name: { pt: "Qualificação", en: "Qualifying" } },
] as const;

const TEXT = {
  pt: {
    calendar: "F1Dash · Fórmula 1",
    calendarMain: "F1Dash · Fórmula 1 (principais)",
    description: "Horários de treinos, classificações e corridas da Fórmula 1, atualizados sozinhos.",
    race: "Corrida",
    follow: "Resultados, pneus e análises:",
  },
  en: {
    calendar: "F1Dash · Formula 1",
    calendarMain: "F1Dash · Formula 1 (main sessions)",
    description: "Formula 1 practice, qualifying and race times, kept up to date automatically.",
    race: "Race",
    follow: "Results, tyres and analysis:",
  },
} satisfies Record<Lang, Record<string, string>>;

// Texto de calendário: barra, vírgula, ponto e vírgula e quebras de linha escapados
const escape = (text: string) => text.replace(/\\/g, "\\\\").replace(/([,;])/g, "\\$1").replace(/\r?\n/g, "\\n");
const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");

// Linhas com no máximo 75 bytes (as seguintes começam com espaço), como pede o formato
function fold(line: string) {
  const bytes = new TextEncoder();
  if (bytes.encode(line).length <= 75) return line;
  const parts: string[] = [];
  let current = "";
  for (const char of line) {
    const limit = parts.length ? 74 : 75;
    if (bytes.encode(current + char).length > limit) {
      parts.push(current);
      current = char;
    } else current += char;
  }
  parts.push(current);
  return parts.join("\r\n ");
}

const startOf = (moment: Moment) => Date.parse(`${moment.date}T${moment.time ?? "12:00:00Z"}`);

async function seasonRaces(env: CacheEnv, path: string): Promise<Race[]> {
  try {
    const result = await getOrFetch(env, { source: "jolpica", path, query: "" });
    return (JSON.parse(result.body) as { MRData?: { RaceTable?: { Races?: Race[] } } }).MRData?.RaceTable?.Races ?? [];
  } catch {
    return [];
  }
}

export async function buildAgenda(env: CacheEnv, url: URL) {
  const lang: Lang = url.searchParams.get("lang") === "en" ? "en" : "pt";
  const mainOnly = url.searchParams.get("tipo") === "principais";
  const t = TEXT[lang];

  const current = await seasonRaces(env, "current.json");
  const year = Number(current[0]?.season) || new Date().getUTCFullYear();
  // Perto do fim da temporada, o calendário do ano seguinte (se já saiu) entra junto
  const lastRace = current.at(-1);
  const next = !lastRace || startOf(lastRace) - 60 * 24 * 60 * MINUTE < Date.now() ? await seasonRaces(env, `${year + 1}.json`) : [];
  const races = [...current, ...next];
  if (!races.length) throw new Error("Calendário indisponível");

  const now = stamp(Date.now());
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//F1Dash//Agenda//PT",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escape(mainOnly ? t.calendarMain : t.calendar)}`,
    `X-WR-CALDESC:${escape(t.description)}`,
    // Sugestão de quanto em quanto tempo consultar de novo (cada aplicativo decide o seu)
    "REFRESH-INTERVAL;VALUE=DURATION:PT6H",
    "X-PUBLISHED-TTL:PT6H",
  ];

  for (const race of races) {
    const sessions = [
      ...SESSIONS.map((s) => ({ ...s, moment: race[s.key] as Moment | undefined, label: s.name[lang] })),
      { key: "Race", id: "race", minutes: 120, main: true, moment: race as Moment, label: t.race },
    ].filter((s) => s.moment?.date && (!mainOnly || s.main));

    const location = [race.Circuit.circuitName, race.Circuit.Location.locality, race.Circuit.Location.country].join(", ");
    for (const session of sessions) {
      const start = startOf(session.moment!);
      if (!Number.isFinite(start)) continue;
      // Sem horário definido ainda (calendário recém-divulgado): evento de dia inteiro
      const timed = Boolean(session.moment!.time);
      lines.push(
        "BEGIN:VEVENT",
        `UID:${race.season}-${race.round}-${session.id}@f1dash.pages.dev`,
        `DTSTAMP:${now}`,
        ...(timed
          ? [`DTSTART:${stamp(start)}`, `DTEND:${stamp(start + session.minutes * MINUTE)}`]
          : [`DTSTART;VALUE=DATE:${session.moment!.date.replace(/-/g, "")}`]),
        `SUMMARY:${escape(`🏎️ ${race.raceName} · ${session.label}`)}`,
        `LOCATION:${escape(location)}`,
        `DESCRIPTION:${escape(`${t.follow} ${SITE}/sessao`)}`,
        `URL:${SITE}/sessao`,
        "TRANSP:TRANSPARENT",
      );
      // Aviso 15 minutos antes nas sessões principais (o iPhone pergunta se quer manter os avisos)
      if (session.main && timed) lines.push("BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${escape(session.label)}`, "TRIGGER:-PT15M", "END:VALARM");
      lines.push("END:VEVENT");
    }
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}
