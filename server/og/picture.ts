/**
 * Desenhista mínimo de imagens para as prévias de link (WhatsApp, redes sociais): retângulos,
 * cantos arredondados e texto com a fonte do site, gravados em PNG.
 *
 * Feito sob medida para caber no limite gratuito da Cloudflare (~10 ms de processamento por pedido):
 * - imagem com paleta (1 byte por ponto, até 256 cores): as bordas suaves do texto usam 16 tons entre
 *   a cor de baixo e a da letra, criados conforme a necessidade;
 * - compactação própria e rápida: a imagem é quase toda de cores chapadas, então basta repetir o ponto
 *   anterior ou a linha de cima (a compactação padrão gasta quase o limite inteiro sozinha).
 */
import { DATA, STYLES } from "./font";

export type TextStyle = keyof typeof STYLES;

interface Glyph {
  advance: number;
  x: number;
  y: number;
  w: number;
  h: number;
  offset: number;
}

// Letras: opacidade de cada ponto (0–15), um byte por ponto. Decodificado ao carregar o módulo, fora do
// tempo de cada pedido
const ALPHAS = (() => {
  const binary = atob(DATA);
  const out = new Uint8Array(binary.length * 2);
  for (let i = 0; i < binary.length; i++) {
    const byte = binary.charCodeAt(i);
    out[i * 2] = byte >> 4;
    out[i * 2 + 1] = byte & 15;
  }
  return out;
})();

const GLYPHS = new Map<TextStyle, Map<string, Glyph>>(
  (Object.entries(STYLES) as [TextStyle, (typeof STYLES)[TextStyle]][]).map(([id, style]) => [
    id,
    new Map([...style.chars].map((char, i) => {
      const [advance, x, y, w, h, offset] = style.m[i];
      return [char, { advance, x, y, w, h, offset }];
    })),
  ]),
);

const hexToRgb = (hex: string): [number, number, number] => {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? [...h].map((c) => c + c).join("") : h.padEnd(6, "0").slice(0, 6);
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) || 0) as [number, number, number];
};

export class Picture {
  readonly width: number;
  readonly height: number;
  private readonly stride: number;
  // Linhas com o byte de filtro do PNG na frente (sempre 0), prontas para compactar
  private readonly pixels: Uint8Array;
  private readonly palette: number[] = [];
  private readonly colorIndex = new Map<string, number>();
  // Por cor: para cada índice de baixo, os 16 tons até ela
  private readonly ramps = new Map<string, (Uint8Array | undefined)[]>();
  // Para a compactação: linhas só com retângulos têm uma "assinatura" (os retângulos que passaram por
  // elas); linhas com texto ou bordas suaves são marcadas como detalhadas. Linha igual à de cima é copiada
  // inteira, sem examinar ponto a ponto
  private readonly rowSignature: string[];
  private readonly rowDetailed: Uint8Array;

  constructor(width: number, height: number, background: string) {
    this.width = width;
    this.height = height;
    this.stride = width + 1;
    this.pixels = new Uint8Array(this.stride * height);
    this.rowSignature = Array<string>(height).fill("");
    this.rowDetailed = new Uint8Array(height);
    const bg = this.color(background);
    for (let y = 0; y < height; y++) this.pixels.fill(bg, y * this.stride + 1, (y + 1) * this.stride);
  }

  /** Índice de uma cor na paleta (cria se ainda não existe; cheia, usa a mais próxima). */
  private color(hex: string | [number, number, number]): number {
    const rgb = typeof hex === "string" ? hexToRgb(hex) : hex;
    const key = rgb.join(",");
    const known = this.colorIndex.get(key);
    if (known !== undefined) return known;
    if (this.palette.length / 3 >= 256) {
      let best = 0;
      let bestDistance = Infinity;
      for (let i = 0; i < this.palette.length; i += 3) {
        const d = (this.palette[i] - rgb[0]) ** 2 + (this.palette[i + 1] - rgb[1]) ** 2 + (this.palette[i + 2] - rgb[2]) ** 2;
        if (d < bestDistance) [best, bestDistance] = [i / 3, d];
      }
      return best;
    }
    const index = this.palette.length / 3;
    this.palette.push(...rgb);
    this.colorIndex.set(key, index);
    return index;
  }

