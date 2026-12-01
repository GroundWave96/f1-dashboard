/**
 * Documentos dos comissários da FIA de uma etapa (via /api/fia, cópia no banco da Cloudflare).
 * Usados para explicar as punições no grid: o título de cada documento diz o carro e o motivo, e o PDF
 * diz a decisão (ex.: "Drop of 3 grid positions" ou só "Warning").
 */
import type { OF1Meeting } from "./openf1";

export interface FiaDoc {
  doc: number;
  car: number;
  type: string;
  reason: string;
  date: string | null;
  url: string;
}

export interface FiaEvent {
  // Página da etapa no site da FIA
  page: string | null;
  docs: FiaDoc[];
}

/** Motivo de uma punição no grid: tipo conhecido (traduzido no dicionário) ou o texto da FIA. */
export type GridReasonKind =
  | "engine"
  | "gearbox"
  | "parcFerme"
  | "impeding"
  | "yellowFlag"
  | "redFlag"
  | "collision"
  | "incident"
  | "instructions"
  | "unsafeRelease"
  | "pitSpeeding"
  | "track"
  | "unsafe"
  | "other";

export interface GridReason {
  kind: GridReasonKind;
  // Texto da FIA, usado quando o tipo é "other"
  text: string;
}

export interface GridReasons {
  page: string | null;
  byCar: Map<number, GridReason[]>;
}

const EMPTY: FiaEvent = { page: null, docs: [] };

async function getJson<T>(path: string): Promise<T | null> {
  try {
    const res = await fetch(path);
    if (!res.ok || !res.headers.get("content-type")?.includes("json")) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

async function loadFiaEvent(meeting: OF1Meeting): Promise<FiaEvent> {
  const data = await getJson<FiaEvent>(`/api/fia/documents?event=${encodeURIComponent(meeting.meeting_name)}&year=${meeting.year}`);
  return data && Array.isArray(data.docs) ? data : EMPTY;
}

// Nome do PDF no endereço, com ( ) ' também codificados (a API só aceita letras, números e %)
const fileParam = (url: string) =>
  encodeURIComponent(url.slice(url.lastIndexOf("/") + 1)).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);

// Uma nova tentativa se a FIA não responder (ela recusa pedidos em sequência rápida)
async function loadDecision(doc: FiaDoc) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const data = await getJson<{ decision: string | null }>(`/api/fia/decision?file=${fileParam(doc.url)}`);
    if (data) return data.decision;
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  return null;
}

// Troca de peças além do limite e mudanças em parque fechado: sempre punição no grid (ou largada do box)
function equipmentKind(reason: string): GridReasonKind | null {
  if (/\bPU\b|\bICE\b|MGU|power unit|energy store|control electronics|turbo|exhaust/i.test(reason)) return "engine";
  if (/gearbox|drivetrain|transmission/i.test(reason)) return "gearbox";
  if (/parc ferm/i.test(reason)) return "parcFerme";
  return null;
}

function incidentKind(reason: string): GridReasonKind {
  if (/imped/i.test(reason)) return "impeding";
  if (/yellow/i.test(reason)) return "yellowFlag";
  if (/red flag/i.test(reason)) return "redFlag";
  if (/collision/i.test(reason)) return "collision";
  if (/incident/i.test(reason)) return "incident";
  if (/race director|instruction/i.test(reason)) return "instructions";
  if (/unsafe release/i.test(reason)) return "unsafeRelease";
  if (/speed/i.test(reason)) return "pitSpeeding";
  if (/leaving the track|track limits/i.test(reason)) return "track";
  if (/unsafe/i.test(reason)) return "unsafe";
  return "other";
}

// A decisão fala do grid: "Drop of 3 grid positions", "start from the back of the grid", "start from the pit lane"
const isGridDecision = (decision: string) => /\bgrid\b|pit ?lane start|start(?:ing)? (?:the \w+ )?from the pit/i.test(decision);

const DAY = 86_400_000;

/**
 * Motivos das punições no grid de cada carro, nesta etapa.
 * `until`: largada da corrida que usa este grid. `sprint`: o grid é o da Sprint (a corrida vem depois).
 */
export async function loadGridReasons(meeting: OF1Meeting, cars: number[], until: number | null, sprint: boolean): Promise<GridReasons> {
  const event = await loadFiaEvent(meeting);
  // Mesmo nome em duas etapas do ano (ex.: duas no Bahrein): fica só o que saiu na semana desta
  const start = Date.parse(meeting.date_start) - 2 * DAY;
  const meetingEnd = start + 9 * DAY;
  const between = (doc: FiaDoc, end: number) => {
    const date = Date.parse(doc.date ?? "");
    return !Number.isFinite(date) || (date >= start && date <= end);
  };
  // Troca de peças: a FIA publica às vezes minutos depois da largada ou corrige no dia seguinte, então
  // vale a etapa inteira; no grid da Sprint, só até pouco depois dela (o que vem depois é para a corrida)
  const equipmentEnd = sprint && until ? until + 3 * 3_600_000 : meetingEnd;
  // Infração de pista: só antes da largada (decisões depois dela valem para a próxima etapa)
  const incidentEnd = until ?? meetingEnd;

  const byCar = new Map<number, GridReason[]>();
  // Um piloto por vez: a FIA recusa muitos pedidos de PDF ao mesmo tempo
  for (const car of cars) {
    const docs = event.docs.filter((doc) => doc.car === car && /infringement/i.test(doc.type));
    // Troca de peças: certo pelo título (sem repetir: "motor" duas vezes vira um só)
    const equipment = [...new Set(docs.filter((doc) => between(doc, equipmentEnd)).map((doc) => equipmentKind(doc.reason)).filter((kind) => kind !== null))];
    if (equipment.length) {
      byCar.set(car, equipment.map((kind) => ({ kind, text: "" })));
      continue;
    }
    // Infração de pista: só se a decisão (no PDF) for no grid; poucas por piloto, das mais recentes
    const recent = docs.filter((doc) => between(doc, incidentEnd)).sort((a, b) => b.doc - a.doc).slice(0, 4);
    const reasons: GridReason[] = [];
    for (const doc of recent) {
      const decision = await loadDecision(doc);
      if (decision && isGridDecision(decision)) reasons.push({ kind: incidentKind(doc.reason), text: doc.reason });
    }
    if (reasons.length) byCar.set(car, reasons);
  }
  return { page: event.page, byCar };
}
