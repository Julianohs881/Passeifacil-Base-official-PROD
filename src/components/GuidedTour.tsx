import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Footprints, PlayCircle, X } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import PasseiCharacter from "@/components/PasseiCharacters";
import { openWelcomeVideo } from "@/components/WelcomeVideoModal";

// Passo a passo do aluno novo não assinante: fez cadastro, entrou e já
// aprende na primeira tela onde fica cada acesso da barra inferior,
// onde assina e onde abre o Menu. São 7 destaques, sem trocar de página
// entre eles, para não dar travadinha. O último abre o menu lateral e
// mostra os itens agrupados de uma vez. O tour só destaca, nunca clica
// em item do menu; ao terminar ou pular, o menu fecha.
// Automático uma vez por conta nesta versão; pelo Menu dá para rever.
// Visitante vê o vídeo na landing (WelcomeVideoModal).
export const TOUR_KEY = "passei-tour-guiado-v9";
export const TOUR_EVENT = "passei:passo-a-passo";
export const HOW_IT_WORKS_EVENT = "passei:ver-como-funciona-menu";
export const TOUR_MENU_EVENT = "passei:tour-menu-lateral";

// Abre/fecha o menu lateral durante o tour (NavBar escuta este evento).
export function setTourMenu(open: boolean) {
  window.dispatchEvent(new CustomEvent(TOUR_MENU_EVENT, { detail: open }));
}
// Só nestas telas o tour abre sozinho: nunca no login, quiz ou duelo.
// Cadastro comum cai em /quizzes, então aparece logo na primeira entrada.
const AUTO_ROUTES = ["/quizzes", "/explore", "/desafios"];

export function openGuidedTour() {
  window.dispatchEvent(new Event(TOUR_EVENT));
}

export function openHowItWorks() {
  window.dispatchEvent(new Event(HOW_IT_WORKS_EVENT));
}

type TourStep = {
  // Rota fixa, ou função que devolve a rota (ex.: primeiro quiz do aluno).
  // Null = fica na tela atual e o balão central explica, sem travar.
  route: string | (() => string | null);
  title: string;
  text: string;
  variant: "wave" | "box" | "phone" | "celebrate" | "point" | "scratch" | "community" | "plan";
  bodyColor: string;
  // Barra inferior e Menu são fixos: não rolar a página para destacar.
  fixed?: boolean;
  // Passo que abre o menu lateral e destaca os itens agrupados.
  opensMenu?: boolean;
  // Balão encostado embaixo, para não cobrir os itens do menu aberto.
  balloonBottom?: boolean;
  find: () => Element | null;
};

const normalize = (value: string) =>
  value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();

