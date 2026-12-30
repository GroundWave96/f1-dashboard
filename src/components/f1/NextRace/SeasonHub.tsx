"use client";

import React from "react";
import Image from "next/image";
import Link from "next/link";
import { apiGet, apiGetAllRaces } from "../../../lib/api";
import { titleDecidedAt } from "../../../lib/championship";
import { countryToISO, getConstructorLogo, nationalityToISO } from "../../../lib/f1-utils";
import { useAsyncData } from "../../../lib/hooks";
import { headshot, loadSeasonDrivers } from "../../../lib/openf1";
import { raceName, shortRaceName } from "../../../lib/raceNames";
import { latestResultsSeason, type SeasonCalendar, type Seasons } from "../../../lib/season";
import { getRaceStart } from "../../../lib/sessions";
import { constructorColor } from "../../../lib/teamColors";
import { fill, plural } from "../../../i18n/format";
import { useLanguage } from "../../../i18n/LanguageContext";
import type { Race } from "../../../types/f1";
import { TrophyIcon } from "../../ui/icons";
import Spinner from "../../ui/Spinner";
import CountdownTimer from "./CountdownTimer";
import StartAlerts from "./StartAlerts";
import TrackMap from "./TrackMap";

async function loadChampions({ year, races: calendar }: SeasonCalendar) {
  // Mesma chave dos Destaques ("current" ou o ano), para as duas seções dividirem os mesmos pedidos
  const latest = await latestResultsSeason();
  const key = latest.year === year ? latest.key : year;
  const [drivers, constructors, races, sprints] = await Promise.all([
    apiGet(`${key}/driverStandings.json?limit=100`),
    apiGet(`${key}/constructorStandings.json?limit=100`),
    apiGetAllRaces(key, "results"),
    apiGetAllRaces(key, "sprint").catch(() => []),
  ]);
  const standings = drivers.StandingsTable?.StandingsLists[0]?.DriverStandings ?? [];
  const teams = constructors.StandingsTable?.StandingsLists[0]?.ConstructorStandings ?? [];
  const champion = standings[0];
  const team = teams[0];
  if (!champion || !team) return null;

  const own = races.flatMap((race) => (race.Results ?? []).filter((r) => r.Driver.driverId === champion.Driver.driverId));
  return {
    champion,
    runnerUp: standings[1],
    // Equipe da última corrida: na classificação a ordem das equipes não diz qual é a atual
    championTeam: own.at(-1)?.Constructor ?? champion.Constructors.at(-1),
    podiums: own.filter((r) => Number(r.position) <= 3).length,
    poles: own.filter((r) => r.grid === "1").length,
    fastestLaps: own.filter((r) => r.FastestLap?.rank === "1").length,
    decided: titleDecidedAt(year, calendar, races, sprints, "drivers"),
    team,
    teamDrivers: standings.filter((s) => s.Constructors.some((c) => c.constructorId === team.Constructor.constructorId)).slice(0, 2),
  };
}

type Champions = NonNullable<Awaited<ReturnType<typeof loadChampions>>>;

/**
 * Início entre uma temporada e outra: de um lado, os campeões e como o título foi decidido; do outro, a
 * contagem para a primeira largada do ano seguinte e o que muda no calendário. Mesma informação em
 * qualquer tela: lado a lado no computador, uma coluna no celular.
 */
export default function SeasonHub({ finished, upcoming, testing, now }: { finished: SeasonCalendar; upcoming: Seasons["upcoming"]; testing: Seasons["testing"]; now: number }) {
  const { data, loading } = useAsyncData(`champions:${finished.year}`, () => loadChampions(finished));

  return (
    <div data-season-hub className="shell h-full py-3 sm:py-5">
      <div className="h-full grid gap-3 sm:gap-4 landscape:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        {loading ? (
          <div className="glass flex min-h-[44rem] items-center justify-center rounded-[1.75rem] fill:landscape:min-h-0">
            <Spinner />
          </div>
        ) : (
          data && <ChampionPanel data={data} year={finished.year} />
        )}
        <NextSeasonPanel finished={finished} upcoming={upcoming} testing={testing} now={now} />
      </div>
    </div>
  );
}

