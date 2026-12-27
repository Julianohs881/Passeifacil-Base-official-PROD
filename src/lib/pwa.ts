type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};

let deferredInstallPrompt: BeforeInstallPromptEvent | null = null;
let captureStarted = false;

export function setupPwaInstallCapture() {
  if (typeof window === "undefined" || captureStarted) return;
  captureStarted = true;

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredInstallPrompt = event as BeforeInstallPromptEvent;
    window.dispatchEvent(new Event("pf-pwa-install-available"));
  });

  window.addEventListener("appinstalled", () => {
    deferredInstallPrompt = null;
    window.dispatchEvent(new Event("pf-pwa-installed"));
  });
}

export function hasPwaInstallPrompt() {
  return Boolean(deferredInstallPrompt);
}

export async function promptPwaInstall() {
  if (!deferredInstallPrompt) return "unavailable" as const;
  const prompt = deferredInstallPrompt;
  deferredInstallPrompt = null;
  await prompt.prompt();
  const choice = await prompt.userChoice;
  return choice.outcome;
}

export function isPwaInstalled() {
  if (typeof window === "undefined") return false;
  const standaloneNavigator = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: fullscreen)").matches ||
    window.matchMedia("(display-mode: minimal-ui)").matches ||
    standaloneNavigator.standalone === true
  );
}

export function isIosDevice() {
  if (typeof window === "undefined") return false;
  const { userAgent, platform, maxTouchPoints } = window.navigator;
  return /iphone|ipad|ipod/i.test(userAgent) || (platform === "MacIntel" && maxTouchPoints > 1);
}

export function registerPwaServiceWorker() {
  if (typeof window === "undefined" || !import.meta.env.PROD || !("serviceWorker" in navigator)) return;

  const register = () => {
    navigator.serviceWorker.addEventListener("controllerchange", () => { if (!sessionStorage.getItem("pf-sw-reloaded")) { sessionStorage.setItem("pf-sw-reloaded", "1"); window.location.reload(); } }); navigator.serviceWorker.register("/sw.js", { scope: "/" }).then((r) => r.update()).catch(() => {
      // PWA é melhoria progressiva: se o navegador bloquear, o site continua normal.
    });
  };

  if (document.readyState === "complete") register();
  else window.addEventListener("load", register, { once: true });
}
