"use client";

import React from "react";
import { useLanguage } from "../../../i18n/LanguageContext";

interface CountdownTimerProps {
  target: number;
  now: number;
  // Números menores, para caber em meia coluna
  compact?: boolean;
}

const getTimeLeft = (distanceMs: number) => {
  const distance = Math.max(distanceMs, 0);
  return {
    days: Math.floor(distance / (1000 * 60 * 60 * 24)),
    hours: Math.floor((distance % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60)),
    minutes: Math.floor((distance % (1000 * 60 * 60)) / (1000 * 60)),
    seconds: Math.floor((distance % (1000 * 60)) / 1000),
  };
};

export default function CountdownTimer({ target, now, compact = false }: CountdownTimerProps) {
  const { dict } = useLanguage();
  const timeLeft = getTimeLeft(target - now);

  const units = [
    { value: timeLeft.days, label: dict.nextRace.days },
    { value: timeLeft.hours, label: dict.nextRace.hours },
    { value: timeLeft.minutes, label: dict.nextRace.minutes },
    { value: timeLeft.seconds, label: dict.nextRace.seconds, highlight: true },
  ];

  return (
    <div className={`flex items-start justify-center landscape:justify-start ${compact ? "gap-[clamp(0.25rem,1.2vw,1.5rem)]" : "gap-[clamp(0.5rem,2vw,1.5rem)]"}`} role="timer">
      {units.map((unit, index) => (
        <React.Fragment key={unit.label}>
          {index > 0 && (
            <span className={`text-zinc-700 font-light leading-none text-[clamp(1.1rem,min(4vh,5vw),2.5rem)] mt-[0.15em] ${compact ? "" : "lg:landscape:text-[clamp(1.5rem,min(5.5vh,3.2vw),3.75rem)]"}`} aria-hidden="true">:</span>
          )}
          <div className="flex flex-col items-center min-w-[3.2ch]">
            <span
              className={`font-mono font-bold tracking-tighter tabular-nums leading-none ${compact ? "text-[clamp(1.9rem,10vw,3rem)] landscape:text-[clamp(1.6rem,min(6.5vh,3.1vw),4rem)]" : "text-[clamp(1.6rem,min(6.2vh,9vw),3.75rem)] lg:landscape:text-[clamp(2.5rem,min(9vh,5.2vw),6rem)]"} ${unit.highlight ? "text-red-500" : "text-white"}`}
            >
              {String(unit.value).padStart(2, "0")}
            </span>
            <span className={`text-muted uppercase mt-1.5 ${compact ? "text-[10px] tracking-wider sm:text-[11px] [@media(max-height:500px)]:text-[10px] [@media(max-height:500px)]:tracking-normal" : "text-[9px] sm:text-[11px] lg:landscape:text-xs tracking-widest"}`}>{unit.label}</span>
          </div>
        </React.Fragment>
      ))}
    </div>
  );
}
