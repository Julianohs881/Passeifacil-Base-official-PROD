// Webhook do Mercado Pago: libera e renova o acesso do assinante.
//
// Pagamento aprovado sempre estende 30 dias a partir do maior entre agora
// e a validade atual, inclusive renovação antecipada por Pix com a
// assinatura ainda ativa (antes esse pagamento era ignorado e o aluno
// perdia os dias que faltavam). A extensão e o registro idempotente por
// payment_id acontecem juntos na função apply_mercadopago_payment
// (migration 20261214000002): aviso repetido do mesmo pagamento não
// estende de novo.
//
// Segurança: a assinatura HMAC do Mercado Pago (x-signature) continua
// sendo conferida quando o segredo está configurado no ambiente
// (MERCADOPAGO_WEBHOOK_SECRET). Sem o segredo, segue o comportamento
// anterior de conferir o pagamento direto na API do Mercado Pago, que é
// a fonte da verdade do status.
import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function verifySignature(req: Request, dataId: string) {
  const secret = Deno.env.get("MERCADOPAGO_WEBHOOK_SECRET");
  if (!secret) return true;

  const signature = req.headers.get("x-signature");
  const requestId = req.headers.get("x-request-id") || "";
  if (!signature) return false;

  const parts: Record<string, string> = {};
  for (const piece of signature.split(",")) {
    const [key, value] = piece.split("=");
    if (key && value) parts[key.trim()] = value.trim();
  }
  if (!parts.ts || !parts.v1) return false;

  const manifest = `id:${dataId};request-id:${requestId};ts:${parts.ts};`;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(manifest),
  );
  const expected = Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
  return expected === parts.v1;
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const url = new URL(req.url);
    let body: Record<string, unknown> = {};
    try {
      body = await req.json();
    } catch {
      body = {};
    }

    const data = (body?.data || {}) as Record<string, unknown>;
    const paymentId = String(
      data.id || url.searchParams.get("data.id") || url.searchParams.get("id") || "",
    );
    const type = String(
      body?.type || body?.topic || url.searchParams.get("type") || "",
    );

    console.log("Mercado Pago webhook", { type, paymentId });

    if (!paymentId || (type && type !== "payment")) {
      return jsonResponse({ received: true });
    }

    if (!(await verifySignature(req, paymentId))) {
      console.error("Assinatura do webhook inválida");
      return jsonResponse({ error: "Assinatura inválida" }, 401);
    }

    const accessToken = Deno.env.get("MERCADOPAGO_ACCESS_TOKEN");
    if (!accessToken) {
      console.error("MERCADOPAGO_ACCESS_TOKEN não configurado");
      return jsonResponse({ error: "Configuração ausente" }, 500);
    }

    const paymentResponse = await fetch(
      `https://api.mercadopago.com/v1/payments/${paymentId}`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    if (!paymentResponse.ok) {
      console.error("Falha ao consultar pagamento", paymentResponse.status);
      return jsonResponse({ error: "Pagamento não encontrado" }, 502);
    }
    const payment = await paymentResponse.json();

    if (payment.status !== "approved") {
      return jsonResponse({ received: true, status: payment.status });
    }

    const userId = payment.external_reference;
    if (!userId) {
      console.error("Pagamento aprovado sem external_reference", paymentId);
      return jsonResponse({ received: true });
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const { data: result, error } = await supabase.rpc(
      "apply_mercadopago_payment",
      {
        p_payment_id: String(payment.id),
        p_user_id: userId,
        p_amount: payment.transaction_amount ?? null,
        p_payment_method_id: payment.payment_method_id ?? null,
        p_date_approved: payment.date_approved ?? null,
        p_days: 30,
      },
    );

    if (error) {
      console.error("Erro ao aplicar pagamento", error);
      return jsonResponse({ error: error.message }, 500);
    }

    const row = Array.isArray(result) ? result[0] : result;
    console.log("Pagamento aplicado", {
      paymentId: String(payment.id),
      duplicate: row?.duplicate,
      newEndDate: row?.new_end_date,
    });

    return jsonResponse({ received: true, duplicate: !!row?.duplicate });
  } catch (error) {
    console.error("Erro no webhook do Mercado Pago", error);
    return jsonResponse({ error: "Erro interno" }, 500);
  }
});
