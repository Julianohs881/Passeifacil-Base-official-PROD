// Copiar/compartilhar link com reserva: navigator.share e clipboard
// falham em alguns navegadores/contextos; sem reserva o botão parecia
// não fazer nada. Retorna o que aconteceu para a tela mostrar o link.
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const area = document.createElement("textarea");
      area.value = text;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(area);
      return ok;
    } catch {
      return false;
    }
  }
}

export async function shareOrCopyLink(url: string, title: string): Promise<"shared" | "copied" | "failed"> {
  if (navigator.share) {
    try {
      await navigator.share({ title, url });
      return "shared";
    } catch {
      // Cancelou ou o navegador recusou: cai para copiar.
    }
  }
  return (await copyText(url)) ? "copied" : "failed";
}
