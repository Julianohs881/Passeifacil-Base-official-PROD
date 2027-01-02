import { useState, useEffect, useRef } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { BarChart3, BookOpen, ChevronDown, CreditCard, Crown, Database, LifeBuoy, LogIn, LogOut, Menu, MessageCircleQuestion, PencilLine, Settings, ShieldCheck, Star, Trophy, Upload, UserPlus, UserRound, Users } from "lucide-react";
import { TOUR_MENU_EVENT } from "@/components/GuidedTour";
import PasseiAvatar from "@/components/PasseiAvatar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Slider } from "@/components/ui/slider";
import { useToast } from "@/hooks/use-toast";
import { isCommunityAdmin } from "@/components/Community/communityApi";

const NavBar = () => {
  const { user, signOut, userProfile, isPro, isAdmin, isOwner, communityPoints, loading, isProfileLoaded } = useAuth();
  // Topo sem piscar deslogado: enquanto a sessão/perfil carrega, mostra
  // esqueleto neutro em vez de Entrar/Criar conta/Assinatura/avatar U.
  const authPending = loading || (Boolean(user) && !userProfile && !isProfileLoaded);
  // Skeleton dos pontos: segura o lugar da pílula enquanto o saldo
  // carrega (máx. 6s; se a busca falhar, some em vez de pulsar p/ sempre).
  const [pointsGrace, setPointsGrace] = useState(true);
  useEffect(() => {
    if (!user || communityPoints) { setPointsGrace(Boolean(user) && !communityPoints); return; }
    setPointsGrace(true);
    const t = window.setTimeout(() => setPointsGrace(false), 6000);
    return () => window.clearTimeout(t);
  }, [user?.id, Boolean(communityPoints)]);
  const pointsPending = Boolean(user) && !communityPoints && pointsGrace;
  const displayName = userProfile?.name || user?.user_metadata?.name || user?.user_metadata?.full_name || "";
  const firstName = displayName.trim().split(" ")[0] || "Perfil";
  const avatarInitial = (displayName.trim()[0] || user?.email?.[0] || "P").toUpperCase();
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  // Passo a passo abre/fecha o menu lateral para mostrar os itens.
  useEffect(() => {
    const onTourMenu = (event: Event) =>
      setOpen(Boolean((event as CustomEvent<boolean>).detail));
    window.addEventListener(TOUR_MENU_EVENT, onTourMenu);
    return () => window.removeEventListener(TOUR_MENU_EVENT, onTourMenu);
  }, []);
  const [adminOpen, setAdminOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const profileMenuRef = useRef<HTMLDivElement>(null);
  const [mobileAdminOpen, setMobileAdminOpen] = useState(false);
  const adminMenuRef = useRef<HTMLDivElement>(null);
  const [logoSize, setLogoSize] = useState(182); // Imagem quadrada com margem; recorte CSS mostra a logo maior
  const [showLogoEditor, setShowLogoEditor] = useState(false);
  const { toast } = useToast();

  // Add state to track subscription success notification
  const [showedProWelcome, setShowedProWelcome] = useState(false);

  const handleSignOut = async () => {
    try {
      await signOut();
      navigate("/login");
    } catch (error) {
      console.error("Failed to sign out", error);
    }
  };

  const handleLogoSizeChange = (value: number[]) => {
    setLogoSize(value[0]);
  };

  const saveLogoSize = () => {
    localStorage.setItem("logo-size", logoSize.toString());
    setShowLogoEditor(false);
    toast({
      title: "Tamanho do logo salvo",
      description: "O tamanho do logo foi atualizado com sucesso."
    });
  };

  // Load saved logo size from localStorage on component mount
  useEffect(() => {
    const savedSize = localStorage.getItem("logo-size");
    if (savedSize) {
      setLogoSize(Math.min(195, Math.max(160, parseInt(savedSize) || 182)));
    }
  }, []);

  // Show welcome toast when user becomes Pro
  useEffect(() => {
    const subscriptionSuccess = new URLSearchParams(location.search).get("subscription") === "success";
    if (userProfile?.plan === "pro" && !showedProWelcome && (subscriptionSuccess || sessionStorage.getItem("new_pro_user") === "true")) {
      toast({
        title: "Parabéns! Assinatura ativada com sucesso!",
        description: "Você agora tem acesso a todos os recursos premium do Passei Fácil.",
        duration: 6000
      });
      setShowedProWelcome(true);
      sessionStorage.setItem("new_pro_user", "true");

      // Clean up the URL if it has subscription=success
      if (subscriptionSuccess) {
        const newUrl = new URL(window.location.href);
        newUrl.searchParams.delete("subscription");
        window.history.replaceState({}, document.title, newUrl.toString());
      }
    }
  }, [userProfile, toast, showedProWelcome, location]);

  // Verificar se o usuário acabou de assinar
  useEffect(() => {
    const isNewSubscriber = sessionStorage.getItem("new_subscriber");
    if (isNewSubscriber && userProfile?.has_access) {
      // Remove the flag
      sessionStorage.removeItem("new_subscriber");
      toast({
        title: "Parabéns! Assinatura ativada com sucesso!",
        description: "Agora você tem acesso a todas as funcionalidades da plataforma.",
        variant: "default",
        duration: 5000
      });
    }
  }, [userProfile, toast]);

  // Ativo por secao, nao so rota exata: respondendo quiz/Estudo
  // Inteligente o "Estudar" continua aceso; em Perguntas
  // (aba=perguntas) a Comunidade nao acende junto.
  const ehAtivo = (path: string) => {
    const p = location.pathname;
    const aba = new URLSearchParams(location.search).get("aba");
    if (path === "/quizzes") return p === "/quizzes" || p.startsWith("/quizzes/") || p.startsWith("/quiz/") || p.startsWith("/estudo-inteligente/") || p.startsWith("/flashcards/") || p === "/revisao";
    if (path === "/explore") return (p === "/explore" && aba !== "perguntas") || p.startsWith("/explore/pergunta/");
    if (path === "/desafios") return p === "/desafios" || p.startsWith("/duelo/");
    return p === path || p.startsWith(`${path}/`);
  };
  const navLinkClass = (path: string) =>
    `whitespace-nowrap border-b-[3px] px-2 pb-1.5 pt-2 font-semibold transition-colors ${
      ehAtivo(path)
        ? "border-green-600 text-[#0B1F3A]"
        : "border-transparent text-slate-600 hover:text-[#0B1F3A]"
    }`;
  const mobileLinkClass = (path: string) =>
    `pf-type-card-title flex items-center gap-3 rounded-2xl px-3 py-2.5 text-[17px] leading-tight transition-colors ${
      ehAtivo(path)
        ? "bg-[#e8f9d8] text-[#2f6b00]"
        : "text-[#4b4b4b] hover:text-[#0B1F3A]"
    }`;
  const mobileIconClass = (color: string) =>
    `flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white ${color}`;

  const isLanding = location.pathname === "/";
  // Menu completo só logado. Sem logar, o topo fica só Entrar e
  // Cadastre-se já, sem Estudar, Comunidade nem Faça uma pergunta.
  const askTo = user ? "/explore?aba=perguntas&perguntar=1" : "/register";
  const handleAskClick = () => {
    if (!user) {
      try {
        sessionStorage.setItem("pf_retorno_apos_login", "/explore?aba=perguntas&perguntar=1");
      } catch { /* segue para o cadastro */ }
    }
  };
  const askHighlightClass = "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-[#58cc02] px-4 py-2.5 font-extrabold text-white shadow-[0_3px_0_#46a302] transition hover:bg-[#61e002]";

  const showAdminMenu = Boolean(user && (isAdmin || isOwner || isCommunityAdmin(user?.email)));
  const adminMenuActive = ["/admin/comunidade", "/admin/uso", "/admin/importar", "/admin/banco-questoes", "/admin/provas-enviadas", "/admin/filas"].includes(location.pathname);
  const adminItemClass = (path: string) =>
    `flex w-full items-center gap-2.5 whitespace-nowrap rounded-xl px-3.5 py-2.5 text-sm font-semibold transition-colors ${
      location.pathname === path
        ? "bg-green-100 text-[#0B1F3A]"
        : "text-slate-600 hover:bg-green-50 hover:text-[#0B1F3A]"
    }`;

  // Fecha o menu Admin ao trocar de página, clicar fora ou apertar Esc
  useEffect(() => {
    setAdminOpen(false);
    setProfileOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!profileOpen) return;
    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(event.target as Node)) setProfileOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") setProfileOpen(false); };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [profileOpen]);

  useEffect(() => {
    if (!adminOpen) return;
    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      if (adminMenuRef.current && !adminMenuRef.current.contains(event.target as Node)) {
        setAdminOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setAdminOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [adminOpen]);

  return (
    <nav className="fixed left-0 top-0 z-50 w-full border-b border-slate-200/70 bg-white shadow-none sm:shadow-[0_2px_16px_rgba(11,31,58,0.06)]">
      <div className="container mx-auto flex h-[72px] max-w-[1280px] items-center justify-between px-4">
        <div className="flex items-center">
          <Link to="/" aria-label="Passei Fácil - início" className="pf-nav-logo">
            <img 
              src="/logo-nunito.svg" 
              alt="Passei Fácil" 
              className="pf-nav-logo-img" 
            />
          </Link>
          
          {user && userProfile?.plan === "pro" && (
            <Popover open={showLogoEditor} onOpenChange={setShowLogoEditor}>
              <PopoverTrigger asChild>
                
              </PopoverTrigger>
              <PopoverContent className="w-80">
                <div className="space-y-4">
                  <h3 className="font-medium">Ajustar tamanho do logo</h3>
                  <div className="space-y-2">
                    <div className="flex justify-between">
                      <span>Menor</span>
                      <span>Maior</span>
                    </div>
                    <Slider defaultValue={[logoSize]} max={195} min={160} step={1} onValueChange={handleLogoSizeChange} />
                  </div>
                  <div className="flex justify-end">
                    <Button onClick={saveLogoSize} size="sm">
                      Salvar
                    </Button>
                  </div>
                </div>
              </PopoverContent>
            </Popover>
          )}
        </div>

        {/* Mobile menu */}
        <div className="flex items-center gap-2 lg:hidden">
          {pointsPending && (
            <span className="inline-flex h-7 w-[68px] animate-pulse items-center gap-1 rounded-full bg-amber-50 px-2.5 ring-1 ring-amber-200" aria-hidden>
              <Star className="h-3.5 w-3.5 fill-amber-200 text-amber-200" />
              <span className="h-3 w-8 rounded-full bg-amber-100" />
            </span>
          )}
          {user && !authPending && communityPoints && (
            <Link
              to="/explore?aba=perguntas"
              aria-label={`Meus pontos da Comunidade: ${communityPoints.balance} de ${communityPoints.redeemCost}`}
              className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1.5 text-[13px] font-extrabold text-[#0B1F3A] ring-1 ring-amber-200"
            >
              <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
              {communityPoints.balance}/{communityPoints.redeemCost}
            </Link>
          )}
          {!user && !authPending ? (
            <div className="flex items-center gap-2">
              <Link to="/login" className="whitespace-nowrap px-2 py-2 font-extrabold text-[#0B1F3A]">Entrar</Link>
              <Link to="/register" className="whitespace-nowrap rounded-full bg-[#58cc02] px-3.5 py-2.5 font-extrabold text-white shadow-[0_3px_0_#46a302]">Cadastre-se já</Link>
            </div>
          ) : (
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                aria-label="Abrir menu"
                data-tour="menu"
                className="h-10 shrink-0 gap-1.5 rounded-full border-2 border-[#e5e5e5] bg-white px-3 text-[#4b4b4b] shadow-[0_3px_0_#e5e5e5] hover:bg-[#f7f7f7]"
              >
                <Menu className="h-5 w-5" strokeWidth={2.75} aria-hidden />
                <span className="pf-type-card-title text-[15px] leading-none">Menu</span>
              </Button>
            </SheetTrigger>
            <SheetContent side="left" data-tour="menu-lateral" className="h-dvh overflow-y-auto w-[min(84vw,320px)] border-r-2 border-[#e5e5e5] bg-white px-5 pb-6 pt-6">
              <SheetHeader className="space-y-1.5 text-left">
                <SheetTitle className="pf-type-display text-left text-[34px] leading-none text-[#58cc02]">menu</SheetTitle>
                <SheetDescription className="pf-type-body text-left text-[15px] leading-snug text-[#777777]">
                  Explore a plataforma e gerencie sua conta.
                </SheetDescription>
              </SheetHeader>
              <div className="mt-5 flex flex-col gap-1.5">
                {user && (<>
                <Link
                  to="/quizzes"
                  className={mobileLinkClass("/quizzes")}
                  onClick={() => setOpen(false)}
                >
                  <span className={mobileIconClass("bg-[#a570ff] shadow-[0_3px_0_#7c4dff]")} aria-hidden>
                    <BookOpen className="h-[18px] w-[18px]" strokeWidth={2.75} />
                  </span>
                  Estudar
                </Link>
                <Link
                  to="/explore"
                  className={mobileLinkClass("/explore")}
                  onClick={() => setOpen(false)}
                >
                  <span className={mobileIconClass("bg-[#1cb0f6] shadow-[0_3px_0_#1899d6]")} aria-hidden>
                    <Users className="h-[18px] w-[18px]" strokeWidth={2.75} />
                  </span>
                  Comunidade
                </Link>
                <Link
                  to="/desafios"
                  className={mobileLinkClass("/desafios")}
                  onClick={() => setOpen(false)}
                >
                  <span className={mobileIconClass("bg-[#ff9600] shadow-[0_3px_0_#cc7800]")} aria-hidden>
                    <Trophy className="h-[18px] w-[18px]" strokeWidth={2.75} />
                  </span>
                  Desafios
                </Link>
                <Link
                  to={isLanding ? askTo : "/explore?aba=perguntas&perguntar=1"}
                  className="pf-type-card-title flex items-center gap-3 rounded-2xl px-3 py-2.5 text-[17px] leading-tight text-[#4b4b4b] transition-colors hover:text-[#0B1F3A]"
                  onClick={() => { if (isLanding) handleAskClick(); setOpen(false); }}
                >
                  <span className={mobileIconClass("bg-[#58cc02] shadow-[0_3px_0_#46a302]")} aria-hidden>
                    <MessageCircleQuestion className="h-[18px] w-[18px]" strokeWidth={2.75} />
                  </span>
                  Faça uma pergunta
                </Link>
                </>)}
                {authPending ? (
                  <div className="space-y-1.5" aria-hidden>
                    <span className="block h-14 animate-pulse rounded-2xl bg-[#f0f0f0]" />
                    <span className="block h-14 animate-pulse rounded-2xl bg-[#f0f0f0]" />
                    <span className="block h-14 animate-pulse rounded-2xl bg-[#f0f0f0]" />
                  </div>
                ) : user ? (
                  <>
                    <Link
                      to="/profile"
                      className={mobileLinkClass("/profile")}
                      onClick={() => setOpen(false)}
                    >
                      <span className={mobileIconClass("bg-[#ff86d0] shadow-[0_3px_0_#d65da8]")} aria-hidden>
                        <UserRound className="h-[18px] w-[18px]" strokeWidth={2.75} />
                      </span>
                      Ver perfil
                    </Link>
                    <Link
                      to="/profile"
                      className={mobileLinkClass("/profile")}
                      onClick={() => setOpen(false)}
                    >
                      <span className={mobileIconClass("bg-[#1cb0f6] shadow-[0_3px_0_#1899d6]")} aria-hidden>
                        <PencilLine className="h-[18px] w-[18px]" strokeWidth={2.75} />
                      </span>
                      Editar perfil
                    </Link>
                    {isProfileLoaded && userProfile && (
                      <Link
                        to="/subscription"
                        className={mobileLinkClass("/subscription")}
                        onClick={() => setOpen(false)}
                      >
                        <span className={mobileIconClass("bg-[#ffc800] shadow-[0_3px_0_#e0a800]")} aria-hidden>
                          {isPro() ? <CreditCard className="h-[18px] w-[18px]" strokeWidth={2.75} /> : <Crown className="h-[18px] w-[18px]" strokeWidth={2.75} />}
                        </span>
                        <span>{isPro() ? "Assinatura" : <>Assinar Premium<span className="block text-[13px] font-bold text-[#777]">R$ 19,90/mês</span></>}</span>
                      </Link>
                    )}
                    <Link
                      to="/contato"
                      className={mobileLinkClass("/contato")}
                      onClick={() => setOpen(false)}
                    >
                      <span className={mobileIconClass("bg-[#1cb0f6] shadow-[0_3px_0_#1899d6]")} aria-hidden>
                        <LifeBuoy className="h-[18px] w-[18px]" strokeWidth={2.75} />
                      </span>
                      Ajuda e suporte
                    </Link>
                    {showAdminMenu && (
                      <div>
                        <button
                          type="button"
                          aria-expanded={mobileAdminOpen}
                          onClick={() => setMobileAdminOpen((value) => !value)}
                          className={`pf-type-card-title flex w-full items-center justify-between rounded-2xl px-3 py-2.5 text-[17px] leading-tight transition-colors ${
                            adminMenuActive
                              ? "text-[#2f6b00]"
                              : "text-[#4b4b4b] hover:text-[#0B1F3A]"
                          }`}
                        >
                          <span className="flex items-center gap-3">
                            <span className={mobileIconClass("bg-[#58cc02] shadow-[0_3px_0_#46a302]")} aria-hidden>
                              <ShieldCheck className="h-[18px] w-[18px]" strokeWidth={2.75} />
                            </span>
                            Admin
                          </span>
                          <ChevronDown
                            className={`h-5 w-5 shrink-0 transition-transform ${mobileAdminOpen ? "rotate-180" : ""}`}
                            strokeWidth={2.75}
                          />
                        </button>
                        {mobileAdminOpen && (
                          <div className="ml-5 mt-1.5 space-y-1 border-l-2 border-[#e5e5e5] pl-2">
                            {isAdmin && (
                              <span className="pf-type-card-title flex items-center gap-2 px-3 py-2 text-[15px] text-[#0B1F3A]">
                                <ShieldCheck className="h-4 w-4 text-[#58cc02]" strokeWidth={2.75} />
                                Administrador
                              </span>
                            )}
                            {(isAdmin || isCommunityAdmin(user?.email)) && (
                              <Link
                                to="/admin/comunidade"
                                className={mobileLinkClass("/admin/comunidade")}
                                onClick={() => setOpen(false)}
                              >
                                Administração
                              </Link>
                            )}
                            {isOwner && (
                              <Link
                                to="/admin/uso"
                                className={mobileLinkClass("/admin/uso")}
                                onClick={() => setOpen(false)}
                              >
                                Uso do site
                              </Link>
                            )}
                            {isAdmin && (
                              <Link
                                to="/admin/importar"
                                className={mobileLinkClass("/admin/importar")}
                                onClick={() => setOpen(false)}
                              >
                                Importar questões
                              </Link>
                            )}
                            {isAdmin && (
                              <Link
                                to="/admin/banco-questoes"
                                className={mobileLinkClass("/admin/banco-questoes")}
                                onClick={() => setOpen(false)}
                              >
                                <Database className="h-[18px] w-[18px] shrink-0 text-[#58cc02]" strokeWidth={2.75} />
                                Banco de questões
                              </Link>
                            )}
                            {isAdmin && (
                              <Link
                                to="/admin/provas-enviadas"
                                className={mobileLinkClass("/admin/provas-enviadas")}
                                onClick={() => setOpen(false)}
                              >
                                <Upload className="h-[18px] w-[18px] shrink-0 text-[#58cc02]" strokeWidth={2.75} />
                                Provas enviadas
                              </Link>
                            )}
                            {isAdmin && (
                              <Link
                                to="/admin/filas"
                                className={mobileLinkClass("/admin/filas")}
                                onClick={() => setOpen(false)}
                              >
                                <LifeBuoy className="h-[18px] w-[18px] shrink-0 text-[#58cc02]" strokeWidth={2.75} />
                                Suporte e revisão
                              </Link>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                    <button
                      type="button"
                      className="pf-type-card-title flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left text-[17px] leading-tight text-[#4b4b4b] transition-colors hover:text-[#d33131]"
                      onClick={() => {
                        setOpen(false);
                        void handleSignOut();
                      }}
                    >
                      <span className={mobileIconClass("bg-[#ff4b4b] shadow-[0_3px_0_#d33131]")} aria-hidden>
                        <LogOut className="h-[18px] w-[18px]" strokeWidth={2.75} />
                      </span>
                      Sair
                    </button>
                  </>
                ) : (
                  <>
                    <Link
                      to="/login"
                      className={mobileLinkClass("/login")}
                      onClick={() => setOpen(false)}
                    >
                      <span className={mobileIconClass("bg-[#1cb0f6] shadow-[0_3px_0_#1899d6]")} aria-hidden>
                        <LogIn className="h-[18px] w-[18px]" strokeWidth={2.75} />
                      </span>
                      Entrar
                    </Link>
                    <Link
                      to="/register"
                      className={mobileLinkClass("/register")}
                      onClick={() => setOpen(false)}
                    >
                      <span className={mobileIconClass("bg-[#58cc02] shadow-[0_3px_0_#46a302]")} aria-hidden>
                        <UserPlus className="h-[18px] w-[18px]" strokeWidth={2.75} />
                      </span>
                      Cadastre-se já
                    </Link>
                  </>
                )}
              </div>
            </SheetContent>
          </Sheet>
          )}
        </div>

        {/* Desktop menu */}
        <div className="hidden lg:flex items-center gap-1.5">
          {user && (<>
          <Link to="/quizzes" aria-current={ehAtivo("/quizzes") ? "page" : undefined} className={navLinkClass("/quizzes")}>
            Estudar
          </Link>
          <Link to="/explore" aria-current={ehAtivo("/explore") ? "page" : undefined} className={navLinkClass("/explore")}>
            Comunidade
          </Link>
          <Link to="/desafios" className={navLinkClass("/desafios")}>
            Desafios
          </Link>
          </>)}
          {user && !isLanding && (
            <Link to="/explore?aba=perguntas&perguntar=1" className={`${askHighlightClass} ml-1`}>
              <MessageCircleQuestion className="h-4 w-4" strokeWidth={2.75} aria-hidden />
              Faça uma pergunta
            </Link>
          )}

          {showAdminMenu && (
            <div ref={adminMenuRef} className="relative shrink-0">
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={adminOpen}
                onClick={() => setAdminOpen((value) => !value)}
                className={`flex items-center gap-1.5 whitespace-nowrap rounded-full px-4 py-2 font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-600 focus-visible:ring-offset-2 ${
                  adminOpen || adminMenuActive
                    ? "bg-green-100 text-[#0B1F3A]"
                    : "text-slate-600 hover:bg-green-50 hover:text-[#0B1F3A]"
                }`}
              >
                <ShieldCheck className="h-4 w-4 text-green-600" />
                Admin
                <ChevronDown
                  className={`h-4 w-4 transition-transform ${adminOpen ? "rotate-180" : ""}`}
                />
              </button>
              {adminOpen && (
                <div
                  role="menu"
                  className="absolute right-0 top-[calc(100%+8px)] z-50 w-60 max-w-[calc(100vw-2rem)] rounded-2xl border border-slate-200 bg-white p-2 shadow-[0_16px_40px_rgba(11,31,58,0.14)]"
                >
                  {isAdmin && (
                    <span className="mb-1 flex items-center gap-1.5 rounded-xl bg-green-50 px-3.5 py-2.5 text-sm font-extrabold text-[#0B1F3A] ring-1 ring-green-200">
                      <ShieldCheck className="h-4 w-4 text-green-600" />
                      Administrador
                    </span>
                  )}
                  {(isAdmin || isCommunityAdmin(user?.email)) && (
                    <Link
                      role="menuitem"
                      to="/admin/comunidade"
                      className={adminItemClass("/admin/comunidade")}
                      onClick={() => setAdminOpen(false)}
                    >
                      <Settings className="h-4 w-4 text-green-600" />
                      Administração
                    </Link>
                  )}
                  {isOwner && (
                    <Link
                      role="menuitem"
                      to="/admin/uso"
                      className={adminItemClass("/admin/uso")}
                      onClick={() => setAdminOpen(false)}
                    >
                      <BarChart3 className="h-4 w-4 text-green-600" />
                      Uso do site
                    </Link>
                  )}
                  {isAdmin && (
                    <Link
                      role="menuitem"
                      to="/admin/importar"
                      className={adminItemClass("/admin/importar")}
                      onClick={() => setAdminOpen(false)}
                    >
                      <Upload className="h-4 w-4 text-green-600" />
                      Importar questões
                    </Link>
                  )}
                  {isAdmin && (
                    <Link
                      role="menuitem"
                      to="/admin/banco-questoes"
                      className={adminItemClass("/admin/banco-questoes")}
                      onClick={() => setAdminOpen(false)}
                    >
                      <Database className="h-4 w-4 text-green-600" />
                      Banco de questões
                    </Link>
                  )}
                  {isAdmin && (
                    <Link
                      role="menuitem"
                      to="/admin/provas-enviadas"
                      className={adminItemClass("/admin/provas-enviadas")}
                      onClick={() => setAdminOpen(false)}
                    >
                      <Upload className="h-4 w-4 text-green-600" />
                      Provas enviadas
                    </Link>
                  )}
                  {isAdmin && (
                    <Link
                      role="menuitem"
                      to="/admin/filas"
                      className={adminItemClass("/admin/filas")}
                      onClick={() => setAdminOpen(false)}
                    >
                      <LifeBuoy className="h-4 w-4 text-green-600" />
                      Suporte e revisão
                    </Link>
                  )}
                </div>
              )}
            </div>
          )}

          {pointsPending && (
            <span className="ml-1 hidden h-8 w-[92px] shrink-0 animate-pulse items-center gap-1.5 rounded-full bg-amber-50 px-3 ring-1 ring-amber-200 2xl:inline-flex" aria-hidden>
              <Star className="h-4 w-4 fill-amber-200 text-amber-200" />
              <span className="h-3.5 w-10 rounded-full bg-amber-100" />
            </span>
          )}
          {user && !authPending && communityPoints && (
            <Link
              to="/explore?aba=perguntas"
              aria-label={`Meus pontos da Comunidade: ${communityPoints.balance} de ${communityPoints.redeemCost}`}
              title="Pontos da Comunidade: responda e troque por dias de Provas e Atividades"
              className="ml-1 hidden shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-amber-50 px-3 py-1.5 text-sm font-extrabold text-[#0B1F3A] ring-1 ring-amber-200 transition-colors hover:bg-amber-100 2xl:inline-flex"
            >
              <Star className="h-4 w-4 fill-amber-400 text-amber-400" />
              {communityPoints.balance}/{communityPoints.redeemCost}
            </Link>
          )}


          {authPending && (
            <div className="flex w-[150px] shrink-0 items-center justify-end gap-3" aria-hidden>
              <span className="h-9 w-9 animate-pulse rounded-full bg-slate-200" />
              <span className="h-9 w-16 animate-pulse rounded-full bg-slate-200" />
            </div>
          )}

          {user && !authPending && (
            <div className="flex shrink-0 items-center gap-3">
              {isLanding && (
                <Link to={askTo} className={askHighlightClass}>
                  <MessageCircleQuestion className="h-4 w-4" strokeWidth={2.75} aria-hidden />
                  Faça uma pergunta
                </Link>
              )}
              <div ref={profileMenuRef} className="relative shrink-0">
                <button type="button" aria-haspopup="menu" aria-expanded={profileOpen} aria-label="Abrir menu da conta" onClick={() => setProfileOpen((v) => !v)} className="flex items-center gap-2.5 rounded-full py-1.5 pl-1.5 pr-3 font-semibold text-[#0B1F3A] transition-colors hover:bg-green-50">
                  <span className="rounded-full ring-2 ring-green-200">
                    <PasseiAvatar value={userProfile?.avatar_url} name={displayName || avatarInitial} className="h-9 w-9 text-sm" fallbackClassName="bg-green-600 font-bold text-white" />
                  </span>
                  <span className="hidden font-medium xl:inline" title={displayName || undefined}>{firstName}</span>
                  <ChevronDown className={`h-4 w-4 transition-transform ${profileOpen ? "rotate-180" : ""}`} />
                </button>
                {profileOpen && (
                  <div role="menu" className="absolute right-0 top-[calc(100%+8px)] z-50 w-56 max-w-[calc(100vw-2rem)] rounded-2xl border border-slate-200 bg-white p-2 shadow-[0_16px_40px_rgba(11,31,58,0.14)]">
                    <Link role="menuitem" to="/profile" className={adminItemClass("/profile")} onClick={() => setProfileOpen(false)}>
                      <UserRound className="h-4 w-4 text-green-600" /> Ver perfil
                    </Link>
                    <Link role="menuitem" to="/profile" className={adminItemClass("/profile")} onClick={() => setProfileOpen(false)}>
                      <PencilLine className="h-4 w-4 text-green-600" /> Editar perfil
                    </Link>
                    <Link role="menuitem" to="/subscription" className={adminItemClass("/subscription")} onClick={() => setProfileOpen(false)}>
                      <CreditCard className="h-4 w-4 text-green-600" /> Assinatura
                    </Link>
                    <Link role="menuitem" to="/contato" className={adminItemClass("/contato")} onClick={() => setProfileOpen(false)}>
                      <LifeBuoy className="h-4 w-4 text-green-600" /> Ajuda e suporte
                    </Link>
                    <button type="button" role="menuitem" className="flex w-full items-center gap-2.5 whitespace-nowrap rounded-xl px-3.5 py-2.5 text-left text-sm font-semibold text-slate-600 transition-colors hover:bg-red-50 hover:text-[#d33131]" onClick={() => { setProfileOpen(false); void handleSignOut(); }}>
                      <LogOut className="h-4 w-4" /> Sair
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {!user && !authPending && (
            <div className="flex items-center gap-3">
              <Link to="/login" className={navLinkClass("/login")}>
                Entrar
              </Link>
              <Link
                to="/register"
                className="whitespace-nowrap rounded-full bg-[#58cc02] px-5 py-2.5 font-extrabold text-white shadow-[0_3px_0_#46a302] transition hover:bg-[#61e002]"
              >
                Cadastre-se já
              </Link>
            </div>
          )}
        </div>
      </div>
    </nav>
  );
};

export default NavBar;
