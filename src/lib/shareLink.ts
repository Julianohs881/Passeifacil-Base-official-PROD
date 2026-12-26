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

/** Texto curto do convite de duelo para grupo de WhatsApp/copiar.
 * Quem recebe cai em /duelo/:id e aceita se tiver vaga. Duelo do
 * quiz de usuário é grátis para os dois; o da comunidade é
 * Premium. Com dois jogadores, assiste na arquibancada.
 * Só compartilha quando o aluno toca: sem spam automático. */
export function duelInviteText(
  subject: string | null | undefined,
  url: string,
  ownQuiz = false
): string {
  const cleanSubject = (subject || "").trim();
  const promise = ownQuiz
    ? "É grátis para aceitar e jogar"
    : "Duelo da comunidade é Premium";
  return cleanSubject
    ? `🥊 Te desafio no Passei Fácil em ${cleanSubject}! ${promise}. Entra aqui: ${url}`
    : `🥊 Te desafio no Passei Fácil! ${promise}. Entra aqui: ${url}`;
}

export function whatsappShareUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export async function shareOrCopyText(
  text: string,
  title: string
): Promise<"shared" | "copied" | "failed"> {
  if (navigator.share) {
    try {
      await navigator.share({ title, text });
      return "shared";
    } catch {
      // Cancelou ou o navegador recusou: cai para copiar o texto.
    }
  }
  return (await copyText(text)) ? "copied" : "failed";
}
