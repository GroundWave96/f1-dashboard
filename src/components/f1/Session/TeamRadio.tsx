"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useLanguage } from "../../../i18n/LanguageContext";
import { fill, plural } from "../../../i18n/format";
import { readableText } from "../../../lib/color";
import { useAsyncData } from "../../../lib/hooks";
import { type DriverSummary, isRaceKind, type OF1Lap, type OF1TeamRadio, type SessionKind } from "../../../lib/openf1";
import Select from "../../ui/Select";
import BlockCard from "./BlockCard";

interface Props {
  sessionKey: number;
  radios: OF1TeamRadio[];
  rows: DriverSummary[];
  laps: OF1Lap[];
  kind: SessionKind | null;
  sessionStart: string;
  sessionEnd: string;
  className?: string;
}

const PAGE = 6;

type Transcripts = Record<string, { original: string; pt: string | null }>;

// Textos do rádio (transcrição e tradução automáticas feitas pelo robô); sem eles, só os áudios
async function loadTranscripts(sessionKey: number, signal: AbortSignal): Promise<Transcripts> {
  try {
    const res = await fetch(`/api/radio?session_key=${sessionKey}`, { signal });
    return res.ok ? ((await res.json()) as Transcripts) : {};
  } catch (error) {
    if (signal.aborted) throw error;
    return {};
  }
}

/**
 * Rádio das equipes: as conversas entre piloto e engenheiro que a F1 libera (uma seleção, não todas),
 * em ordem, com a volta (corrida) ou o minuto da sessão. Um áudio por vez.
 */
export default function TeamRadio({ sessionKey, radios, rows, laps, kind, sessionStart, sessionEnd, className }: Props) {
  const { dict, lang } = useLanguage();
  const t = dict.session.radio;
  const race = isRaceKind(kind);
  const [driver, setDriver] = useState("all");
  const [all, setAll] = useState(false);
  const player = usePlayer();
  const transcripts = useAsyncData(radios.length ? `radio-text:${sessionKey}` : null, (signal) => loadTranscripts(sessionKey, signal));
  // Em português, a tradução; em inglês, o que foi dito
  const textOf = (url: string) => {
    const entry = transcripts.data?.[url];
    return entry ? (lang === "pt" ? (entry.pt ?? entry.original) : entry.original) : null;
  };

  const byNumber = useMemo(() => new Map(rows.map((r) => [r.driver.driver_number, r])), [rows]);
  const lapsBy = useMemo(() => {
    const map = new Map<number, { n: number; start: number; end: number }[]>();
    for (const lap of laps) {
      if (!lap.date_start) continue;
      const start = Date.parse(lap.date_start);
      const list = map.get(lap.driver_number) ?? [];
      list.push({ n: lap.lap_number, start, end: start + (lap.lap_duration ?? 0) * 1000 });
      map.set(lap.driver_number, list);
    }
    for (const list of map.values()) list.sort((a, b) => a.start - b.start);
    return map;
  }, [laps]);

  const clips = useMemo(
    () =>
      radios
        .filter((r) => byNumber.has(r.driver_number) && r.recording_url?.startsWith("https://"))
        .sort((a, b) => Date.parse(a.date) - Date.parse(b.date)),
    [radios, byNumber],
  );
  if (!clips.length) return null;

  const start = Date.parse(sessionStart);
  const end = Date.parse(sessionEnd);
  // Quando foi: volta do piloto (corrida) ou minuto da sessão (treinos e classificação)
  const moment = (clip: OF1TeamRadio) => {
    const at = Date.parse(clip.date);
    if (race) {
      const own = lapsBy.get(clip.driver_number) ?? [];
      if (!own.length || at < own[0].start) return t.beforeStart;
      const last = own[own.length - 1];
      if (at > last.end && last.end > last.start) return t.afterFinish;
      const lap = [...own].reverse().find((l) => l.start <= at);
      return fill(t.lap, { n: lap?.n ?? 1 });
    }
    if (at < start) return t.beforeSession;
    if (Number.isFinite(end) && at > end) return t.afterSession;
    return fill(t.minute, { n: Math.max(1, Math.round((at - start) / 60_000)) });
  };

  const speakers = [...new Set(clips.map((c) => c.driver_number))];
  const counts = new Map<number, number>();
  for (const clip of clips) counts.set(clip.driver_number, (counts.get(clip.driver_number) ?? 0) + 1);
  const options = [
    { value: "all", label: t.everyone },
    ...rows
      .filter((r) => counts.has(r.driver.driver_number))
      .map((r) => ({ value: String(r.driver.driver_number), label: `${r.driver.name_acronym} · ${counts.get(r.driver.driver_number)}` })),
  ];
  const filtered = driver === "all" ? clips : clips.filter((c) => String(c.driver_number) === driver);
  const visible = all ? filtered : filtered.slice(0, PAGE);

  return (
    <BlockCard
      id="radio"
      className={className}
      title={t.title}
      summary={`${plural(clips.length, t.count)} ${plural(speakers.length, t.drivers)}.`}
      info={t.info}
      actions={
        speakers.length > 1 && (
          <Select
            ariaLabel={t.pickDriver}
            align="right"
            value={driver}
            options={options}
            onChange={(value) => {
              setDriver(value);
              setAll(false);
            }}
          />
        )
      }
    >
      <ol className="flex flex-col gap-1.5">
        {visible.map((clip) => {
          const row = byNumber.get(clip.driver_number)!;
          const active = player.url === clip.recording_url;
          const label = `${row.driver.first_name} ${row.driver.last_name}, ${moment(clip)}`;
          return (
            <li key={clip.recording_url} className={`relative overflow-hidden rounded-2xl border transition-colors duration-150 ${active ? "border-white/20 bg-white/[0.07]" : "border-white/5 bg-white/2"}`}>
              <button
                type="button"
                onClick={() => player.toggle(clip.recording_url)}
                aria-pressed={active && player.playing}
                aria-label={`${active && player.playing ? t.pause : t.play}: ${label}`}
                className="tap flex w-full items-center gap-3 px-3 py-2.5 text-left"
              >
                <span
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
                  style={{ backgroundColor: row.color, color: iconOn(row.color) }}
                  aria-hidden="true"
                >
                  {active && player.waiting ? (
                    <span className="h-3.5 w-3.5 rounded-full border-2 border-current border-t-transparent motion-safe:animate-spin" />
                  ) : active && player.playing ? (
                    <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="currentColor">
                      <rect x="6" y="5" width="4" height="14" rx="1" />
                      <rect x="14" y="5" width="4" height="14" rx="1" />
                    </svg>
                  ) : (
                    <svg className="ml-0.5 h-3.5 w-3.5" viewBox="0 0 24 24" fill="currentColor">
                      <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z" />
                    </svg>
                  )}
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="flex items-baseline gap-2">
                    <span className="font-black tracking-wide" style={{ color: readableText(row.color) }}>{row.driver.name_acronym}</span>
                    <span className="truncate text-sm text-zinc-300">{row.driver.last_name}</span>
                  </span>
                  <span className="text-xs text-muted">{moment(clip)}</span>
                </span>
                {active && player.duration > 0 && (
                  <span className="shrink-0 font-mono text-xs tabular-nums text-zinc-300">
                    {clock(player.time)} / {clock(player.duration)}
                  </span>
                )}
              </button>
              {textOf(clip.recording_url) && (
                <p className="-mt-1 pb-3 pl-[3.75rem] pr-3 text-sm leading-snug text-zinc-200 text-pretty">“{textOf(clip.recording_url)}”</p>
              )}
              {active && (
                <span className="absolute inset-x-0 bottom-0 h-0.5 bg-white/10" aria-hidden="true">
                  <span className="block h-full transition-[width] duration-200 ease-linear" style={{ width: `${player.duration ? (player.time / player.duration) * 100 : 0}%`, backgroundColor: row.color }} />
                </span>
              )}
            </li>
          );
        })}
      </ol>
      {player.failed && <p className="text-xs text-muted">{t.failed}</p>}
      {visible.some((clip) => textOf(clip.recording_url)) && <p className="text-xs text-muted">{lang === "pt" ? t.autoNotePt : t.autoNote}</p>}
      {filtered.length > PAGE && (
        <button
          type="button"
          onClick={() => setAll((value) => !value)}
          className="tap self-start rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-bold text-zinc-200 transition-colors duration-150 hover:bg-white/10"
        >
          {all ? t.showLess : fill(t.showAll, { n: filtered.length })}
        </button>
      )}
    </BlockCard>
  );
}