  /** Tons entre cada cor de baixo e `over`: tabela[índice de baixo][nível 0–15]. */
  private rampsFor(over: string) {
    let table = this.ramps.get(over);
    if (!table) this.ramps.set(over, (table = []));
    return table;
  }

  private ramp(table: (Uint8Array | undefined)[], under: number, over: string) {
    let ramp = table[under];
    if (!ramp) {
      const a = this.palette.slice(under * 3, under * 3 + 3);
      const b = hexToRgb(over);
      ramp = new Uint8Array(16);
      for (let level = 0; level < 16; level++) {
        ramp[level] = level === 0 ? under : this.color(a.map((v, i) => Math.round(v + ((b[i] - v) * level) / 15)) as [number, number, number]);
      }
      table[under] = ramp;
    }
    return ramp;
  }

  private blend(x: number, y: number, level: number, color: string) {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height || level <= 0) return;
    const at = y * this.stride + 1 + x;
    this.rowDetailed[y] = 1;
    this.pixels[at] = this.ramp(this.rampsFor(color), this.pixels[at], color)[Math.min(15, level)];
  }

  rect(x: number, y: number, w: number, h: number, color: string) {
    const index = this.color(color);
    const x0 = Math.max(0, Math.round(x));
    const x1 = Math.min(this.width, Math.round(x + w));
    if (x1 <= x0) return;
    const mark = `${x0},${x1},${index};`;
    for (let row = Math.max(0, Math.round(y)); row < Math.min(this.height, Math.round(y + h)); row++) {
      this.pixels.fill(index, row * this.stride + 1 + x0, row * this.stride + 1 + x1);
      this.rowSignature[row] += mark;
    }
  }

  /** Retângulo com cantos arredondados (bordas suavizadas). */
  roundRect(x: number, y: number, w: number, h: number, radius: number, color: string) {
    const r = Math.min(radius, w / 2, h / 2);
    x = Math.round(x);
    y = Math.round(y);
    w = Math.round(w);
    h = Math.round(h);
    this.rect(x + r, y, w - 2 * r, h, color);
    this.rect(x, y + r, r, h - 2 * r, color);
    this.rect(x + w - r, y + r, r, h - 2 * r, color);
    // Cantos: cobertura de cada ponto pela distância ao centro do arco
    const corners = [
      [x + r, y + r, x, y],
      [x + w - r, y + r, x + w - r, y],
      [x + r, y + h - r, x, y + h - r],
      [x + w - r, y + h - r, x + w - r, y + h - r],
    ];
    for (const [cx, cy, left, top] of corners) {
      for (let py = top; py < top + r; py++) {
        for (let px = left; px < left + r; px++) {
          const d = Math.hypot(px + 0.5 - cx, py + 0.5 - cy);
          this.blend(px, py, Math.round(Math.min(1, Math.max(0, r - d + 0.5)) * 15), color);
        }
      }
    }
  }

  private glyph(style: TextStyle, char: string): Glyph | undefined {
    const table = GLYPHS.get(style)!;
    return table.get(char) ?? table.get(char.normalize("NFD")[0]) ?? table.get(char.toUpperCase()) ?? table.get("?");
  }

  measure(text: string, style: TextStyle, spacing = 0) {
    let width = 0;
    for (const char of text) width += (this.glyph(style, char)?.advance ?? 0) + spacing;
    return Math.max(0, width - spacing);
  }

  /** Corta com "…" para caber na largura. */
  fit(text: string, style: TextStyle, maxWidth: number, spacing = 0) {
    if (this.measure(text, style, spacing) <= maxWidth) return text;
    const chars = [...text];
    while (chars.length && this.measure(`${chars.join("").trimEnd()}…`, style, spacing) > maxWidth) chars.pop();
    return `${chars.join("").trimEnd()}…`;
  }

  /** Escreve na linha de base `y`; devolve a largura. align "right" usa x como borda direita. */
  text(text: string, x: number, y: number, style: TextStyle, color: string, options: { align?: "left" | "right" | "center"; spacing?: number; maxWidth?: number } = {}) {
    const { align = "left", spacing = 0, maxWidth } = options;
    const value = maxWidth ? this.fit(text, style, maxWidth, spacing) : text;
    const width = this.measure(value, style, spacing);
    let pen = align === "right" ? x - width : align === "center" ? x - width / 2 : x;
    const table = this.rampsFor(color);
    const pixels = this.pixels;
    for (const char of value) {
      const g = this.glyph(style, char);
      if (!g) continue;
      const left = Math.round(pen) + g.x;
      const top = y + g.y;
      for (let row = 0; row < g.h; row++) {
        const py = top + row;
        if (py < 0 || py >= this.height) continue;
        this.rowDetailed[py] = 1;
        const source = g.offset + row * g.w;
        const line = py * this.stride + 1;
        for (let col = 0; col < g.w; col++) {
          const level = ALPHAS[source + col];
          if (!level) continue;
          const px = left + col;
          if (px < 0 || px >= this.width) continue;
          const at = line + px;
          const under = pixels[at];
          pixels[at] = (table[under] ?? this.ramp(table, under, color))[level];
        }
      }
      pen += g.advance + spacing;
    }
    return width;
  }

  private sameAsAbove() {
    const same = new Uint8Array(this.height);
    for (let y = 1; y < this.height; y++) {
      same[y] = !this.rowDetailed[y] && !this.rowDetailed[y - 1] && this.rowSignature[y] === this.rowSignature[y - 1] ? 1 : 0;
    }
    return same;
  }

  png(): Uint8Array {
    const chunks = [
      chunk("IHDR", [...u32(this.width), ...u32(this.height), 8, 3, 0, 0, 0]),
      chunk("PLTE", this.palette),
      chunk("IDAT", zlib(this.pixels, this.stride, this.sameAsAbove())),
      chunk("IEND", []),
    ];
    const signature = [137, 80, 78, 71, 13, 10, 26, 10];
    const out = new Uint8Array(signature.length + chunks.reduce((sum, c) => sum + c.length, 0));
    out.set(signature);
    let at = signature.length;
    for (const c of chunks) {
      out.set(c, at);
      at += c.length;
    }
    return out;
  }
}

