/**
 * Troca as etiquetas de prévia (título, descrição, imagem) do HTML estático pelas da sessão ou do
 * piloto do link. Quem lê isso são os robôs do WhatsApp e das redes sociais, que não rodam o site.
 */
import type { Share } from "./share";

const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function withShare(response: Response, share: Share) {
  const content = (value: string) => ({
    element(element: Element) {
      element.setAttribute("content", value);
    },
  });
  return new HTMLRewriter()
    .on("title", {
      element(element) {
        element.setInnerContent(escape(share.title), { html: true });
      },
    })
    .on('meta[name="description"]', content(share.description))
    .on('meta[property="og:title"]', content(share.title))
    .on('meta[property="og:description"]', content(share.description))
    .on('meta[property="og:url"]', content(share.url))
    .on('meta[property="og:image"]', content(share.image))
    .on('meta[property="og:image:alt"]', content(share.alt))
    .on('meta[name="twitter:title"]', content(share.title))
    .on('meta[name="twitter:description"]', content(share.description))
    .on('meta[name="twitter:image"]', content(share.image))
    .transform(response);
}

/**
 * Página com prévia própria: busca o HTML estático e, se o link tiver o parâmetro e houver dados,
 * troca as etiquetas. Qualquer problema: devolve a página como está (o site funciona igual).
 */
export async function personalize(next: () => Promise<Response>, build: () => Promise<Share | null>) {
  // Página e dados ao mesmo tempo; dado que demora (não está no banco e a fonte está lenta) não segura
  // quem abriu o link: passou de 1,5 s, vai a prévia padrão
  const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500));
  const [response, share] = await Promise.all([next(), Promise.race([build().catch(() => null), timeout])]);
  if (!response.ok || !response.headers.get("content-type")?.includes("text/html")) return response;
  try {
    if (!share) return response;
    const personalized = withShare(response, share);
    const headers = new Headers(personalized.headers);
    headers.set("cache-control", "public, max-age=0, must-revalidate");
    return new Response(personalized.body, { status: personalized.status, headers });
  } catch {
    return response;
  }
}
