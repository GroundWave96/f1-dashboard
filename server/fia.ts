/**
 * Documentos dos comissários da FIA (fia.com/documents) de uma etapa, em JSON.
 *
 * A FIA não tem API: a lista sai da própria página de documentos. Cada documento tem um título como
 * "Doc 15 - Infringement - Car 63 - Changes to PU element"; guardamos só os que citam um carro
 * (infrações, decisões, convocações), com número, tipo, motivo, data e link do PDF.
 * Se a FIA mudar a página, a lista simplesmente volta vazia e o site segue sem os motivos.
 */

import { pdfText } from "./pdf";

export const FIA_SITE = "https://www.fia.com";
const CHAMPIONSHIP = `${FIA_SITE}/documents/championships/fia-formula-one-world-championship-14`;

export interface FiaDoc {
  doc: number;
  car: number;
  // "Infringement", "Decision", "Summons"...
  type: string;
  // Motivo em inglês, como a FIA escreve
  reason: string;
  // Data de publicação (ISO, com o fuso da FIA)
  date: string | null;
  url: string;
}

export interface FiaEvent {
  // Página da etapa no site da FIA (para o link "ver documentos")
  page: string;
  docs: FiaDoc[];
}

export class FiaError extends Error {
  status: number;
  constructor(status: number) {
    super(`FIA respondeu ${status}`);
    this.status = status;
  }
}

async function page(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: { accept: "text/html", "user-agent": "f1dash (https://f1dash.pages.dev)" },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new FiaError(res.status);
  return res.text();
}

const decode = (text: string) =>
  text
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();

// "São Paulo Grand Prix" e "Sao Paulo Grand Prix" → ["sao", "paulo"]
const words = (name: string) =>
  name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/grand prix/g, " ")
    .split(/[^a-z]+/)
    .filter(Boolean);

/** Etapa da FIA com o mesmo nome do OpenF1 ("Barcelona Grand Prix" ↔ "Barcelona-Catalunya Grand Prix"). */
export function matchEvent(name: string, events: { name: string; url: string }[]) {
  const wanted = words(name);
  if (!wanted.length) return null;
  const same = (a: string[], b: string[]) => a.length === b.length && a.every((w, i) => w === b[i]);
  return events.find((e) => same(words(e.name), wanted)) ?? events.find((e) => wanted.every((w) => words(e.name).includes(w))) ?? null;
}

// "06.11.26 17:25" + "CET" → "2026-11-06T17:25:00+01:00"
function isoDate(stamp: string, zone: string) {
  const m = stamp.match(/(\d\d)\.(\d\d)\.(\d\d) (\d\d):(\d\d)/);
  if (!m) return null;
  const offset = zone === "CEST" ? "+02:00" : zone === "CET" ? "+01:00" : "Z";
  return `20${m[3]}-${m[2]}-${m[1]}T${m[4]}:${m[5]}:00${offset}`;
}

/** Documentos de uma página de etapa. */
export function parseDocs(html: string): FiaDoc[] {
  const docs: FiaDoc[] = [];
  for (const block of html.split('<li class="document-row').slice(1)) {
    const href = block.match(/<a href="([^"]+\.pdf)"/)?.[1];
    // Dois formatos: o atual (campo "field-item" dentro do título) e o de temporadas antigas (texto direto)
    const raw =
      block.match(/field-name-title-field[\s\S]*?<div class="field-item[^"]*">([\s\S]*?)<\/div>/)?.[1] ??
      block.match(/<div class="title">([\s\S]*?)<\/div>/)?.[1] ??
      "";
    const title = decode(raw);
    const stamp = block.match(/date-display-single">([^<]+)<\/span>\s*([A-Z]{3,4})?/);
    // "Doc 15 - Infringement - Car 63 - Changes to PU element"
    const m = title.match(/^Doc (\d+) - ([^-]+?) - Car (\d+) - (.+)$/);
    if (!href || !m) continue;
    docs.push({
      doc: Number(m[1]),
      // "Corrected Infringement", "(Infringement" → sem sinais soltos
      type: m[2].replace(/[^\w ]/g, "").trim(),
      car: Number(m[3]),
      reason: m[4].trim(),
      date: stamp ? isoDate(stamp[1], stamp[2] ?? "") : null,
      url: href.startsWith("http") ? href : `${FIA_SITE}${href}`,
    });
  }
  return docs;
}

/** Busca na FIA os documentos de uma etapa (ano + nome da etapa no OpenF1). */
export async function fetchFiaEvent(year: number, eventName: string): Promise<FiaEvent | null> {
  // Endereço da temporada: "season-2026-2072" (o número final é da FIA, então vem da própria página)
  const home = await page(CHAMPIONSHIP);
  const season = [...home.matchAll(/fia-formula-one-world-championship-14\/season\/season-(\d{4})-(\d+)/g)].find((m) => Number(m[1]) === year);
  if (!season) return null;
  const seasonUrl = `${CHAMPIONSHIP}/season/season-${season[1]}-${season[2]}`;

  // Etapas da temporada: as opções do seletor de etapa
  const seasonPage = await page(seasonUrl);
  const events = [...seasonPage.matchAll(/<option[^>]*value="([^"]*\/event\/[^"]*)"[^>]*>([^<]+)<\/option>/g)].map((m) => ({
    url: m[1].startsWith("http") ? m[1] : `${FIA_SITE}${m[1]}`,
    name: decode(m[2]),
  }));
  const event = matchEvent(eventName, events);
  if (!event) return null;

  return { page: event.url, docs: parseDocs(await page(event.url)) };
}

/**
 * Texto da decisão de um documento ("Drop of 3 grid positions for the next Sprint/Race..." ou "Warning"),
 * lido do PDF. `file` é o nome do arquivo em /system/files/decision-document/.
 */
export async function fetchFiaDecision(file: string): Promise<string | null> {
  const res = await fetch(`${FIA_SITE}/system/files/decision-document/${file}`, {
    headers: { accept: "application/pdf", "user-agent": "f1dash (https://f1dash.pages.dev)" },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new FiaError(res.status);
  const text = (await pdfText(new Uint8Array(await res.arrayBuffer()))).replace(/\s+/g, " ");
  const decision = text.match(/\bDecision\b\s*:?\s*(.{3,400}?)\s*\bReason\b/)?.[1];
  return decision ? decision.replace(/^Driver\s*:\s*/i, "").trim().slice(0, 300) : null;
}