// ---- PNG ----

const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function chunk(type: string, data: ArrayLike<number>) {
  const out = new Uint8Array(12 + data.length);
  out.set(u32(data.length));
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  let crc = 0xffffffff;
  for (let i = 4; i < 8 + data.length; i++) crc = CRC_TABLE[(crc ^ out[i]) & 255] ^ (crc >>> 8);
  out.set(u32((crc ^ 0xffffffff) >>> 0), 8 + data.length);
  return out;
}

// ---- Compactação (deflate com códigos fixos; repetições do ponto anterior ou da linha de cima) ----

const LENGTH_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LENGTH_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];

const reverse = (code: number, bits: number) => {
  let out = 0;
  for (let i = 0; i < bits; i++) out |= ((code >> i) & 1) << (bits - 1 - i);
  return out;
};

// Códigos fixos do deflate (já invertidos, porque o fluxo de bits vai do menos para o mais significativo)
const LIT_CODE = new Uint16Array(288);
const LIT_BITS = new Uint8Array(288);
for (let s = 0; s < 288; s++) {
  const [code, bits] = s < 144 ? [0x30 + s, 8] : s < 256 ? [0x190 + s - 144, 9] : s < 280 ? [s - 256, 7] : [0xc0 + s - 280, 8];
  LIT_CODE[s] = reverse(code, bits);
  LIT_BITS[s] = bits;
}
// Comprimento (3..258) → símbolo e bits extras
const LEN_SYMBOL = new Uint16Array(259);
const LEN_EXTRA_BITS = new Uint8Array(259);
const LEN_EXTRA_VALUE = new Uint16Array(259);
for (let i = 0; i < LENGTH_BASE.length; i++) {
  const end = i + 1 < LENGTH_BASE.length ? LENGTH_BASE[i + 1] : 259;
  for (let len = LENGTH_BASE[i]; len < end && len <= 258; len++) {
    LEN_SYMBOL[len] = 257 + i;
    LEN_EXTRA_BITS[len] = LENGTH_EXTRA[i];
    LEN_EXTRA_VALUE[len] = len - LENGTH_BASE[i];
  }
}
// 258 tem símbolo próprio (285)
LEN_SYMBOL[258] = 285;
LEN_EXTRA_BITS[258] = 0;
LEN_EXTRA_VALUE[258] = 0;

