import { BrowserRouter as Router, Route, Routes, Navigate, useNavigate, useLocation } from "react-router-dom";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { Toaster } from "@/components/ui/toaster";
import Landing from "./pages/Landing";
import Home from "@/pages/Home";
import Login from "./pages/Login";
import Register from "./pages/Register";
import Quiz from "./pages/Quiz";
import Explore from "./pages/Explore";
import QuestionDetail from "./pages/QuestionDetail";
import CommunityAdmin from "./pages/CommunityAdmin";
import AdminImport from "./pages/AdminImport";
import OwnerUsage from "./pages/OwnerUsage";
import NotFound from "./pages/NotFound";
import UserProfile from "./pages/UserProfile";
import Subscription from "./pages/Subscription"; 
import ProtectedRoute from "./components/ProtectedRoute";
import NavBar from "./components/NavBar";
import UsageTracker from "./components/UsageTracker";
import CreateQuiz from "./pages/CreateQuiz";
import AuthCallback from "./pages/AuthCallback";
import ForgotPassword from "./pages/ForgotPassword";
import ResetPassword from "./pages/ResetPassword";
import { Sobre, Contato, Termos, Privacidade } from "./pages/Institucional";
import { useEffect } from "react";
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
  const { user, updateUserProfile, userProfile, isAdmin, hasPointsAccess } = useAuth();
  const { verifySubscriptionStatus } = useStripeSubscription();
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    // Não executa em páginas de auth ou públicas
    const authPages = ['/login', '/register', '/', '/subscription', '/success', '/cancel', '/sobre', '/contato', '/termos', '/privacidade'];
    // Comunidade é leitura pública: visitante e aluno gratuito leem as
    // perguntas sem serem empurrados para a assinatura.
    if (authPages.includes(location.pathname) || location.pathname.startsWith('/explore')) {
      return;
    }

    const checkSubscription = async () => {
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
  }, [user?.id, isAdmin, hasPointsAccess, location.pathname, navigate, updateUserProfile, verifySubscriptionStatus]); // Removido userProfile das dependências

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
    if (!target || !target.startsWith("/explore")) return;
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

function AppContent() {
  return (
    <div className="min-h-screen bg-[#F6F8FB]">
      <NavBar />
      <UsageTracker />
      <SubscriptionVerifier />
      <ReturnAfterLogin />
      <main className="pt-[72px]">
        <Routes>
          {/* Rotas públicas */}
          <Route path="/" element={<Landing />} />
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
            path="/admin/comunidade"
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
      </main>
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
