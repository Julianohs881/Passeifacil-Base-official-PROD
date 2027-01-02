
import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import Stripe from "https://esm.sh/stripe@14.21.0";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

// Promoção de 30 dias grátis no cartão: desligada em 02/01/2027 por
// decisão do Juliano (ele ainda vai escolher início e fim). A função
// continua pronta; religar exige true aqui e em src/lib/promotion.ts.
const PROMOCAO_30_DIAS_ATIVA = false;

// Constantes para CORS
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};


// Nunca logar segredo, Price ID, token, assinatura, e-mail ou URL de sessao.
// Mensagens de erro da Stripe podem embutir a chave (ex.: "Invalid API Key
// provided: sk_..."), entao todo log passa por esta sanitizacao.
const SENSITIVE_KEY = /(secret|api_?key|token|password|authorization|signature|price|email|url)/i;
const redactString = (value: string): string => value
  .replace(/\b(sk|rk|pk)_(test|live)_[A-Za-z0-9_-]+/g, "$1_$2_[redigido]")
  .replace(/\bwhsec_[A-Za-z0-9_-]+/g, "whsec_[redigido]")
  .replace(/\bprice_[A-Za-z0-9_-]+/g, "price_[redigido]")
  .replace(/\bBearer\s+[A-Za-z0-9._-]+/gi, "Bearer [redigido]")
  .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, "[jwt redigido]")
  .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[email redigido]")
  .replace(/https:\/\/checkout\.stripe\.com\/[^\s"']+/g, "[url checkout redigida]");
const sanitizeForLog = (value: any): any => {
  if (typeof value === "string") return redactString(value);
  if (Array.isArray(value)) return value.map(sanitizeForLog);
  if (value && typeof value === "object") {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = SENSITIVE_KEY.test(k) ? "[redigido]" : sanitizeForLog(v);
    }
    return out;
  }
  return value;
};
// Função para log de etapas (útil para depuração)
const logStep = (step: string, details?: any) => {
  const detailsStr = details ? ` - ${JSON.stringify(sanitizeForLog(details))}` : '';
  console.log(`[CREATE-CHECKOUT] ${redactString(step)}${detailsStr}`);
};

serve(async (req) => {
  // Lidar com solicitações OPTIONS para CORS
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    logStep("Função iniciada");
    
    // Obter a chave do Stripe do ambiente
    const stripeKey = Deno.env.get("STRIPE_SECRET_KEY");
    if (!stripeKey) throw new Error("STRIPE_SECRET_KEY não está configurada");
    logStep("Chave do Stripe verificada");

    // O navegador escolhe só o plano. O Price ID vem sempre do
    // servidor: mensal da env existente e anual da env própria,
    // com fallback para o price anual já criado na Stripe.
    const requestBody = await req.json().catch(() => ({}));
    const plan = requestBody?.plan === "annual" ? "annual" : "monthly";
    const stripePriceId = plan === "annual"
      ? (Deno.env.get("STRIPE_PRICE_ID_ANNUAL") || "price_1Ur2aKHkkP9uJXtOTn3ONGzZ")
      : Deno.env.get("STRIPE_PRICE_ID");
    if (!stripePriceId) throw new Error("STRIPE_PRICE_ID não está configurada");
    logStep("Plano e Price ID do Stripe verificados", { plan });
    
    // Criar cliente Supabase com chave de serviço para operações de escrita
    const supabaseClient = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
      { auth: { persistSession: false } }
    );
    
    // Verificar autenticação do usuário
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) throw new Error("Cabeçalho de autorização não fornecido");
    logStep("Cabeçalho de autorização encontrado");
    
    const token = authHeader.replace("Bearer ", "");
    logStep("Autenticando usuário com token");
    
    // Obter informações do usuário a partir do token
    const { data: userData, error: userError } = await supabaseClient.auth.getUser(token);
    if (userError) throw new Error(`Erro de autenticação: ${userError.message}`);
    const user = userData.user;
    if (!user?.email) throw new Error("Usuário não autenticado ou email não disponível");
    logStep("Usuário autenticado", { userId: user.id, email: user.email });
    
    try {
      // Inicializar o Stripe
      const stripe = new Stripe(stripeKey, { apiVersion: "2023-10-16" });
      
      // Verificar se o usuário já existe como cliente no Stripe
      logStep("Buscando cliente no Stripe");
      const { data: profile } = await supabaseClient
        .from("profiles").select("stripe_customer_id").eq("id", user.id).maybeSingle();
      let customerId: string | undefined = profile?.stripe_customer_id || undefined;
      if (customerId) {
        const existing = await stripe.customers.retrieve(customerId).catch(() => null);
        if (!existing || (existing as any).deleted) customerId = undefined;
      }
      const customers = customerId ? { data: [] as any[] } : await stripe.customers.list({ email: user.email, limit: 1 });
      if (!customerId && customers.data.length > 0) {
        customerId = customers.data[0].id;
        logStep("Cliente encontrado no Stripe", { customerId });
      }
      // Volta às aulas: 30 dias grátis só na primeira assinatura no
      // cartão. Quem já assinou antes (qualquer status) não repete o
      // trial; assina pagando normal. Pix não entra na promoção.
      let trialDays = PROMOCAO_30_DIAS_ATIVA ? 30 : 0;
      if (customerId) {
        const subscriptions = await stripe.subscriptions.list({ customer: customerId, status: "all", limit: 10 });
        if (subscriptions.data.length > 0) trialDays = 0;
        const active = subscriptions.data.find((s) => ["active", "trialing", "past_due"].includes(s.status));
        if (active) {
          await supabaseClient.from("profiles").update({
            stripe_customer_id: customerId, subscription_id: active.id,
            subscription_status: active.status,
          }).eq("id", user.id);
          logStep("Cliente já possui uma assinatura ativa");
          return new Response(JSON.stringify({
            error: "Você já possui uma assinatura ativa",
            hasActiveSubscription: true, redirectToPortal: true
          }), { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 200 });
        }
      }
      if (!customerId) {
        const created = await stripe.customers.create(
          { email: user.email, metadata: { user_id: user.id } },
          { idempotencyKey: `passei-customer-${user.id}` },
        );
        customerId = created.id;
        logStep("Cliente Stripe criado", { customerId });
      }
      // Grava ja no checkout: webhook/check nao dependem de e-mail e o
      // customer nunca fica NULL depois de uma assinatura paga.
      const { error: customerSaveError } = await supabaseClient
        .from("profiles").update({ stripe_customer_id: customerId }).eq("id", user.id);
      if (customerSaveError) logStep("AVISO: customer nao gravado no perfil", { error: customerSaveError.message });
      
      // Criar sessão de checkout do Stripe usando o Price ID da variável de ambiente
      logStep("Criando sessão de checkout", { plan, trialDays });
      const session = await stripe.checkout.sessions.create({
        customer: customerId,
        
        line_items: [
          {
            price: stripePriceId, // Usando o Price ID da variável de ambiente
            quantity: 1,
          },
        ],
        mode: "subscription",
        payment_method_types: ["card"],
        // Campo de cupom na tela do Stripe (promoção futura).
        allow_promotion_codes: true,
        // Cartão é pedido já no começo do trial: se não cancelar em
        // 30 dias, a cobrança entra sozinha no cartão salvo.
        payment_method_collection: "always",
        client_reference_id: user.id,
        metadata: { user_id: user.id, plan, promotion: trialDays ? "volta_aulas_30_dias" : "sem_trial" },
        subscription_data: {
          metadata: { user_id: user.id, plan, promotion: trialDays ? "volta_aulas_30_dias" : "sem_trial" },
          ...(trialDays ? { trial_period_days: trialDays } : {}),
        },
        success_url: `${req.headers.get("origin")}/success?subscription=success`,
        cancel_url: `${req.headers.get("origin")}/cancel?subscription=canceled`,
      });
      
      if (!session.url) {
        throw new Error("Falha ao criar URL da sessão de checkout");
      }
      
      logStep("Sessão de checkout criada com sucesso", { sessionId: session.id });
      
      return new Response(JSON.stringify({ url: session.url }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 200,
      });
    } catch (stripeError: any) {
      // Capturar erros específicos da API do Stripe
      logStep("ERRO do Stripe", { 
        message: stripeError.message,
        type: stripeError.type,
        code: stripeError.code
      });
      
      let errorMessage = "Erro ao processar pagamento com o Stripe: ";
      
      if (stripeError.type === 'StripeInvalidRequestError') {
        errorMessage += "Solicitação inválida. Verifique os dados fornecidos.";
      } else if (stripeError.type === 'StripeAuthenticationError') {
        errorMessage += "Falha na autenticação do Stripe. Verifique a chave API.";
      } else if (stripeError.type === 'StripeAPIError') {
        errorMessage += "Erro na API do Stripe. O serviço pode estar indisponível temporariamente.";
      } else if (stripeError.type === 'StripeConnectionError') {
        errorMessage += "Erro de conexão com o Stripe. Verifique sua conexão com a internet.";
      } else if (stripeError.type === 'StripeRateLimitError') {
        errorMessage += "Muitas solicitações ao Stripe. Tente novamente mais tarde.";
      } else {
        errorMessage += redactString(stripeError.message || "Erro desconhecido.");
      }
      
      return new Response(JSON.stringify({ error: errorMessage }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 400,
      });
    }
  } catch (error) {
    const errorMessage = redactString(error instanceof Error ? error.message : String(error));
    logStep("ERRO em create-checkout", { message: errorMessage });
    
    return new Response(JSON.stringify({ 
      error: errorMessage,
      details: "Ocorreu um erro ao processar sua solicitação. Por favor, tente novamente mais tarde ou entre em contato com o suporte."
    }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 400,
    });
  }
});
