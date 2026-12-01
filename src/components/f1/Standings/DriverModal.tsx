"use client";

import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import { Driver } from "../../../types/f1";
import { nationalityToISO, translateNationality } from "../../../lib/f1-utils";
import { fetchWikiSummary, firstSentences } from "../../../lib/wikipedia";
import { loadDriverCareer } from "../../../lib/career";
import { useAsyncData, useDialog } from "../../../lib/hooks";
import { useLanguage } from "../../../i18n/LanguageContext";
import Spinner from "../../ui/Spinner";
import StatTiles from "../../ui/StatTiles";
import ShareButton from "../../ui/ShareButton";

interface DriverModalProps {
    driver: Driver;
    constructorName: string;
    onClose: () => void;
}

export default function DriverModal({ driver, constructorName, onClose }: DriverModalProps) {
    const [imageUrl, setImageUrl] = useState<string | null>(null);
    const [summary, setSummary] = useState<string | null>(null);
    const [loading, setLoading] = useState(true);
    const { dict, lang } = useLanguage();
    const { data: career } = useAsyncData(`career:${driver.driverId}`, () => loadDriverCareer(driver.driverId));

    const formatDOB = (dob?: string) => {
        if (!dob) return "--";
        const date = new Date(dob);
        return date.toLocaleDateString(lang === 'pt' ? 'pt-BR' : 'en-US', {
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            timeZone: 'UTC'
        });
    };

    useEffect(() => {
        let cancelled = false;

        async function fetchWikiData() {
            setLoading(true);
            try {
                const fullName = `${driver.givenName} ${driver.familyName}`;
                const disambiguationTerm = lang === 'pt' ? " (automobilista)" : " (racing driver)";
                const data = await fetchWikiSummary(lang, driver.url, [fullName + disambiguationTerm, fullName]);
                if (cancelled) return;

                setImageUrl(data?.thumbnail?.source ?? null);
                setSummary(data ? firstSentences(data.extract, 3) : null);
            } catch (error) {
                console.error("Erro ao buscar dados na Wikipédia:", error);
            } finally {
                if (!cancelled) setLoading(false);
            }
        }
        fetchWikiData();

        return () => {
            cancelled = true;
        };
    }, [driver, lang]);

    useDialog(onClose);

    // Renderizado direto no <body>: nenhum container da página interfere na posição do modal
    return createPortal(
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 font-sans text-white" role="dialog" aria-modal="true" aria-label={`${driver.givenName} ${driver.familyName}`}>

            <div
                className="absolute inset-0 bg-black/60 backdrop-blur-sm transition-opacity"
                onClick={onClose}
            ></div>

            <div className="relative w-full max-w-sm max-h-[92dvh] overflow-y-auto custom-scrollbar bg-zinc-900/80 backdrop-blur-xl border border-zinc-700/50 rounded-3xl shadow-2xl p-6 pt-8 animate-in motion-safe:zoom-in-95 duration-200">

                {driver.permanentNumber && (
                    <div className="absolute top-4 left-4 bg-white text-zinc-950 font-black italic text-xl px-3 py-0.5 rounded shadow-lg border border-white/20 transform -skew-x-12 z-10">
                        #{driver.permanentNumber}
                    </div>
                )}

                <div className="absolute top-4 right-14 z-10">
                    <ShareButton variant="icon" path={`/campeonato?piloto=${encodeURIComponent(driver.driverId)}`} title={`${driver.givenName} ${driver.familyName} · F1 Dashboard`} />
                </div>
                <button
                    type="button"
                    autoFocus
                    onClick={onClose}
                    aria-label={dict.driverModal.close}
                    className="absolute top-4 right-4 text-zinc-400 hover:text-white bg-zinc-800/80 hover:bg-red-500 rounded-full p-2 transition-colors z-10"
                >
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12"></path></svg>
                </button>

                {loading ? (
                    <div className="h-90 flex flex-col items-center justify-center gap-4">
                        <Spinner />
                        <span className="text-sm text-zinc-400 font-medium animate-pulse">{dict.driverModal.loadingBio}</span>
                    </div>
                ) : (
                    <div className="flex flex-col items-center text-center mt-2">

                        <div className="relative w-32 h-32 mb-5">
                            <div className="absolute inset-0 bg-linear-to-tr from-red-600 to-red-400 rounded-full blur-lg opacity-40"></div>
                            <Image
                                src={imageUrl || `https://ui-avatars.com/api/?name=${driver.givenName}+${driver.familyName}&background=18181b&color=ef4444&size=200`}
                                alt={driver.familyName}
                                width={128}
                                height={128}
                                className="relative w-full h-full object-cover rounded-full border-2 border-zinc-600 shadow-2xl"
                                unoptimized
                            />
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                                src={`https://flagcdn.com/w40/${nationalityToISO(driver.nationality)}.png`}
                                alt={driver.nationality}
                                className="absolute bottom-0 right-1 w-8 h-auto rounded-sm border border-zinc-800 shadow-lg"
                                loading="lazy"
                            />
                        </div>

                        <h3 className="text-2xl font-bold text-white uppercase tracking-tight mb-1">
                            {driver.givenName} <span className="text-red-500">{driver.familyName}</span>
                        </h3>
                        <p className="text-sm font-bold text-zinc-400 uppercase tracking-widest mb-5">
                            {constructorName}
                        </p>

                        <div className="grid grid-cols-2 gap-3 mb-5 w-full">
                            
                            <div className="bg-zinc-800/50 rounded-lg px-3 py-2 border border-zinc-700/50 text-center min-w-0">
                                <span className="block text-[10px] text-muted uppercase tracking-wider font-bold mb-0.5">{dict.driverModal.dob || "Nascimento"}</span>
                                <span className="text-white text-sm font-mono block">
                                    {formatDOB(driver.dateOfBirth)}
                                </span>
                            </div>
                        
                            <div className="bg-zinc-800/50 rounded-lg px-3 py-2 border border-zinc-700/50 text-center min-w-0">
                                <span className="block text-[10px] text-muted uppercase tracking-wider font-bold mb-0.5">{dict.driverModal.nationality}</span>
                                <span className="text-white text-sm capitalize truncate block">
                                    {translateNationality(driver.nationality, lang as 'pt' | 'en')}
                                </span>
                            </div>
                            
                        </div>

                        <StatTiles
                            title={dict.driverModal.career}
                            stats={[
                                { label: dict.driverModal.races, value: career?.races },
                                { label: dict.driverModal.wins, value: career?.wins },
                                { label: dict.driverModal.podiums, value: career?.podiums },
                                { label: dict.driverModal.poles, value: career?.poles },
                            ]}
                        />

                        <div className="bg-zinc-950/60 border border-zinc-800/50 rounded-xl p-4 w-full max-h-36 overflow-y-auto custom-scrollbar flex flex-col gap-3">
                            {summary ? (
                                <p className="text-xs text-zinc-300 leading-relaxed text-left">
                                    {summary}
                                </p>
                            ) : (
                                <p className="text-sm text-muted italic">{dict.driverModal.bioNotFound}</p>
                            )}
                            
                            {driver.url && (
                                <a 
                                    href={driver.url} 
                                    target="_blank" 
                                    rel="noopener noreferrer"
                                    className="mt-1 self-start inline-flex items-center gap-1.5 text-[10px] sm:text-xs font-bold text-red-500 hover:text-red-400 uppercase tracking-widest transition-colors"
                                >
                                    {dict.driverModal.readMore || "Ler artigo completo"}
                                    <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" /></svg>
                                </a>
                            )}
                        </div>
                    </div>
                )}
            </div>
        </div>,
        document.body
    );
}
