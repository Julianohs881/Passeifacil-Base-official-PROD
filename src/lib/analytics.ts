// Google Analytics 4 do Passei Facil, atras de variavel de ambiente.
// Sem VITE_GA_MEASUREMENT_ID nada carrega e nada dispara: producao
// so liga quando a variavel for setada la de proposito. Todo evento
// leva ambiente e hostname para separar homologacao de producao.
// Nunca mandar nome, e-mail, id de aluno ou texto de duvida.
const GA_ID = (import.meta.env.VITE_GA_MEASUREMENT_ID as string | undefined)?.trim();
const FIRST_TOUCH_KEY = "pf_first_touch";

export type FirstTouch = {
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  referrer?: string;
};

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

let iniciado = false;

export function captureFirstTouch(): FirstTouch {
  try {
    const salvo = localStorage.getItem(FIRST_TOUCH_KEY);
    if (salvo) return JSON.parse(salvo) as FirstTouch;
    const params = new URLSearchParams(window.location.search);
    const touch: FirstTouch = {
      utm_source: params.get("utm_source") || undefined,
      utm_medium: params.get("utm_medium") || undefined,
      utm_campaign: params.get("utm_campaign") || undefined,
      referrer: document.referrer || undefined,
    };
    localStorage.setItem(FIRST_TOUCH_KEY, JSON.stringify(touch));
    return touch;
  } catch {
    return {};
  }
}

export function getFirstTouch(): FirstTouch {
  try {
    const salvo = localStorage.getItem(FIRST_TOUCH_KEY);
    return salvo ? (JSON.parse(salvo) as FirstTouch) : captureFirstTouch();
  } catch {
    return {};
  }
}

function ambiente() {
  return window.location.hostname.includes("homologacao") ? "homologacao" : "producao";
}

export function initAnalytics() {
  captureFirstTouch();
  if (!GA_ID || iniciado || typeof document === "undefined") return;
  iniciado = true;
  const script = document.createElement("script");
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${GA_ID}`;
  document.head.appendChild(script);
  window.dataLayer = window.dataLayer || [];
  window.gtag = (...args: unknown[]) => { window.dataLayer?.push(args); };
  window.gtag("js", new Date());
  // page_view manual a cada rota da SPA, sem duplicar no load.
  window.gtag("config", GA_ID, { send_page_view: false });
}

export function trackEvent(nome: string, parametros: Record<string, string | number | undefined> = {}) {
  const touch = getFirstTouch();
  if (!GA_ID) return;
  initAnalytics();
  window.gtag?.("event", nome, {
    ambiente: ambiente(),
    hostname: window.location.hostname,
    utm_source: touch.utm_source,
    utm_medium: touch.utm_medium,
    utm_campaign: touch.utm_campaign,
    ...parametros,
  });
}

export function trackPageView(path: string) {
  trackEvent("page_view", { page_path: path, page_location: window.location.href });
  if (path === "/") trackEvent("landing_view");
  if (path === "/subscription") trackEvent("view_plans");
}
