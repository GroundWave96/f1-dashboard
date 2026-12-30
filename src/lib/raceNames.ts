/**
 * Nome dos GPs como se fala no Brasil ("GP da Austrália"); as fontes só mandam em inglês. Usado pelo site e
 * pelo servidor (agenda, avisos e prévias de link). Nome que não estiver na lista fica como veio.
 */
const PT: Record<string, string> = {
  "70th Anniversary": "GP dos 70 Anos",
  "Abu Dhabi": "GP de Abu Dhabi",
  Argentine: "GP da Argentina",
  Australian: "GP da Austrália",
  Austrian: "GP da Áustria",
  Azerbaijan: "GP do Azerbaijão",
  Bahrain: "GP do Bahrein",
  "Bahrain Grand Prix in Malaysia": "GP do Bahrein na Malásia",
  Barcelona: "GP de Barcelona",
  "Barcelona-Catalunya": "GP de Barcelona",
  Belgian: "GP da Bélgica",
  Brazilian: "GP do Brasil",
  British: "GP da Grã-Bretanha",
  Canadian: "GP do Canadá",
  Chinese: "GP da China",
  Dutch: "GP da Holanda",
  Eifel: "GP de Eifel",
  "Emilia Romagna": "GP da Emília-Romanha",
  European: "GP da Europa",
  French: "GP da França",
  German: "GP da Alemanha",
  Hungarian: "GP da Hungria",
  Indian: "GP da Índia",
  Italian: "GP da Itália",
  Japanese: "GP do Japão",
  Korean: "GP da Coreia",
  "Las Vegas": "GP de Las Vegas",
  Malaysian: "GP da Malásia",
  "Mexico City": "GP da Cidade do México",
  Mexican: "GP do México",
  Miami: "GP de Miami",
  Monaco: "GP de Mônaco",
  Portuguese: "GP de Portugal",
  Qatar: "GP do Catar",
  Russian: "GP da Rússia",
  "Sakhir": "GP de Sakhir",
  "San Marino": "GP de San Marino",
  "Saudi Arabian": "GP da Arábia Saudita",
  Singapore: "GP de Singapura",
  "South African": "GP da África do Sul",
  Spanish: "GP da Espanha",
  Styrian: "GP da Estíria",
  Swedish: "GP da Suécia",
  Swiss: "GP da Suíça",
  "São Paulo": "GP de São Paulo",
  "Sao Paulo": "GP de São Paulo",
  Turkish: "GP da Turquia",
  Tuscan: "GP da Toscana",
  "United States": "GP dos Estados Unidos",
  "United States Grand Prix West": "GP do Oeste dos EUA",
};

/** "Australian Grand Prix" → "GP da Austrália" (pt) ou o nome original (en). */
export function raceName(name: string, lang: string) {
  if (lang !== "pt") return name;
  if (/^pre-season testing/i.test(name)) return "Testes de pré-temporada";
  return PT[name] ?? PT[name.replace(/\s*Grand Prix$/i, "")] ?? name;
}

/** Só o lugar, para espaços pequenos que já dizem que é um GP: "Austrália" (pt) ou "Australian" (en). */
export function shortRaceName(name: string, lang: string) {
  if (lang !== "pt") return name.replace(/\s*Grand Prix\s*/i, " ").replace(/\s+/g, " ").trim();
  return raceName(name, lang).replace(/^GP (?:d[aeo]s? )?/, "").replace(/\s*Grand Prix$/i, "");
}
