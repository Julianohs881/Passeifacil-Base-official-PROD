import { BrowserRouter as Router, Route, Routes, Navigate, useNavigate, useLocation } from "react-router-dom";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { Toaster } from "@/components/ui/toaster";
import Landing from "./pages/Landing";
import Home from "@/pages/Home";
import Login from "./pages/Login";
import Register from "./pages/Register";
import Quiz from "./pages/Quiz";
import SmartStudy from "./pages/SmartStudy";
import Explore from "./pages/Explore";
import QuestionDetail from "./pages/QuestionDetail";
import CommunityAdmin from "./pages/CommunityAdmin";
import AdminImport from "./pages/AdminImport";
import AdminQuestionBank from "./pages/AdminQuestionBank";
import AdminExamSubmissions from "./pages/AdminExamSubmissions";
import OwnerUsage from "./pages/OwnerUsage";
import AdminQueues from "./pages/AdminQueues";
import Desafios from "./pages/Desafios";
import Duel from "./pages/Duel";
import DuelSpectator from "./pages/DuelSpectator";
import Review from "./pages/Review";
import NotFound from "./pages/NotFound";
import UserProfile from "./pages/UserProfile";
import Subscription from "./pages/Subscription"; 
import ProtectedRoute from "./components/ProtectedRoute";
import NavBar from "./components/NavBar";
import MobileBottomNav from "./components/MobileBottomNav";
import UsageTracker from "./components/UsageTracker";
import DuelChallengeNotice from "./components/Gamification/DuelChallengeNotice";
import WelcomeVideoModal from "./components/WelcomeVideoModal";
import GuidedTour from "./components/GuidedTour";
import ErrorBoundary from "./components/ErrorBoundary";
import CreateQuiz from "./pages/CreateQuiz";
import FlashcardsPage from "./pages/Flashcards";
import AuthCallback from "./pages/AuthCallback";
import ForgotPassword from "./pages/ForgotPassword";
import ResetPassword from "./pages/ResetPassword";
import { Sobre, Contato, Termos, Privacidade } from "./pages/Institucional";
import { useEffect, useRef } from "react";
import { initAnalytics, trackPageView } from "./lib/analytics";
import { useStripeSubscription } from "./hooks/useStripeSubscription";

// Redireciona para quizzes se já estiver logado
const AuthRedirect = ({ children }: { children: React.ReactNode }) => {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-green-500"></div>
      </div>
    );
  }
  
  if (user) return <Navigate to="/quizzes" replace />;
  return <>{children}</>;
};

// Verifica assinatura ao carregar o app - OTIMIZADO - só roda em páginas protegidas
const SubscriptionVerifier = () => {
  const { user, updateUserProfile, userProfile, isAdmin, hasPointsAccess, loading, isProfileLoaded } = useAuth();
  const { verifySubscriptionStatus } = useStripeSubscription();
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    // Não executa em páginas de auth ou públicas
    const authPages = ['/login', '/register', '/', '/subscription', '/success', '/cancel', '/sobre', '/contato', '/termos', '/privacidade'];
    // Comunidade é leitura pública: visitante e aluno gratuito leem as
    // perguntas sem serem empurrados para a assinatura.
    // Desafios/arquibancada: todo aluno logado assiste, torce e palpita.
    // Jogar duelo é Premium e a trava fica na tela/RPC, sem empurrar
    // quem só veio assistir para a assinatura.
    // Aluno gratuito logado usa Meus quizzes/Criar com IA, treino,
    // Desafios/duelo, revisão e perfil; Premium é travado na tela/RPC.
    const freeRoutes = ['/quizzes', '/desafios', '/profile', '/revisao'];
    const freePrefixes = ['/explore', '/quizzes/', '/quiz/', '/duelo/'];
    if (authPages.includes(location.pathname)
        || freeRoutes.includes(location.pathname)
        || freePrefixes.some((prefix) => location.pathname.startsWith(prefix))
        || location.pathname === '/admin'
        || location.pathname.startsWith('/admin/')) {
      return;
    }

    const checkSubscription = async () => {
      if (loading || (user && !isProfileLoaded)) return;
      // Administrador tem acesso total sem assinatura: nunca é empurrado
      // para a página de assinatura, mesmo sem has_access no perfil.
      if (isAdmin) return;
      // Premium temporário por pontos da Comunidade também não é
      // empurrado para a assinatura enquanto o prazo valer.
      if (hasPointsAccess) return;
      if (user) {
        try {
          // Só redireciona se já sabemos que não tem acesso
          if (window.location.pathname === '/subscription') return;

          // Só verifica se tem certeza que não tem acesso
          if (userProfile && typeof userProfile.has_access === 'boolean' && userProfile.has_access === false) {
            navigate("/subscription");
            return;
          }

          // Reduzir verificações automáticas - só verifica se não temos dados ou em casos específicos
          const lastVerificationError = sessionStorage.getItem("verification_error_timestamp");
          if (lastVerificationError) {
            const errorTime = parseInt(lastVerificationError, 10);
            const currentTime = Date.now();
            // Aumentar tempo entre tentativas para 2 minutos
            if ((currentTime - errorTime) < 120000) {
              return;
            } else {
              sessionStorage.removeItem("verification_error_timestamp");
            }
          }

          // Só verificar se realmente não temos dados de assinatura ou se explicitamente não tem acesso
          if (!userProfile || userProfile.has_access === false) {
            const result = await verifySubscriptionStatus();
            if (result.success) {
              await updateUserProfile();
              if (!result.has_access) {
                navigate("/subscription");
              }
            }
          }
        } catch (error) {
          sessionStorage.setItem("verification_error_timestamp", Date.now().toString());
        }
      }
    };
    
    // Só executa uma vez quando o usuário muda, não toda vez que userProfile muda
    checkSubscription();
  }, [user?.id, isAdmin, hasPointsAccess, loading, isProfileLoaded, location.pathname, navigate, updateUserProfile, verifySubscriptionStatus]); // Removido userProfile das dependências

  return null;
};

