import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import Stripe from "https://esm.sh/stripe@14.21.0";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

// Configuração de CORS para a função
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
// Função auxiliar para logs detalhados com carimbo de data/hora
const logWithTimestamp = (category: string, message: string, details?: any) => {
  const timestamp = new Date().toISOString();
  const detailsStr = details ? ` - ${JSON.stringify(sanitizeForLog(details))}` : '';
  console.log(`[${timestamp}][${category}] ${redactString(message)}${detailsStr}`);
};

const stripeId = (value: any): string | null =>
  typeof value === "string" ? value : value?.id || null;
const invoiceSubscriptionId = (invoice: any): string | null =>
  stripeId(invoice?.subscription) ||
  stripeId(invoice?.parent?.subscription_details?.subscription) ||
  stripeId(invoice?.lines?.data?.[0]?.parent?.subscription_item_details?.subscription) ||
  null;

serve(async (req) => {
  // Identificador único para rastrear cada solicitação através dos logs
  const requestId = crypto.randomUUID().substring(0, 8);
  const log = (message: string, details?: any) => logWithTimestamp(`STRIPE-WEBHOOK:${requestId}`, message, details);
  
  log("Função iniciada");
  
  // Lidar com requisições OPTIONS para CORS
  if (req.method === "OPTIONS") {
    log("Respondendo à requisição CORS preflight");
    return new Response(null, { headers: corsHeaders });
  }
  
  try {
    // Etapa 1: Configurar variáveis de ambiente e Stripe
    let stripeKey = Deno.env.get("STRIPE_SECRET_KEY");
    if (!stripeKey) {
      log("ERRO: STRIPE_SECRET_KEY não encontrada");
      throw new Error("STRIPE_SECRET_KEY não está configurada no ambiente");
    }
    log("STRIPE_SECRET_KEY recuperada com sucesso");
    
    // Determinar qual segredo de webhook usar com base no ambiente
    // Verificar se estamos em desenvolvimento ou produção com base na URL ou outro indicador
    const isTestMode = stripeKey.startsWith('sk_test_');
    let webhookSecret;
    
    if (isTestMode) {
      // Homologacao salva o segredo de teste em STRIPE_WEBHOOK_SECRET;
      // aceitar os dois nomes para o webhook nao cair antes de gravar IDs.
      webhookSecret = Deno.env.get("STRIPE_WEBHOOK_SECRET_TEST") || Deno.env.get("STRIPE_WEBHOOK_SECRET");
      log("Ambiente de TESTE detectado - usando STRIPE_WEBHOOK_SECRET_TEST", { 
        keyExists: !!webhookSecret, });
    } else {
      webhookSecret = Deno.env.get("STRIPE_WEBHOOK_SECRET");
      log("Ambiente de PRODUÇÃO detectado - usando STRIPE_WEBHOOK_SECRET", { 
        keyExists: !!webhookSecret, });
    }
    
    if (!webhookSecret) {
      log("ERRO: Segredo do webhook não encontrado para o ambiente atual", { isTestMode });
      throw new Error("STRIPE_WEBHOOK_SECRET não está configurado no ambiente");
    }
    log("Segredo do webhook recuperado com sucesso para o ambiente", { isTestMode });
    
    // Inicializar Stripe com a chave correta
    const stripe = new Stripe(stripeKey, { apiVersion: "2023-10-16" });
    log("Cliente Stripe inicializado");
    
    // Etapa 2: Obter o corpo da solicitação como texto para verificação de assinatura
    const body = await req.text();
    if (!body || body.length === 0) {
      log("ERRO: Corpo da solicitação vazio");
      throw new Error("Corpo da solicitação está vazio");
    }
    log("Corpo da solicitação recuperado", { bodyLength: body.length });
    
    // Etapa 3: Verificar a assinatura do Stripe
    const signature = req.headers.get("stripe-signature");
    if (!signature) {
      log("ERRO: Assinatura do Stripe não fornecida", { 
        headers: Object.fromEntries(req.headers) 
      });
      throw new Error("Assinatura do Stripe não fornecida");
    }
    log("Assinatura do Stripe encontrada", { signatureLength: signature.length });
    
    // Verificar a assinatura do webhook
    let event;
    try {
      event = stripe.webhooks.constructEvent(body, signature, webhookSecret);
      log("Assinatura do webhook verificada com sucesso", { 
        eventType: event.type,
        eventId: event.id,
        ambiente: isTestMode ? "TESTE" : "PRODUÇÃO"
      });
    } catch (err) {
      log("Falha na verificação da assinatura do webhook", { 
        error: err.message,
        signature: signature.substring(0, 20) + "...", // Registro parcial para segurança
        ambiente: isTestMode ? "TESTE" : "PRODUÇÃO"
      });
      return new Response(JSON.stringify({ error: `Erro no Webhook: ${redactString(err.message)}` }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" }
      });
    }
    
    // Etapa 4: Criar cliente Supabase para operações administrativas
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseServiceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    
    if (!supabaseUrl || !supabaseServiceRoleKey) {
      log("ERRO: Variáveis do Supabase não estão configuradas");
      throw new Error("Variáveis do Supabase não estão configuradas");
    }
    
    const supabaseClient = createClient(
      supabaseUrl,
      supabaseServiceRoleKey,
      { auth: { persistSession: false } }
    );
    log("Cliente Supabase criado com chave de serviço");
    
    // Etapa 5: Processar diferentes tipos de eventos
    switch (event.type) {
      case 'checkout.session.completed': {
        // Checkout bem-sucedido - usuário realizou o primeiro pagamento
        const session = event.data.object;
        log("Evento checkout.session.completed recebido", { 
          sessionId: session.id,
          customerId: session.customer,
          paymentStatus: session.payment_status
        });
        
        // Trial de 30 dias: checkout fecha sem pagamento agora
        // (no_payment_required) e já libera Premium.
        if (!['paid', 'no_payment_required'].includes(session.payment_status)) {
          log("Checkout ainda não foi pago completamente", { 
            status: session.payment_status 
          });
          return new Response(JSON.stringify({ 
            received: true,
            message: "Checkout não está no status 'paid'"
          }), {
            status: 200,
            headers: { ...corsHeaders, "Content-Type": "application/json" }
          });
        }
        
        // Buscar detalhes do cliente para encontrar o usuário associado
        const customer = await stripe.customers.retrieve(session.customer as string);
        log("Detalhes do cliente recuperados", { 
          customer: customer.id,
          email: customer.email
        });
        
        // Atualizar usuário no Supabase
        await processSubscriptionForUser(
          supabaseClient,
          stripe,
          customer.email as string,
          stripeId(session.customer) as string,
          stripeId(session.subscription) as string,
          log,
          session.client_reference_id || session.metadata?.user_id || null
        );
        
        return new Response(JSON.stringify({ success: true, event: "checkout.session.completed" }), {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" }
        });
      }
      
      case 'invoice.paid':
      case 'invoice.payment_succeeded': {
        // Fatura paga - pode ser a primeira ou renovações subsequentes
        const invoice = event.data.object;
        log(`Evento ${event.type} recebido`, { 
          invoiceId: invoice.id,
          customerId: invoice.customer,
          subscriptionId: invoiceSubscriptionId(invoice)
        });
        
        // Buscar detalhes do cliente
        const customer = await stripe.customers.retrieve(invoice.customer as string);
        log("Detalhes do cliente recuperados para fatura", { 
          customer: customer.id,
          email: customer.email
        });
        
        // Atualizar usuário no Supabase
        const processed = await processSubscriptionForUser(
          supabaseClient,
          stripe,
          customer.email as string,
          stripeId(invoice.customer) as string,
          invoiceSubscriptionId(invoice) as string,
          log,
          invoice.parent?.subscription_details?.metadata?.user_id || invoice.metadata?.user_id || null
        );

        // Registrar a fatura paga para o histórico de assinantes do dono:
        // novos, renovações e receita de cartão. invoice_id único, aviso
        // repetido do Stripe não duplica. Se a tabela ainda não existir
        // neste ambiente, só registra no log e segue, sem derrubar o
        // webhook nem travar a assinatura do aluno.
        const paidAtSeconds =
          invoice.status_transitions?.paid_at || invoice.created;
        const { error: invoiceRecordError } = await supabaseClient
          .from("stripe_processed_invoices")
          .upsert(
            {
              invoice_id: invoice.id,
              user_id: processed.userId,
              amount:
                typeof invoice.amount_paid === "number"
                  ? invoice.amount_paid / 100
                  : null,
              currency: invoice.currency || null,
              billing_reason: invoice.billing_reason || null,
              paid_at: paidAtSeconds
                ? new Date(paidAtSeconds * 1000).toISOString()
                : null,
            },
            { onConflict: "invoice_id", ignoreDuplicates: true }
          );
        if (invoiceRecordError) {
          log("AVISO: não foi possível registrar a fatura no histórico", {
            invoiceId: invoice.id,
            error: invoiceRecordError.message,
          });
        }

        return new Response(JSON.stringify({ success: true, event: event.type }), {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" }
        });
      }
      
      case 'customer.subscription.created':
      case 'customer.subscription.updated': {
        // Assinatura criada ou atualizada
        const subscription = event.data.object;
        log(`Evento ${event.type} recebido`, { 
          subscriptionId: subscription.id,
          status: subscription.status,
          customerId: subscription.customer
        });
        
        // Buscar detalhes do cliente
        const customer = await stripe.customers.retrieve(subscription.customer as string);
        log("Detalhes do cliente recuperados para assinatura", { 
          customer: customer.id,
          email: customer.email
        });
        
        // Ativa ou em trial de 30 dias: Premium liberado nos dois.
        if (['active', 'trialing'].includes(subscription.status)) {
          await processSubscriptionForUser(
            supabaseClient, 
            stripe,
            customer.email as string,
            stripeId(subscription.customer) as string,
            subscription.id,
            log,
            subscription.metadata?.user_id || null
          );
        } else {
          log("Assinatura não está ativa, não atualizando usuário", { 
            status: subscription.status 
          });
        }
        
        return new Response(JSON.stringify({ success: true, event: event.type }), {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" }
        });
      }
      
      case 'customer.subscription.deleted': {
        // Assinatura cancelada ou expirada
        const subscription = event.data.object;
        log("=== CANCELAMENTO DE ASSINATURA DETECTADO ===");
        log("Evento customer.subscription.deleted recebido", { 
          subscriptionId: subscription.id,
          customerId: subscription.customer,
          canceledAt: subscription.canceled_at ? new Date(subscription.canceled_at * 1000).toISOString() : null,
          cancelAtPeriodEnd: subscription.cancel_at_period_end
        });
        
        // Buscar detalhes do cliente
        const customer = await stripe.customers.retrieve(subscription.customer as string);
        log("Detalhes do cliente recuperados para cancelamento", { 
          customerId: customer.id,
          email: customer.email,
          customerCreated: customer.created ? new Date(customer.created * 1000).toISOString() : null
        });
        
        if (!customer.email) {
          log("ERRO: Email do cliente não encontrado no Stripe", { customerId: customer.id });
          throw new Error("Email do cliente não encontrado no Stripe");
        }
        
        // Buscar usuário pelo email no Supabase
        log("Procurando usuário no Supabase por email", { email: customer.email });
        const { data: users, error: userError } = await supabaseClient.auth.admin.listUsers();
        if (userError) {
          log("ERRO: Falha ao listar usuários do Supabase", { error: userError.message });
          throw new Error(`Erro ao listar usuários: ${userError.message}`);
        }
        
        const user = users.users.find(u => u.email === customer.email);
        if (!user) {
          log("AVISO: Usuário não encontrado no Supabase com email", { 
            email: customer.email,
            totalUsers: users.users.length 
          });
          // Não é um erro crítico - pode ser que o usuário tenha sido deletado
          return new Response(JSON.stringify({ 
            success: true, 
            message: "Usuário não encontrado no Supabase", 
            event: "customer.subscription.deleted" 
          }), {
            status: 200,
            headers: { ...corsHeaders, "Content-Type": "application/json" }
          });
        }
        
        log("Usuário encontrado no Supabase, processando cancelamento", { 
          userId: user.id,
          userEmail: user.email,
          userCreated: user.created_at
        });
        
        // Verificar estado atual do perfil antes da atualização
        const { data: currentProfile, error: profileError } = await supabaseClient
          .from("profiles")
          .select("*")
          .eq("id", user.id)
          .single();
        
        if (profileError) {
          log("AVISO: Erro ao buscar perfil atual", { error: profileError.message });
        } else {
          log("Estado atual do perfil", {
            currentPlan: currentProfile.plan,
            currentHasAccess: currentProfile.has_access,
            currentSubscriptionStatus: currentProfile.subscription_status,
            currentSubscriptionId: currentProfile.subscription_id
          });
        }
        
        // Buscar detalhes da assinatura para obter a data de término real
        let subscriptionEndDate = new Date().toISOString();
        try {
          const subscriptionDetails = await stripe.subscriptions.retrieve(subscription.id);
          if (subscriptionDetails.current_period_end) {
            subscriptionEndDate = new Date(subscriptionDetails.current_period_end * 1000).toISOString();
            log("Data de término da assinatura obtida", { 
              originalEndDate: subscriptionEndDate,
              currentPeriodEnd: subscriptionDetails.current_period_end 
            });
          }
        } catch (subError) {
          log("AVISO: Não foi possível obter detalhes da assinatura", { error: subError.message });
          // Usar data atual como fallback
        }

        // IMPORTANTE: has_access é SEMPRE true, mas plano volta para gratuito
        // O usuário mantém acesso básico mas perde benefícios PRO
        const accessUntilPeriodEnd = new Date(subscriptionEndDate) > new Date();
        const updateData = {
          has_access: true, // SEMPRE true para todos os usuários
          // Cancelar não corta na hora: Premium fica até o fim do
          // período já pago, mensal ou anual.
          plan: accessUntilPeriodEnd ? "assinante" : "gratuito",
          subscription_status: "canceled",
          subscription_end_date: subscriptionEndDate,
          stripe_customer_id: stripeId(subscription.customer),
          subscription_id: subscription.id,
        };
        
        log("Atualizando perfil para cancelado (mantendo acesso até expiração)", updateData);
        
        const { data: updateResult, error: updateError } = await supabaseClient
          .from("profiles")
          .update(updateData)
          .eq("id", user.id)
          .select();
        
        if (updateError) {
          log("ERRO: Falha ao atualizar perfil para cancelado", { 
            error: updateError.message,
            userId: user.id 
          });
          throw new Error(`Erro ao atualizar perfil: ${updateError.message}`);
        }
        
        log("=== CANCELAMENTO PROCESSADO COM SUCESSO ===");
        log("Assinatura cancelada, mas acesso mantido até expiração", { 
          userId: user.id,
          email: customer.email,
          subscriptionId: subscription.id,
          subscriptionEndDate: subscriptionEndDate,
          updatedRows: updateResult?.length || 0,
          newProfile: updateResult?.[0] || null
        });
        
        return new Response(JSON.stringify({ 
          success: true, 
          event: "customer.subscription.deleted",
          userId: user.id,
          email: customer.email,
          subscriptionEndDate: subscriptionEndDate,
          message: "Assinatura cancelada, acesso mantido até a data de expiração"
        }), {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" }
        });
      }
      
      default: {
        // Eventos não processados
        log("Tipo de evento não tratado", { eventType: event.type });
        return new Response(JSON.stringify({ received: true, eventType: event.type }), {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" }
        });
      }
    }
  } catch (error) {
    const errorMessage = redactString(error instanceof Error ? error.message : String(error));
    log("ERRO crítico na função do webhook", { 
      message: errorMessage,
      stack: error instanceof Error ? error.stack : undefined
    });
    
    return new Response(JSON.stringify({ 
      error: errorMessage,
      request_id: requestId,
      timestamp: new Date().toISOString()
    }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 500,
    });
  }
});

