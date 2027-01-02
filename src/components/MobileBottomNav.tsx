import { Link, useLocation } from "react-router-dom";
import { Crown, HelpCircle, Sparkles, Trophy, Users } from "lucide-react";
import { useAuth } from "@/context/AuthContext";

// Barra inferior do celular para o aluno novo achar os 4 acessos principais
// sem depender dos três risquinhos do topo. Some onde cobriria ação fixa:
// landing/login/cadastro, responder quiz e Estudo Inteligente (barra de ação
// no rodapé, sobrando espaço pra responder), duelo/arquibancada
// e telas admin. O respiro inferior do conteúdo fica no <main> do App.
const HIDDEN_PREFIXES = ["/quiz/", "/estudo-inteligente/", "/duelo/", "/admin/", "/auth/"];
const HIDDEN_PATHS = new Set(["/", "/login", "/register", "/forgot-password", "/reset-password"]);

const MobileBottomNav = () => {
  const { user, loading } = useAuth();
  const location = useLocation();
  const { pathname, search } = location;

  if (loading || !user) return null;
  if (HIDDEN_PATHS.has(pathname) || HIDDEN_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
    return null;
  }

  const tab = new URLSearchParams(search).get("aba");
  const items = [
    {
      to: "/quizzes/new",
      label: "Criar com IA",
      tourId: "criar-ia",
      icon: Sparkles,
      badge: null as string | null,
      active: pathname === "/quizzes/new" || /^\/quizzes\/[^/]+\/edit$/.test(pathname),
      iconClass: "bg-[#58cc02] shadow-[0_3px_0_#46a302] group-active:shadow-[0_1px_0_#46a302]",
    },
    {
      to: "/explore?aba=perguntas",
      label: "Perguntas",
      tourId: "perguntas",
      icon: HelpCircle,
      badge: "grátis",
      active: (pathname === "/explore" && tab === "perguntas") || pathname.startsWith("/explore/pergunta/"),
      iconClass: "bg-[#1cb0f6] shadow-[0_3px_0_#1899d6] group-active:shadow-[0_1px_0_#1899d6]",
    },
    {
      to: "/desafios",
      label: "Desafios",
      tourId: "desafios",
      icon: Trophy,
      badge: null,
      active: pathname === "/desafios" || pathname.startsWith("/duelo/"),
      iconClass: "bg-[#ff9600] shadow-[0_3px_0_#cc7800] group-active:shadow-[0_1px_0_#cc7800]",
    },
    {
      to: "/explore",
      label: "Comunidade",
      tourId: "comunidade",
      icon: Users,
      badge: "Premium",
      active: pathname === "/explore" && tab !== "perguntas",
      iconClass: "bg-[#a570ff] shadow-[0_3px_0_#7c4dff] group-active:shadow-[0_1px_0_#7c4dff]",
    },
  ];

  return (
    <nav
      aria-label="Acessos principais"
      className="fixed inset-x-0 bottom-0 z-40 border-t-2 border-[#e5e5e5] bg-white/95 backdrop-blur md:hidden"
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
    >
      <div className="mx-auto grid max-w-[560px] grid-cols-4 gap-1 px-2 pb-1 pt-1">
        {items.map(({ to, label, tourId, icon: Icon, badge, active, iconClass }) => (
          <Link
            key={label}
            to={to}
            data-tour={tourId}
            aria-current={active ? "page" : undefined}
            className={`group relative flex min-h-[62px] flex-col items-center justify-center gap-0.5 rounded-2xl px-0.5 py-0.5 text-center transition-colors ${
              active
                ? "bg-[#e8f9d8] text-[#2f6b00] ring-2 ring-inset ring-[#58cc02]/35"
                : "text-[#4b4b4b] active:bg-[#f7f7f7]"
            }`}
          >
            <span
              className={`relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white transition-transform group-active:translate-y-[2px] ${iconClass}`}
              aria-hidden
            >
              <Icon className="h-[18px] w-[18px]" strokeWidth={2.75} />
              {badge === "Premium" && (
                <span className="absolute -right-2 -top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-white shadow-[0_2px_0_#e5e5e5]">
                  <Crown className="h-3 w-3 fill-amber-300 text-amber-500" strokeWidth={2.75} />
                </span>
              )}
            </span>
            <span className="pf-type-card-title text-xs leading-none">{label}</span>
            {badge && (
              <span
                className={`rounded-full px-2 py-[3px] text-[10px] font-black uppercase leading-none tracking-wide ${
                  badge === "grátis" ? "bg-[#ddf4ff] text-[#1899d6]" : "bg-[#fff3c4] text-[#b77900]"
                }`}
              >
                {badge}
              </span>
            )}
          </Link>
        ))}
      </div>
    </nav>
  );
};

export default MobileBottomNav;