// Depois do login ou do cadastro, volta para a pergunta que a pessoa estava
// lendo quando tentou participar (chave gravada pelo convite de login).
const ReturnAfterLogin = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    if (!user) return;
    let target: string | null = null;
    try {
      target = sessionStorage.getItem("pf_retorno_apos_login");
    } catch {
      target = null;
    }
    let premiumIntent = false;
    try {
      premiumIntent = sessionStorage.getItem("pf_assinar_apos_cadastro") === "1";
    } catch {
      premiumIntent = false;
    }
    if (premiumIntent && ["/quizzes", "/login", "/register", "/auth/callback"].includes(location.pathname)) {
      try { sessionStorage.removeItem("pf_assinar_apos_cadastro"); } catch { /* segue */ }
      navigate("/subscription", { replace: true });
      return;
    }
    if (!target || !target.startsWith("/") || target.startsWith("//")) return;
    if (["/quizzes", "/login", "/register", "/auth/callback"].includes(location.pathname)) {
      try {
        sessionStorage.removeItem("pf_retorno_apos_login");
      } catch {
        // segue sem limpar
      }
      navigate(target, { replace: true });
    }
  }, [user, location.pathname, navigate]);

  return null;
};

/** Título da aba do navegador por página. */
const PageTitle = () => {
  const location = useLocation();
  useEffect(() => {
    const path = location.pathname;
    const tab = new URLSearchParams(location.search).get("aba");
    const titles: Record<string, string> = {
      "/": "Passei Fácil · Estude com quizzes da comunidade",
      "/login": "Entrar · Passei Fácil",
      "/register": "Criar conta · Passei Fácil",
      "/quizzes": "Estudar · Passei Fácil",
      "/quizzes/new": "Criar quiz · Passei Fácil",
      "/desafios": "Desafios e duelos · Passei Fácil",
      "/revisao": "Revisão das erradas · Passei Fácil",
      "/admin/banco-questoes": "Banco de questões · Admin Passei Fácil",
      "/admin/provas-enviadas": "Provas enviadas · Admin Passei Fácil",
      "/profile": "Meu perfil · Passei Fácil",
      "/subscription": "Assinatura Premium · Passei Fácil",
      "/assinatura": "Assinatura Premium · Passei Fácil",
      "/sobre": "Sobre · Passei Fácil",
      "/contato": "Ajuda e suporte · Passei Fácil",
      "/admin/filas": "Suporte e revisão · Admin Passei Fácil",
      "/termos": "Termos de uso · Passei Fácil",
      "/privacidade": "Privacidade · Passei Fácil",
    };
    let title = titles[path];
    if (!title && path === "/explore") {
      title = tab === "perguntas"
        ? "Perguntas e respostas · Comunidade Passei Fácil"
         : tab === "banco"
          ? "Banco de questões · Passei Fácil"
          : tab === "mandar-questao" || tab === "mandar-prova"
            ? "Mandar prova · Passei Fácil"
          : tab === "atividades"
          ? "Atividades · Comunidade Passei Fácil"
          : "Provas da comunidade · Passei Fácil";
    }
    if (!title && path.startsWith("/explore/pergunta/")) title = "Dúvida da comunidade · Passei Fácil";
    if (!title && path.startsWith("/quiz/")) title = "Prova · Passei Fácil";
    if (!title && path.includes("/assistir")) title = "Arquibancada do duelo · Passei Fácil";
    if (!title && path.startsWith("/duelo/")) title = "Duelo · Passei Fácil";
    document.title = title || "Passei Fácil";
  }, [location.pathname, location.search]);
  return null;
};

