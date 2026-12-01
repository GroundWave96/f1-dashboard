/**
 * Leitor mínimo de texto de PDF, feito para as decisões dos comissários da FIA (PDFs simples, gerados
 * por sistema). Não é um leitor completo: pega o texto dos operadores de texto de cada página e traduz os
 * códigos das fontes pelas tabelas ToUnicode. Se algo não bater, o texto sai incompleto e quem usa
 * (server/fia.ts) simplesmente não encontra a decisão.
 */

// Bytes → string em que cada caractere é um byte (0–255). Em blocos com apply: o "..." (espalhar) é
// ~20x mais lento e o limite de processamento por pedido na Cloudflare gratuita é de ~10 ms
function bytesToString(bytes: Uint8Array) {
  let out = "";
  for (let i = 0; i < bytes.length; i += 4096) out += String.fromCharCode.apply(null, bytes.subarray(i, i + 4096) as unknown as number[]);
  return out;
}

const stringToBytes = (text: string) => Uint8Array.from(text, (char) => char.charCodeAt(0));

async function inflate(data: string) {
  const stream = new Blob([stringToBytes(data)]).stream().pipeThrough(new DecompressionStream("deflate"));
  return bytesToString(new Uint8Array(await new Response(stream).arrayBuffer()));
}

/** Conteúdo (já descompactado) de cada stream do PDF, sem imagens e arquivos de fonte. */
async function streamsOf(raw: string) {
  const out: string[] = [];
  const marker = /stream\r?\n/g;
  for (let m = marker.exec(raw); m; m = marker.exec(raw)) {
    if (raw.slice(m.index - 3, m.index) === "end") continue;
    const start = m.index + m[0].length;
    const end = raw.indexOf("endstream", start);
    if (end < 0) break;
    marker.lastIndex = end + 9;
    const dict = raw.slice(raw.lastIndexOf(" obj", m.index), m.index);
    if (/\/Subtype\s*\/Image|\/Length1|\/Length2|\/Subtype\s*\/(Type1C|CIDFontType0C|OpenType)|DCTDecode|JPXDecode/.test(dict)) continue;
    let body = raw.slice(start, end);
    if (/FlateDecode/.test(dict)) {
      try {
        body = await inflate(body.replace(/[\r\n]+$/, ""));
      } catch {
        continue;
      }
    } else if (/\/Filter/.test(dict)) continue;
    out.push(body);
  }
  return out;
}

const hex = (h: string) => parseInt(h, 16);

/** Tabelas ToUnicode de todas as fontes juntas (código → texto). */
function unicodeMap(streams: string[]) {
  const map = new Map<number, string>();
  const utf16 = (h: string) => String.fromCharCode(...(h.match(/.{1,4}/g) ?? []).map(hex));
  for (const s of streams) {
    if (!s.includes("begincmap")) continue;
    for (const section of s.match(/beginbfrange([\s\S]*?)endbfrange/g) ?? []) {
      for (const [, a, b, c] of section.matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) {
        const base = hex(c);
        for (let code = hex(a), i = 0; code <= hex(b) && i < 5000; code++, i++) map.set(code, c.length > 4 ? utf16(c) : String.fromCharCode(base + i));
      }
    }
    for (const section of s.match(/beginbfchar([\s\S]*?)endbfchar/g) ?? []) {
      for (const [, a, c] of section.matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) map.set(hex(a), utf16(c));
    }
  }
  return map;
}

// "(texto com \( escapes \051)" → bytes como string
function unescapeLiteral(body: string) {
  return body.replace(/\\(\d{1,3}|[\s\S])/g, (_, esc: string) => {
    if (/^\d/.test(esc)) return String.fromCharCode(parseInt(esc, 8) & 255);
    return ({ n: "\n", r: "\r", t: "\t", b: "\b", f: "\f", "\n": "", "\r": "" } as Record<string, string>)[esc] ?? esc;
  });
}

function decodeString(bytes: string, map: Map<number, string>) {
  // Fontes com código de 2 bytes (Type0/Identity-H): pares com o primeiro byte baixo
  const twoByte = bytes.length > 0 && bytes.length % 2 === 0 && [...bytes].every((char, i) => i % 2 === 1 || char.charCodeAt(0) < 2);
  if (!twoByte) return bytes;
  let out = "";
  for (let i = 0; i < bytes.length; i += 2) {
    const code = (bytes.charCodeAt(i) << 8) | bytes.charCodeAt(i + 1);
    // Sem tabela: subconjuntos de fontes TrueType mantêm a ordem original (código = letra − 29)
    out += map.get(code) ?? String.fromCharCode(code + 29);
  }
  return out;
}

const TEXT_OPS =
  /\[((?:\((?:[^()\\]|\\[\s\S])*\)|<[0-9A-Fa-f\s]*>|[^\]])*)\]\s*TJ|\(((?:[^()\\]|\\[\s\S])*)\)\s*(?:Tj|'|")|<([0-9A-Fa-f\s]*)>\s*Tj|\b(?:Td|TD|T\*|ET)\b/g;

/** Texto do PDF, com quebras de linha entre blocos. */
export async function pdfText(bytes: Uint8Array) {
  const streams = await streamsOf(bytesToString(bytes));
  const map = unicodeMap(streams);
  const fromHex = (h: string) => (h.replace(/\s/g, "").match(/../g) ?? []).map((pair) => String.fromCharCode(hex(pair))).join("");
  let text = "";
  for (const s of streams) {
    if (!/\bBT\b/.test(s)) continue;
    for (const [op, array, literal, hexString] of s.matchAll(TEXT_OPS)) {
      if (array !== undefined) {
        for (const [, lit, h] of array.matchAll(/\(((?:[^()\\]|\\[\s\S])*)\)|<([0-9A-Fa-f\s]*)>/g)) text += decodeString(lit !== undefined ? unescapeLiteral(lit) : fromHex(h), map);
      } else if (literal !== undefined) text += decodeString(unescapeLiteral(literal), map);
      else if (hexString !== undefined) text += decodeString(fromHex(hexString), map);
      else if (op) text += "\n";
    }
  }
  return text.replace(/ /g, " ");
}
