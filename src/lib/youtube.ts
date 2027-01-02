// Link do YouTube na caixa de entrada: reconhece o vídeo para
// gerar quiz/flashcards só pela legenda pública.
export function youtubeVideoId(input: string): string | null {
  const texto = input.trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(texto)) return texto;
  try {
    const url = new URL(texto);
    const host = url.hostname.replace(/^www\.|^m\./, "");
    if (host === "youtu.be") {
      const id = url.pathname.split("/").filter(Boolean)[0] || "";
      return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host === "youtube.com" || host === "youtube-nocookie.com") {
      const v = url.searchParams.get("v") || "";
      if (/^[A-Za-z0-9_-]{11}$/.test(v)) return v;
      const partes = url.pathname.split("/").filter(Boolean);
      if (["live", "shorts", "embed", "v"].includes(partes[0] || "") && /^[A-Za-z0-9_-]{11}$/.test(partes[1] || "")) {
        return partes[1];
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function ehLinkYoutube(input: string) {
  return youtubeVideoId(input) !== null;
}

export function formatoMinuto(segundos?: number | null) {
  const total = Math.max(0, Math.floor(Number(segundos || 0)));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`
    : `${m}:${String(sec).padStart(2, "0")}`;
}

export function linkTrechoYoutube(sourceUrl?: string | null, segundos?: number | null) {
  if (!sourceUrl) return "";
  const separador = sourceUrl.includes("?") ? "&" : "?";
  return `${sourceUrl}${separador}t=${Math.max(0, Math.floor(Number(segundos || 0)))}s`;
}