const AnalyticsTracker = () => {
  const location = useLocation();
  const ultima = useRef("");
  useEffect(() => {
    initAnalytics();
    const path = location.pathname;
    if (ultima.current === path) return;
    ultima.current = path;
    trackPageView(path);
  }, [location.pathname]);
  return null;
};

// Troca de rota comeca no topo (antes a rolagem da pagina
// anterior era herdada: clicar em Estudo Inteligente no meio da
// landing abria o cadastro ja rolado). Com hash (/#planos),
// rola ate a secao depois que ela monta.
const ScrollManager = () => {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    if (hash) {
      const id = decodeURIComponent(hash.slice(1));
      const tentar = (n: number) => {
        const el = document.getElementById(id);
        if (el) { el.scrollIntoView({ behavior: "smooth", block: "start" }); return; }
        if (n < 10) window.setTimeout(() => tentar(n + 1), 60);
      };
      tentar(0);
      return;
    }
    window.scrollTo({ top: 0, left: 0, behavior: "instant" as ScrollBehavior });
  }, [pathname, hash]);
  return null;
};

function AppContent() {
  const { pathname } = useLocation();
  const { user, loading } = useAuth();
  // Respiro inferior so quando a barra inferior realmente aparece
  // (mesma regra do MobileBottomNav). Antes so quiz/estudo
  // tiravam o respiro: landing, login, cadastro, duelo, admin e
  // visitante deslogado ficavam com 84px mortos no fim da pagina.
  const barraOculta =
    loading || !user ||
    ["/", "/login", "/register", "/forgot-password", "/reset-password"].includes(pathname) ||
    ["/quiz/", "/estudo-inteligente/", "/duelo/", "/admin/", "/auth/"].some((p) => pathname.startsWith(p));
  const semBarraInferior = barraOculta;
  return (
    <div className="min-h-screen bg-[#F6F8FB]">
      <NavBar />
      <ScrollManager />
      <PageTitle />
      <UsageTracker />
      <AnalyticsTracker />
      <SubscriptionVerifier />
      <ReturnAfterLogin />
      <ErrorBoundary fallback={null}><DuelChallengeNotice /></ErrorBoundary>
      <WelcomeVideoModal />
      <ErrorBoundary fallback={null}><GuidedTour /></ErrorBoundary>
      {/* Respiro inferior no celular para a barra de acessos não cobrir o fim do conteúdo */}
      <main className={`${semBarraInferior ? "pb-0" : "pb-[calc(84px+env(safe-area-inset-bottom))]"} pt-[72px] md:pb-0`}>
        <ErrorBoundary>
        <Routes>
          {/* Rotas públicas */}
          <Route path="/" element={<AuthRedirect><Landing /></AuthRedirect>} />
          <Route 
            path="/login" 
            element={
              <AuthRedirect>
                <Login />
              </AuthRedirect>
            }
          />
          <Route 
            path="/register" 
            element={
              <AuthRedirect>
                <Register />
              </AuthRedirect>
            }
          />
          <Route path="/auth/callback" element={<AuthCallback />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/sobre" element={<Sobre />} />
          <Route path="/contato" element={<Contato />} />
          <Route path="/termos" element={<Termos />} />
          <Route path="/privacidade" element={<Privacidade />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          
          {/* Página de assinatura - aberta */}
          <Route path="/subscription" element={<Subscription />} />
          <Route path="/assinatura" element={<Navigate to="/subscription" replace />} />
          <Route path="/success" element={<Subscription />} />
          <Route path="/cancel" element={<Subscription />} />

          {/* Rotas protegidas */}
          <Route 
            path="/quizzes" 
            element={
              <ProtectedRoute>
                <Home />
              </ProtectedRoute>
            }
          />
          <Route 
            path="/quiz/:id" 
            element={
              <ProtectedRoute>
                <Quiz />
              </ProtectedRoute>
            }
          />
          {/* Gerar mais 25: outro quiz em tela cheia com as 25 sorteadas */}
          <Route
            path="/quiz/:id/mais-25/:sessionId"
            element={
              <ProtectedRoute>
                <Quiz />
              </ProtectedRoute>
            }
          />
          <Route path="/flashcards/:quizId" element={<ProtectedRoute><FlashcardsPage /></ProtectedRoute>} />
          <Route path="/estudo-inteligente/:quizId" element={<ProtectedRoute><SmartStudy /></ProtectedRoute>} />
          <Route path="/desafios" element={<ProtectedRoute><Desafios /></ProtectedRoute>} />
          <Route path="/duelo/:id" element={<ProtectedRoute><Duel /></ProtectedRoute>} />
          <Route path="/duelo/:id/assistir" element={<ProtectedRoute><DuelSpectator /></ProtectedRoute>} />
          <Route path="/revisao" element={<ProtectedRoute><Review /></ProtectedRoute>} />
          <Route 
            path="/quizzes/new" 
            element={
              <ProtectedRoute>
                <CreateQuiz />
              </ProtectedRoute>
            }
          />
          <Route 
            path="/quizzes/:quizId/edit"
            element={
              <ProtectedRoute>
                <CreateQuiz />
              </ProtectedRoute>
            }
          />
          <Route 
            path="/profile" 
            element={
              <ProtectedRoute>
                <UserProfile />
              </ProtectedRoute>
            }
          />
          {/* Comunidade: leitura pública das perguntas e respostas.
              Provas e Atividades pedem login dentro da própria página. */}
          <Route
            path="/explore"
            element={<Explore />}
          />
          <Route
            path="/admin" element={<Navigate to="/admin/banco-questoes" replace />} /><Route path="/admin/analytics" element={<Navigate to="/admin/uso" replace />} /><Route path="/admin/usage" element={<Navigate to="/admin/uso" replace />} /><Route path="/admin/import" element={<Navigate to="/admin/importar" replace />} /><Route path="/admin/importar-questoes" element={<Navigate to="/admin/importar" replace />} /><Route path="/admin/questions" element={<Navigate to="/admin/banco-questoes" replace />} /><Route path="/admin/provas" element={<Navigate to="/admin/provas-enviadas" replace />} /><Route path="/admin/comunidade"
            element={
              <ProtectedRoute>
                <CommunityAdmin />
              </ProtectedRoute>
            }
          />
          {/* Importação de questões em lote: só administrador, a própria
              página barra quem não é admin. */}
          <Route
            path="/admin/importar"
            element={
              <ProtectedRoute>
                <AdminImport />
              </ProtectedRoute>
            }
          />
          {/* Banco forte: fila de revisão, etiquetas e duplicadas, só admin/editor. */}
          <Route
            path="/admin/banco-questoes"
            element={
              <ProtectedRoute>
                <AdminQuestionBank />
              </ProtectedRoute>
            }
          />
          {/* Provas enviadas pelos alunos: fila de revisão, só admin/editor. */}
          <Route
            path="/admin/provas-enviadas"
            element={
              <ProtectedRoute>
                <AdminExamSubmissions />
              </ProtectedRoute>
            }
          />
          {/* Suporte e revisão: Admin vê tudo, especialista a matéria dele, trava no banco. */}
          <Route
            path="/admin/filas"
            element={
              <ProtectedRoute>
                <AdminQueues />
              </ProtectedRoute>
            }
          />
          {/* Painel de uso: só o dono, trava também no banco. */}
          <Route
            path="/admin/uso"
            element={
              <ProtectedRoute>
                <OwnerUsage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/explore/pergunta/:id"
            element={<QuestionDetail />}
          />
          {/* 404 */}
          <Route path="*" element={<NotFound />} />
        </Routes>
        </ErrorBoundary>
      </main>
      <MobileBottomNav />
      <Toaster />
    </div>
  );
}

function App() {
  return (
    <AuthProvider>
      <Router>
        <AppContent />
      </Router>
    </AuthProvider>
  );
}

export default App;
