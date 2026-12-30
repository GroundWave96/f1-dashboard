// Gera o traçado de uma pista nova (public/circuits/<circuitId>.svg) a partir dos pontos do MultiViewer,
// a mesma fonte que o OpenF1 indica em `circuit_info_url`. O resultado segue o formato dos outros arquivos
// (500 × 500, um único caminho fechado), então o mapa e os cards do calendário funcionam sem mudar nada.
//
// Uso: node scripts/new-circuit.mjs <circuit_key do OpenF1> <ano> <circuitId da Jolpica>
//      node scripts/new-circuit.mjs 147 2027 portimao

import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const [key, year, circuitId] = process.argv.slice(2);
if (!/^\d+$/.test(key ?? "") || !/^\d{4}$/.test(year ?? "") || !/^[a-z_]+$/.test(circuitId ?? "")) {
  console.error("Uso: node scripts/new-circuit.mjs <circuit_key> <ano> <circuitId>");
  process.exit(1);
}

const res = await fetch(`https://api.multiviewer.app/api/v1/circuits/${key}/${year}`, { headers: { "user-agent": "Mozilla/5.0" } });
if (!res.ok) throw new Error(`MultiViewer respondeu ${res.status}`);
const { x, y, rotation } = await res.json();

const SIZE = 500;
const PADDING = 20;
const angle = (rotation * Math.PI) / 180;
// Gira como o mapa oficial e inverte o eixo vertical (na tela, y cresce para baixo)
const rotated = x.map((px, i) => [px * Math.cos(angle) - y[i] * Math.sin(angle), -(px * Math.sin(angle) + y[i] * Math.cos(angle))]);
const step = Math.max(1, Math.floor(rotated.length / 130));
const points = rotated.filter((_, i) => i % step === 0);

const xs = points.map((p) => p[0]);
const ys = points.map((p) => p[1]);
const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
const scale = (SIZE - 2 * PADDING) / Math.max(maxX - minX, maxY - minY);
const offsetX = (SIZE - (maxX - minX) * scale) / 2;
const offsetY = (SIZE - (maxY - minY) * scale) / 2;
const fitted = points.map(([px, py]) => [(px - minX) * scale + offsetX, (py - minY) * scale + offsetY]);

// Curva suave passando por todos os pontos (Catmull-Rom convertida em Bézier)
const at = (i) => fitted[(i + fitted.length) % fitted.length];
const f = (n) => Number(n.toFixed(1));
let d = `M${f(fitted[0][0])} ${f(fitted[0][1])}`;
for (let i = 0; i < fitted.length; i++) {
  const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
  const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
  const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
  d += `C${f(c1[0])} ${f(c1[1])} ${f(c2[0])} ${f(c2[1])} ${f(p2[0])} ${f(p2[1])}`;
}
d += "Z";

const file = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "circuits", `${circuitId}.svg`);
writeFileSync(file, `<svg xmlns="http://www.w3.org/2000/svg" width="500" height="500">\n    <path d="${d}" fill="none" stroke="#000" stroke-width="4"/>\n</svg>\n`);
console.log(`${file} (${fitted.length} pontos)`);
