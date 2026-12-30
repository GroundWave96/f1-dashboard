"use client";

import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useLanguage } from "../../../i18n/LanguageContext";
import { useDialog } from "../../../lib/hooks";
import { setIosHelp } from "../../../lib/install";
import { currentSubscription, disablePush, enablePush, type PushScope, type PushSupport, pushSupport, savedScope, updatePushScope } from "../../../lib/push";
import SegmentedControl from "../../ui/SegmentedControl";

function BellIcon({ on, className = "h-5 w-5" }: { on: boolean; className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 17h5l-1.4-1.4A2 2 0 0118 14.2V11a6 6 0 00-4-5.66V5a2 2 0 10-4 0v.34A6 6 0 006 11v3.2c0 .53-.21 1.04-.6 1.4L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
      {on && <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2" d="M9.5 11.5l1.8 1.8 3.2-3.6" />}
    </svg>
  );
}

/**
 * "Avisar antes da largada": notificação uns 15 minutos antes de cada sessão. Fica ao lado do
 * "Adicionar à agenda" da próxima corrida. Navegador sem avisos (e que não seja iPhone): não aparece.
 */
export default function StartAlerts({ variant = "card", className = "" }: { variant?: "card" | "pill"; className?: string }) {
  const { dict } = useLanguage();
  const t = dict.nextRace.alerts;
  const [support, setSupport] = useState<PushSupport>("no");
  const [on, setOn] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    // Só no navegador: o servidor não sabe se o aparelho aceita avisos
    const value = pushSupport();
    let cancelled = false;
    queueMicrotask(() => !cancelled && setSupport(value));
    if (value === "yes") void currentSubscription().then((sub) => !cancelled && setOn(Boolean(sub)));
    return () => {
      cancelled = true;
    };
  }, []);

  if (support === "no") return null;

  return (
    <>
      {variant === "pill" ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className={`tap inline-flex min-h-11 items-center gap-2 rounded-full border px-5 text-sm font-bold text-white transition-[background-color,scale] duration-150 motion-safe:active:scale-[0.96] ${on ? "border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/15" : "border-white/10 bg-white/5 hover:bg-white/10"} ${className}`}
        >
          <BellIcon on={on} className={`h-4 w-4 ${on ? "text-emerald-400" : "text-red-400"}`} />
          {on ? t.on : t.button}
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className={`group flex items-center gap-2.5 rounded-lg border py-1.5 pl-3 pr-4 text-left shadow-lg transition-[color,background-color,border-color,scale] duration-200 ease-fluid motion-safe:active:scale-[0.96] ${on ? "border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/15" : "border-zinc-800/60 bg-zinc-950/50 hover:border-red-500/50 hover:bg-zinc-800/70"} ${className}`}
        >
          <BellIcon on={on} className={`h-5 w-5 shrink-0 ${on ? "text-emerald-400" : "text-red-500"}`} />
          <span className="flex flex-col leading-tight">
            <span className="text-[9px] sm:text-[10px] font-bold uppercase tracking-widest text-muted transition-colors group-hover:text-red-400 [@media(max-height:500px)]:hidden">{t.eyebrow}</span>
            <span className="text-sm sm:text-base font-medium text-zinc-200 transition-colors group-hover:text-white">{on ? t.on : t.button}</span>
          </span>
        </button>
      )}
      {open && <AlertsDialog support={support} on={on} onChange={setOn} onClose={() => setOpen(false)} />}
    </>
  );
}

function AlertsDialog({ support, on, onChange, onClose }: { support: PushSupport; on: boolean; onChange: (on: boolean) => void; onClose: () => void }) {
  const { dict, lang } = useLanguage();
  const t = dict.nextRace.alerts;
  const [scope, setScope] = useState<PushScope>(() => savedScope());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  useDialog(onClose);

  const enable = async () => {
    setBusy(true);
    setMessage(null);
    const result = await enablePush(scope, lang);
    setBusy(false);
    if (result === "on") onChange(true);
    else setMessage(result === "denied" ? t.denied : t.failed);
  };

  const disable = async () => {
    setBusy(true);
    await disablePush();
    setBusy(false);
    onChange(false);
  };

  const changeScope = (value: string) => {
    const next = value === "tudo" ? "tudo" : "principais";
    setScope(next);
    if (on) void updatePushScope(next, lang).catch(() => setMessage(t.failed));
  };

  const primary =
    "tap flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-3 text-sm font-bold transition-[background-color,scale,opacity] duration-150 motion-safe:active:scale-[0.96] disabled:opacity-60";

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 font-sans text-white" role="dialog" aria-modal="true" aria-labelledby="alerts-title">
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
          <span className={`flex items-center gap-2 ${on ? "text-emerald-400" : "text-red-500"}`}>
            <BellIcon on={on} className="h-4 w-4" />
            <span className="text-[10px] font-bold uppercase tracking-widest">{on ? t.on : t.eyebrow}</span>
          </span>
          <h3 id="alerts-title" className="text-xl font-bold uppercase leading-tight tracking-wider text-balance">{t.title}</h3>
          <p className="text-sm leading-relaxed text-zinc-300 text-pretty">{t.description}</p>
        </div>

        {support === "ios-install" ? (
          <>
            <p className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm leading-relaxed text-zinc-200 text-pretty">{t.iosInstall}</p>
            <button
              type="button"
              onClick={() => {
                onClose();
                setIosHelp(true);
              }}
              className={`${primary} bg-white text-zinc-950 hover:bg-zinc-200`}
            >
              {t.howToInstall}
            </button>
          </>
        ) : (
          <>
            <SegmentedControl
              size="sm"
              className="w-full"
              value={scope}
              onChange={changeScope}
              ariaLabel={t.scope}
              options={[
                { value: "principais", label: t.main },
                { value: "tudo", label: t.all },
              ]}
            />
            <p className="-mt-2 text-xs text-muted">{scope === "tudo" ? t.allNote : t.mainNote}</p>
            {on ? (
              <button type="button" onClick={disable} disabled={busy} className={`${primary} border border-white/10 bg-white/5 text-white hover:bg-white/10`}>
                {t.disable}
              </button>
            ) : (
              <button type="button" onClick={enable} disabled={busy} className={`${primary} bg-white text-zinc-950 hover:bg-zinc-200`}>
                <BellIcon on={false} className="h-4 w-4" />
                {busy ? t.enabling : t.enable}
              </button>
            )}
          </>
        )}
        <p className="text-xs text-muted text-pretty" aria-live="polite">
          {message ?? (on ? t.onNote : t.privacy)}
        </p>
      </div>
    </div>,
    document.body,
  );
}
