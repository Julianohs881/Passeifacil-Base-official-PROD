import { useState, useEffect, useRef } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { BarChart3, ChevronDown, Database, Menu, Settings, ShieldCheck, Star, Upload } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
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
  const [adminOpen, setAdminOpen] = useState(false);
  const [mobileAdminOpen, setMobileAdminOpen] = useState(false);
  const adminMenuRef = useRef<HTMLDivElement>(null);
  const [logoSize, setLogoSize] = useState(124); // Altura da imagem; a logo visível ocupa cerca de 26% dela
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
      setLogoSize(Math.min(140, Math.max(104, parseInt(savedSize) || 124)));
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

  const navLinkClass = (path: string) =>
    `whitespace-nowrap border-b-[3px] px-2 pb-1.5 pt-2 font-semibold transition-colors ${
      location.pathname === path ||
      (path === "/desafios" && location.pathname.startsWith("/duelo/"))
        ? "border-green-600 text-[#0B1F3A]"
        : "border-transparent text-slate-600 hover:text-[#0B1F3A]"
    }`;
  const mobileLinkClass = (path: string) =>
    `block rounded-2xl px-4 py-3 font-semibold transition-colors ${
      location.pathname === path ||
      (path === "/desafios" && location.pathname.startsWith("/duelo/"))
        ? "bg-green-100 text-[#0B1F3A]"
        : "text-slate-600 hover:bg-green-50 hover:text-[#0B1F3A]"
    }`;

  const showAdminMenu = Boolean(user && (isAdmin || isOwner || isCommunityAdmin(user?.email)));
  const adminMenuActive = ["/admin/comunidade", "/admin/uso", "/admin/importar", "/admin/banco-questoes", "/admin/provas-enviadas"].includes(location.pathname);
  const adminItemClass = (path: string) =>
    `flex w-full items-center gap-2.5 whitespace-nowrap rounded-xl px-3.5 py-2.5 text-sm font-semibold transition-colors ${
      location.pathname === path
        ? "bg-green-100 text-[#0B1F3A]"
        : "text-slate-600 hover:bg-green-50 hover:text-[#0B1F3A]"
    }`;

  // Fecha o menu Admin ao trocar de página, clicar fora ou apertar Esc
  useEffect(() => {
    setAdminOpen(false);
  }, [location.pathname]);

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
          <Link to="/" aria-label="Passei Fácil - início" className="flex h-[72px] w-[118px] shrink-0 items-center justify-center overflow-hidden sm:w-[132px]">
            <img 
              src="/lovable-uploads/61906f4a-5d23-4a09-909e-921d27ec387b.png" 
              alt="Passei Fácil" 
              style={{ height: logoSize }} className="w-auto max-w-none shrink-0 object-contain" 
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
                    <Slider defaultValue={[logoSize]} max={140} min={104} step={1} onValueChange={handleLogoSizeChange} />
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
        <div className="flex items-center gap-2 md:hidden">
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
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="sm">
                <Menu className="h-5 w-5" />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-72 border-r border-slate-200 bg-white">
              <SheetHeader>
                <SheetTitle className="font-display text-xl font-extrabold text-[#0B1F3A]">Menu</SheetTitle>
                <SheetDescription>
                  Explore a plataforma e gerencie sua conta.
                </SheetDescription>
              </SheetHeader>
              <div className="flex flex-col space-y-2 mt-4">
                <Link 
                  to="/quizzes"
                  className={mobileLinkClass("/quizzes")}
                  onClick={() => setOpen(false)}
                >
                  Meus Quizzes
                </Link>
                <Link 
                  to="/explore"
                  className={mobileLinkClass("/explore")}
                  onClick={() => setOpen(false)}
                >
                  Comunidade
                </Link>
                <Link to="/desafios" className={mobileLinkClass("/desafios")} onClick={() => setOpen(false)}>
                  Desafios
                </Link>
                {authPending ? (
                  <div className="space-y-2" aria-hidden>
                    <span className="block h-11 animate-pulse rounded-2xl bg-slate-100" />
                    <span className="block h-11 animate-pulse rounded-2xl bg-slate-100" />
                    <span className="block h-11 w-24 animate-pulse rounded-full bg-slate-100" />
                  </div>
                ) : user ? (
                  <>
                    <Link 
                      to="/profile" 
                      className={mobileLinkClass("/profile")}
                      onClick={() => setOpen(false)}
                    >
                      Perfil
                    </Link>
                    {isProfileLoaded && userProfile && !isAdmin && (
                      <Link
                        to="/subscription"
                        className={mobileLinkClass("/subscription")}
                        onClick={() => setOpen(false)}
                      >
                        Assinatura
                      </Link>
                    )}
                    {showAdminMenu && (
                      <div>
                        <button
                          type="button"
                          aria-expanded={mobileAdminOpen}
                          onClick={() => setMobileAdminOpen((value) => !value)}
                          className={`flex w-full items-center justify-between rounded-2xl px-4 py-3 font-semibold transition-colors ${
                            adminMenuActive
                              ? "bg-green-100 text-[#0B1F3A]"
                              : "text-slate-600 hover:bg-green-50 hover:text-[#0B1F3A]"
                          }`}
                        >
                          <span className="flex items-center gap-2">
                            <ShieldCheck className="h-4 w-4 text-green-600" />
                            Admin
                          </span>
                          <ChevronDown
                            className={`h-4 w-4 transition-transform ${mobileAdminOpen ? "rotate-180" : ""}`}
                          />
                        </button>
                        {mobileAdminOpen && (
                          <div className="ml-3 mt-1 space-y-1 border-l border-green-100 pl-2">
                            {isAdmin && (
                              <span className="flex items-center gap-1.5 px-3 py-2 text-sm font-extrabold text-[#0B1F3A]">
                                <ShieldCheck className="h-4 w-4 text-green-600" />
                                Administrador
                              </span>
                            )}
                            {isCommunityAdmin(user?.email) && (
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
                                <Database className="mr-2 inline h-4 w-4 text-green-600" />
                                Banco de questões
                              </Link>
                            )}
                            {isAdmin && (
                              <Link
                                to="/admin/provas-enviadas"
                                className={mobileLinkClass("/admin/provas-enviadas")}
                                onClick={() => setOpen(false)}
                              >
                                <Upload className="mr-2 inline h-4 w-4 text-green-600" />
                                Provas enviadas
                              </Link>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                    <Button 
                      variant="ghost" 
                      size="sm" 
                      className="justify-start" 
                      onClick={handleSignOut}
                    >
                      Sair
                    </Button>
                  </>
                ) : (
                  <>
                    <Link 
                      to="/login" 
                      className={mobileLinkClass("/login")}
                      onClick={() => setOpen(false)}
                    >
                      Entrar
                    </Link>
                    <Link 
                      to="/register" 
                      className={mobileLinkClass("/register")}
                      onClick={() => setOpen(false)}
                    >
                      Criar conta
                    </Link>
                  </>
                )}
              </div>
            </SheetContent>
          </Sheet>
        </div>

        {/* Desktop menu */}
        <div className="hidden md:flex items-center gap-1.5">
          <Link to="/quizzes" className={navLinkClass("/quizzes")}>
            Meus Quizzes
          </Link>
          <Link to="/explore" className={navLinkClass("/explore")}>
            Comunidade
          </Link>
          <Link to="/desafios" className={navLinkClass("/desafios")}>
            Desafios
          </Link>

          {user && !authPending && isProfileLoaded && userProfile && !isAdmin && (
            <Link to="/subscription" className={navLinkClass("/subscription")}>
              Assinatura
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
                  {isCommunityAdmin(user?.email) && (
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
              <Link to="/profile" className="flex items-center gap-2.5 rounded-full py-1.5 pl-1.5 pr-3 font-semibold text-[#0B1F3A] transition-colors hover:bg-green-50">
                <Avatar className="h-9 w-9 ring-2 ring-green-200">
                  {userProfile?.avatar_url ? (
                    <AvatarImage src={userProfile.avatar_url} alt={userProfile.name || "User"} />
                  ) : (
                    <AvatarFallback className="bg-green-600 font-bold text-white">
                      {avatarInitial}
                    </AvatarFallback>
                  )}
                </Avatar>
                <span className="hidden font-medium xl:inline" title={displayName || undefined}>
                  {firstName}
                </span>
              </Link>
              <Button 
                variant="outline" 
                size="sm" 
                onClick={handleSignOut}
                className="shrink-0 rounded-full border-slate-200 font-semibold text-slate-600 hover:border-green-300 hover:bg-green-50 hover:text-[#0B1F3A]"
              >
                Sair
              </Button>
            </div>
          )}

          {!user && !authPending && (
            <div className="flex items-center gap-4">
              <Link to="/login" className={navLinkClass("/login")}>
                Entrar
              </Link>
              <Link 
                to="/register" 
                className="rounded-full bg-green-600 px-5 py-2.5 font-bold text-white shadow-[0_8px_20px_rgba(22,163,74,0.28)] transition-colors hover:bg-green-700"
              >
                Criar conta
              </Link>
            </div>
          )}
        </div>
      </div>
    </nav>
  );
};

export default NavBar;