// Ícone escuro sobre cores claras (amarelo, ciano), branco sobre as escuras
function iconOn(hex: string) {
  const h = hex.replace("#", "");
  if (!/^[0-9a-f]{6}$/i.test(h)) return "#fff";
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b > 160 ? "#09090b" : "#fff";
}

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

/** Um só tocador para a lista inteira: tocar outro áudio para o anterior. Para ao sair da sessão. */
function usePlayer() {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [failed, setFailed] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);

  useEffect(
    () => () => {
      audio.current?.pause();
      audio.current = null;
    },
    [],
  );

  const toggle = (next: string) => {
    let element = audio.current;
    if (!element) {
      element = new Audio();
      element.preload = "auto";
      element.addEventListener("playing", () => {
        setPlaying(true);
        setWaiting(false);
      });
      element.addEventListener("pause", () => setPlaying(false));
      element.addEventListener("waiting", () => setWaiting(true));
      element.addEventListener("timeupdate", () => setTime(element!.currentTime));
      element.addEventListener("loadedmetadata", () => setDuration(Number.isFinite(element!.duration) ? element!.duration : 0));
      element.addEventListener("ended", () => {
        setPlaying(false);
        setTime(0);
        element!.currentTime = 0;
      });
      element.addEventListener("error", () => {
        setPlaying(false);
        setWaiting(false);
        setFailed(true);
      });
      audio.current = element;
    }
    setFailed(false);
    if (url === next) {
      if (element.paused) void element.play().catch(() => setFailed(true));
      else element.pause();
      return;
    }
    element.pause();
    setUrl(next);
    setTime(0);
    setDuration(0);
    setWaiting(true);
    element.src = next;
    void element.play().catch((error: unknown) => {
      // Trocar de áudio antes do anterior começar interrompe o play() dele: não é falha
      if (error instanceof DOMException && error.name === "AbortError") return;
      setWaiting(false);
      setFailed(true);
    });
  };

  return { url, playing, waiting, failed, time, duration, toggle };
}
