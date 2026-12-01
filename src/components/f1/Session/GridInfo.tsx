"use client";

import React from "react";
import { useLanguage } from "../../../i18n/LanguageContext";
import { type GridReason, loadGridReasons } from "../../../lib/fia";
import { useAsyncData } from "../../../lib/hooks";
import { type DriverSummary, gridChange, isQualifyingKind, type OF1Meeting, type SessionKind } from "../../../lib/openf1";

/** Posição por extenso curto: "7º" em português, "P7" em inglês. */
export function usePlace() {
  const { lang } = useLanguage();
  return (n: number) => (lang === "pt" ? `${n}º` : `P${n}`);
}

/** Seta com quantas posições o piloto subiu (verde) ou perdeu (vermelho). */
export function GridDelta({ change }: { change: number | null }) {
  if (!change) return null;
  const up = change > 0;
  return (
    <span className={`font-mono text-[10px] font-bold tabular-nums ${up ? "text-emerald-400" : "text-red-400"}`}>
      <span aria-hidden="true">{up ? "▲" : "▼"}</span>
      <span className="sr-only">{up ? "+" : "−"}</span>
      {Math.abs(change)}
    </span>
  );
}

/**
 * Aviso na qualificação quando punições mudaram o grid: quem larga atrás da posição que conquistou.
 * (Quem perde posições do resultado para o grid só pode ter sido punido; os outros sobem por consequência.)
 * O motivo vem dos documentos dos comissários da FIA, quando o título deixa claro (troca de peças etc.).
 */
interface GridPenaltiesProps {
  rows: DriverSummary[];
  kind: SessionKind | null;
  meeting: OF1Meeting | null;
  // Largada da corrida que usa este grid (ms)
  until: number | null;
}

export function GridPenalties({ rows, kind, meeting, until }: GridPenaltiesProps) {
  const { dict } = useLanguage();
  const t = dict.session;
  const place = usePlace();
  const penalized = isQualifyingKind(kind) ? rows.filter((row) => (gridChange(row, kind) ?? 0) < 0) : [];
  // Só busca os documentos quando há alguém punido; o cartão aparece na hora e o motivo entra quando chega
  const cars = penalized.map((row) => row.driver.driver_number);
  const fia = useAsyncData(penalized.length && meeting ? `fia:${meeting.meeting_key}:${cars.join(",")}:${until}` : null, () => loadGridReasons(meeting!, cars, until, kind === "sprintQualifying"));
  if (!penalized.length) return null;
  const reasonText = (reason: GridReason) => (reason.kind === "other" ? reason.text : t.gridReasons[reason.kind]);

  return (
    <div className="reveal glass flex flex-col gap-3 rounded-2xl border-amber-500/30 px-4 py-3.5 lg:flex-row lg:items-center lg:gap-5" style={{ "--i": 2 } as React.CSSProperties}>
      <div className="flex flex-col gap-1 lg:max-w-md">
        <span className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-widest text-amber-400">
          <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 3 2.5 20h19L12 3zM12 10v4.5M12 17.5h.01" />
          </svg>
          {t.gridPenalties}
        </span>
        <p className="text-xs leading-relaxed text-zinc-300 text-pretty">{t.gridNote}</p>
        {fia.data?.page && (
          <a
            href={fia.data.page}
            target="_blank"
            rel="noopener noreferrer"
            className="tap inline-flex w-fit items-center gap-1 text-xs font-bold text-red-400 transition-colors duration-150 hover:text-red-300"
          >
            {t.fiaDocs}
            <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M7 17 17 7M8 7h9v9" />
            </svg>
          </a>
        )}
      </div>
      <ul className="flex flex-wrap gap-1.5">
        {penalized.map((row) => {
          const reasons = fia.data?.byCar.get(row.driver.driver_number) ?? [];
          return (
            <li key={row.driver.driver_number} className="flex items-stretch gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] py-1 pl-1.5 pr-2.5 text-xs">
              <span className="w-1 shrink-0 rounded-full" style={{ backgroundColor: row.color }} aria-hidden="true" />
              <span className="flex flex-col justify-center gap-0.5">
                <span className="inline-flex items-center gap-1.5">
                  <span className="font-black tracking-wide text-white">{row.driver.name_acronym}</span>
                  <span className="font-mono tabular-nums text-zinc-400">
                    {place(row.position)} <span aria-hidden="true">→</span> <span className="font-bold text-red-400">{place(row.grid!)}</span>
                  </span>
                </span>
                {reasons.length > 0 && (
                  <span className="text-[11px] leading-snug text-zinc-400 animate-in fade-in duration-300">{reasons.map(reasonText).join(" · ")}</span>
                )}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