// Função auxiliar para processar assinaturas e atualizar usuários
async function processSubscriptionForUser(
  supabaseClient: any,
  stripe: Stripe,
  userEmail: string,
  customerId: string,
  subscriptionId: string,
  log: (message: string, details?: any) => void,
  knownUserId: string | null = null
) {
  // Verificar se temos email de usuário
  if (!userEmail) {
    log("ERRO: Email do usuário não fornecido");
    throw new Error("Email do usuário não fornecido");
  }
  
  // Buscar detalhes da assinatura para obter a data de término
  log("Buscando detalhes da assinatura", { subscriptionId });
  const subscription = await stripe.subscriptions.retrieve(subscriptionId);
  const priceId = subscription.items.data[0]?.price.id;
  const allowedPriceIds = [
    Deno.env.get("STRIPE_PRICE_ID"),
    Deno.env.get("STRIPE_PRICE_ID_ANNUAL") || "price_1Ur2aKHkkP9uJXtOTn3ONGzZ",
  ].filter(Boolean);
  if (!priceId || !allowedPriceIds.includes(priceId)) {
    throw new Error("Price Stripe não reconhecido para Premium");
  }
  if (!["active", "trialing"].includes(subscription.status)) {
    throw new Error(`Assinatura Stripe não ativa: ${subscription.status}`);
  }
  
  // current_period_end já vem mensal ou anual conforme o price.
  const subscriptionEnd = new Date(subscription.current_period_end * 1000).toISOString();
  log("Detalhes da assinatura recuperados", { 
    status: subscription.status,
    endDate: subscriptionEnd,
    planId: subscription.items.data[0]?.price.id
  });
  
  // Usuario: metadata do checkout/assinatura primeiro, depois perfil ja
  // ligado ao customer, por fim e-mail (sem depender da 1a pagina de users).
  let user: any = null;
  const metadataUserId = knownUserId || subscription.metadata?.user_id || null;
  if (metadataUserId) {
    const { data } = await supabaseClient.auth.admin.getUserById(metadataUserId);
    user = data?.user || null;
  }
  if (!user && customerId) {
    const { data: profile } = await supabaseClient
      .from("profiles").select("id").eq("stripe_customer_id", customerId).maybeSingle();
    if (profile?.id) {
      const { data } = await supabaseClient.auth.admin.getUserById(profile.id);
      user = data?.user || null;
    }
  }
  if (!user) {
    for (let page = 1; page <= 20 && !user; page++) {
      const { data: users, error: userError } = await supabaseClient.auth.admin.listUsers({ page, perPage: 200 });
      if (userError) throw new Error(`Erro ao listar usuários: ${userError.message}`);
      user = users.users.find((u: any) => u.email?.toLowerCase() === userEmail.toLowerCase()) || null;
      if (users.users.length < 200) break;
    }
  }
  if (!user) throw new Error("Usuário não encontrado para a assinatura Stripe");
  
  log("Usuário encontrado no Supabase", { userId: user.id });
  
  // Atualizar perfil do usuário com detalhes da assinatura
  log("Atualizando perfil do usuário com acesso ativo", { 
    userId: user.id,
    subscriptionId,
    endDate: subscriptionEnd
  });
  
  const updateData = {
    has_access: true,
    plan: "assinante",
    stripe_customer_id: stripeId(subscription.customer) || customerId,
    subscription_id: subscriptionId,
    subscription_status: subscription.status,
    subscription_end_date: subscriptionEnd,
  };
  
  log("Dados para atualização", updateData);
  
  const { data: updateResult, error: updateError } = await supabaseClient
    .from("profiles")
    .update(updateData)
    .eq("id", user.id)
    .select();
  
  if (updateError) {
    log("ERRO: Falha ao atualizar perfil", { error: updateError.message });
    throw new Error(`Erro ao atualizar perfil: ${updateError.message}`);
  }
  if (!updateResult?.length) throw new Error("Perfil não encontrado para gravar IDs Stripe");
  
  log("Perfil do usuário atualizado com sucesso", { 
    userId: user.id,
    updatedRows: updateResult?.length || 0
  });
  
  return { success: true, userId: user.id };
}
