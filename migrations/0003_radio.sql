-- Transcrição e tradução automáticas do rádio das equipes (server/radio.ts).
CREATE TABLE IF NOT EXISTS radio_transcripts (
  url          TEXT PRIMARY KEY,              -- endereço do áudio (OpenF1 / F1)
  session_key  INTEGER NOT NULL,
  original     TEXT,                          -- o que foi dito, no idioma original
  language     TEXT,                          -- idioma detectado (ex.: "en")
  pt           TEXT,                          -- tradução para o português
  attempts     INTEGER NOT NULL DEFAULT 0,    -- tentativas com erro (desiste depois de 3)
  updated_at   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS radio_by_session ON radio_transcripts (session_key);

-- Sessões com todos os áudios já transcritos (o robô não volta mais nelas)
CREATE TABLE IF NOT EXISTS radio_sessions_done (
  session_key  INTEGER PRIMARY KEY,
  finished_at  INTEGER NOT NULL
);
