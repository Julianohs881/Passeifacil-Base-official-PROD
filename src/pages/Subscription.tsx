import { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { useStripeSubscription } from "@/hooks/useStripeSubscription";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Check, Loader2, RefreshCw, AlertCircle } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import ChoosePaymentModal from '@/components/ChoosePaymentModal';
import { supabase } from '@/integrations/supabase/client';
import PasseiCharacter from '@/components/PasseiCharacters';
import { PROMOCAO_30_DIAS_ATIVA } from '@/lib/promotion';

const Subscription = () => {
  const { user, userProfile, updateUserProfile, signOut, isPro, isProfileLoaded } = useAuth();
  const { createCheckoutSession, verifySubscriptionStatus, isLoading, fixInconsistentProfile, openCustomerPortal } = useStripeSubscription();
  const { toast } = useToast();
  const navigate = useNavigate();
  
  // Estados para gerenciar verificações e erros
  const [checkingStatus, setCheckingStatus] = useState(true);
  const [maxVerificationAttempts] = useState(2); // Limite de 2 tentativas de verificação
  const [verificationAttempts, setVerificationAttempts] = useState(0);
  const [verificationError, setVerificationError] = useState<string | null>(null);
  const [isRetrying, setIsRetrying] = useState(false);
  const [shouldContinueChecking, setShouldContinueChecking] = useState(true);
  const timeoutsRef = useRef<NodeJS.Timeout[]>([]);
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [selectedPlan, setSelectedPlan] = useState<'monthly' | 'annual'>('monthly');
  const [detalhes, setDetalhes] = useState<any | null>(null);
  const [planosAbertos, setPlanosAbertos] = useState(false);
  useEffect(() => {
    if (!user) { setDetalhes(null); return; }
    let vivo = true;
    supabase.rpc('get_my_subscription_details').then(({ data, error }) => {
      if (vivo && !error) setDetalhes(data);
    });
    return () => { vivo = false; };
  }, [user?.id, userProfile?.subscription_end_date]);   const planoAbertoRef = useRef(false);    useEffect(() => {     if (planoAbertoRef.current || !user || !isProfileLoaded || isPro()) return;     const planoParam = new URLSearchParams(window.location.search).get('plano');     let planoSalvo: string | null = null;     try { planoSalvo = sessionStorage.getItem('pf_assinar_apos_cadastro'); } catch { /* segue */ }     const escolhido = (planoParam === 'premium-anual' || planoSalvo === 'anual') ? 'annual' : (planoParam === 'premium-mensal' || planoParam === 'premium' || planoSalvo === 'mensal' || planoSalvo === '1') ? 'monthly' : null;     if (!escolhido) return;     planoAbertoRef.current = true;     try { sessionStorage.removeItem('pf_assinar_apos_cadastro'); } catch { /* segue */ }     setSelectedPlan(escolhido);     setPaymentModalOpen(true);   }, [user, userProfile, isProfileLoaded]);

  useEffect(() => {
    const checkSubscriptionStatus = async () => {
      // Se não houver usuário logado, não é necessário verificar
      if (!user) {
        setCheckingStatus(false);
        return;
      }

      // Verificar se o usuário tem assinatura expirada que precisa ser atualizada
      if (userProfile && userProfile.subscription_end_date) {
        const isExpired = new Date(userProfile.subscription_end_date) <= new Date();
        
        // Se a assinatura expirou mas ainda tem has_access=true, corrigir
        if (isExpired && userProfile.has_access === true && (userProfile.plan === 'assinante' || userProfile.plan === 'pro')) {
          console.log("ASSINATURA EXPIRADA DETECTADA: Atualizando status para gratuito");
          
          toast({
            title: "Assinatura expirada",
            description: "Sua assinatura expirou. Atualizando para plano gratuito...",
            duration: 3000,
          });
          
          // Força verificação do status no Stripe para atualizar
          try {
            const result = await verifySubscriptionStatus();
            if (result.success) {
              await updateUserProfile();
              console.log("Perfil atualizado após expiração");
            }
          } catch (error) {
            console.error("Erro ao atualizar perfil expirado:", error);
          }
        }
      }
      
      // Verificar se existe um novo assinante pela sessão (retornando do checkout)
      const isNewSubscriber = sessionStorage.getItem("new_subscriber");
      
      // Determinar se devemos verificar o status da assinatura
      const shouldCheckStatus = isNewSubscriber || 
                              (userProfile && isPro()) ||
                              window.location.search.includes('subscription=') ||
                              isRetrying;
      
      // Não verificar se já atingimos o limite de tentativas ou não devemos mais continuar verificando
      if ((!shouldCheckStatus && verificationAttempts >= maxVerificationAttempts) || !shouldContinueChecking) {
        console.log("Parando verificações automáticas após tentativas máximas ou cancelamento manual");
        setCheckingStatus(false);
        return;
      }
      
      try {
        // Incrementar contador de tentativas
        setVerificationAttempts(prev => prev + 1);
        console.log(`Tentativa ${verificationAttempts + 1} de verificar status da assinatura`);
        setVerificationError(null);
        
        // Verificar manualmente o status da assinatura no Stripe
        const result = await verifySubscriptionStatus();
        console.log("Verificação de assinatura retornou:", result);
        
        // Se o usuário tem acesso após a verificação, atualizar o perfil local
        if (result.success && result.has_access) {
          await updateUserProfile();
          
          // Agora, após atualizar o perfil, verificamos se ele é PRO
          if (isPro()) {
            // Se for um novo assinante PRO, mostrar mensagem de boas-vindas
            if (isNewSubscriber) {
              toast({
                title: "Assinatura ativada com sucesso!",
                description: "Bem-vindo(a) ao Passei Fácil! Você já tem acesso completo.",
                duration: 5000,
              });
              
              sessionStorage.removeItem("new_subscriber");
              navigate("/quizzes");
              return;
            }
            
            // Se já era PRO, NÃO redirecionar automaticamente
            // Deixar o usuário ver a página de planos e gerenciar a assinatura se quiser
            // O botão "Gerenciar Assinatura" já está disponível para usuários PRO
          }
          // Se tem has_access=true mas não é PRO, não faz nada (continua na página de assinatura)
        }
        
        // Se chegamos até aqui (result.success && result.has_access é false, ou !result.success)
        // significa que não tem uma assinatura PRO ativa. Paramos a verificação
        setCheckingStatus(false);
        setIsRetrying(false);
      } catch (error) {
        console.error("Erro ao verificar status da assinatura:", error);
        
        // Armazenar a mensagem de erro para exibição
        console.error("Detalhe técnico da verificação:", error);
        const errorMessage = "Não conseguimos confirmar sua assinatura agora. Você pode continuar no plano gratuito ou tentar verificar novamente.";
        
        setVerificationError(errorMessage);
        
        // Em caso de erro na verificação, mostrar a página de assinatura após tentativas máximas
        if (verificationAttempts >= maxVerificationAttempts) {
          setCheckingStatus(false);
          setIsRetrying(false);
          setShouldContinueChecking(false); // Parar verificações automáticas após tentativas máximas
        }
      }
    };
    
    // Executar verificação inicial
    checkSubscriptionStatus();
    
    // Verificar o status a cada 5 segundos SOMENTE se:
    // 1. Estivermos na página após um checkout
    // 2. Ainda não ultrapassamos o limite de tentativas
    // 3. Não estivermos em modo de retry manual
    // 4. shouldContinueChecking for true
    const isAfterCheckout = window.location.search.includes('subscription=');
    
    let intervalId: number | undefined;
    if (isAfterCheckout && user && verificationAttempts < maxVerificationAttempts && !isRetrying && checkingStatus && shouldContinueChecking) {
      intervalId = window.setInterval(() => {
        console.log("Verificando assinatura após checkout");
        verifySubscriptionStatus().then(result => {
          if (result.success && result.has_access) {
            updateUserProfile().then(() => {
              toast({
                title: "Assinatura ativada!",
                description: "Seu acesso foi liberado com sucesso.",
                duration: 3000,
              });
              // Não redirecionar automaticamente - deixar o usuário ver a página de planos
              // Ele pode escolher o que fazer (gerenciar assinatura ou continuar)
            });
          } else {
            // Incrementar tentativas de verificação automática
            setVerificationAttempts(prev => {
              // Se já atingimos o limite de tentativas, parar verificações automáticas
              if (prev + 1 >= maxVerificationAttempts) {
                setShouldContinueChecking(false);
              }
              return prev + 1;
            });
          }
        }).catch(error => {
          console.error("Erro na verificação periódica:", error);
          // Incrementar tentativas em caso de erro
          setVerificationAttempts(prev => {
            // Se já atingimos o limite de tentativas, parar verificações automáticas
            if (prev + 1 >= maxVerificationAttempts) {
              setShouldContinueChecking(false);
            }
            return prev + 1;
          });
        });
      }, 5000);
    }
    
    return () => {
      if (intervalId) {
        console.log("Limpando intervalo de verificação automática");
        clearInterval(intervalId);
      }
      timeoutsRef.current.forEach(clearTimeout);
    };
  }, [user, userProfile, navigate, toast, updateUserProfile, verifySubscriptionStatus, verificationAttempts, maxVerificationAttempts, isRetrying, checkingStatus, shouldContinueChecking]);

  const handleSubscribe = async () => {
    if (!user) {
      navigate("/login");
      return;
    }

    // Função auxiliar para checar status e redirecionar se virar PRO
    const checkAndRedirectIfPro = async (label: string) => {
      const result = await verifySubscriptionStatus();
      if (result.success && result.has_access) {
        await updateUserProfile();
        if (isPro()) {
          toast({
            title: "Assinatura ativada!",
            description: `Seu acesso foi liberado com sucesso (${label}).`,
            duration: 4000,
          });
          navigate("/quizzes");
        }
      }
    };

    // Limpar timeouts antigos antes de adicionar novos
    timeoutsRef.current.forEach(clearTimeout);
    timeoutsRef.current = [
      setTimeout(() => checkAndRedirectIfPro('30s'), 30000),
      setTimeout(() => checkAndRedirectIfPro('1min'), 60000),
      setTimeout(() => checkAndRedirectIfPro('5min'), 300000),
    ];

    // Fluxo normal de assinatura
    try {
      const result = await createCheckoutSession();
      
      if (result.redirectToPortal) {
        toast({
          title: "Você já possui uma assinatura ativa",
          description: "Redirecionando para o perfil onde você pode gerenciar sua assinatura...",
          duration: 3000,
        });
        navigate("/profile");
        return;
      }
    } catch (error) {
      console.error("Erro ao iniciar processo de assinatura:", error);
      toast({
        variant: "destructive",
        title: "Erro",
        description: "Não foi possível iniciar o processo de assinatura. Por favor, tente novamente.",
        duration: 5000,
      });
    }
  };
  
  // Função para retry manual
  const handleRetryVerification = () => {
    setIsRetrying(true);
    setCheckingStatus(true);
    setVerificationAttempts(0);
    setVerificationError(null);
    setShouldContinueChecking(true); // Reativar verificações automáticas
  };
  
  // Função para cancelar verificação
  const handleCancelVerification = () => {
    setCheckingStatus(false);
    setShouldContinueChecking(false);
  };
  
  const handleLogout = async () => {
    try {
      await signOut();
      navigate("/login");
    } catch (error) {
      console.error("Erro ao fazer logout:", error);
      // Forçar recarregamento da página em último caso
      window.location.href = "/login";
    }
  };

  if (checkingStatus) {
    return (
      <div className="flex items-center justify-center min-h-screen p-4">
        <div className="flex flex-col items-center gap-4 max-w-md w-full">
          <Loader2 className="h-12 w-12 animate-spin text-green-600" />
          <p className="text-gray-600 text-center">Verificando status da assinatura...</p>
          
          {verificationError && (
            <Alert variant="destructive" className="mt-4 border-red-200 bg-red-50">
              <AlertCircle className="h-4 w-4" />
              <AlertTitle>Não conseguimos confirmar sua assinatura</AlertTitle>
              <AlertDescription>{verificationError}</AlertDescription>
              
              {verificationAttempts >= maxVerificationAttempts && (
                <div className="mt-3">
                  <p className="text-sm mb-2">
                    Atingimos o número máximo de tentativas automáticas. Você pode:
                  </p>
                  <div className="flex flex-col sm:flex-row gap-2 justify-center mt-2">
                    <Button 
                      variant="outline"
                      size="sm"
                      onClick={handleRetryVerification}
                      className="flex items-center gap-2"
                    >
                      <RefreshCw className="h-4 w-4" />
                      Tentar verificar novamente
                    </Button>
                    
                    <Button 
                      variant="default"
                      size="sm"
                      onClick={handleCancelVerification}
                    >
                      Continuar sem verificar
                    </Button>
                  </div>
                </div>
              )}
            </Alert>
          )}
          
          <div className="flex gap-2 mt-3">
            <Button 
              variant="outline"
              size="sm"
              onClick={handleCancelVerification}
              className="mt-3"
            >
              Cancelar verificação
            </Button>
            
            <Button 
              variant="ghost"
              size="sm"
              onClick={handleLogout}
              className="mt-3"
            >
              Sair
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const assinante = Boolean(user && isPro());
  const periodo = detalhes?.period as ('mensal' | 'anual' | null | undefined);
  const metodo = detalhes?.last_payment_method as ('pix' | 'cartao' | null | undefined);
  const emTrial = detalhes?.subscription_status === 'trialing';
  const acessoManual = Boolean(detalhes?.manual_access) && !metodo;
  const fimAcesso = detalhes?.subscription_end_date || userProfile?.subscription_end_date;
  const fmtData = (v?: string | null) => v ? new Date(v).toLocaleDateString('pt-BR') : null;
  const fmtValor = (v?: number | null) => typeof v === 'number' ? v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : null;
  const nomePlanoAtual = acessoManual ? 'Premium liberado' : periodo === 'anual' ? 'Premium anual' : periodo === 'mensal' ? 'Premium mensal' : 'Premium';
  const cancelar = () => {
    if (metodo === 'pix') {
      toast({ title: 'Pix não renova sozinho', description: `Seu Premium continua até ${fmtData(fimAcesso)}. Para cancelar, é só não pagar de novo.`, duration: 6000 });
      return;
    }
    void openCustomerPortal();
  };

  return (
    <div className="mx-auto w-full max-w-5xl bg-white px-4 pb-28 pt-4 font-sans sm:px-6 sm:pt-7 md:pb-12">
      {assinante ? (
        <section className="mx-auto mb-6 w-full max-w-3xl overflow-hidden rounded-[28px] border-2 border-[#e5e5e5] bg-white text-left shadow-[0_4px_0_#e5e5e5]" aria-label="Seu plano atual">
          <div className="border-b-2 border-[#f0f0f0] px-5 py-4 sm:px-6">
            <h1 className="font-display text-2xl font-black text-[#3d3d3d]">Seu plano atual</h1>
          </div>
          <div className="px-5 py-5 sm:px-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-display text-xl font-black text-[#46a302]">{nomePlanoAtual}</p>
                <p className="text-sm font-bold text-[#777]">{emTrial ? 'Período grátis de 30 dias no cartão' : acessoManual ? 'Acesso liberado sem cobrança registrada' : 'Assinatura ativa'}</p>
              </div>
              {!acessoManual && (
                <Button variant="outline" onClick={cancelar} disabled={isLoading} className="h-11 rounded-full border-2 border-[#e5e5e5] px-5 font-black text-[#4b4b4b] shadow-[0_3px_0_#e5e5e5] hover:bg-[#fff7f7] hover:text-red-600">
                  Cancelar assinatura
                </Button>
              )}
            </div>
            {/* Campo sem dado nao aparece: nada de "sem registro"
                na tela do assinante. */}
            <dl className="mt-5 space-y-3 text-sm sm:text-base">
              {(acessoManual || fmtValor(detalhes?.last_payment_amount)) && (
                <div className="flex items-baseline justify-between gap-4"><dt className="font-bold text-[#777]">Preço da assinatura</dt><dd className="font-black text-[#3d3d3d]">{acessoManual ? 'sem cobrança' : fmtValor(detalhes?.last_payment_amount)}</dd></div>
              )}
              {(periodo === 'anual' || periodo === 'mensal') && (
                <div className="flex items-baseline justify-between gap-4"><dt className="font-bold text-[#777]">Frequência de pagamento</dt><dd className="font-black text-[#3d3d3d]">{periodo === 'anual' ? 'Anual' : 'Mensal'}</dd></div>
              )}
              {fmtData(fimAcesso) && (
                <div className="flex items-baseline justify-between gap-4"><dt className="font-bold text-[#777]">{metodo === 'pix' ? 'Vencimento do acesso' : 'Próximo pagamento'}</dt><dd className="font-black text-[#3d3d3d]">{fmtData(fimAcesso)}</dd></div>
              )}
            </dl>
          </div>
          {(metodo || emTrial || detalhes?.has_stripe_customer) && (
          <div className="border-t-2 border-[#f0f0f0] px-5 py-5 sm:px-6">
            <h2 className="font-display text-lg font-black text-[#3d3d3d]">Sua forma de pagamento</h2>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <p className="font-bold text-[#4b4b4b]">
                {metodo === 'pix' ? 'Pix · não renova sozinho' : detalhes?.card_masked ? `Cartão ${detalhes.card_masked}` : 'Cartão'}
              </p>
              {(metodo === 'cartao' || emTrial || detalhes?.has_stripe_customer) && (
                <Button variant="outline" onClick={() => void openCustomerPortal()} disabled={isLoading} className="h-11 rounded-full border-2 border-[#e5e5e5] px-5 font-black text-[#46a302] shadow-[0_3px_0_#e5e5e5] hover:bg-[#f7fff0]">
                  Atualizar pagamento
                </Button>
              )}
            </div>
            <p className="mt-4 text-sm font-semibold leading-relaxed text-[#777]">
              {metodo === 'pix'
                ? 'No Pix não tem renovação automática: cancelando, é só não pagar de novo e seu Premium continua até o fim do período já pago.'
                : 'Caso deseje cancelar, você ainda terá acesso ao Premium até o fim do período da sua assinatura atual, e sua assinatura não será renovada.'}
              {emTrial ? ' Cancelando antes do fim dos 30 dias grátis, não cobra nada.' : ''}
            </p>
          </div>
          )}
          <div className="border-t-2 border-[#f0f0f0] px-5 py-4 sm:px-6">
            <button type="button" onClick={() => setPlanosAbertos((v) => !v)} aria-expanded={planosAbertos} className="text-sm font-black text-[#46a302] underline decoration-2 underline-offset-4 hover:text-[#3d8f02]">
              {planosAbertos ? 'Fechar planos' : 'Quer trocar de plano?'}
            </button>
          </div>
        </section>
      ) : (
      <div className="mb-4 flex flex-col items-center text-center">
        <span aria-hidden="true"><PasseiCharacter variant="plan" bodyColor="#58cc02" className="h-16 w-16 sm:h-20 sm:w-20" label="" /></span>
        <span className="mb-2 inline-flex rounded-full bg-[#d7ffb8] px-3 py-1 text-[11px] font-black tracking-wide text-[#46a302]">Planos</span>
        <h1 className="font-display text-[30px] font-black leading-none text-[#58CC02] sm:text-4xl">Assinatura Passei Fácil</h1>
        <p className="mt-2 max-w-md text-sm font-bold leading-snug text-[#777] sm:text-base">{PROMOCAO_30_DIAS_ATIVA ? "Volta às aulas: 30 dias grátis no cartão na primeira assinatura. Pix continua no mensal, sem trial." : "Assine quando quiser. No cartão renova sozinho; no Pix você paga a cada 30 dias."}</p>
      </div>
      )}
      {(!assinante || planosAbertos) && (
      <div className="grid items-stretch gap-4 pt-3 lg:grid-cols-3 lg:pt-12">
        <Card className="relative flex w-full flex-col overflow-visible rounded-[28px] border-2 border-[#58CC02] bg-[#f7fff0] shadow-[0_4px_0_#46A302] lg:-translate-y-8">
          <div className="absolute -top-3 left-1/2 -translate-x-1/2 whitespace-nowrap">
            <span className="rounded-full bg-[#ffc800] px-4 py-1.5 text-sm font-black text-[#7a5b00] shadow-[0_3px_0_#e0a800]">metade do preço</span>
          </div>
          <CardHeader className="space-y-1 rounded-t-[26px] bg-[#d7ffb8] px-5 pb-3 pt-7">
            <CardTitle className="text-center font-display text-[24px] font-black text-[#46a302]">Premium anual</CardTitle>
            <CardDescription className="text-center font-bold text-[#4b7a2b]">{PROMOCAO_30_DIAS_ATIVA ? "30 dias grátis no cartão · cancele quando quiser" : "No cartão · cancele quando quiser"}</CardDescription>
          </CardHeader>
          <CardContent className="flex-1 px-5 pb-4 pt-4">
            <p className="text-center font-display text-[42px] font-black leading-none text-[#3d3d3d]">R$ 9,90<span className="text-base font-bold text-[#999]">/mês</span></p>
            <div className="mx-auto mt-3 max-w-xs rounded-2xl bg-white px-3 py-2 text-center text-sm font-black leading-snug text-[#46a302]">Total R$ 118,80/ano no cartão<br /><span className="font-bold">Você economiza R$ 120,00</span></div>
            <p className="mt-2 text-center text-xs font-bold text-[#777]">{PROMOCAO_30_DIAS_ATIVA ? "Sem cobrança hoje. Depois dos 30 dias, R$ 118,80/ano se não cancelar." : "Renova sozinho todo ano se não cancelar."}</p>
            <ul className="mt-4 space-y-2">
              {["Tudo do grátis","Provas da turma na Comunidade","Duelo nas provas da Comunidade","Mais IA pra criar com seu material","Revisão dos seus erros","Sem pagar Pix todo mês"].map((feature) => (
                <li key={feature} className="flex items-start gap-2"><Check className="mt-0.5 h-5 w-5 shrink-0 text-[#58cc02]" strokeWidth={3} /><span className="text-sm font-bold leading-snug text-[#4b4b4b]">{feature}</span></li>
              ))}
            </ul>
          </CardContent>
          <CardFooter className="px-5 pb-5 pt-0">
            {isPro() ? (
              periodo === 'anual'
                ? <Button variant="outline" className="h-12 w-full rounded-2xl border-2 border-[#b8e986] bg-[#f7fff0] font-black text-[#46a302]" disabled>Seu plano atual</Button>
                : <Button variant="outline" className="h-12 w-full rounded-2xl border-2 border-[#e5e5e5] bg-white font-black text-[#46a302] shadow-[0_4px_0_#e5e5e5]" onClick={cancelar} disabled={isLoading}>Trocar para anual</Button>
            ) : (
              <Button className="h-12 w-full whitespace-normal rounded-2xl bg-[#58CC02] px-3 text-base font-black uppercase leading-tight text-white shadow-[0_4px_0_#46A302] transition hover:bg-[#61E002] active:translate-y-[2px] active:shadow-[0_2px_0_#46A302]" onClick={() => { setSelectedPlan("annual"); user ? setPaymentModalOpen(true) : navigate("/register?plano=premium-anual"); }} disabled={isLoading}>
                {isLoading ? <span className="flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Processando...</span> : "Assinar anual"}
              </Button>
            )}
          </CardFooter>
        </Card>

        <Card className="flex w-full flex-col overflow-hidden rounded-[28px] border-2 border-[#e5e5e5] bg-white shadow-[0_4px_0_#ff9600] ">
          <CardHeader className="space-y-1 px-5 pb-2 pt-5">
            <CardTitle className="text-center font-display text-[22px] font-black text-[#4b4b4b]">Premium mensal</CardTitle>
            <CardDescription className="text-center font-bold text-[#777]">{PROMOCAO_30_DIAS_ATIVA ? "30 dias grátis no cartão · Pix sem trial" : "Pix ou cartão · cancele quando quiser"}</CardDescription>
          </CardHeader>
          <CardContent className="flex-1 px-5 pb-4 pt-2">
            <p className="text-center font-display text-4xl font-black text-[#3d3d3d]">R$ 19,90<span className="text-base font-bold text-[#999]">/mês</span></p>
            <p className="mb-4 mt-1 text-center text-sm font-bold text-[#999]">R$ 238,80 em 12 meses</p>
            <ul className="space-y-2">
              {["Tudo do grátis","Provas da turma na Comunidade","Duelo nas provas da Comunidade","Mais IA pra criar com seu material","Revisão dos seus erros"].map((feature) => (
                <li key={feature} className="flex items-start gap-2"><Check className="mt-0.5 h-5 w-5 shrink-0 text-[#58cc02]" strokeWidth={3} /><span className="text-sm font-bold leading-snug text-[#4b4b4b]">{feature}</span></li>
              ))}
            </ul>
          </CardContent>
          <CardFooter className="px-5 pb-5 pt-0">
            {isPro() ? (
              periodo === 'mensal'
                ? <Button variant="outline" className="h-12 w-full rounded-2xl border-2 border-[#b8e986] bg-[#f7fff0] font-black text-[#46a302]" disabled>Seu plano atual</Button>
                : <Button variant="outline" className="h-12 w-full rounded-2xl border-2 border-[#e5e5e5] bg-white font-black text-[#46a302] shadow-[0_4px_0_#e5e5e5]" onClick={cancelar} disabled={isLoading}>Trocar para mensal</Button>
            ) : (
              <Button className="h-12 w-full whitespace-normal rounded-2xl bg-[#58CC02] px-3 text-base font-black uppercase leading-tight text-white shadow-[0_4px_0_#46A302] transition hover:bg-[#61E002] active:translate-y-[2px] active:shadow-[0_2px_0_#46A302]" onClick={() => { setSelectedPlan("monthly"); user ? setPaymentModalOpen(true) : navigate("/register?plano=premium-mensal"); }} disabled={isLoading}>
                {isLoading ? <span className="flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Processando...</span> : "Assinar mensal"}
              </Button>
            )}
          </CardFooter>
        </Card>

        <Card className="flex w-full flex-col overflow-hidden rounded-[28px] border-2 border-[#e5e5e5] bg-white shadow-[0_4px_0_#1cb0f6] ">
          <CardHeader className="space-y-1 px-5 pb-2 pt-5">
            <CardTitle className="text-center font-display text-[22px] font-black text-[#4b4b4b]">Grátis</CardTitle>
            <CardDescription className="text-center font-bold text-[#777]">Para criar e desafiar</CardDescription>
          </CardHeader>
          <CardContent className="flex-1 px-5 pb-4 pt-2">
            <p className="mb-4 text-center font-display text-4xl font-black text-[#3d3d3d]">R$ 0<span className="text-base font-bold text-[#999]">/mês</span></p>
            <ul className="space-y-2">
              {["Criar quiz, flashcards e Estudo Inteligente com seu material","Perguntas grátis pra turma","Duelo com um colega","Duda pra tirar dúvida da questão que você errou","Mandar prova da sua turma"].map((feature) => (
                <li key={feature} className="flex items-start gap-2"><Check className="mt-0.5 h-5 w-5 shrink-0 text-[#58cc02]" strokeWidth={3} /><span className="text-sm font-bold leading-snug text-[#4b4b4b]">{feature}</span></li>
              ))}
            </ul>
          </CardContent>
          <CardFooter className="px-5 pb-5 pt-0">
            {user ? (
              <Button variant="outline" className="h-12 w-full rounded-2xl border-2 border-[#e5e5e5] bg-white font-black text-[#afafaf] shadow-[0_4px_0_#e5e5e5]" disabled>{isPro() ? 'Plano grátis' : 'Seu plano atual'}</Button>
            ) : (
              <Button variant="outline" className="h-12 w-full rounded-2xl border-2 border-[#e5e5e5] bg-white font-black uppercase text-[#1cb0f6] shadow-[0_4px_0_#e5e5e5] transition active:translate-y-[2px] active:shadow-[0_2px_0_#e5e5e5]" onClick={() => navigate("/register")}>Começar grátis</Button>
            )}
          </CardFooter>
        </Card>
      </div>
      )}

      <details className="mx-auto mt-5 max-w-3xl rounded-[24px] border-2 border-[#e5e5e5] bg-white px-5 py-4 text-left shadow-[0_4px_0_#e5e5e5]">
        <summary className="cursor-pointer font-display text-base font-black text-[#4b4b4b]">Como funciona</summary>
        <div className="mt-3 space-y-2 text-sm font-semibold leading-relaxed text-[#777]">
          {PROMOCAO_30_DIAS_ATIVA && <p><strong className="text-[#4b4b4b]">Volta às aulas no cartão:</strong> 30 dias grátis na primeira assinatura, mensal ou anual, sem cobrança hoje. Se não cancelar, a cobrança entra sozinha no cartão depois dos 30 dias: R$ 19,90/mês no mensal ou R$ 118,80/ano no anual (R$ 9,90/mês). Cancele antes do fim do trial e não paga nada.</p>}
          <p><strong className="text-[#4b4b4b]">Mensal no cartão:</strong> {PROMOCAO_30_DIAS_ATIVA ? "depois do trial, " : ""}R$ 19,90 por mês, com renovação mensal até cancelar.</p>
          <p><strong className="text-[#4b4b4b]">Anual no cartão:</strong> R$ 118,80 por ano (R$ 9,90/mês), com renovação anual até cancelar.</p>
          <p><strong className="text-[#4b4b4b]">Mensal no Pix:</strong> R$ 19,90 por 30 dias. Para continuar depois, é preciso pagar novamente.</p>
        </div>
      </details>

      {/* Se o usuário for PRO, não mostra a seção de erro/retry. */}

      {!isPro() && verificationError && (
        <Alert variant="destructive" className="max-w-md mx-auto mb-6 border-red-200 bg-red-50">
          <AlertCircle className="h-4 w-4" />
          <AlertTitle>Não conseguimos confirmar sua assinatura</AlertTitle>
          <AlertDescription>{verificationError}</AlertDescription>
          <div className="flex flex-col sm:flex-row justify-center gap-2 mt-3">
            <Button 
              variant="outline"
              size="sm"
              onClick={handleRetryVerification}
              className="flex items-center gap-2"
            >
              <RefreshCw className="h-4 w-4" />
              Tentar verificar novamente
            </Button>
            
            <Button 
              variant="ghost"
              size="sm"
              onClick={handleLogout}
            >
              Sair
            </Button>
          </div>
        </Alert>
      )}

      <ChoosePaymentModal open={paymentModalOpen} onOpenChange={setPaymentModalOpen} userEmail={userProfile?.email || user?.email || ""} plan={selectedPlan} />
    </div>
  );
};

export default Subscription;
