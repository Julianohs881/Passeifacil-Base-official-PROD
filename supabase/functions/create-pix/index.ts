import { serve } from "https://deno.land/std/http/server.ts";
import { corsHeaders } from "../_shared/cors.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

serve(async (req) => {
  // Handle CORS preflight requests
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  try {
    // Quem paga é o usuário logado do token, nunca o corpo da
    // requisição: user_id/e-mail vindos do front poderiam apontar
    // o Pix (external_reference) para outra conta.
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Entre na sua conta para pagar com Pix." }), {
        status: 401,
        headers: { "Content-Type": "application/json", ...corsHeaders }
      });
    }
    const supabaseClient = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
      { auth: { persistSession: false } }
    );
    const { data: userData, error: userError } = await supabaseClient.auth.getUser(
      authHeader.replace("Bearer ", "")
    );
    const user = userData?.user;
    if (userError || !user?.id || !user?.email) {
      return new Response(JSON.stringify({ error: "Entre na sua conta para pagar com Pix." }), {
        status: 401,
        headers: { "Content-Type": "application/json", ...corsHeaders }
      });
    }
    const user_id = user.id;
    const email = user.email;
    
    // Normaliza o secret colado no painel: remove espaços/quebras,
    // aspas em volta e um eventual prefixo "Bearer " duplicado.
    // Sem isso, o Mercado Pago responde 401 "authorization value
    // not present" mesmo com o secret salvo. Nunca loga o valor,
    // só a classe do prefixo e o tamanho, para diagnosticar colagem
    // errada (ex.: Public Key no lugar do Access Token).
    const mpToken = (Deno.env.get("MERCADOPAGO_ACCESS_TOKEN") ?? "")
      .trim()
      .replace(/^["']+|["']+$/g, "")
      .replace(/^Bearer\s+/i, "")
      .trim();
    if (!mpToken) {
      console.error("create-pix: MERCADOPAGO_ACCESS_TOKEN não configurado");
      return new Response(JSON.stringify({
        error: "Pagamento Pix indisponível no momento. Tente de novo em instantes."
      }), {
        status: 500,
        headers: {
          "Content-Type": "application/json",
          ...corsHeaders
        }
      });
    }

    // Avisa o webhook deste mesmo projeto Supabase quando o Pix for
    // pago, sem depender só da configuração no painel do Mercado Pago.
    // É o webhook que libera o Premium (RPC idempotente por payment_id).
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const notificationUrl = supabaseUrl
      ? `${supabaseUrl.replace(/\/+$/, "")}/functions/v1/mercadopago-webhook`
      : undefined;

    // Log para debug (sem expor o token)
    console.log("Criando pagamento PIX com valor: 19.90", {
      token_prefix: mpToken.startsWith("TEST-")
        ? "TEST-"
        : mpToken.startsWith("APP_USR-")
          ? "APP_USR-"
          : "outro",
      token_length: mpToken.length
    });
    
    // Faz requisição para Mercado Pago
    const response = await fetch("https://api.mercadopago.com/v1/payments", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${mpToken}`,
        "X-Idempotency-Key": crypto.randomUUID()
      },
      body: JSON.stringify({
        transaction_amount: 19.90,
        description: "Plano Premium Quiz",
        payment_method_id: "pix",
        payer: {
          email: email
        },
        external_reference: user_id,
        ...(notificationUrl ? { notification_url: notificationUrl } : {})
      })
    });
    
    // O Mercado Pago nem sempre devolve JSON (ex.: erro de gateway).
    // Sem esta guarda, o erro real virava exceção genérica e a tela
    // só mostrava "erro desconhecido", sem causa para investigar.
    const rawBody = await response.text();
    let data: any = null;
    try {
      data = rawBody ? JSON.parse(rawBody) : null;
    } catch {
      data = null;
    }

    // Verifica se houve erro na API do Mercado Pago, guardando a
    // causa (cause/status_detail) no log e na resposta para a tela.
    if (response.status !== 201 || !data) {
      console.error("create-pix: Mercado Pago recusou a criação", {
        mp_status: response.status,
        message: data?.message ?? null,
        error: data?.error ?? null,
        cause: data?.cause ?? null,
        body: data ? undefined : rawBody.slice(0, 500)
      });
      const cause = Array.isArray(data?.cause)
        ? data.cause.map((c: any) => c?.description || c?.code).filter(Boolean).join("; ")
        : "";
      return new Response(JSON.stringify({
        error: response.status === 401
          ? "Mercado Pago recusou o token configurado (401). Confira o Access Token de teste salvo no servidor."
          : data?.message || "Erro ao criar pagamento Pix",
        details: cause || data?.error || data?.message || undefined,
        mp_status: response.status
      }), {
        status: 400,
        headers: {
          "Content-Type": "application/json",
          ...corsHeaders
        }
      });
    }

    // Pagamento criado sem QR Code (sem point_of_interaction) não
    // pode quebrar a função: devolve erro claro com o payment_id,
    // para a tela pedir um novo QR Code em vez de travar.
    const tx = data.point_of_interaction?.transaction_data;
    if (!tx?.qr_code) {
      console.error("create-pix: resposta sem point_of_interaction/QR Code", {
        payment_id: data.id ?? null,
        status: data.status ?? null,
        status_detail: data.status_detail ?? null
      });
      return new Response(JSON.stringify({
        error: "O Mercado Pago criou o pagamento sem QR Code. Gere um novo QR Code.",
        details: data.status_detail || data.status || undefined,
        payment_id: data.id ?? null,
        mp_status: response.status
      }), {
        status: 502,
        headers: {
          "Content-Type": "application/json",
          ...corsHeaders
        }
      });
    }
    return new Response(JSON.stringify({
      payment_id: data.id,
      qr_code: tx.qr_code,
      qr_code_base64: tx.qr_code_base64,
      ticket_url: tx.ticket_url,
      status: data.status
    }), {
      headers: {
        "Content-Type": "application/json",
        ...corsHeaders
      }
    });
  } catch (error) {
    return new Response(JSON.stringify({
      error: error.message
    }), {
      status: 500,
      headers: {
        "Content-Type": "application/json",
        ...corsHeaders
      }
    });
  }
}); 