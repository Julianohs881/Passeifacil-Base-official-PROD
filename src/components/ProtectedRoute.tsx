import { useState, useEffect } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { Button } from "@/components/ui/button";
import { AlertCircle } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

type ProtectedRouteProps = {
  children: React.ReactNode;
};

const ProtectedRoute: React.FC<ProtectedRouteProps> = ({ children }) => {
  const { user, loading, userProfile, signOut, updateUserProfile, isAdmin, isProfileLoaded } = useAuth();
  const location = useLocation();
  const [loadingTimeout, setLoadingTimeout] = useState(false);
  const [profileRefreshed, setProfileRefreshed] = useState(false);





  // Set timeout to show emergency logout if loading takes too long
  useEffect(() => {
    // Only set timeout if we're in a loading state
    if (loading) {
      const timer = setTimeout(() => {
        setLoadingTimeout(true);
      }, 5000); // Show emergency logout after 5 seconds of loading
      
      return () => clearTimeout(timer);
    }
  }, [loading]);

  // OTIMIZADO: Só faz refresh uma vez por sessão de rota
  useEffect(() => {
    const refreshProfile = async () => {
      if (user && !loading && !profileRefreshed) {
        setProfileRefreshed(true);
        try {
          console.log("ProtectedRoute: Refreshing user profile (once per route)");
          await updateUserProfile();
          console.log("ProtectedRoute: Profile refresh complete");
        } catch (error) {
          console.error("ProtectedRoute: Error refreshing profile:", error);
        }
      }
    };
    
    refreshProfile();
  }, [user, loading, updateUserProfile, profileRefreshed]);

  const handleEmergencyLogout = async () => {
    try {
      await signOut();
      window.location.href = "/login";
    } catch (error) {
      console.error("Erro ao fazer logout de emergência:", error);
      // Force reload to login page as last resort
      window.location.href = "/login";
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen p-4">
        <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-green-500 mb-4"></div>
        <p className="text-gray-600">Carregando...</p>
        
        {loadingTimeout && (
          <Alert variant="warning" className="mt-6 border-amber-200 bg-amber-50 max-w-md">
            <AlertCircle className="h-4 w-4 text-amber-700" />
            <AlertTitle className="text-amber-700">Está demorando mais que o normal</AlertTitle>
            <AlertDescription className="text-amber-700">
              Parece que estamos tendo dificuldades para carregar seus dados. 
              Você pode tentar novamente ou sair e fazer login novamente.
            </AlertDescription>
            <div className="mt-3 flex justify-center">
              <Button 
                variant="outline" 
                onClick={handleEmergencyLogout}
                className="border-amber-500 text-amber-700 hover:bg-amber-100"
              >
                Sair e voltar para login
              </Button>
            </div>
          </Alert>
        )}
      </div>
    );
  }

  if (!user) {
    // Sem explicar, a pessoa caia no cadastro/login sem saber por
    // que (ex.: link do Estudo Inteligente) e perdia o destino.
    const destino = `${location.pathname}${location.search}`;
    const ehEstudo = location.pathname.startsWith("/estudo-inteligente/");
    const para = ehEstudo
      ? `/register?motivo=estudo-inteligente&retorno=${encodeURIComponent(destino)}`
      : `/login?retorno=${encodeURIComponent(destino)}`;
    return <Navigate to={para} replace state={{ from: destino, motivo: ehEstudo ? "estudo-inteligente" : "" }} />;
  }

  const isAdminRoute =
    location.pathname === '/admin' || location.pathname.startsWith('/admin/');

  // Admin não depende de assinatura. Sem esta exceção, o dono logado
  // (has_access=false no perfil) clicava em qualquer item do menu
  // Admin e caía em /subscription. Enquanto perfil/admin não
  // carregaram, espera em vez de decidir com dado incompleto.
  if (isAdminRoute && !isProfileLoaded) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen p-4">
        <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-green-500 mb-4"></div>
        <p className="text-gray-600">Carregando...</p>
      </div>
    );
  }
  if (isAdmin) {
    return <>{children}</>;
  }
  
  // Log user profile for debugging purposes
  console.log("ProtectedRoute checking user access:", {
    userId: user.id,
    plan: userProfile?.plan,
    has_access: userProfile?.has_access,
    manual_access: userProfile?.manual_access,
    subscription_status: userProfile?.subscription_status
  });
  
  // Check if user has access based on profile fields
  if (userProfile) {
    // Rotas do aluno gratuito logado: criar quiz com IA, treinar,
    // Desafios/duelo (assistir, torcer, palpitar e testes grátis),
    // revisão e perfil. A trava Premium fica dentro de cada tela/RPC.
    // Sem /desafios aqui, clicar em Desafios na assinatura piscava e
    // voltava para /subscription.
    const allowedRoutesForFree = ['/quizzes', '/desafios', '/profile', '/revisao', '/subscription'];
    const allowedPrefixesForFree = ['/quizzes/', '/quiz/', '/duelo/'];
    const isAllowedForFree =
      allowedRoutesForFree.includes(location.pathname) ||
      allowedPrefixesForFree.some((prefix) => location.pathname.startsWith(prefix));

    // Primary check: if has_access is explicitly false, redirect to subscription page
    // But only if we're not on an allowed route for free users
    if (userProfile.has_access === false && 
        !isAllowedForFree) {
      console.log("User does not have subscription access, redirecting to subscription page");
      return <Navigate to="/subscription" replace />;
    }
    
    // Secondary check: if manual_access is explicitly false and no has_access,
    // AND the plan is not pro or assinante, redirect to subscription
    // But only if we're not on an allowed route for free users
    if (userProfile.has_access !== true &&
        userProfile.manual_access !== true &&
        userProfile.plan !== 'pro' && 
        userProfile.plan !== 'assinante' &&
        !isAllowedForFree) {
      console.log("User has no subscription access rights, redirecting to subscription page");
      return <Navigate to="/subscription" replace />;
    }
  }

  return <>{children}</>;
};

export default ProtectedRoute;

