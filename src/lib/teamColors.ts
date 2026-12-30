// Cor de cada equipe pelo id da Jolpica (que não informa cores). Equipe nova: cinza até entrar aqui.
const COLORS: Record<string, string> = {
  alfa: "#c92d4b",
  alphatauri: "#5e8faa",
  alpine: "#00a1e8",
  aston_martin: "#229971",
  audi: "#f50537",
  cadillac: "#909090",
  ferrari: "#ed1131",
  haas: "#9c9fa2",
  mclaren: "#f47600",
  mercedes: "#00d7b6",
  rb: "#6c98ff",
  red_bull: "#4781d7",
  sauber: "#01c00e",
  williams: "#1868db",
};

export const constructorColor = (constructorId?: string) => COLORS[constructorId ?? ""] ?? "#71717a";
