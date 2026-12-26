import { useEffect, useState } from "react";
import { ArrowDown, Check, ChevronDown, Compass, Download, PlusSquare, Share2, X } from "lucide-react";
import { hasPwaInstallPrompt, isIosDevice, isPwaInstalled, promptPwaInstall } from "@/lib/pwa";

type InstallAppButtonProps = {
  variant?: "landing" | "menu" | "desktop";
  onOpen?: () => void;
};

type IosShareStatus = "idle" | "opening" | "returned" | "cancelled" | "unavailable";

function canOpenIosShareSheet() {
  if (typeof window === "undefined" || typeof navigator.share !== "function") return false;
  if (typeof navigator.canShare !== "function") return true;
  return navigator.canShare({ url: window.location.href });
}

export default function InstallAppButton({ variant = "landing", onOpen }: InstallAppButtonProps) {
  const [installed, setInstalled] = useState(() => isPwaInstalled());
  const [canPrompt, setCanPrompt] = useState(() => hasPwaInstallPrompt());
  const [showHelp, setShowHelp] = useState(false);
  const [iosShareStatus, setIosShareStatus] = useState<IosShareStatus>("idle");
  const ios = isIosDevice();
  const canShareOnIos = ios && canOpenIosShareSheet();

  useEffect(() => {
    const sync = () => {
      setInstalled(isPwaInstalled());
      setCanPrompt(hasPwaInstallPrompt());
    };
    const media = window.matchMedia("(display-mode: standalone)");
    sync();
    window.addEventListener("pf-pwa-install-available", sync);
    window.addEventListener("pf-pwa-installed", sync);
    media.addEventListener?.("change", sync);
    return () => {
      window.removeEventListener("pf-pwa-install-available", sync);
      window.removeEventListener("pf-pwa-installed", sync);
      media.removeEventListener?.("change", sync);
    };
  }, []);

  if (installed) return null;

  const handleClick = async () => {
    onOpen?.();
    if (canPrompt) {
      const outcome = await promptPwaInstall();
      setCanPrompt(false);
      if (outcome === "accepted") setInstalled(true);
      return;
    }
    setIosShareStatus("idle");
    setShowHelp(true);
  };

  const openIosShareSheet = async () => {
    if (!canShareOnIos) {
      setIosShareStatus("unavailable");
      return;
    }

    try {
      // Chama direto no toque para o Safari reconhecer a ação da pessoa.
      // Só a URL atual: é esta página que o iOS oferece para a Tela de Início.
      const sharePromise = navigator.share({ url: window.location.href });
      setIosShareStatus("opening");
      await sharePromise;
      setIosShareStatus("returned");
    } catch (error) {
      const cancelled = error instanceof DOMException && error.name === "AbortError";
      setIosShareStatus(cancelled ? "cancelled" : "unavailable");
    }
  };

  const buttonClass =
    variant === "menu"
      ? "pf-type-card-title flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left text-[17px] leading-tight text-[#4b4b4b] transition-colors hover:bg-[#f7f7f7] hover:text-[#0B1F3A]"
      : variant === "desktop"
        ? "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border-2 border-[#e5e5e5] bg-white px-3.5 py-2 text-sm font-extrabold text-[#46a302] shadow-[0_3px_0_#e5e5e5] transition hover:border-[#58cc02] active:translate-y-[2px] active:shadow-[0_1px_0_#e5e5e5]"
        : "inline-flex items-center justify-center gap-2 rounded-2xl border-2 border-[#58cc02] bg-white px-5 py-3 text-sm font-black uppercase tracking-wide text-[#46a302] shadow-[0_4px_0_#61b800] transition hover:bg-[#e8f9d8] active:translate-y-[3px] active:shadow-[0_1px_0_#61b800]";

  const iosPrimaryLabel =
    iosShareStatus === "opening"
      ? "Abrindo Compartilhar..."
      : iosShareStatus === "cancelled" || iosShareStatus === "returned"
        ? "Abrir Compartilhar de novo"
        : canShareOnIos
          ? "Abrir Compartilhar"
          : "Entendi";

  return (
    <>
      <button type="button" className={buttonClass} onClick={() => void handleClick()}>
        {variant === "menu" ? (
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#58cc02] text-white shadow-[0_3px_0_#46a302]" aria-hidden>
            <Download className="h-[18px] w-[18px]" strokeWidth={2.75} />
          </span>
        ) : (
          <Download className="h-4 w-4" strokeWidth={3} aria-hidden />
        )}
        Baixar app
      </button>

      {showHelp && (
        <div className="fixed inset-0 z-[100] flex items-end justify-center bg-[#0b1f3a]/45 p-3 sm:items-center sm:p-4" role="presentation" onClick={() => setShowHelp(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="pf-install-title"
            className="max-h-[94dvh] w-full max-w-md overflow-y-auto rounded-[28px] border-2 border-[#e5e5e5] bg-white p-5 text-left shadow-[0_6px_0_#e5e5e5] sm:p-6"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <img src="/pwa-icon.svg" alt="" className="h-14 w-14 rounded-2xl" />
                <div>
                  <h2 id="pf-install-title" className="text-2xl font-black leading-none text-[#58cc02]">baixar app</h2>
                  <p className="mt-1 text-sm font-bold text-[#777777]">Passei Fácil na tela inicial</p>
                </div>
              </div>
              <button type="button" aria-label="Fechar" className="rounded-full p-2 text-[#777777] hover:bg-[#f7f7f7]" onClick={() => setShowHelp(false)}>
                <X className="h-5 w-5" strokeWidth={3} />
              </button>
            </div>

            {ios ? (
              <>
                <ol className="mt-6 space-y-5 text-[16px] font-bold leading-snug text-[#4b4b4b]">
                  <li className="flex gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#ffc800] text-lg font-black text-[#7a4d00] shadow-[0_3px_0_#e0a800]">0</span>
                    <div className="min-w-0 flex-1">
                      <p className="pt-1">
                        Abriu dentro do Instagram, WhatsApp, Muse ou outro app? Primeiro toque em <strong>Abrir no Safari</strong>, porque <strong>Adicionar à Tela de Início</strong> pode não aparecer aí dentro.
                      </p>
                      <div className="mt-3 flex items-center justify-between rounded-2xl border-[3px] border-[#ffc800] bg-[#fff4cc] px-3 py-3 text-[16px] font-black text-[#7a4d00] shadow-[0_3px_0_#e0a800]" aria-label="Desenho da opção Abrir no Safari">
                        <span>Abrir no Safari</span>
                        <span className="ml-2 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-[#0b4f71]">
                          <Compass className="h-5 w-5" strokeWidth={2.75} aria-hidden />
                        </span>
                      </div>
                    </div>
                  </li>

                  <li className="flex gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#58cc02] text-lg font-black text-white shadow-[0_3px_0_#61b800]">1</span>
                    <span className="pt-1">
                      Toque no botão verde abaixo. Vai abrir a tela <strong>Compartilhar</strong> do iPhone.
                    </span>
                  </li>

                  <li className="flex gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#58cc02] text-lg font-black text-white shadow-[0_3px_0_#61b800]">2</span>
                    <div className="min-w-0 flex-1">
                      <p className="pt-1">Na tela que abrir, toque em <strong>Ver Mais</strong>, a seta para baixo:</p>

                      <div className="relative mt-3 rounded-3xl border-2 border-[#e5e5e5] bg-[#f7f7f7] p-3" aria-label="Desenho da opção Ver Mais na tela Compartilhar do iPhone">
                        <div className="grid grid-cols-4 gap-2 text-center text-[11px] font-bold leading-tight text-[#777777]">
                          <span className="flex flex-col items-center gap-1.5">
                            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-white text-[#afafaf]">⧉</span>
                            Copiar
                          </span>
                          <span className="flex flex-col items-center gap-1.5">
                            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-white text-lg text-[#afafaf]">◉</span>
                            Lista de Leitura
                          </span>
                          <span className="flex flex-col items-center gap-1.5">
                            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-white text-[#afafaf]">✎</span>
                            Nova Nota
                          </span>
                          <span className="relative flex flex-col items-center gap-1.5 font-black text-[#2f6b00]">
                            <span className="absolute -top-4 flex h-7 w-7 animate-bounce items-center justify-center rounded-full bg-[#ffc800] text-[#7a4d00] shadow-[0_3px_0_#e0a800]" aria-hidden>
                              <ArrowDown className="h-4 w-4" strokeWidth={3.5} />
                            </span>
                            <span className="flex h-11 w-11 items-center justify-center rounded-full border-[3px] border-[#58cc02] bg-[#e8f9d8] text-[#46a302] shadow-[0_3px_0_#61b800]">
                              <ChevronDown className="h-6 w-6" strokeWidth={3.5} aria-hidden />
                            </span>
                            Ver Mais
                          </span>
                        </div>
                      </div>
                    </div>
                  </li>

                  <li className="flex gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#58cc02] text-lg font-black text-white shadow-[0_3px_0_#61b800]">3</span>
                    <div className="min-w-0 flex-1">
                      <p className="pt-1">Depois toque nesta opção:</p>
                      <div className="mt-3 flex items-center justify-between rounded-2xl border-[3px] border-[#58cc02] bg-[#e8f9d8] px-3 py-3 text-[16px] font-black text-[#2f6b00] shadow-[0_3px_0_#61b800]" aria-label="Desenho da opção Adicionar à Tela de Início">
                        <span>Adicionar à Tela de Início</span>
                        <span className="ml-2 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-[#46a302]">
                          <PlusSquare className="h-5 w-5" strokeWidth={2.75} aria-hidden />
                        </span>
                      </div>
                    </div>
                  </li>

                  <li className="flex gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#58cc02] text-lg font-black text-white shadow-[0_3px_0_#61b800]">4</span>
                    <span className="pt-1">
                      Toque em <strong>Adicionar</strong>. Se aparecer <strong>Abrir como App Web</strong>, deixe ligado.
                    </span>
                  </li>
                </ol>

                <div aria-live="polite">
                  {iosShareStatus === "cancelled" && (
                    <p className="mt-5 rounded-2xl bg-[#fff4cc] px-4 py-3 text-[15px] font-bold leading-snug text-[#7a4d00]">
                      Você fechou a tela Compartilhar. Sem problema: toque no botão verde de novo, depois em Ver Mais.
                    </p>
                  )}
                  {iosShareStatus === "returned" && (
                    <p className="mt-5 flex gap-2 rounded-2xl bg-[#e8f9d8] px-4 py-3 text-[15px] font-bold leading-snug text-[#2f6b00]">
                      <Check className="mt-0.5 h-5 w-5 shrink-0" strokeWidth={3} aria-hidden />
                      <span>Se você tocou em Adicionar, o ícone do Passei Fácil já está na sua tela inicial.</span>
                    </p>
                  )}
                  {(iosShareStatus === "unavailable" || !canShareOnIos) && (
                    <p className="mt-5 rounded-2xl bg-[#ddf4ff] px-4 py-3 text-[15px] font-bold leading-snug text-[#0b4f71]">
                      Neste navegador o botão não abre Compartilhar sozinho. Abra no Safari, toque em Compartilhar, Ver Mais e Adicionar à Tela de Início.
                    </p>
                  )}
                </div>

                <p className="mt-4 text-[13px] font-bold leading-snug text-[#777777]">
                  Não achou depois de Ver Mais? Role até o fim e toque em Editar Ações para mostrar a opção.
                </p>
              </>
            ) : (
              <p className="mt-6 text-[16px] font-bold leading-relaxed text-[#4b4b4b]">
                Abra o menu do navegador e toque em <strong>Instalar app</strong> ou <strong>Adicionar à tela inicial</strong>. No Android com Chrome, quando o aparelho libera, este botão instala direto.
              </p>
            )}

            <button
              type="button"
              disabled={ios && iosShareStatus === "opening"}
              className="mt-6 flex w-full items-center justify-center gap-2 rounded-2xl bg-[#58cc02] px-5 py-4 text-base font-black uppercase tracking-wide text-white shadow-[0_4px_0_#61b800] transition hover:bg-[#61e002] active:translate-y-[3px] active:shadow-[0_1px_0_#61b800] disabled:cursor-wait disabled:opacity-70"
              onClick={() => {
                if (ios && canShareOnIos) void openIosShareSheet();
                else setShowHelp(false);
              }}
            >
              {ios && canShareOnIos && <Share2 className="h-5 w-5" strokeWidth={3} aria-hidden />}
              {ios ? iosPrimaryLabel : "Entendi"}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
