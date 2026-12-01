"use client";

import React, { useState } from "react";
import { createPortal } from "react-dom";
import { useLanguage } from "../../../i18n/LanguageContext";
import { useDialog } from "../../../lib/hooks";
import SegmentedControl from "../../ui/SegmentedControl";

const FEED = "f1dash.pages.dev/api/agenda.ics";

function CalendarIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
    </svg>
  );
}

/**
 * Botão "Assinar agenda": a temporada inteira no Google Agenda, no calendário do iPhone/Mac ou em
 * qualquer outro aplicativo. A pessoa assina uma vez; o aplicativo dela busca as mudanças sozinho.
 */
export default function AgendaSubscribe() {
  const { dict } = useLanguage();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="tap inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-4 py-2 text-xs font-bold uppercase tracking-wide text-zinc-200 transition-colors duration-150 hover:bg-white/10 hover:text-white"
      >
        <CalendarIcon />
        {dict.calendar.subscribe.button}
      </button>
      {open && <AgendaDialog onClose={() => setOpen(false)} />}
    </>
  );
}

function AgendaDialog({ onClose }: { onClose: () => void }) {
  const { dict, lang } = useLanguage();
  const t = dict.calendar.subscribe;
  const [scope, setScope] = useState("all");
  const [copied, setCopied] = useState(false);
  useDialog(onClose);

  const query = [scope === "main" ? "tipo=principais" : "", lang === "en" ? "lang=en" : ""].filter(Boolean).join("&");
  const feed = `${FEED}${query ? `?${query}` : ""}`;
  const webcal = `webcal://${feed}`;
  const google = `https://calendar.google.com/calendar/render?cid=${encodeURIComponent(webcal)}`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`https://${feed}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // Sem acesso à área de transferência: o endereço fica visível abaixo para copiar à mão
      setCopied(false);
    }
  };

  const linkClass =
    "tap flex items-center justify-center gap-2 rounded-2xl px-4 py-3 text-sm font-bold transition-[background-color,scale] duration-150 motion-safe:active:scale-[0.96]";

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 font-sans text-white" role="dialog" aria-modal="true" aria-labelledby="agenda-title">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200" onClick={onClose} />

      <div className="relative flex w-full max-w-md max-h-[92dvh] flex-col gap-4 overflow-y-auto custom-scrollbar rounded-3xl border border-zinc-700/50 bg-zinc-900/90 p-6 shadow-2xl backdrop-blur-xl animate-in fade-in motion-safe:zoom-in-95 duration-200">
        <button
          type="button"
          autoFocus
          onClick={onClose}
          aria-label={dict.common.close}
          className="absolute top-4 right-4 rounded-full bg-zinc-800/80 p-2 text-zinc-400 transition-colors hover:bg-red-500 hover:text-white"
        >
          <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>

        <div className="flex flex-col gap-1.5 pr-10">
          <span className="flex items-center gap-2 text-red-500">
            <CalendarIcon />
            <span className="text-[10px] font-bold uppercase tracking-widest">{t.eyebrow}</span>
          </span>
          <h3 id="agenda-title" className="text-xl font-bold uppercase leading-tight tracking-wider text-balance">{t.title}</h3>
          <p className="text-sm leading-relaxed text-zinc-300 text-pretty">{t.description}</p>
        </div>

        <SegmentedControl
          size="sm"
          className="w-full"
          value={scope}
          onChange={setScope}
          ariaLabel={t.scope}
          options={[
            { value: "all", label: t.all },
            { value: "main", label: t.main },
          ]}
        />
        <p className="-mt-2 text-xs text-muted">{scope === "main" ? t.mainNote : t.allNote}</p>

        <div className="grid gap-2">
          <a href={google} target="_blank" rel="noopener noreferrer" className={`${linkClass} bg-white text-zinc-950 hover:bg-zinc-200`}>
            {t.google}
          </a>
          <a href={webcal} className={`${linkClass} border border-white/10 bg-white/5 text-white hover:bg-white/10`}>
            {t.apple}
          </a>
          <button type="button" onClick={copy} className={`${linkClass} border border-white/10 bg-white/5 text-white hover:bg-white/10`}>
            {copied ? t.copied : t.copy}
          </button>
        </div>
        <p className="text-xs leading-relaxed text-muted text-pretty">
          {t.other} <span className="select-all break-all font-mono text-zinc-300">https://{feed}</span>
        </p>
        <span className="sr-only" aria-live="polite">{copied ? t.copied : ""}</span>
      </div>
    </div>,
    document.body,
  );
}
