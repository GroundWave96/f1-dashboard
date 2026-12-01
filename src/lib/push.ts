"use client";

/**
 * Avisos de largada no navegador (ver server/push.ts).
 * - Android e computador: funcionam direto no navegador (Chrome, Edge, Firefox, Safari no Mac).
 * - iPhone/iPad: só no app instalado na Tela de Início (iOS 16.4 ou mais novo); no Safari comum o
 *   navegador não oferece avisos, então mostramos como instalar.
 */
const VAPID_PUBLIC_KEY = "BOFnnMYja2MCEGHfAdrEPXg5dwutD-XgCGQquDZg5v8HTvaxA3Fldo3iw4mZ3ycfqJw0S3DpRARaSQ8jCIwWZQk";

export type PushScope = "principais" | "tudo";
export type PushSupport = "yes" | "ios-install" | "no";

const SCOPE_KEY = "f1dash:push-scope";

const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

export function pushSupport(): PushSupport {
  if (typeof window === "undefined") return "no";
  if ("serviceWorker" in navigator && "PushManager" in window && "Notification" in window) return "yes";
  return isIos() ? "ios-install" : "no";
}

const keyBytes = (base64: string) => {
  const normalized = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(normalized), (char) => char.charCodeAt(0));
};

async function registration() {
  return (await navigator.serviceWorker.getRegistration("/")) ?? null;
}

/** Inscrição atual deste navegador (null = avisos desligados). */
export async function currentSubscription() {
  if (pushSupport() !== "yes") return null;
  const reg = await registration();
  return (await reg?.pushManager.getSubscription()) ?? null;
}

export function savedScope(): PushScope {
  try {
    return localStorage.getItem(SCOPE_KEY) === "tudo" ? "tudo" : "principais";
  } catch {
    return "principais";
  }
}

async function save(endpoint: string, scope: PushScope, lang: string) {
  const res = await fetch("/api/avisos", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ endpoint, scope, lang }),
  });
  if (!res.ok) throw new Error(`avisos ${res.status}`);
  try {
    localStorage.setItem(SCOPE_KEY, scope);
  } catch {
    // Sem armazenamento: só a lembrança da escolha se perde
  }
}

/**
 * Liga os avisos (chamar direto do toque no botão: o iPhone só pergunta a permissão assim).
 * "on" = ligado; "denied" = a pessoa (ou o navegador) bloqueou; "error" = não deu agora.
 */
export async function enablePush(scope: PushScope, lang: string): Promise<"on" | "denied" | "error"> {
  try {
    const permission = await Notification.requestPermission();
    if (permission !== "granted") return "denied";
    await navigator.serviceWorker.register(`/sw.js?lang=${lang === "en" ? "en" : "pt"}`, { scope: "/" });
    const reg = await navigator.serviceWorker.ready;
    const subscription =
      (await reg.pushManager.getSubscription()) ??
      (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID_PUBLIC_KEY) }));
    await save(subscription.endpoint, scope, lang);
    return "on";
  } catch {
    return Notification.permission === "denied" ? "denied" : "error";
  }
}

/** Troca o que recebe (só principais ou tudo) sem pedir nada de novo. */
export async function updatePushScope(scope: PushScope, lang: string) {
  const subscription = await currentSubscription();
  if (subscription) await save(subscription.endpoint, scope, lang);
}

export async function disablePush() {
  const subscription = await currentSubscription();
  if (!subscription) return;
  await fetch("/api/avisos", {
    method: "DELETE",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ endpoint: subscription.endpoint }),
  }).catch(() => null);
  await subscription.unsubscribe().catch(() => false);
}
