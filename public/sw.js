/*
 * Programa de fundo do F1 Dashboard: só para os avisos de largada.
 * Não guarda cópia de páginas nem intercepta nada do site (o site sempre carrega a versão mais nova).
 *
 * O robô do site manda um "toque" sem conteúdo; aqui perguntamos qual sessão está para começar e
 * mostramos a notificação. Tocar nela abre o site.
 */
const LANG = new URL(self.location.href).searchParams.get("lang") === "en" ? "en" : "pt";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  event.waitUntil(
    (async () => {
      let notice = null;
      try {
        const response = await fetch("/api/avisos/agora", { cache: "no-store" });
        if (response.ok) notice = await response.json();
      } catch {
        // Sem conexão agora: mostra o aviso genérico
      }
      const text = notice && notice[LANG];
      await self.registration.showNotification(text ? text.title : LANG === "en" ? "🏁 A session is about to start" : "🏁 Uma sessão vai começar", {
        body: text ? text.body : LANG === "en" ? "Tap to follow along." : "Toque para acompanhar.",
        icon: "/icon-192.png",
        badge: "/icon-192.png",
        tag: notice ? notice.id : "f1dash",
        data: { url: notice ? notice.url : "/" },
      });
    })(),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || "/", self.location.origin).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of windows) {
        if (client.url.startsWith(self.location.origin) && "focus" in client) {
          await client.focus();
          if ("navigate" in client) await client.navigate(url).catch(() => null);
          return;
        }
      }
      await self.clients.openWindow(url);
    })(),
  );
});
