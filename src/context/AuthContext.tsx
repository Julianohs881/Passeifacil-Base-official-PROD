import React, { createContext, useState, useEffect, useContext, useRef } from 'react';
import { Session } from '@supabase/supabase-js';
import { supabase } from '../integrations/supabase/client';
import { UserProfile, UserPlan } from '../types';
import { useSubscriptionState } from '../hooks/useSubscriptionState';
import { fetchAmIAdmin, isOwnerEmail } from '../lib/appAdmin';
import { currentAIMonthKey, getMonthlyAIUsage } from '../lib/aiUsage';
import { CommunityPoints, fetchMyCommunityPoints } from '../lib/communityPoints';
import { recordUsageEvent } from '../lib/usageTracking';

// Create the AuthContext
const AuthContext = createContext<any | undefined>(undefined);

// Hook to use the AuthContext
export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
};

// AuthProvider component with enhanced functionality
const AuthProvider = ({ children }: { children: React.ReactNode }) => {
  const [user, setUser] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [profileError, setProfileError] = useState<Error | null>(null);
  const [isProfileLoaded, setIsProfileLoaded] = useState(false);
  // Administrador tem acesso total sem assinatura. O dono (Juliano) é
  // admin permanente pelo e-mail; os outros admins vêm do banco.
  const [isAdmin, setIsAdmin] = useState(false);
  // Pontos da Comunidade e liberação temporária trocada por pontos.
  // Quem decide saldo e prazo é o banco; aqui só guardamos o retorno.
  const [communityPoints, setCommunityPoints] = useState<CommunityPoints | null>(null);
  const hasInitialized = useRef(false);
  const lastProfileCheck = useRef<number>(0);
  const profileCache = useRef<{ [key: string]: { profile: UserProfile, timestamp: number } }>({});
  
  const { subscriptionState, canVerify, debouncedAction, resetState } = useSubscriptionState();

  // Cache duration - 1 minute
  const CACHE_DURATION = 60 * 1000;

  // Função otimizada para verificar status PRO
  const checkProStatus = (profile: UserProfile): boolean => {
    // Um usuário é PRO se tiver o plano 'pro' ou 'assinante' OU acesso manual explícito
    if (profile.plan === 'pro' || profile.plan === 'assinante' || profile.manual_access === true) {
        // Se tiver data de expiração, verificar se não expirou
        if (profile.subscription_end_date) {
            return new Date(profile.subscription_end_date) > new Date();
        }
        // Se não tiver data de expiração ou se a data ainda é válida, é PRO
        return true;
    }

    // Em todos os outros casos (plano 'gratuito', 'sem assinatura', etc. sem manual_access=true), não é PRO
    return false;
  };

  const refreshCommunityPoints = async () => {
    const points = await fetchMyCommunityPoints();
    setCommunityPoints(points);
    return points;
  };

  // Atualize a assinatura de loadUserProfile para aceitar email
  const loadUserProfile = async (userId: string, userEmail?: string) => {
    try {
      // Verifica cache primeiro
      const cached = profileCache.current[userId];
      if (cached && Date.now() - cached.timestamp < CACHE_DURATION) {
        setUserProfile(cached.profile);
        setIsProfileLoaded(true);
        refreshCommunityPoints();
        return;
      }

      // Evita múltiplas chamadas em sequência
      const now = Date.now();
      if (now - lastProfileCheck.current < 2000) { // Reduzido para 2 segundos
        return;
      }
      lastProfileCheck.current = now;

      // Busca apenas os campos necessários. Se a coluna do mês do
      // limite de IA ainda não existir neste ambiente (migration não
      // aplicada), busca sem ela e marca o perfil: nesse intervalo
      // vale o contador antigo, sem travar nem liberar ninguém.
      let { data, error } = await supabase
        .from('profiles')
        .select('id, has_access, manual_access, plan, subscription_end_date, name, avatar_url, ai_questions_created, ai_questions_month, interest_areas, interest_subareas')
        .eq('id', userId)
        .single();
      let aiMonthColumnMissing = false;
      if (error && /ai_questions_month/.test(error.message || '')) {
        aiMonthColumnMissing = true;
        const fallback = await supabase
          .from('profiles')
          .select('id, has_access, manual_access, plan, subscription_end_date, name, avatar_url, ai_questions_created, interest_areas, interest_subareas')
          .eq('id', userId)
          .single();
        data = fallback.data as typeof data;
        error = fallback.error;
      }

      if (error) {
        console.error("Erro ao carregar perfil do usuário:", error);
        setProfileError(error);
        setIsProfileLoaded(true);
        return;
      }

      // Admin não depende de plano nem de data de expiração.
      setIsAdmin(await fetchAmIAdmin(userEmail));
      refreshCommunityPoints();

      if (data) {
        const planValue = data.plan as string;
        const validPlan: UserPlan = 
          ['gratuito', 'pro', 'assinante', 'cancelado', 'sem assinatura'].includes(planValue)
            ? planValue as UserPlan
            : 'gratuito';
        const profileWithEmail: UserProfile = {
          ...data,
          plan: validPlan,
          ai_month_column_missing: aiMonthColumnMissing,
          email: user?.email || userEmail || ""
        };
        
        // Atualiza o cache
        profileCache.current[userId] = {
          profile: profileWithEmail,
          timestamp: Date.now()
        };
        
        setUserProfile(profileWithEmail);
      } else {
        setUserProfile(null);
      }
    } catch (error) {
      console.error("Erro ao carregar perfil do usuário:", error);
      setProfileError(error instanceof Error ? error : new Error(String(error)));
    } finally {
      setIsProfileLoaded(true);
    }
  };

  useEffect(() => {
    const getSession = async () => {
      try {
        setLoading(true);
        setProfileError(null);
        // Tenta obter a sessão do cache primeiro
        const cachedSession = localStorage.getItem('supabase.auth.token');
        if (cachedSession) {
          const { data: { session } } = await supabase.auth.getSession();
          if (session) {
            setUser(session.user);
            loadUserProfile(session.user.id, session.user.email);
            return;
          }
        }
        // Se não tem cache ou é inválido, busca nova sessão
        const { data: { session } } = await supabase.auth.getSession();
        if (session) {
          setUser(session.user);
          loadUserProfile(session.user.id, session.user.email);
        } else {
          setIsProfileLoaded(true);
        }
      } catch (error) {
        console.error("Erro ao obter sessão:", error);
        setProfileError(error instanceof Error ? error : new Error(String(error)));
        setIsProfileLoaded(true);
      } finally {
        setLoading(false);
        hasInitialized.current = true;
      }
    };

    if (!hasInitialized.current) {
      getSession();
    }

    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
      if (!hasInitialized.current && event === 'INITIAL_SESSION') {
        return;
      }
      
      if (session) {
        setUser(prevUser => prevUser?.id === session.user.id ? prevUser : session.user);
        if (event === 'SIGNED_IN' || (event === 'TOKEN_REFRESHED' && !userProfile)) {
          loadUserProfile(session.user.id, session.user.email);
        }
      } else {
        setUser(null);
        setUserProfile(null);
        setIsAdmin(false);
        setCommunityPoints(null);
        setIsProfileLoaded(true);
        resetState();
        // Limpa o cache ao fazer logout
        profileCache.current = {};
      }
    });

    return () => {
      subscription.unsubscribe();
    };
  }, []);

  // Sign In function
  const signIn = async (email: string, password: string) => {
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email,
        password
      });
      
      if (error) throw error;
    } catch (error) {
      throw error;
    }
  };
  
  // Sign Up function
  const signUp = async (email: string, password: string, name: string) => {
    try {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: {
            name: name
          }
        }
      });
      
      if (error) throw error;
      return data;
    } catch (error) {
      throw error;
    }
  };

  // Logout function with force option for emergency logout
  const signOut = async (force: boolean = false) => {
    try {
      await supabase.auth.signOut();
      setUser(null);
      setUserProfile(null);
      setCommunityPoints(null);
      setIsProfileLoaded(false);
      resetState();
    } catch (error) {
      console.error("Erro ao fazer logout:", error);
      if (force) {
        setUser(null);
        setUserProfile(null);
        setIsProfileLoaded(false);
        resetState();
        localStorage.removeItem('supabase.auth.token');
        sessionStorage.clear();
        window.location.href = "/login";
      } else {
        throw error;
      }
    } finally {
      setLoading(false);
    }
  };

  // Update user profile function - OPTIMIZED
  const updateUserProfile = async () => {
    if (!user || !canVerify()) return;
    
    // Evita múltiplas chamadas simultâneas
    if (subscriptionState.isVerifying) {
      return;
    }

    // Usa debounce para evitar múltiplas chamadas em sequência
    debouncedAction(() => loadUserProfile(user.id));
  };
  
  // Check if user is a PRO user - OPTIMIZED FUNCTION
  const isPro = () => {
    // Administrador é Premium sempre, sem pagar assinatura e sem
    // depender de plano ou data de expiração.
    if (isAdmin || isOwnerEmail(user?.email)) {
      return true;
    }
    // Premium temporário trocado por pontos da Comunidade: vale igual
    // ao Premium enquanto o prazo estiver de pé, sem mexer na
    // assinatura de quem paga.
    if (
      communityPoints?.accessUntil &&
      new Date(communityPoints.accessUntil) > new Date()
    ) {
      return true;
    }
    // Se o perfil não foi carregado ainda, retorna false
    if (!isProfileLoaded || !userProfile) {
      return false;
    }

    return checkProStatus(userProfile);
  };
  
  // Check if user has reached AI generation limit
  const hasReachedAILimit = () => {
    // Administrador cria com IA sem travar no limite de 50.
    if (isAdmin || isOwnerEmail(user?.email)) return false;
    if (!userProfile) return true;
    
    // 50 por mês civil: mês diferente do guardado é ciclo novo,
    // uso zero, sobra do mês anterior não acumula.
    return getMonthlyAIUsage(userProfile).remaining <= 0;
  };
  
  // Update AI questions count after creating a new AI question
  const updateAIQuestionsCreated = async (incrementBy: number = 1) => {
    if (!user) return;
    // Painel de uso do dono: registra a geração inclusive para admin,
    // sem guardar o conteúdo gerado.
    void recordUsageEvent(user.id, 'used_ai', 'criar_quiz', {
      quantity: incrementBy,
    });
        // Administrador tem IA ilimitada: o contador nem anda, para nunca
    // travar nem virar problema se um dia o acesso for removido.
    if (isAdmin || isOwnerEmail(user?.email)) return;

    try {
      const monthKey = currentAIMonthKey();
      const newCount = getMonthlyAIUsage(userProfile).used + incrementBy;

      let { error } = await supabase
        .from('profiles')
        .update({
          ai_questions_created: newCount,
          ai_questions_month: monthKey
        })
        .eq('id', user.id);

      // Migration do mês ainda não aplicada neste ambiente: grava só
      // o contador antigo, do jeito que era, sem quebrar a geração.
      if (error && /ai_questions_month/.test(error.message || '')) {
        const legacyCount = (userProfile?.ai_questions_created || 0) + incrementBy;
        const fallback = await supabase
          .from('profiles')
          .update({ ai_questions_created: legacyCount })
          .eq('id', user.id);
        error = fallback.error;
        if (!error && userProfile) {
          const updatedProfile = {
            ...userProfile,
            ai_questions_created: legacyCount,
            ai_month_column_missing: true
          };
          profileCache.current[user.id] = {
            profile: updatedProfile,
            timestamp: Date.now()
          };
          setUserProfile(updatedProfile);
        }
        if (error) throw error;
        await updateUserProfile();
        return;
      }

      if (error) throw error;

      if (userProfile) {
        const updatedProfile = {
          ...userProfile,
          ai_questions_created: newCount,
          ai_questions_month: monthKey,
          ai_month_column_missing: false
        };

        profileCache.current[user.id] = {
          profile: updatedProfile,
          timestamp: Date.now()
        };

        setUserProfile(updatedProfile);
      }

      await updateUserProfile();

    } catch (error) {
      console.error("Error updating AI questions count:", error);
    }
  };

  // Reset AI questions counter
  const resetAIQuestionsCount = async () => {
    if (!user) return;

    try {
      let { error } = await supabase
        .from('profiles')
        .update({
          ai_questions_created: 0,
          ai_questions_month: currentAIMonthKey()
        })
        .eq('id', user.id);
      if (error && /ai_questions_month/.test(error.message || '')) {
        const fallback = await supabase
          .from('profiles')
          .update({ ai_questions_created: 0 })
          .eq('id', user.id);
        error = fallback.error;
      }

      if (error) throw error;

      await updateUserProfile();

    } catch (error) {
      console.error("Error resetting AI questions count:", error);
    }
  };

  // Get AI usage statistics
  const getAIUsageStats = () => {
    if (isAdmin || isOwnerEmail(user?.email)) {
      return { used: 0, limit: Infinity, remaining: Infinity, percentUsed: 0, renewsAtLabel: '' };
    }
    const usage = getMonthlyAIUsage(userProfile);
    return {
      used: usage.used,
      limit: usage.limit,
      remaining: usage.remaining,
      percentUsed: usage.percentUsed,
      renewsAtLabel: usage.renewsAtLabel
    };
  };

  // Update profile data function (name, avatar)
  const updateProfile = async (data: { name?: string, avatarUrl?: string }) => {
    if (!user) return false;
    
    try {
      const updates: any = {};
      
      if (data.name !== undefined) {
        updates.name = data.name;
      }
      
      if (data.avatarUrl !== undefined) {
        updates.avatar_url = data.avatarUrl;
      }
      
      const { error } = await supabase
        .from('profiles')
        .update(updates)
        .eq('id', user.id);
        
      if (error) throw error;
      
      await updateUserProfile();
      return true;
      
    } catch (error) {
      console.error("Error updating profile:", error);
      return false;
    }
  };

  // Helper function to determine if upgrade UI should be shown
  const shouldShowUpgradeUI = () => {
    return isProfileLoaded && !isPro();
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        userProfile,
        profileError,
        isProfileLoaded,
        updateUserProfile,
        signOut,
        signIn,
        signUp,
        isPro,
        isAdmin: isAdmin || isOwnerEmail(user?.email),
        communityPoints,
        refreshCommunityPoints,
        hasPointsAccess: !!(
          communityPoints?.accessUntil &&
          new Date(communityPoints.accessUntil) > new Date()
        ),
        isOwner: isOwnerEmail(user?.email),
        shouldShowUpgradeUI,
        hasReachedAILimit,
        updateAIQuestionsCreated,
        updateProfile,
        getAIUsageStats,
        resetAIQuestionsCount
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export { AuthProvider, AuthContext };
