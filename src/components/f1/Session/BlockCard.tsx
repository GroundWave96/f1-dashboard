"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import { useLanguage } from "../../../i18n/LanguageContext";

interface BlockCardProps {
  // Nome do bloco para lembrar se ele estava aberto (ao trocar de sessão ou voltar depois)
  id: string;
  title: string;
  // Frase de resumo em português comum: fechado, o bloco mostra só ela; quem quiser abre o gráfico
  summary?: React.ReactNode;
  // Explicação aberta pelo ⓘ
  info: string;
  // Controles à direita do título (filtros, seletores); só aparecem com o bloco aberto
  actions?: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
  children: React.ReactNode;
}

// Blocos abertos pela pessoa. Fica no navegador dela; sem acesso (aba anônima etc.), vale só nesta visita
const STORAGE_KEY = "f1dash:open-blocks";
let memory: Set<string> | null = null;

function openBlocks() {
  if (memory) return memory;
  try {
    memory = new Set(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]") as string[]);
  } catch {
    memory = new Set();
  }
  return memory;
}

function rememberOpen(id: string, open: boolean) {
  const set = openBlocks();
  if (open) set.add(id);
  else set.delete(id);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...set]));
  } catch {
    // Sem armazenamento: fica só na memória
  }
}

/**
 * Cartão padrão das análises da página Sessão. Fechado, é uma manchete: título e a frase de resumo,
 * e a página inteira vira uma lista curta de "o que aconteceu". Tocar abre o gráfico logo abaixo.
 * O conteúdo só é montado na primeira vez que abre (a telemetria, por exemplo, só baixa aí).
 */
export default function BlockCard({ id, title, summary, info, actions, className = "", style, children }: BlockCardProps) {
  const { dict } = useLanguage();
  const [open, setOpen] = useState(() => openBlocks().has(id));
  const [mounted, setMounted] = useState(open);
  // Durante a animação o conteúdo fica recortado; aberto e parado, nada é cortado (menus, dicas dos gráficos)
  const [moving, setMoving] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const infoId = useId();
  const bodyId = useId();

  useEffect(() => () => clearTimeout(timer.current), []);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    setMounted(true);
    if (!next) setShowInfo(false);
    rememberOpen(id, next);
    setMoving(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setMoving(false), 260);
  };

  return (
    <div className={`@container glass rounded-3xl flex flex-col min-w-0 ${className}`} style={style}>
      {/* Cabeçalho inteiro clicável: o botão do título se estende por cima dele (after:); ⓘ e filtros ficam acima */}
      <div className="relative flex flex-col p-4 sm:p-5">
        {/* Seta sempre no canto direito; no celular, os filtros descem para a linha de baixo */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <span className="flex min-w-0 items-center gap-2.5">
              <h3 className="text-red-500 font-bold uppercase tracking-widest text-[10px] sm:text-[11px]">
                <button
                  type="button"
                  onClick={toggle}
                  aria-expanded={open}
                  aria-controls={bodyId}
                  className="tap rounded-3xl text-left uppercase after:absolute after:inset-0 after:rounded-3xl after:content-[''] focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-red-500"
                >
                  {title}
                </button>
              </h3>
              {open && (
                /* Mesmo ícone e acabamento do botão "Sobre" do cabeçalho; a área de toque passa do círculo (after:) */
                <button
                  type="button"
                  onClick={() => setShowInfo((value) => !value)}
                  aria-expanded={showInfo}
                  aria-controls={infoId}
                  aria-label={`${dict.session.info} ${title}`}
                  className={`tap relative z-10 -my-1.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border transition-colors duration-150 after:absolute after:-inset-1.5 after:content-[''] ${showInfo ? "border-white/25 bg-white/15 text-white" : "border-white/10 bg-white/5 text-zinc-300 hover:bg-white/10 hover:text-white"}`}
                >
                  <svg className="h-[1.125rem] w-[1.125rem]" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                </button>
              )}
            </span>
            {open && actions && <span className="relative z-10">{actions}</span>}
          </div>
          <span className="flex items-center">
            <svg
              className={`h-5 w-5 shrink-0 text-zinc-400 transition-transform duration-200 ease-out motion-reduce:transition-none ${open ? "rotate-180" : ""}`}
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
            </svg>
          </span>
        </div>
        {summary && <p className="mt-2 pr-7 text-sm sm:text-[15px] font-semibold leading-snug text-white text-pretty">{summary}</p>}
        {/* A explicação cresce para baixo (0fr → 1fr) em 200 ms e recolhe do mesmo jeito; fechada, fica fora do
            teclado e do leitor de tela. Com "reduzir movimento", só aparece e some */}
        <div
          className={`relative z-10 grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none ${showInfo ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`}
          inert={!showInfo}
          aria-hidden={!showInfo}
        >
          <div className="min-h-0 overflow-hidden">
            <p
              id={infoId}
              className={`mt-2.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5 text-xs leading-relaxed text-zinc-300 text-pretty transition-transform duration-200 ease-out motion-reduce:transition-none ${showInfo ? "translate-y-0" : "-translate-y-1.5"}`}
            >
              {info}
            </p>
          </div>
        </div>
      </div>

      {/* Conteúdo: abre e fecha na mesma medida (0fr ↔ 1fr), 200 ms */}
      <div
        id={bodyId}
        className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none ${open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`}
        inert={!open}
        aria-hidden={!open}
      >
        <div className={`min-h-0 ${moving || !open ? "overflow-hidden" : ""}`}>
          {mounted && <div className="flex flex-col gap-4 px-4 pb-4 sm:px-5 sm:pb-5">{children}</div>}
        </div>
      </div>
    </div>
  );
}