function distanceCode(distance: number) {
  let code = DIST_BASE.length - 1;
  while (DIST_BASE[code] > distance) code--;
  return { code: reverse(code, 5), extraBits: DIST_EXTRA[code], extraValue: distance - DIST_BASE[code] };
}

function zlib(data: Uint8Array, stride: number, sameAsAbove: Uint8Array) {
  const n = data.length;
  // Pior caso: tudo literal com 9 bits
  const out = new Uint8Array(n + (n >> 3) + 64);
  let length = 0;
  let buffer = 0;
  let count = 0;

  out[length++] = 0x78;
  out[length++] = 0x01;
  // Último bloco (1) com códigos fixos (01)
  buffer = 1 | (1 << 1);
  count = 3;

  const near = distanceCode(1);
  const above = distanceCode(stride);
  // Linha inteira copiada da de cima: pedaços de até 258
  const copyRow: number[] = [];
  for (let left = stride; left > 0; ) {
    const piece = left > 258 ? (left - 258 < 3 ? left - 3 : 258) : left;
    copyRow.push(piece);
    left -= piece;
  }
  let i = 0;
  while (i < n) {
    const rowStart = i % stride === 0;
    if (rowStart && sameAsAbove[i / stride]) {
      for (const piece of copyRow) {
        const sym = LEN_SYMBOL[piece];
        buffer |= LIT_CODE[sym] << count;
        count += LIT_BITS[sym];
        buffer |= LEN_EXTRA_VALUE[piece] << count;
        count += LEN_EXTRA_BITS[piece];
        while (count >= 8) {
          out[length++] = buffer & 255;
          buffer >>>= 8;
          count -= 8;
        }
        buffer |= above.code << count;
        count += 5;
        buffer |= above.extraValue << count;
        count += above.extraBits;
        while (count >= 8) {
          out[length++] = buffer & 255;
          buffer >>>= 8;
          count -= 8;
        }
      }
      i += stride;
      continue;
    }
    // Repetições não atravessam o fim da linha (a seguinte pode ser copiada inteira)
    const rowEnd = (Math.floor(i / stride) + 1) * stride;
    const max = rowEnd - i < 258 ? rowEnd - i : 258;
    let run = 0;
    if (i > 0) {
      const v = data[i - 1];
      while (run < max && data[i + run] === v) run++;
    }
    let up = 0;
    if (i >= stride && run < max) {
      const from = i - stride;
      while (up < max && data[i + up] === data[from + up]) up++;
    }
    if (run >= 3 || up >= 3) {
      const best = run >= up ? run : up;
      const dist = run >= up ? near : above;
      const sym = LEN_SYMBOL[best];
      buffer |= LIT_CODE[sym] << count;
      count += LIT_BITS[sym];
      buffer |= LEN_EXTRA_VALUE[best] << count;
      count += LEN_EXTRA_BITS[best];
      while (count >= 8) {
        out[length++] = buffer & 255;
        buffer >>>= 8;
        count -= 8;
      }
      buffer |= dist.code << count;
      count += 5;
      buffer |= dist.extraValue << count;
      count += dist.extraBits;
      i += best;
    } else {
      const v = data[i];
      buffer |= LIT_CODE[v] << count;
      count += LIT_BITS[v];
      i++;
    }
    while (count >= 8) {
      out[length++] = buffer & 255;
      buffer >>>= 8;
      count -= 8;
    }
  }
  buffer |= LIT_CODE[256] << count;
  count += LIT_BITS[256];
  while (count > 0) {
    out[length++] = buffer & 255;
    buffer >>>= 8;
    count -= 8;
  }

  // Soma de verificação (Adler-32) dos dados originais
  let a = 1;
  let b = 0;
  for (let start = 0; start < n; start += 5552) {
    const end = Math.min(n, start + 5552);
    for (let j = start; j < end; j++) {
      a += data[j];
      b += a;
    }
    a %= 65521;
    b %= 65521;
  }
  out.set(u32(((b << 16) | a) >>> 0), length);
  return out.subarray(0, length + 4);
}
