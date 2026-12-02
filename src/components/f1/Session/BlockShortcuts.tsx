"use client";

import React, { useEffect, useRef, useState } from "react";
import { useLanguage } from "../../../i18n/LanguageContext";

interface Shortcut {
  id: string;
  title: string;
}

/**
 * Atalhos para as análises da sessão (pneus, linha do tempo, posições...): uma fileira que fica presa
 * logo abaixo da barra do topo enquanto a pessoa rola pelos blocos, com o bloco da vez destacado.
 * Lê os blocos que de fato apareceram (cada BlockCard marca a si mesmo com data-block), então nunca
 * aponta para um bloco que a sessão não tem.
 */
export default function BlockShortcuts({ container }: { container: React.RefObject<HTMLElement | null> }) {
  const { dict } = useLanguage();
  const [shortcuts, setShortcuts] = useState<Shortcut[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const list = useRef<HTMLUListElement>(null);

  // Blocos presentes (alguns chegam depois, quando os dados extras carregam)
  useEffect(() => {
    const root = container.current;
    if (!root) return;
    const read = () => {
      const found = [...root.querySelectorAll<HTMLElement>("[data-block]")].map((el) => ({ id: el.id, title: el.dataset.block ?? "" }));
      const signature = (list: Shortcut[]) => list.map((s) => `${s.id}=${s.title}`).join("|");
      setShortcuts((current) => (signature(current) === signature(found) ? current : found));
    };
    const observer = new MutationObserver(read);
    // Blocos que entram ou saem e títulos que mudam (troca de idioma)
    observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-block"] });
    queueMicrotask(read);
    return () => observer.disconnect();
  }, [container]);

  // Bloco da vez: o último cujo topo já passou de 40% da altura da tela
  useEffect(() => {
    if (!shortcuts.length) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const line = window.innerHeight * 0.4;
      let current: string | null = null;
      for (const s of shortcuts) {
        const el = document.getElementById(s.id);
        if (el && el.getBoundingClientRect().top <= line) current = s.id;
      }
      setActive(current);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    onScroll();
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      cancelAnimationFrame(frame);
    };
  }, [shortcuts]);

  // O atalho da vez fica visível na fileira (no celular ela rola de lado); só na horizontal, sem mexer na página
  useEffect(() => {
    const row = list.current;
    const chip = active ? row?.querySelector<HTMLElement>(`[data-shortcut="${active}"]`) : null;
    if (!row || !chip) return;
    const left = chip.offsetLeft - row.offsetLeft;
    if (left < row.scrollLeft) row.scrollLeft = left - 8;
    else if (left + chip.offsetWidth > row.scrollLeft + row.clientWidth) row.scrollLeft = left + chip.offsetWidth - row.clientWidth + 8;
  }, [active]);

  if (shortcuts.length < 2) return null;

  const go = (id: string) => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.getElementById(id)?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  };

  return (
    <nav
      aria-label={dict.session.shortcuts}
      className="sticky top-[calc(env(safe-area-inset-top)+3.75rem)] rail:top-3 z-20 rounded-2xl px-2 py-2 glass-bar"
    >
      <ul ref={list} className="flex gap-1.5 overflow-x-auto [scrollbar-width:none]">
        {shortcuts.map((s) => {
          const on = s.id === active;
          return (
            <li key={s.id} className="shrink-0">
              <button
                type="button"
                data-shortcut={s.id}
                onClick={() => go(s.id)}
                aria-current={on ? "location" : undefined}
                className={`tap whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-bold transition-colors duration-150 ${on ? "border-red-500/60 bg-red-500/15 text-white" : "border-white/10 bg-white/4 text-zinc-300 hover:bg-white/10 hover:text-white"}`}
              >
                {s.title}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
