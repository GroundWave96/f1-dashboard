"use client";

import React, { useEffect, useRef, useState } from "react";
import { useLanguage } from "../../i18n/LanguageContext";

interface ShareButtonProps {
  // Caminho do site (ex.: "/sessao?s=11420"); o endereço completo é montado aqui
  path: string;
  title: string;
  text?: string;
  // "icon": só o ícone redondo (dentro de janelas); "pill": ícone e palavra
  variant?: "icon" | "pill";
  className?: string;
}

/**
 * Compartilhar: no celular abre a lista do sistema (WhatsApp, Instagram etc.); no computador copia o
 * link. O link mostra uma prévia própria (título, resultado e imagem) nas conversas e redes sociais.
 */
export default function ShareButton({ path, title, text, variant = "pill", className = "" }: ShareButtonProps) {
  const { dict } = useLanguage();
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const share = async () => {
    const url = new URL(path, window.location.origin).toString();
    if (navigator.share && window.matchMedia("(pointer: coarse)").matches) {
      try {
        await navigator.share({ title, text, url });
        return;
      } catch (error) {
        // Fechou a lista sem escolher: não faz nada
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 2500);
    } catch {
      window.prompt(dict.share.copyPrompt, url);
    }
  };

  const label = copied ? dict.share.copied : dict.share.button;
  const icon = copied ? (
    <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2" d="M5 13l4 4L19 7" />
    </svg>
  ) : (
    <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.9" d="M12 3v12m0-12L8 7m4-4l4 4M5 12v7a2 2 0 002 2h10a2 2 0 002-2v-7" />
    </svg>
  );

  return (
    <>
      <button
        type="button"
        onClick={share}
        aria-label={variant === "icon" ? label : undefined}
        title={variant === "icon" ? label : undefined}
        className={
          variant === "icon"
            ? `tap flex items-center justify-center rounded-full bg-zinc-800/80 p-2 text-zinc-300 transition-colors hover:bg-zinc-700 hover:text-white ${className}`
            : `tap inline-flex shrink-0 items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3.5 py-2 text-xs font-bold uppercase tracking-wide text-zinc-200 transition-colors duration-150 hover:bg-white/10 hover:text-white ${className}`
        }
      >
        {icon}
        {variant === "pill" && <span>{label}</span>}
      </button>
      <span className="sr-only" aria-live="polite">
        {copied ? dict.share.copied : ""}
      </span>
    </>
  );
}
