
import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import Stripe from "https://esm.sh/stripe@14.21.0";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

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
  console.log(`[CUSTOMER-PORTAL] ${redactString(step)}${detailsStr}`);
};

serve(async (req) => {
  // Lidar com solicitações OPTIONS para CORS
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    logStep("Função iniciada");

    const stripeKey = Deno.env.get("STRIPE_SECRET_KEY");
    if (!stripeKey) throw new Error("STRIPE_SECRET_KEY não está configurada");
    logStep("Chave do Stripe verificada");
    
    // Portal do cliente: em 28/12/2026 o teste do trial mostrou que
    // o modo teste do Stripe nao tinha nenhuma configuracao de portal
    // (configurations.list vazio), entao a sessao nunca abria e o
    // aluno nao conseguia cancelar. Se nao houver configuracao ativa,
    // cria uma minima e segura: cancelar no fim do periodo (trial nao
    // cobra), trocar cartao e ver faturas. Sem troca de plano.
    const stripe = new Stripe(stripeKey, { apiVersion: "2023-10-16" });
    const origin = req.headers.get("origin") || "";
    const defaultReturnUrl = origin
      ? `${origin}/subscription`
      : "https://passeifacil.com.br/subscription";
    let portalConfigurationId: string | undefined;
    try {
      const configs = await stripe.billingPortal.configurations.list({ limit: 100 });
      const active = configs.data.filter((c: any) => c.active);
      const chosen = active.find((c: any) => c.is_default) || active[0];
      if (chosen) {
        portalConfigurationId = chosen.id;
        logStep("Configuracao do portal encontrada");
      } else {
        const created = await stripe.billingPortal.configurations.create({
          business_profile: { headline: "Passei Fácil" },
          default_return_url: defaultReturnUrl,
          features: {
            customer_update: {
              enabled: true,
              allowed_updates: ["email", "address", "phone", "tax_id"],
            },
            invoice_history: { enabled: true },
            payment_method_update: { enabled: true },
            subscription_cancel: {
              enabled: true,
              mode: "at_period_end",
              cancellation_reason: {
                enabled: true,
                options: [
                  "too_expensive",
                  "missing_features",
                  "switched_service",
                  "unused",
                  "customer_service",
                  "too_complex",
                  "low_quality",
                  "other",
                ],
              },
            },
            subscription_update: { enabled: false },
          },
        });
        portalConfigurationId = created.id;
        logStep("Configuracao do portal criada (nao existia nenhuma ativa)");
      }
    } catch (configError: any) {
      logStep("ERRO: Falha ao preparar portal do cliente", { message: configError.message, type: configError.type, code: configError.code });
      return new Response(JSON.stringify({
        error: `Erro ao preparar o portal do cliente: ${redactString(configError.message)}`
      }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 400,
      });
    }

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
    
    // Cliente do Stripe: primeiro o gravado no perfil (mesmo caminho
    // do create-checkout), e-mail so como reserva. Buscar so por
    // e-mail pode pegar outro customer com o mesmo e-mail e abrir o
    // portal da assinatura errada.
    const { data: profile } = await supabaseClient
      .from("profiles").select("stripe_customer_id").eq("id", user.id).maybeSingle();
    let customerId: string | undefined = profile?.stripe_customer_id || undefined;
    if (customerId) {
      const existing = await stripe.customers.retrieve(customerId).catch(() => null);
      if (!existing || (existing as any).deleted) customerId = undefined;
    }
    if (!customerId) {
      const customers = await stripe.customers.list({ email: user.email, limit: 1 });
      if (customers.data.length > 0) customerId = customers.data[0].id;
    }
    if (!customerId) {
      return new Response(JSON.stringify({ error: "no_stripe_customer" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 404,
      });
    }
    logStep("Cliente existente encontrado no Stripe", { customerId });
    
    // Criar a sessão do portal do cliente
    let returnUrl = origin ? `${origin}/subscription` : "https://passeifacil.com.br/subscription";
    try {
      const body = await req.clone().json().catch(() => ({}));
      const requested = new URL(body?.returnUrl || "");
      if (origin && requested.origin === origin) returnUrl = requested.toString();
    } catch {}
    const originForLog = returnUrl;
    logStep("Criando sessão de portal para cliente", { customerId, returnUrl: originForLog });
    
    try {
      const session = await stripe.billingPortal.sessions.create({
        customer: customerId,
        return_url: returnUrl,
        ...(portalConfigurationId ? { configuration: portalConfigurationId } : {}),
      });
      
      if (!session.url) {
        throw new Error("Falha ao criar URL da sessão do portal");
      }
      
      logStep("Sessão do portal criada com sucesso", { sessionId: session.id });
      
      return new Response(JSON.stringify({ url: session.url }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 200,
      });
    } catch (portalError: any) {
      logStep("ERRO ao criar sessão do portal", { message: portalError.message, type: portalError.type, code: portalError.code });
      return new Response(JSON.stringify({ 
        error: `Erro ao criar sessão do portal: ${redactString(portalError.message)}. Verifique se o portal está configurado corretamente no Stripe.`
      }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 400,
      });
    }
  } catch (error) {
    const errorMessage = redactString(error instanceof Error ? error.message : String(error));
    logStep("ERRO em customer-portal", { message: errorMessage });
    
    return new Response(JSON.stringify({ error: errorMessage }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 500,
    });
  }
});
