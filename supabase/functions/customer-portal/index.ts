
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
    
    // Verificar configuração do portal do cliente no Stripe
    const stripe = new Stripe(stripeKey, { apiVersion: "2023-10-16" });
    
    try {
      // Tenta obter a configuração do portal do cliente para verificar se está configurada
      const configs = await stripe.billingPortal.configurations.list({ limit: 1 });
      
      if (configs.data.length === 0) {
        logStep("ERRO: Portal do cliente não está configurado no Stripe");
        return new Response(JSON.stringify({ 
          error: "Portal do cliente do Stripe não está configurado. Configure-o em https://dashboard.stripe.com/settings/billing/portal"
        }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
          status: 400,
        });
      }
      
      logStep("Portal do cliente verificado e configurado corretamente");
    } catch (configError: any) {
      logStep("ERRO: Falha ao verificar portal do cliente", { message: configError.message });
      return new Response(JSON.stringify({ 
        error: `Erro ao verificar configuração do portal do cliente: ${redactString(configError.message)}. Configure-o em https://dashboard.stripe.com/settings/billing/portal`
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
    
    // Verificar se o cliente já existe no Stripe
    const customers = await stripe.customers.list({ email: user.email, limit: 1 });
    
    let customerId;
    if (customers.data.length === 0) {
      return new Response(JSON.stringify({ error: "no_stripe_customer" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 404,
      });
    } else {
      customerId = customers.data[0].id;
      logStep("Cliente existente encontrado no Stripe", { customerId });
    }
    
    // Criar a sessão do portal do cliente
    const origin = req.headers.get("origin") || "";
    let returnUrl = origin ? `${origin}/subscription` : "https://passei-facil-homologacao-juliano.vercel.app/subscription";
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
