-- Avisos de largada (server/push.ts).
-- Quem ativou: só o endereço de entrega que o navegador gera (nada pessoal) e o que a pessoa quer receber.
CREATE TABLE IF NOT EXISTS push_subscriptions (
  endpoint    TEXT PRIMARY KEY,
  scope       TEXT NOT NULL DEFAULT 'principais', -- 'principais' (classificações, sprints e corridas) ou 'tudo'
  lang        TEXT NOT NULL DEFAULT 'pt',
  created_at  INTEGER NOT NULL
);

-- Sessões já avisadas (uma vez por sessão, mesmo que o robô rode duas vezes na janela do aviso)
CREATE TABLE IF NOT EXISTS push_sent (
  session_id  TEXT PRIMARY KEY,               -- ex.: "2026-24-race"
  sent_at     INTEGER NOT NULL
);
