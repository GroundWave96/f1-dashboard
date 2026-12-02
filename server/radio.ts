/**
 * Rádio das equipes com o texto do que foi dito: transcrição e tradução automáticas, feitas pela
 * inteligência artificial da própria Cloudflare (Workers AI), dentro da cota gratuita diária.
 *
 * O robô (worker, a cada 10 minutos) pega alguns áudios ainda sem texto das sessões guardadas no banco
 * (as mais recentes primeiro), transcreve (Whisper) e traduz para o português (Llama), e guarda em
 * radio_transcripts. O site lê por /api/radio?session_key=K. Se a cota do dia acabar, continua no dia
 * seguinte; se um modelo for desativado pela Cloudflare, os áudios só ficam sem texto (nada quebra).
 */
import type { CacheEnv } from "./cache";

export interface RadioEnv extends CacheEnv {
  AI?: Ai;
}

const ASR_MODEL = "@cf/openai/whisper-large-v3-turbo";
// Tradução: o primeiro que responder (o segundo é reserva, caso o primeiro seja desativado)
const TRANSLATE_MODELS = ["@cf/meta/llama-3.3-70b-instruct-fp8-fast", "@cf/meta/llama-4-scout-17b-16e-instruct"];
const MAX_ATTEMPTS = 3;

const SYSTEM = [
  "Você traduz mensagens de rádio da Fórmula 1 (conversa entre piloto e engenheiro da equipe) para o português do Brasil, do jeito que um narrador brasileiro falaria.",
  "A transcrição é automática e pode ter erros: traduza o sentido de forma natural e curta, sem inventar nada que não esteja no texto.",
  "Ficam como estão (é assim que se fala no Brasil): box, pit stop, grid, pole, DRS, safety car, undercut, overcut, stint, delta. 'Copy' e 'copy that' viram 'entendido'.",
  "Responda só com a tradução, sem aspas e sem comentários.",
].join(" ");

// Frases que o Whisper costuma "ouvir" em trechos sem fala
const HALLUCINATION = /^(thank you( for watching)?|thanks for watching|subtitles? by.*|you|\.+|bye)[.!]?$/i;

interface Clip {
  driver_number: number;
  date: string;
  recording_url: string;
}

async function translate(ai: Ai, text: string) {
  for (const model of TRANSLATE_MODELS) {
    try {
      const result = (await ai.run(model as Parameters<Ai["run"]>[0], {
        messages: [
          { role: "system", content: SYSTEM },
          { role: "user", content: text },
        ],
        max_tokens: 600,
      } as never)) as { response?: string };
      const out = result.response?.trim();
      if (out) return out;
    } catch (error) {
      if (quotaExceeded(error)) throw error;
    }
  }
  return null;
}

const quotaExceeded = (error: unknown) => /4006|daily free allocation|neurons/i.test(String(error));

async function transcribe(env: RadioEnv, sessionKey: number, clip: Clip) {
  const now = Date.now();
  const fail = () =>
    env.DB.prepare(
      "INSERT INTO radio_transcripts (url, session_key, attempts, updated_at) VALUES (?, ?, 1, ?) ON CONFLICT(url) DO UPDATE SET attempts = attempts + 1, updated_at = excluded.updated_at",
    )
      .bind(clip.recording_url, sessionKey, now)
      .run();

  const audio = await fetch(clip.recording_url, { signal: AbortSignal.timeout(20_000) }).catch(() => null);
  if (!audio?.ok || !audio.body) {
    await fail();
    return;
  }
  try {
    const result = (await env.AI!.run(ASR_MODEL as Parameters<Ai["run"]>[0], {
      audio: { body: audio.body, contentType: "audio/mpeg" },
      vad_filter: true,
      condition_on_previous_text: false,
      initial_prompt: "Formula 1 team radio between a driver and his race engineer.",
    } as never)) as { text?: string; transcription_info?: { language?: string } };
    const original = (result.text ?? "").replace(/\s+/g, " ").trim();
    const language = result.transcription_info?.language ?? null;
    const speech = original && !HALLUCINATION.test(original) ? original : "";
    const pt = speech ? (language === "pt" ? speech : await translate(env.AI!, speech)) : null;
    await env.DB.prepare(
      "INSERT OR REPLACE INTO radio_transcripts (url, session_key, original, language, pt, attempts, updated_at) VALUES (?, ?, ?, ?, ?, 0, ?)",
    )
      .bind(clip.recording_url, sessionKey, speech, language, pt, now)
      .run();
  } catch (error) {
    if (quotaExceeded(error)) throw error;
    await fail();
  }
}

/** Chamado pelo robô: transcreve até `limit` áudios pendentes. Devolve uma nota para o registro. */
export async function transcribePending(env: RadioEnv, limit = 3) {
  if (!env.AI || limit <= 0) return "";
  // Sessões com rádio guardado, das mais novas para as mais antigas (chave maior = mais recente)
  const { results: rows } = await env.DB.prepare(
    `SELECT key, immutable FROM cache WHERE key LIKE 'openf1:team_radio?session_key=%'
       AND CAST(substr(key, 31) AS INTEGER) NOT IN (SELECT session_key FROM radio_sessions_done)`,
  ).all<{ key: string; immutable: number }>();
  const sessions = rows
    .map((row) => ({ ...row, sessionKey: Number(row.key.slice("openf1:team_radio?session_key=".length)) }))
    .filter((row) => Number.isInteger(row.sessionKey))
    .sort((a, b) => b.sessionKey - a.sessionKey);

  let done = 0;
  try {
    for (const session of sessions) {
      if (done >= limit) break;
      const body = await env.DB.prepare("SELECT body FROM cache WHERE key = ?").bind(session.key).first<{ body: string }>();
      const clips = (JSON.parse(body?.body ?? "[]") as Clip[]).filter((c) => typeof c.recording_url === "string" && c.recording_url.startsWith("https://"));
      const { results: known } = await env.DB.prepare("SELECT url, attempts, original FROM radio_transcripts WHERE session_key = ?")
        .bind(session.sessionKey)
        .all<{ url: string; attempts: number; original: string | null }>();
      const finished = new Set(known.filter((k) => k.original !== null || k.attempts >= MAX_ATTEMPTS).map((k) => k.url));
      const pending = clips.filter((c) => !finished.has(c.recording_url));
      if (!pending.length) {
        // Sessão encerrada de vez (o rádio não muda mais) e tudo transcrito: não volta mais nela
        if (session.immutable) {
          await env.DB.prepare("INSERT OR IGNORE INTO radio_sessions_done (session_key, finished_at) VALUES (?, ?)").bind(session.sessionKey, Date.now()).run();
        }
        continue;
      }
      for (const clip of pending.slice(0, limit - done)) {
        await transcribe(env, session.sessionKey, clip);
        done++;
      }
    }
  } catch (error) {
    if (quotaExceeded(error)) return `rádio: ${done} transcritos, cota de IA do dia esgotada`;
    throw error;
  }
  return done ? `rádio: ${done} transcritos` : "";
}

/** Textos de uma sessão para o site: { [endereço do áudio]: { original, pt } }. */
export async function sessionTranscripts(env: CacheEnv, sessionKey: number) {
  const { results } = await env.DB.prepare("SELECT url, original, pt FROM radio_transcripts WHERE session_key = ? AND original IS NOT NULL AND original != ''")
    .bind(sessionKey)
    .all<{ url: string; original: string; pt: string | null }>();
  return Object.fromEntries(results.map((r) => [r.url, { original: r.original, pt: r.pt }]));
}
