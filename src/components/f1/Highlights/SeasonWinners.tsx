"use client";

import React from "react";
import { countryToISO } from "../../../lib/f1-utils";
import { shortRaceName } from "../../../lib/raceNames";
import { constructorColor } from "../../../lib/teamColors";
import { readableText } from "../../../lib/color";
import { useLanguage } from "../../../i18n/LanguageContext";
import type { Driver, PastRace } from "../../../types/f1";

/**
 * A temporada corrida a corrida: quem venceu cada etapa, na cor da equipe. Entra no lugar do "Último GP"
 * quando a temporada acaba (o último pódio já aparece logo acima, em "Última sessão").
 */
export default function SeasonWinners({ races, onDriverClick }: { races: PastRace[]; onDriverClick: (driver: Driver, constructorName: string) => void }) {
  const { dict, lang } = useLanguage();
  const rows = races.flatMap((race) => {
    const winner = race.Results?.find((r) => r.position === "1");
    return winner ? [{ race, winner }] : [];
  });

  return (
    <div className="glass flex h-full flex-col gap-4 rounded-3xl p-4 sm:p-6">
      <div className="flex flex-col gap-0.5">
        <span className="text-[10px] font-bold uppercase tracking-widest text-red-500">{dict.seasonHub.raceByRace}</span>
        <span className="text-xs text-zinc-400">{dict.seasonHub.raceByRaceNote}</span>
      </div>
      {/* Duas colunas, lidas de cima para baixo como o calendário */}
      <ol className="grid flex-1 grid-flow-col grid-cols-2 content-between gap-x-4 gap-y-0.5" style={{ gridTemplateRows: `repeat(${Math.ceil(rows.length / 2)}, minmax(0, auto))` }}>
        {rows.map(({ race, winner }) => {
          const color = constructorColor(winner.Constructor.constructorId);
          return (
            <li key={race.round} className="min-w-0">
              <button
                type="button"
                onClick={() => onDriverClick(winner.Driver, winner.Constructor.name)}
                className="tap flex w-full items-center gap-2 rounded-lg px-1.5 py-1.5 text-left transition-colors duration-150 hover:bg-white/5"
              >
                <span aria-hidden="true" className="h-7 w-1 shrink-0 rounded-full" style={{ backgroundColor: color }} />
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`https://flagcdn.com/w40/${countryToISO(race.Circuit.Location.country)}.png`} alt="" className="w-5 shrink-0 rounded-[3px]" loading="lazy" />
                <span className="flex min-w-0 flex-col leading-tight">
                  <span className="truncate text-[13px] font-bold" style={{ color: readableText(color) }}>{winner.Driver.familyName}</span>
                  <span className="truncate text-[11px] text-muted">{shortRaceName(race.raceName, lang)}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
