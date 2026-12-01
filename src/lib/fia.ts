/**
 * Documentos dos comissários da FIA de uma etapa (via /api/fia, cópia no banco da Cloudflare).
 * Usados para explicar as punições no grid: o título de cada documento diz o carro e o motivo.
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

const EMPTY: FiaEvent = { page: null, docs: [] };

/** Nunca falha: sem a FIA (fora do ar, página mudou, site rodando sem a API) a lista vem vazia. */
export async function loadFiaEvent(meeting: OF1Meeting): Promise<FiaEvent> {
  try {
    const res = await fetch(`/api/fia/documents?event=${encodeURIComponent(meeting.meeting_name)}&year=${meeting.year}`);
    if (!res.ok || !res.headers.get("content-type")?.includes("json")) return EMPTY;
    const data = (await res.json()) as FiaEvent;
    return Array.isArray(data.docs) ? data : EMPTY;
  } catch {
    return EMPTY;
  }
}

/**
 * Motivos que sempre levam o piloto para trás no grid: peças além do limite (motor, câmbio) e mudanças
 * no carro em parque fechado. Infrações de pista (ex.: atrapalhar outro carro) ficam de fora: o título
 * não diz se a punição foi no grid ou só uma advertência.
 */
export type GridReason = "engine" | "gearbox" | "parcFerme";

function gridReasonOf(reason: string): GridReason | null {
  if (/\bPU\b|\bICE\b|MGU|power unit|energy store|control electronics|turbo|exhaust/i.test(reason)) return "engine";
  if (/gearbox|drivetrain|transmission/i.test(reason)) return "gearbox";
  if (/parc ferm/i.test(reason)) return "parcFerme";
  return null;
}

const DAY = 86_400_000;

/** Motivos de punição no grid de um carro nesta etapa (sem repetir: "trocou o motor" duas vezes vira um só). */
export function gridReasons(event: FiaEvent | undefined, car: number, meeting: OF1Meeting): GridReason[] {
  if (!event) return [];
  // Mesmo nome em duas etapas do ano (ex.: duas no Bahrein): fica só o que saiu na semana desta
  const start = Date.parse(meeting.date_start) - 2 * DAY;
  const end = start + 9 * DAY;
  const found = new Set<GridReason>();
  for (const doc of event.docs) {
    if (doc.car !== car || doc.type !== "Infringement") continue;
    const date = Date.parse(doc.date ?? "");
    if (Number.isFinite(date) && (date < start || date > end)) continue;
    const reason = gridReasonOf(doc.reason);
    if (reason) found.add(reason);
  }
  return [...found];
}