function isVisible(element: Element): boolean {
  const rect = element.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function findByText(selectors: string, texts: string[]): Element | null {
  const wanted = texts.map(normalize);
  const elements = Array.from(document.querySelectorAll(selectors));
  for (const text of wanted) {
    const found = elements.find(
      (element) =>
        normalize(element.textContent || "").includes(text) &&
        isVisible(element),
    );
    if (found) return found;
  }
  return null;
}

function findExactButton(text: string): Element | null {
  const wanted = normalize(text);
  const elements = Array.from(document.querySelectorAll("button, a"));
  return (
    elements.find((element) => {
      const rect = element.getBoundingClientRect();
      return (
        normalize(element.textContent || "") === wanted &&
        rect.width > 0 &&
        rect.height > 0
      );
    }) || null
  );
}

// Seletor estável dos acessos principais. No desktop a barra inferior
// some, então cada passo tem um caminho reserva no topo ou na tela.
function findTourTarget(id: string): Element | null {
  const elements = Array.from(document.querySelectorAll(`[data-tour="${id}"]`));
  return elements.find(isVisible) || null;
}

function buildSteps(hasPremiumAccess: boolean): TourStep[] {
  return [
    {
      route: "/quizzes",
      title: "criar com ia",
      text: "Aqui você cria um quiz do seu material com IA, grátis, e já começa a treinar.",
      variant: "point",
      bodyColor: "#58cc02",
      fixed: true,
      find: () =>
        findTourTarget("criar-ia") ||
        findByText("button, a", ["novo quiz", "criar novo quiz"]),
    },
    {
      route: "/quizzes",
      title: "perguntas grátis",
      text: "Tire sua dúvida e ajude um colega. A turma responde junto com você.",
      variant: "scratch",
      bodyColor: "#1cb0f6",
      fixed: true,
      find: () => findTourTarget("perguntas"),
    },
    {
      route: "/quizzes",
      title: "desafios",
      text: "Desafie um colega no duelo de quiz de usuário, grátis. Assistir, torcer e palpitar também é grátis.",
      variant: "box",
      bodyColor: "#ff9600",
      fixed: true,
      find: () =>
        findTourTarget("desafios") || findExactButton("desafios"),
    },
    {
      route: "/quizzes",
      title: hasPremiumAccess ? "comunidade premium" : "comunidade",
      text: hasPremiumAccess
        ? "As provas e atividades da turma ficam aqui, já liberadas no seu Premium. Perguntas continua grátis para todo mundo."
        : "Provas da comunidade são Premium. Perguntas continua grátis para todo mundo.",
      variant: "community",
      bodyColor: "#a570ff",
      fixed: true,
      find: () =>
        findTourTarget("comunidade") || findExactButton("comunidade"),
    },
    {
      route: "/quizzes",
      title: hasPremiumAccess ? "seu premium" : "assinar premium",
      text: hasPremiumAccess
        ? "Seu Premium já está ativo: provas da comunidade liberadas, duelo da comunidade sem limite e mais IA."
        : "Premium libera as provas da comunidade, o duelo da comunidade e mais IA, por R$ 19,90/mês.",
      variant: "plan",
      bodyColor: "#ffc800",
      find: () =>
        findTourTarget("assinar-premium") ||
        findByText("button, a", ["assinar premium", "assinatura"]),
    },
    {
      route: "/quizzes",
      title: "menu",
      text: "Aqui ficam Meus quizzes, Perfil e Assinar Premium. Em Ver como funciona, você revê este passo a passo quando quiser.",
      variant: "wave",
      bodyColor: "#ff9600",
      fixed: true,
      find: () =>
        findTourTarget("menu") || findExactButton("menu"),
    },
    {
      route: "/quizzes",
      title: "dentro do menu",
      text: hasPremiumAccess
        ? "Meus quizzes, Comunidade e Desafios ficam aqui. Ver como funciona revê este passo a passo, Perfil é sua conta, Assinatura mostra seu Premium e Sair encerra a sessão."
        : "Meus quizzes, Comunidade e Desafios ficam aqui. Ver como funciona revê este passo a passo, Perfil é sua conta, Assinar Premium libera tudo e Sair encerra a sessão.",
      variant: "wave",
      bodyColor: "#58cc02",
      fixed: true,
      opensMenu: true,
      balloonBottom: true,
      find: () => findTourTarget("menu-lateral"),
    },
  ];
}

type Rect = { top: number; left: number; width: number; height: number };

const rectFromElement = (element: Element): Rect => {
  const box = element.getBoundingClientRect();
  return {
    top: box.top - 6,
    left: box.left - 6,
    width: box.width + 12,
    height: box.height + 12,
  };
};

const rectChanged = (a: Rect | null, b: Rect | null) => {
  if (!a || !b) return a !== b;
  return (
    Math.abs(a.top - b.top) > 0.5 ||
    Math.abs(a.left - b.left) > 0.5 ||
    Math.abs(a.width - b.width) > 0.5 ||
    Math.abs(a.height - b.height) > 0.5
  );
};

const nextFrame = () =>
  new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
const wait = (ms: number) =>
  new Promise<void>((resolve) => window.setTimeout(resolve, ms));
const reducedMotion = () =>
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

// Espera o mesmo elemento parar de mudar de lugar antes de destacar.
// Isso evita medir no meio do carregamento e o destaque nascer torto.
async function waitForStableElement(
  find: () => Element | null,
  cached: Element | null,
  isCurrent: () => boolean,
): Promise<Element | null> {
  const deadline = Date.now() + 3500;
  let element = cached?.isConnected ? cached : null;
  let previous: Rect | null = null;
  let stableFrames = 0;
  while (Date.now() < deadline && isCurrent()) {
    if (!element?.isConnected) element = find();
    if (element) {
      const rect = rectFromElement(element);
      stableFrames =
        previous && !rectChanged(previous, rect) ? stableFrames + 1 : 0;
      previous = rect;
      if (stableFrames >= 5) return element;
      await nextFrame();
    } else {
      previous = null;
      stableFrames = 0;
      await wait(70);
    }
  }
  return isCurrent() ? element : null;
}

// Rola só quando precisa e espera a rolagem assentar antes de medir.
async function scrollElementIntoView(element: Element, isCurrent: () => boolean) {
  const box = element.getBoundingClientRect();
  const comfortableTop = 76;
  const comfortableBottom = window.innerHeight - 250;
  if (box.top >= comfortableTop && box.bottom <= comfortableBottom) return;
  const desiredTop = Math.max(92, window.innerHeight * 0.34 - box.height / 2);
  const targetY = Math.max(0, window.scrollY + box.top - desiredTop);
  if (Math.abs(targetY - window.scrollY) < 4) return;
  window.scrollTo({
    top: targetY,
    behavior: reducedMotion() ? "auto" : "smooth",
  });
  const deadline = Date.now() + 750;
  let previousY = window.scrollY;
  let stableFrames = 0;
  while (Date.now() < deadline && isCurrent()) {
    await nextFrame();
    const y = window.scrollY;
    stableFrames = Math.abs(y - previousY) < 0.5 ? stableFrames + 1 : 0;
    previousY = y;
    if (stableFrames >= 3) return;
  }
}

const GuidedTour = () => {
  const { user, loading, isProfileLoaded, isPro } = useAuth();
  const hasPremiumAccess = Boolean(user && isProfileLoaded && isPro());
  const steps = useMemo(() => buildSteps(hasPremiumAccess), [hasPremiumAccess]);
  const tourStorageKey = user ? `${TOUR_KEY}:${user.id}` : TOUR_KEY;
  const location = useLocation();
  const navigate = useNavigate();
  const [step, setStep] = useState<number | null>(null);
  const [rect, setRect] = useState<Rect | null>(null);
  const [choiceOpen, setChoiceOpen] = useState(false);
  const [transitioning, setTransitioning] = useState(false);
  const nextButtonRef = useRef<HTMLButtonElement>(null);
  const startedRef = useRef(false);
  const startedForUserRef = useRef<string | null>(null);
  const targetRef = useRef<Element | null>(null);
  const preparedRef = useRef<{ step: number; element: Element } | null>(null);
  const transitionTokenRef = useRef(0);
  const pathnameRef = useRef(location.pathname);
  pathnameRef.current = location.pathname;

  const finish = useCallback(() => {
    transitionTokenRef.current += 1;
    setTourMenu(false);
    try {
      window.localStorage.setItem(tourStorageKey, "1");
    } catch {
      // Sem localStorage, só fecha nesta visita.
    }
    targetRef.current = null;
    preparedRef.current = null;
    setTransitioning(false);
    setStep(null);
    setRect(null);
  }, [tourStorageKey]);

  // Prepara rota, elemento e rolagem antes de trocar o balão. Enquanto
  // prepara, o passo atual continua na tela: sem apagar destaque, sem
  // balão pulando para o centro e sem medir no meio da rolagem.
  const prepareStep = useCallback(
    async (index: number) => {
      const token = transitionTokenRef.current + 1;
      transitionTokenRef.current = token;
      const isCurrent = () => transitionTokenRef.current === token;
      setTransitioning(true);
      const current = steps[index];
      const targetRoute =
        typeof current.route === "function" ? current.route() : current.route;

      if (targetRoute && pathnameRef.current !== targetRoute) {
        navigate(targetRoute);
        const deadline = Date.now() + 2500;
        while (
          pathnameRef.current !== targetRoute &&
          Date.now() < deadline &&
          isCurrent()
        ) {
          await wait(40);
        }
        await nextFrame();
        await nextFrame();
        // Deixa a tela nova assentar (fonte, cards e dados) antes de medir.
        await Promise.race([
          document.fonts?.ready ?? Promise.resolve(),
          wait(350),
        ]);
        await wait(120);
      }
      if (!isCurrent()) return;

      // Menu lateral abre (ou fecha) antes de medir: a espera pelo
      // elemento estável segura o balão até a gaveta parar de deslizar.
      setTourMenu(Boolean(current.opensMenu));
      if (current.opensMenu) await wait(60);
      if (!isCurrent()) return;

      const cached =
        preparedRef.current?.step === index
          ? preparedRef.current.element
          : null;
      const element = targetRoute
        ? await waitForStableElement(current.find, cached, isCurrent)
        : null;
      if (!isCurrent()) return;
      if (element && !current.fixed) {
        await scrollElementIntoView(element, isCurrent);
        if (!isCurrent()) return;
        // Uma última conferência depois da rolagem, já com tudo parado.
        await nextFrame();
      }
      if (!isCurrent()) return;

      targetRef.current = element;
      preparedRef.current = null;
      setRect(element ? rectFromElement(element) : null);
      setStep(index);
      setTransitioning(false);
    },
    [navigate, steps],
  );

  const start = useCallback(() => {
    startedRef.current = true;
    setChoiceOpen(false);
    void prepareStep(0);
  }, [prepareStep]);

  // Troca de conta no mesmo aparelho: o aluno novo também vê o tour.
  useEffect(() => {
    const userId = user?.id ?? null;
    if (startedForUserRef.current !== userId) {
      startedForUserRef.current = userId;
      startedRef.current = false;
    }
  }, [user?.id]);

  // Primeira entrada do aluno novo não assinante nesta versão, uma vez
  // por conta. Espera o perfil carregar para não abrir para quem já é
  // Premium; cadastro comum cai em /quizzes e o tour aparece na hora.
  useEffect(() => {
    if (loading || !user || !isProfileLoaded || hasPremiumAccess) return;
    if (startedRef.current) return;
    if (!AUTO_ROUTES.includes(location.pathname)) return;
    let seen = false;
    try {
      seen = window.localStorage.getItem(tourStorageKey) === "1";
    } catch {
      seen = false;
    }
    if (seen) return;
    // Só marca como iniciado quando o tour realmente abre: se a tela
    // trocar antes (ex.: foi para assinatura), ele ainda aparece ao voltar.
    const timer = window.setTimeout(start, 450);
    return () => window.clearTimeout(timer);
  }, [
    loading,
    user,
    isProfileLoaded,
    hasPremiumAccess,
    location.pathname,
    start,
    tourStorageKey,
  ]);

  // Menu "Ver como funciona": rever o vídeo ou refazer o passo a passo.
  useEffect(() => {
    const openChoice = () => setChoiceOpen(true);
    const openTour = () => start();
    window.addEventListener(HOW_IT_WORKS_EVENT, openChoice);
    window.addEventListener(TOUR_EVENT, openTour);
    return () => {
      window.removeEventListener(HOW_IT_WORKS_EVENT, openChoice);
      window.removeEventListener(TOUR_EVENT, openTour);
    };
  }, [start]);

  // Pré-localiza o próximo destaque quando ele já está nesta tela, em
  // tempo ocioso. Na troca de rota, o prepareStep espera a tela assentar.
  useEffect(() => {
    if (step === null || transitioning || step >= steps.length - 1) return;
    const nextIndex = step + 1;
    const nextStep = steps[nextIndex];
    const nextRoute =
      typeof nextStep.route === "function" ? nextStep.route() : nextStep.route;
    if (!nextRoute || nextRoute !== location.pathname) return;
    const idle = window.requestIdleCallback?.bind(window);
    let idleId: number | undefined;
    let timer: number | undefined;
    const preload = () => {
      const element = nextStep.find();
      if (element) preparedRef.current = { step: nextIndex, element };
    };
    if (idle) idleId = idle(preload, { timeout: 900 });
    else timer = window.setTimeout(preload, 250);
    return () => {
      if (idleId !== undefined) window.cancelIdleCallback?.(idleId);
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [step, transitioning, location.pathname, steps]);

  // Mantém o destaque colado usando o elemento já guardado, no máximo uma
  // medição por frame e só re-renderiza se ele realmente se mexeu.
  useEffect(() => {
    if (step === null) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const element = targetRef.current;
      if (!element?.isConnected) return;
      const nextRect = rectFromElement(element);
      setRect((previous) => (rectChanged(previous, nextRect) ? nextRect : previous));
    };
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };
    window.addEventListener("resize", schedule);
    window.addEventListener("scroll", schedule, { capture: true, passive: true });
    window.visualViewport?.addEventListener("resize", schedule);
    const observer =
      typeof ResizeObserver !== "undefined" && targetRef.current
        ? new ResizeObserver(schedule)
        : null;
    if (observer && targetRef.current) observer.observe(targetRef.current);
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", schedule, true);
      window.visualViewport?.removeEventListener("resize", schedule);
      observer?.disconnect();
    };
  }, [step]);

  useEffect(() => {
    if (step !== null && !transitioning) {
      nextButtonRef.current?.focus({ preventScroll: true });
    }
  }, [step, transitioning]);

  useEffect(() => {
    if (step === null && !choiceOpen && !transitioning) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setChoiceOpen(false);
        if (step !== null || transitioning) finish();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step, choiceOpen, transitioning, finish]);

  const next = () => {
    if (step === null || transitioning) return;
    if (step >= steps.length - 1) {
      finish();
      navigate("/quizzes");
      return;
    }
    void prepareStep(step + 1);
  };


  if (choiceOpen && step === null) {
    return (
      <div
        className="fixed inset-0 z-[90] flex items-center justify-center bg-black/70 p-4"
        role="dialog"
        aria-modal="true"
        aria-label="Ver como o Passei Fácil funciona"
        onClick={() => setChoiceOpen(false)}
      >
        <div
          className="w-full max-w-[380px] rounded-[28px] border-2 border-[#e5e5e5] bg-white p-5 shadow-[0_6px_0_rgba(0,0,0,0.18)]"
          onClick={(event) => event.stopPropagation()}
        >
          <div className="flex items-start justify-between gap-3">
            <p className="pf-type-display text-[26px] leading-none text-[#58cc02]">
              como funciona
            </p>
            <button
              type="button"
              onClick={() => setChoiceOpen(false)}
              aria-label="Fechar"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-2 border-[#e5e5e5] bg-white text-[#4b4b4b] shadow-[0_3px_0_#e5e5e5] transition-transform active:translate-y-[2px] active:shadow-none"
            >
              <X className="h-5 w-5" strokeWidth={2.75} />
            </button>
          </div>
          <p className="pf-type-body mt-2 text-[15px] leading-snug text-[#777777]">
            Quer assistir o vídeo ou fazer o passo a passo na tela?
          </p>
          <button
            type="button"
            onClick={() => {
              setChoiceOpen(false);
              openWelcomeVideo();
            }}
            className="pf-type-display mt-4 flex w-full items-center justify-center gap-2 rounded-2xl bg-[#58cc02] px-4 py-3 text-[16px] uppercase tracking-wide text-white shadow-[0_4px_0_#46a302] transition-transform active:translate-y-[3px] active:shadow-[0_1px_0_#46a302]"
          >
            <PlayCircle className="h-5 w-5" strokeWidth={2.75} />
            Assistir o vídeo
          </button>
          <button
            type="button"
            onClick={start}
            className="pf-type-display mt-3 flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-[#e5e5e5] bg-white px-4 py-3 text-[16px] uppercase tracking-wide text-[#1cb0f6] shadow-[0_4px_0_#e5e5e5] transition-transform active:translate-y-[3px] active:shadow-[0_1px_0_#e5e5e5]"
          >
            <Footprints className="h-5 w-5" strokeWidth={2.75} />
            Passo a passo
          </button>
        </div>
      </div>
    );
  }

  if (step === null) return null;
  const current = steps[step];
  const balloonWidth = Math.min(350, window.innerWidth - 32);
  const balloonLeft = rect
    ? Math.max(16, Math.min(rect.left, window.innerWidth - balloonWidth - 16))
    : (window.innerWidth - balloonWidth) / 2;
  const below = rect ? rect.top + rect.height + 14 : window.innerHeight / 2 - 110;
  const balloonTop = current.balloonBottom
    ? Math.max(84, window.innerHeight - 238)
    : rect && below + 230 > window.innerHeight
      ? Math.max(84, rect.top - 276)
      : below;

  return (
    <>
      {/* Bloqueia clique fora do balão durante o tour. */}
      <div className="fixed inset-0 z-[94]" aria-hidden onClick={finish} />
      {rect ? (
        <div
          aria-hidden
          className="pointer-events-none fixed left-0 top-0 z-[95] rounded-[20px] border-[3px] border-[#58cc02] transition-[transform,width,height] duration-300 ease-out motion-reduce:transition-none"
          style={{
            width: rect.width,
            height: rect.height,
            transform: `translate3d(${rect.left}px, ${rect.top}px, 0)`,
            boxShadow: "0 0 0 9999px rgba(20,32,20,0.62)",
            willChange: "transform, width, height",
          }}
        />
      ) : (
        <div aria-hidden className="fixed inset-0 z-[95] bg-[rgba(20,32,20,0.62)]" />
      )}
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Passo a passo, passo ${step + 1} de ${steps.length}: ${current.title}`}
        aria-live="polite"
        className="fixed left-0 top-0 z-[96] flex min-h-[222px] flex-col rounded-[24px] border-2 border-[#e5e5e5] bg-white p-4 shadow-[0_6px_0_rgba(0,0,0,0.18)] transition-[transform,opacity] duration-300 ease-out motion-reduce:transition-none"
        style={{
          width: balloonWidth,
          opacity: transitioning ? 0.92 : 1,
          transform: `translate3d(${balloonLeft}px, ${balloonTop}px, 0)`,
          willChange: "transform, opacity",
        }}
      >
        <div
          key={step}
          className={`flex items-start gap-3 transition-opacity duration-200 motion-reduce:transition-none ${
            transitioning ? "opacity-70" : "opacity-100"
          }`}
        >
          <PasseiCharacter
            variant={current.variant}
            bodyColor={current.bodyColor}
            className="h-[72px] w-[72px] shrink-0"
            label=""
          />
          <div className="min-w-0">
            <p className="pf-type-display text-[24px] leading-none text-[#58cc02]">
              {current.title}
            </p>
            <p className="pf-type-body mt-1.5 text-[15px] leading-snug text-[#4b4b4b]">
              {current.text}
            </p>
          </div>
        </div>
        <div className="mt-auto flex items-center justify-between gap-3 pt-4">
          <div className="flex items-center gap-1.5" aria-hidden>
            {steps.map((_, index) => (
              <span
                key={index}
                className={`h-2.5 rounded-full transition-[width,background-color] duration-200 ${
                  index === step ? "w-6 bg-[#58cc02]" : "w-2.5 bg-[#e5e5e5]"
                }`}
              />
            ))}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={finish}
              className="pf-type-display rounded-2xl px-3 py-2.5 text-[14px] uppercase tracking-wide text-[#777777]"
            >
              Pular
            </button>
            <button
              ref={nextButtonRef}
              type="button"
              disabled={transitioning}
              aria-busy={transitioning}
              onClick={next}
              className="pf-type-display rounded-2xl bg-[#58cc02] px-5 py-2.5 text-[15px] uppercase tracking-wide text-white shadow-[0_4px_0_#46a302] transition-[transform,opacity] active:translate-y-[3px] active:shadow-[0_1px_0_#46a302] disabled:opacity-70"
            >
              {transitioning ? "Carregando..." : step >= steps.length - 1 ? "Começar" : "Próximo"}
            </button>
          </div>
        </div>
      </div>
    </>
  );
};

export default GuidedTour;
