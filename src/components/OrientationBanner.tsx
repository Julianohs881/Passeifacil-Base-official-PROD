import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { bannerOrientacao } from "@/assets/bannerOrientacao";

// Banner compacto + popup raro de orientação acadêmica
// (atividades, MAPAs, TCC e relatórios), com botão para o WhatsApp.
// Banner: card no fluxo da página; ao fechar, só volta depois de 7 dias.
// Popup: modal depois de ~15s na página, no máximo 1 vez a cada 14 dias.
// Os controles são separados: fechar um não bloqueia o outro.
const BANNER_STORAGE_KEY = "pf_banner_orientacao_fechado_em";
const BANNER_SESSION_KEY = "pf_banner_orientacao_fechado_sessao";
const BANNER_REAPPEAR_MS = 7 * 24 * 60 * 60 * 1000;

const POPUP_STORAGE_KEY = "pf_popup_orientacao_visto_em";
const POPUP_SESSION_KEY = "pf_popup_orientacao_visto_sessao";
const POPUP_REAPPEAR_MS = 14 * 24 * 60 * 60 * 1000;
const POPUP_DELAY_MS = 15000;

const WHATSAPP_URL =
  "https://wa.me/5544999145291?text=" +
  encodeURIComponent(
    "Olá! Vi no Passei Fácil sobre orientação para atividades, MAPAs, TCC e relatórios. Pode me passar mais informações?"
  );

const ALT_TEXT =
  "Vida corrida? A faculdade não precisa complicar. Orientação para atividades, MAPAs, TCC e relatórios. Falar pelo WhatsApp.";

const OrientationBanner = () => {
  const [bannerVisible, setBannerVisible] = useState(false);
  const [popupVisible, setPopupVisible] = useState(false);

  useEffect(() => {
    try {
      const closedAt = Number(localStorage.getItem(BANNER_STORAGE_KEY) || 0);
      const bannerBlocked =
        sessionStorage.getItem(BANNER_SESSION_KEY) ||
        (closedAt && Date.now() - closedAt < BANNER_REAPPEAR_MS);
      if (!bannerBlocked) setBannerVisible(true);
    } catch {
      setBannerVisible(true);
    }

    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const seenAt = Number(localStorage.getItem(POPUP_STORAGE_KEY) || 0);
      const popupBlocked =
        sessionStorage.getItem(POPUP_SESSION_KEY) ||
        (seenAt && Date.now() - seenAt < POPUP_REAPPEAR_MS);
      if (!popupBlocked) {
        timer = setTimeout(() => setPopupVisible(true), POPUP_DELAY_MS);
      }
    } catch {
      timer = setTimeout(() => setPopupVisible(true), POPUP_DELAY_MS);
    }
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    if (!popupVisible) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closePopup();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [popupVisible]);

  const closeBanner = () => {
    setBannerVisible(false);
    try {
      localStorage.setItem(BANNER_STORAGE_KEY, String(Date.now()));
      sessionStorage.setItem(BANNER_SESSION_KEY, "1");
    } catch {
      // Sem armazenamento disponível, apenas esconde nesta exibição.
    }
  };

  const closePopup = () => {
    setPopupVisible(false);
    try {
      localStorage.setItem(POPUP_STORAGE_KEY, String(Date.now()));
      sessionStorage.setItem(POPUP_SESSION_KEY, "1");
    } catch {
      // Sem armazenamento disponível, apenas esconde nesta exibição.
    }
  };

  return (
    <>
      {bannerVisible && (
        <div className="relative mb-8 w-full">
          <div className="overflow-hidden rounded-3xl shadow-[0_10px_30px_rgba(11,31,58,0.18)]">
            <a
              href={WHATSAPP_URL}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Falar pelo WhatsApp sobre orientação para atividades, MAPAs, TCC e relatórios"
              className="block focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-green-500 focus-visible:ring-offset-2"
            >
              <img
                src={bannerOrientacao}
                alt={ALT_TEXT}
                width={1320}
                height={440}
                loading="lazy"
                className="h-auto w-full"
              />
            </a>
          </div>
          <button
            type="button"
            onClick={closeBanner}
            aria-label="Fechar banner"
            className="absolute -right-2 -top-4 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-[#0B1F3A] text-white shadow-lg ring-2 ring-white transition hover:bg-[#12325e] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-green-500 focus-visible:ring-offset-2 sm:-right-3"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      )}

      {popupVisible && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1F3A]/70 p-4 backdrop-blur-sm"
          onClick={closePopup}
          role="dialog"
          aria-modal="true"
          aria-label="Orientação para atividades, MAPAs, TCC e relatórios"
        >
          <div
            className="relative max-h-[90dvh] w-full max-w-2xl overflow-x-hidden overflow-y-auto rounded-3xl bg-white shadow-[0_24px_60px_rgba(11,31,58,0.4)]"
            onClick={(event) => event.stopPropagation()}
          >
            <a
              href={WHATSAPP_URL}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Falar pelo WhatsApp sobre orientação para atividades, MAPAs, TCC e relatórios"
              className="block focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-green-500 focus-visible:ring-offset-2"
            >
              <img
                src={bannerOrientacao}
                alt={ALT_TEXT}
                width={1320}
                height={440}
                className="h-auto w-full"
              />
            </a>
            <button
              type="button"
              onClick={closePopup}
              aria-label="Fechar"
              autoFocus
              className="absolute right-3 top-3 flex h-10 w-10 items-center justify-center rounded-full bg-[#0B1F3A]/70 text-white backdrop-blur transition hover:bg-[#0B1F3A] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-green-500 focus-visible:ring-offset-2"
            >
              <X className="h-6 w-6" />
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export default OrientationBanner;