function ChampionPanel({ data, year }: { data: Champions; year: string }) {
  const { dict, lang } = useLanguage();
  const t = dict.seasonHub;
  const { champion, runnerUp, championTeam, decided, team, teamDrivers } = data;
  const color = constructorColor(championTeam?.constructorId);
  // Foto oficial (OpenF1): chega depois e entra por cima do fundo, sem segurar o resto
  const { data: photo } = useAsyncData(`champion-photo:${year}`, async () => {
    const drivers = await loadSeasonDrivers(Number(year));
    const match = drivers.find((d) => d.name_acronym === champion.Driver.code);
    return match ? headshot(match) : null;
  });

  const lead = runnerUp ? Number(champion.points) - Number(runnerUp.points) : 0;
  const story = [
    decided &&
      (decided.racesLeft > 0
        ? `${fill(t.decidedAt, { race: raceName(decided.raceName, lang) })}, ${plural(decided.racesLeft, t.racesToSpare)}.`
        : `${fill(t.decidedAt, { race: raceName(decided.raceName, lang) })}, ${t.lastRace}.`),
    runnerUp && fill(t.lead, { n: lead, driver: runnerUp.Driver.familyName }),
  ].filter(Boolean);

  const stats = [
    { label: dict.driverModal.wins, value: champion.wins },
    { label: dict.driverModal.podiums, value: data.podiums },
    { label: dict.driverModal.poles, value: data.poles },
    { label: t.fastestLaps, value: data.fastestLaps },
  ];

  return (
    <article className="reveal flex min-h-0 flex-col gap-3 sm:gap-4" style={{ "--i": 0 } as React.CSSProperties}>
      <div
        className="relative isolate flex min-h-[37rem] flex-1 fill:landscape:min-h-0 [@media(max-height:500px)]:min-h-0 flex-col justify-end overflow-hidden rounded-[1.75rem] border border-white/10"
        style={{ background: `linear-gradient(160deg, ${color} 0%, ${color}80 38%, #0b0b0e 88%)` }}
      >
        <span aria-hidden="true" className="absolute -left-2 top-0 -z-10 font-black italic leading-none tracking-tighter text-white/10 text-[clamp(7rem,19vw,19rem)] landscape:text-[clamp(6rem,min(15vw,34vh),19rem)]">
          {year}
        </span>
        {photo && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={photo}
            // A foto grande (150 KB) só para quem tem tela para ela; celular fica com a leve (54 KB)
            srcSet={`${photo} 432w, ${photo.replace("/4col/", "/7col/")} 771w`}
            sizes="(min-width: 1024px) 700px, 320px"
            alt=""
            className="absolute right-[-6%] top-6 -z-10 h-[21rem] w-auto max-w-none object-contain drop-shadow-[0_12px_32px_rgba(0,0,0,0.55)] animate-in fade-in duration-500 fill:bottom-0 fill:right-[-13%] fill:top-auto fill:h-[86%] [@media(max-height:500px)]:right-0 [@media(max-height:500px)]:top-0 [@media(max-height:500px)]:h-full"
          />
        )}
        {/* Escurece embaixo, onde fica o texto, para o contraste não depender da cor da equipe nem da foto */}
        <div aria-hidden="true" className="absolute inset-0 -z-10 bg-linear-to-t from-[#0b0b0e] from-35% via-[#0b0b0e]/60 via-55% to-transparent to-75% fill:from-15% fill:via-[#0b0b0e]/65 fill:via-42% fill:to-75%" />

        <div className="flex flex-col gap-[clamp(0.75rem,2.2vh,1.5rem)] p-5 sm:p-7 lg:p-8">
          <div className="flex flex-col">
            <span className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-yellow-400 sm:text-sm">
              <TrophyIcon className="h-5 w-5" />
              {fill(t.driverChampion, { year })}
            </span>
            <span className="mt-2 flex items-center gap-2 text-sm font-medium text-zinc-200 sm:text-lg">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`https://flagcdn.com/w40/${nationalityToISO(champion.Driver.nationality)}.png`} alt="" className="w-6 rounded-sm shadow" />
              {champion.Driver.givenName}
            </span>
            <h2 className="font-black uppercase leading-[0.95] tracking-tight text-white text-[clamp(2.4rem,11vw,4.5rem)] landscape:text-[clamp(2rem,min(5.6vw,11vh),6.5rem)]">{champion.Driver.familyName}</h2>
            {story.length > 0 && <p className="mt-2.5 max-w-[46ch] text-sm leading-relaxed text-zinc-200 text-pretty sm:text-base hide-short">{story.join(" ")}</p>}
          </div>

          <dl className="grid grid-cols-[1.35fr_repeat(2,1fr)] gap-x-4 gap-y-3 border-t border-white/15 pt-4 sm:grid-cols-[1.4fr_repeat(4,1fr)] landscape:grid-cols-[1.4fr_repeat(4,1fr)]">
            <div className="row-span-2 flex flex-col-reverse justify-end sm:row-span-1 landscape:row-span-1">
              <dt className="text-[11px] font-bold uppercase tracking-wider text-zinc-300">{t.points}</dt>
              <dd className="font-mono text-4xl font-bold tabular-nums leading-none text-white sm:text-5xl landscape:text-[clamp(1.6rem,6vh,3.5rem)]">{champion.points}</dd>
            </div>
            {stats.map((stat) => (
              <div key={stat.label} className="flex min-w-0 flex-col-reverse justify-end gap-1">
                <dt className="text-[11px] font-bold uppercase leading-tight tracking-wider text-zinc-300">{stat.label}</dt>
                <dd className="font-mono text-2xl font-bold tabular-nums leading-none text-white sm:text-3xl landscape:text-[clamp(1.2rem,4vh,2.25rem)]">{stat.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>

      <div className="glass flex items-center gap-4 rounded-3xl p-4 sm:px-6 [@media(max-height:500px)]:py-2">
        <Image src={getConstructorLogo(team.Constructor.constructorId)} alt="" width={48} height={48} className="h-10 w-10 shrink-0 object-contain brightness-110 sm:h-12 sm:w-12" />
        <div className="min-w-0 flex-1">
          <span className="block text-[11px] font-bold uppercase tracking-widest text-yellow-400">{dict.nextRace.constructorChampion}</span>
          <span className="block truncate text-lg font-black uppercase leading-tight text-white sm:text-2xl">{team.Constructor.name}</span>
          <span className="block truncate text-xs text-zinc-300 sm:text-sm">{teamDrivers.map((d) => d.Driver.familyName).join(" · ")}</span>
        </div>
        <div className="shrink-0 text-right">
          <span className="block font-mono text-2xl font-bold tabular-nums leading-tight text-white sm:text-3xl">{team.points}</span>
          <span className="block text-xs text-zinc-300">{`${dict.standings.pts.toLowerCase()} · ${plural(Number(team.wins), t.wins)}`}</span>
        </div>
      </div>
    </article>
  );
}

function NextSeasonPanel({ finished, upcoming, testing, now }: { finished: SeasonCalendar; upcoming: Seasons["upcoming"]; testing: Seasons["testing"]; now: number }) {
  const { dict, lang } = useLanguage();
  const t = dict.seasonHub;
  const locale = lang === "pt" ? "pt-BR" : "en-US";

  if (!upcoming) {
    return (
      <section className="reveal glass flex flex-col items-center justify-center gap-2 rounded-[1.75rem] p-8 text-center" style={{ "--i": 1 } as React.CSSProperties}>
        <span className="text-xs font-bold uppercase tracking-widest text-red-500">{`${dict.standings.season} ${Number(finished.year) + 1}`}</span>
        <p className="max-w-sm text-sm leading-relaxed text-zinc-300 text-pretty">{dict.nextRace.nextSeasonSoon}</p>
      </section>
    );
  }

  const first = upcoming.races[0];
  const start = getRaceStart(first);
  const date = start.toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long" });
  const time = start.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
  const day = (iso: string) => new Date(iso).toLocaleDateString(locale, { day: "numeric", month: "short", timeZone: "UTC" }).replace(" de ", " ").replace(".", "");

  // O que muda de uma temporada para a outra (pista a pista)
  const before = new Set(finished.races.map((r) => r.Circuit.circuitId));
  const after = new Set(upcoming.races.map((r) => r.Circuit.circuitId));
  const arriving = upcoming.races.filter((r) => !before.has(r.Circuit.circuitId));
  const leaving = finished.races.filter((r) => !after.has(r.Circuit.circuitId));

  const facts = [
    { label: t.races, value: String(upcoming.races.length) },
    { label: t.sprints, value: String(upcoming.races.filter((r) => r.Sprint).length) },
    testing && Date.parse(testing.end) > now && { label: t.testing, value: `${day(testing.start)} – ${day(testing.end)}` },
  ].filter(Boolean) as { label: string; value: string }[];

  return (
    <section className="reveal glass flex min-h-0 flex-col gap-[clamp(0.9rem,2.4vh,1.75rem)] rounded-[1.75rem] p-5 sm:p-7" style={{ "--i": 1 } as React.CSSProperties}>
      <div className="flex flex-col gap-1">
        <span className="text-xs font-bold uppercase tracking-widest text-red-500">{`${dict.standings.season} ${upcoming.year}`}</span>
        <h2 className="font-bold uppercase leading-tight tracking-wide text-white text-balance text-[clamp(1.4rem,0.9rem+1.5vw,2.4rem)]">{raceName(first.raceName, lang)}</h2>
        <p className="text-sm text-zinc-300 first-letter:uppercase">{`${date} ${dict.nextRace.at} ${time}`}</p>
      </div>

      <div className="flex flex-col items-center gap-2 landscape:items-start">
        <span className="text-[11px] font-bold uppercase tracking-widest text-muted">{t.firstStart}</span>
        <CountdownTimer target={start.getTime()} now={now} compact />
      </div>

      {/* O traçado é a parte elástica: some só quando a tela é baixa demais para ele fazer sentido */}
      <div className="relative min-h-44 flex-1 fill:landscape:min-h-0 hide-short">
        <TrackMap circuitId={first.Circuit.circuitId} country={first.Circuit.Location.country} />
      </div>

      <dl className="grid grid-cols-[auto_auto_1fr] gap-x-6 border-t border-white/10 pt-4 [@media(max-height:500px)]:gap-x-3">
        {facts.map((fact) => (
          <div key={fact.label} className="flex min-w-0 flex-col-reverse justify-end gap-0.5">
            <dt className="text-[11px] font-bold uppercase tracking-wider text-muted">{fact.label}</dt>
            <dd className="text-lg font-bold tabular-nums text-white sm:text-xl [@media(max-height:500px)]:text-sm">{fact.value}</dd>
          </div>
        ))}
      </dl>

      {(arriving.length > 0 || leaving.length > 0) && (
        <div className="flex flex-col gap-3 hide-short">
          <CalendarChange label={t.arriving} races={arriving} />
          <CalendarChange label={t.leaving} races={leaving} faded />
        </div>
      )}

      <div className="flex flex-wrap items-stretch gap-2">
        <Link href="/calendario" className="tap inline-flex min-h-11 items-center gap-2 rounded-full bg-red-600 px-5 text-sm font-bold text-white transition-[background-color,scale] duration-150 hover:bg-red-500 motion-safe:active:scale-[0.96]">
          {fill(t.seeCalendar, { year: upcoming.year })}
        </Link>
        <StartAlerts variant="pill" />
      </div>
    </section>
  );
}

function CalendarChange({ label, races, faded = false }: { label: string; races: Race[]; faded?: boolean }) {
  const { lang } = useLanguage();
  if (!races.length) return null;
  return (
    <div className="flex items-start gap-3 text-sm">
      <span className="w-14 shrink-0 pt-px text-xs font-bold uppercase tracking-wider text-muted">{label}</span>
      <ul className="flex flex-wrap gap-x-4 gap-y-1.5">
        {races.map((race) => (
          <li key={race.Circuit.circuitId} className={`flex items-center gap-1.5 ${faded ? "text-zinc-400" : "font-semibold text-white"}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`https://flagcdn.com/w40/${countryToISO(race.Circuit.Location.country)}.png`} alt="" className={`w-5 rounded-[3px] ${faded ? "opacity-60" : ""}`} loading="lazy" />
            {shortRaceName(race.raceName, lang)}
          </li>
        ))}
      </ul>
    </div>
  );
}
