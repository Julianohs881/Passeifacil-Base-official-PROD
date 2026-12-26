import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { Play, X } from "lucide-react";
import { useAuth } from "@/context/AuthContext";

// Trocar o vídeo depois = substituir public/passei-facil-funcoes.mp4.b64
// (base64 do MP4, porque o push do GitHub aqui só aceita texto).
export const WELCOME_VIDEO_KEY = "passei-video-boas-vindas-v1";
export const WELCOME_VIDEO_EVENT = "passei:ver-como-funciona";
const VIDEO_B64_URL = "/passei-facil-funcoes.mp4.b64?v=6-profissional-25s";
// Vídeo abre sozinho só para visitante na landing, uma vez. Aluno logado
// faz o passo a passo guiado na tela real (GuidedTour), sem vídeo automático.

export function openWelcomeVideo() {
  window.dispatchEvent(new Event(WELCOME_VIDEO_EVENT));
}

async function loadVideoUrl(): Promise<string> {
  const response = await fetch(VIDEO_B64_URL);
  if (!response.ok) throw new Error("video indisponivel");
  const base64 = (await response.text()).replace(/\s/g, "");
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return URL.createObjectURL(new Blob([bytes], { type: "video/mp4" }));
}

const WelcomeVideoModal = () => {
  const { user, loading } = useAuth();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);

  // Visitante na landing, primeira vez, uma vez só por aparelho.
  useEffect(() => {
    if (loading || user || location.pathname !== "/") return;
    let seen = false;
    try {
      seen = window.localStorage.getItem(WELCOME_VIDEO_KEY) === "1";
    } catch {
      seen = false;
    }
    if (seen) return;
    const timer = window.setTimeout(() => setOpen(true), 700);
    return () => window.clearTimeout(timer);
  }, [loading, user, location.pathname]);

  // Botão "Ver como funciona" do menu reabre quando quiser.
  useEffect(() => {
    const reopen = () => setOpen(true);
    window.addEventListener(WELCOME_VIDEO_EVENT, reopen);
    return () => window.removeEventListener(WELCOME_VIDEO_EVENT, reopen);
  }, []);

  useEffect(() => {
    if (!open || videoUrl) return;
    let cancelled = false;
    loadVideoUrl()
      .then((url) => {
        if (!cancelled) setVideoUrl(url);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [open, videoUrl]);

  const close = () => {
    try {
      window.localStorage.setItem(WELCOME_VIDEO_KEY, "1");
    } catch {
      // Sem localStorage, só fecha nesta visita.
    }
    videoRef.current?.pause();
    setOpen(false);
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/70 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Vídeo de boas-vindas do Passei Fácil"
      onClick={close}
    >
      <div
        className="w-full max-w-[400px] rounded-[28px] border-2 border-[#e5e5e5] bg-white p-4 shadow-[0_6px_0_rgba(0,0,0,0.18)]"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <p className="pf-type-display text-[26px] leading-none text-[#58cc02]">bem-vindo!</p>
            <p className="pf-type-body mt-1 text-[14px] leading-snug text-[#777777]">
              Veja em 25 segundos como o Passei Fácil funciona.
            </p>
          </div>
          <button
            type="button"
            onClick={close}
            aria-label="Fechar vídeo"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-2 border-[#e5e5e5] bg-white text-[#4b4b4b] shadow-[0_3px_0_#e5e5e5] transition-transform active:translate-y-[2px] active:shadow-none"
          >
            <X className="h-5 w-5" strokeWidth={2.75} />
          </button>
        </div>

        <div className="overflow-hidden rounded-[20px] border-2 border-[#e5e5e5] bg-[#f7f7f7]">
          {videoUrl ? (
            <video
              ref={videoRef}
              src={videoUrl}
              className="aspect-[9/16] max-h-[62vh] w-full object-contain"
              autoPlay
              muted
              playsInline
              controls
              onEnded={close}
            />
          ) : (
            <div className="flex aspect-[9/16] max-h-[62vh] w-full flex-col items-center justify-center gap-3 text-[#777777]">
              <Play className="h-10 w-10 text-[#58cc02]" strokeWidth={2.75} />
              <p className="pf-type-body px-6 text-center text-[14px]">
                {failed ? "Não deu para carregar o vídeo agora." : "Carregando o vídeo..."}
              </p>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={close}
          className="pf-type-display mt-4 w-full rounded-2xl bg-[#58cc02] px-4 py-3 text-[16px] uppercase tracking-wide text-white shadow-[0_4px_0_#46a302] transition-transform active:translate-y-[3px] active:shadow-[0_1px_0_#46a302]"
        >
          Pular e começar
        </button>
      </div>
    </div>
  );
};

export default WelcomeVideoModal;
