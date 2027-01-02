import React, { createContext, useState, useEffect, useContext, useRef } from 'react';
import { Session } from '@supabase/supabase-js';
import { supabase } from '../integrations/supabase/client';
import { UserProfile, UserPlan } from '../types';
import { useSubscriptionState } from '../hooks/useSubscriptionState';
import { fetchAmIAdmin, isOwnerEmail } from '../lib/appAdmin';
import { getMonthlyAIUsage } from '../lib/aiUsage';
import { CommunityPoints, fetchMyCommunityPoints } from '../lib/communityPoints';
import { recordUsageEvent } from '../lib/usageTracking';
import { getFirstTouch, trackEvent } from '../lib/analytics';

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
  const initialSessionResolved = useRef(false);
  const lastProfileLoad = useRef<{ userId: string; at: number } | null>(null);
  const lastProfileCheck = useRef<number>(0);
  const profileCache = useRef<{ [key: string]: { profile: UserProfile, timestamp: number } }>({});
  const userRef = useRef<any | null>(null);
  const profileSeq = useRef(0);
  const lastForcedRefresh = useRef(0);
  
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
  const loadUserProfile = async (userId: string, userEmail?: string, force = false): Promise<{ profile: UserProfile | null; admin: boolean } | null> => {
    const seq = ++profileSeq.current;
    let completed = false;
    try {
      // Verifica cache primeiro
      const cached = profileCache.current[userId];
      if (!force && cached && Date.now() - cached.timestamp < CACHE_DURATION) {
        // Admin/editor (ex.: luan) conta como Premium: confere antes
        // de liberar a tela, senao os botoes piscam "Premium" e a
        // trava aparece para quem ja tem acesso total.
        const admin = await fetchAmIAdmin(userEmail);
        if (seq !== profileSeq.current) return null;
        setIsAdmin(admin);
        setUserProfile(cached.profile);
        completed = true;
        refreshCommunityPoints();
        return { profile: cached.profile, admin };
      }

      // Evita múltiplas chamadas em sequência
      const now = Date.now();
      if (!force && now - lastProfileCheck.current < 2000) {
        return null;
      }
      lastProfileCheck.current = now;

      // Busca apenas os campos necessários. Se a coluna do mês do
      // limite de IA ainda não existir neste ambiente (migration não
      // aplicada), busca sem ela e marca o perfil: nesse intervalo
      // vale o contador antigo, sem travar nem liberar ninguém.
      let { data, error } = await supabase
        .from('profiles')
        .select('id, has_access, manual_access, plan, subscription_end_date, name, avatar_url, ai_questions_created, ai_questions_month, ai_free_trial_quizzes_used, interest_areas, interest_subareas, university, course, class_year, exam_subject')
        .eq('id', userId)
        .single();
      let aiMonthColumnMissing = false;
      if (error && /ai_questions_month|ai_free_trial_quizzes_used|university|course|class_year|exam_subject/.test(error.message || '')) {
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
        if (seq === profileSeq.current) setProfileError(error);
        completed = true;
        return null;
      }

      // Admin não depende de plano nem de data de expiração.
      const admin = await fetchAmIAdmin(userEmail);
      if (seq !== profileSeq.current) return null;
      setIsAdmin(admin);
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
        // Cadastro leve vindo do cadastro com Google: aplica uma
        // vez no perfil vazio e limpa o pendente, sem travar nada.
        try {
          const pendingRaw = localStorage.getItem('pf_cadastro_leve');
          if (pendingRaw && !profileWithEmail.university && !profileWithEmail.course && !profileWithEmail.class_year && !profileWithEmail.exam_subject) {
            const pending = JSON.parse(pendingRaw);
            const leve = {
              university: String(pending.university || '').trim() || null,
              course: String(pending.course || '').trim() || null,
              class_year: String(pending.class_year || '').trim() || null,
              exam_subject: String(pending.exam_subject || '').trim() || null,
            };
            if (leve.university || leve.course || leve.class_year || leve.exam_subject) {
              void supabase.from('profiles').update(leve).eq('id', userId);
            }
          }
          if (pendingRaw) localStorage.removeItem('pf_cadastro_leve');
        } catch { /* segue sem o cadastro leve */ }
        completed = true;
        return { profile: profileWithEmail, admin };
      }
      setUserProfile(null);
      completed = true;
      return { profile: null, admin };
    } catch (error) {
      console.error("Erro ao carregar perfil do usuário:", error);
      setProfileError(error instanceof Error ? error : new Error(String(error)));
    } finally {
      // Chamada repetida barrada pelo freio de 2s nao marca como
      // carregado: perfil/admin ainda estao a caminho e a tela nao
      // pode decidir Premium antes disso.
      if (completed) setIsProfileLoaded(true);
    }
  };

  useEffect(() => { userRef.current = user; }, [user]);

  // Sem usuario tambem e um estado carregado: isProfileLoaded
  // falso depois do logout fazia a tela esperar um perfil que
  // nunca vem.
  const clearAuthState = () => {
    profileSeq.current++;
    userRef.current = null;
    lastProfileLoad.current = null;
    setUser(null);
    setUserProfile(null);
    setIsAdmin(false);
    setCommunityPoints(null);
    setIsProfileLoaded(true);
    resetState();
    profileCache.current = {};
  };

  // Ponto unico para sessao vinda do INITIAL_SESSION, do
  // SIGNED_IN ou do getSession inicial. Antes o INITIAL_SESSION
  // era descartado quando chegava antes do getSession terminar:
  // se o getSession voltava nulo (troca do codigo do Google ainda
  // em andamento), ninguem mais avisava e a pessoa ficava
  // deslogada com sessao valida guardada.
  const applySession = (session: Session | null, event: string, deferProfileLoad = false) => {
    if (!session) {
      if (event === 'INITIAL_SESSION' || event === 'SIGNED_OUT') {
        clearAuthState();
      }
      return;
    }
    const switched = !!userRef.current && userRef.current.id !== session.user.id;
    if (switched) {
      // Troca de conta (Juliano -> Luan): perfil/admin da conta
      // anterior não podem decidir Premium da nova nem por um instante.
      profileSeq.current++;
      setUserProfile(null);
      setIsAdmin(false);
      setCommunityPoints(null);
      setIsProfileLoaded(false);
    }
    userRef.current = session.user;
    setUser(prevUser => prevUser?.id === session.user.id ? prevUser : session.user);

    const shouldLoadProfile =
      switched || event === 'INITIAL_SESSION' || event === 'SIGNED_IN' || event === 'USER_UPDATED';
    if (!shouldLoadProfile) return;
    // INITIAL_SESSION e getSession inicial chegam juntos para a
    // mesma pessoa: carrega o perfil uma vez so.
    const last = lastProfileLoad.current;
    if (!switched && last && last.userId === session.user.id && Date.now() - last.at < 3000) return;
    lastProfileLoad.current = { userId: session.user.id, at: Date.now() };
    if (deferProfileLoad) {
      // Nao chamar o Supabase de dentro do onAuthStateChange: a
      // biblioteca segura a trava de autenticacao durante o
      // callback e a consulta do perfil pode travar junto.
      setTimeout(() => loadUserProfile(session.user.id, session.user.email, true), 0);
    } else {
      loadUserProfile(session.user.id, session.user.email, true);
    }
  };

  // Premium/editor concedido com a página aberta (ex.: Luan liberado
  // durante o teste) só aparecia depois de recarregar: perfil vinha
  // do cache de 60s e nada buscava de novo. Ao voltar para a aba,
  // busca perfil/admin frescos, com freio para não martelar o banco.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      const current = userRef.current;
      if (!current) return;
      if (Date.now() - lastForcedRefresh.current < 10000) return;
      lastForcedRefresh.current = Date.now();
      loadUserProfile(current.id, current.email, true);
    };
    window.addEventListener('focus', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('focus', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    // Assina antes de buscar: o INITIAL_SESSION traz a sessao
    // guardada (inclusive a que acabou de voltar do Google) e
    // nao pode ser descartado.
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'INITIAL_SESSION') initialSessionResolved.current = true;
      applySession(session, event, true);
      if (event === 'INITIAL_SESSION' || event === 'SIGNED_IN' || event === 'SIGNED_OUT') {
        setLoading(false);
      }
    });

    const getSession = async () => {
      try {
        setProfileError(null);
        // A sessao guardada fica na chave padrao do Supabase
        // (sb-<projeto>-auth-token). Nao ler localStorage na mao:
        // a chave antiga conferida aqui nunca existiu, entao o
        // atalho de cache nunca funcionou. Quem sabe ler e
        // renovar a sessao e o proprio cliente.
        const { data: { session }, error } = await supabase.auth.getSession();
        if (error) throw error;
        if (session) {
          applySession(session, 'INITIAL_SESSION');
        } else if (initialSessionResolved.current) {
          clearAuthState();
        }
        // Sem sessao e sem INITIAL_SESSION ainda: quem decide e
        // o evento, para nao piscar deslogado no retorno do login.
      } catch (error) {
        console.error("Erro ao obter sessão:", error);
        setProfileError(error instanceof Error ? error : new Error(String(error)));
        setIsProfileLoaded(true);
      } finally {
        setLoading(false);
      }
    };
    getSession();

    return () => {
      subscription.unsubscribe();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
      const origem = getFirstTouch();
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: {
            name: name,
            signup_utm_source: origem.utm_source,
            signup_utm_medium: origem.utm_medium,
            signup_utm_campaign: origem.utm_campaign,
            signup_referrer: origem.referrer
          }
        }
      });

      if (error) throw error;
      trackEvent("sign_up", { metodo: "email" });
      // Origem first-touch no perfil, para o CRM. Se a sessao ainda
      // nao existe (confirmacao de e-mail), fica nos metadados acima.
      if (data.user?.id && data.session) {
        await supabase.from('profiles').update({
          signup_utm_source: origem.utm_source ?? null,
          signup_utm_medium: origem.utm_medium ?? null,
          signup_utm_campaign: origem.utm_campaign ?? null,
          signup_referrer: origem.referrer ?? null,
        }).eq('id', data.user.id);
      }
      return data;
    } catch (error) {
      throw error;
    }
  };

  // Logout function with force option for emergency logout
  const signOut = async (force: boolean = false) => {
    try {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
      // O evento SIGNED_OUT tambem limpa; limpar aqui garante o
      // estado certo mesmo se o evento demorar. isProfileLoaded
      // fica true: sem usuario, nao ha perfil para esperar.
      clearAuthState();
    } catch (error) {
      console.error("Erro ao fazer logout:", error);
      if (!force) throw error;
      // Saida de emergencia: apaga a sessao guardada na chave
      // padrao do Supabase (sb-<projeto>-auth-token) e o
      // verificador PKCE, nao uma chave inventada.
      Object.keys(localStorage)
        .filter((key) => /^sb-.*-auth-token(-code-verifier)?$/.test(key))
        .forEach((key) => localStorage.removeItem(key));
      clearAuthState();
      window.location.href = "/login";
    } finally {
      setLoading(false);
    }
  };

  // Busca perfil/admin agora, ignorando cache e freio. Devolve se a
  // pessoa pode jogar duelo (Premium, admin ou dono) já com dado fresco,
  // para o clique em Aceitar não depender de recarregar a página.
  const refreshProfile = async (): Promise<boolean> => {
    const current = userRef.current || user;
    if (!current) return false;
    lastForcedRefresh.current = Date.now();
    const result = await loadUserProfile(current.id, current.email, true);
    if (!result) return isPro();
    if (result.admin || isOwnerEmail(current.email)) return true;
    return result.profile ? checkProStatus(result.profile) : false;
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
    // Administrador cria com IA sem travar no limite mensal.
    if (isAdmin || isOwnerEmail(user?.email)) return false;
    if (!userProfile) return true;
    
    // Mês civil: mês diferente do guardado é ciclo novo,
    // uso zero, sobra do mês anterior não acumula.
    return getMonthlyAIUsage(userProfile, new Date(), isPro()).remaining <= 0;
  };
  
  // O contador mensal de IA é do servidor: a Edge Function
  // reserva e acerta a cota antes de gerar. Aqui só registramos o uso
  // no painel e recarregamos o perfil para mostrar o saldo novo, sem
  // incrementar nada pela tela (senão contaria duas vezes).
  const updateAIQuestionsCreated = async (incrementBy: number = 1) => {
    if (!user) return;
    void recordUsageEvent(user.id, 'used_ai', 'criar_quiz', {
      quantity: incrementBy,
    });
    delete profileCache.current[user.id];
    lastProfileCheck.current = 0;
    await loadUserProfile(user.id, user.email);
  };

  // Reset direto pela tela não existe mais: o contador só muda pelo
  // servidor e renova sozinho ao virar o mês.
  const resetAIQuestionsCount = async () => {
    return;
  };

  // Get AI usage statistics
  const getAIUsageStats = () => {
    if (isAdmin || isOwnerEmail(user?.email)) {
      return { used: 0, limit: Infinity, remaining: Infinity, percentUsed: 0, renewsAtLabel: '' };
    }
    const usage = getMonthlyAIUsage(userProfile, new Date(), isPro());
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

      // Avatar/nome novos aparecem no topo na hora, sem reload:
      // atualiza estado e cache antes de confirmar com o servidor.
      setUserProfile((prev) => {
        if (!prev) return prev;
        const next = { ...prev, ...updates };
        profileCache.current[user.id] = { profile: next, timestamp: Date.now() };
        return next;
      });
      await loadUserProfile(user.id, user.email, true);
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
        refreshProfile,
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
