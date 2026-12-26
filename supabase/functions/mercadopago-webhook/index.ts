import { serve } from "https://deno.land/std/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

serve(async (req)=>{
  const headers = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, x-client-info, apikey"
  };
  if (req.method === "OPTIONS") {
    return new Response("", {
      status: 200,
      headers
    });
  }
  if (req.method === "GET") {
    return new Response(JSON.stringify({
      message: "Webhook funcionando!"
    }), {
      headers
    });
  }
  if (req.method === "POST") {
    try {
      console.log("=== WEBHOOK RECEBIDO ===", new Date().toISOString());
      const supabase = createClient(Deno.env.get("SUPABASE_URL"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"));
      const body = await req.json();
      console.log("Body recebido:", JSON.stringify(body, null, 2));
      
      if (body.type === "payment") {
        const paymentId = body.data.id;
        console.log("Payment ID:", paymentId);
        
        // Buscar detalhes do pagamento no MercadoPago
        const resp = await fetch(`https://api.mercadopago.com/v1/payments/${paymentId}`, {
          headers: {
            Authorization: `Bearer ${Deno.env.get("MERCADOPAGO_ACCESS_TOKEN")}`
          }
        });
        
        if (!resp.ok) {
          console.error("Erro ao buscar pagamento no MercadoPago:", resp.status, resp.statusText);
          return new Response(JSON.stringify({
            error: "Erro ao buscar pagamento no MercadoPago"
          }), {
            status: 500,
            headers
          });
        }
        
        const payment = await resp.json();
        console.log("Payment status:", payment.status);
        console.log("Payment external_reference:", payment.external_reference);
        console.log("Payment payment_method_id:", payment.payment_method_id);
        console.log("Payment date_approved:", payment.date_approved);
        console.log("Payment amount:", payment.transaction_amount);
        
        // Verificar se o pagamento foi aprovado (incluindo PIX)
        // Para PIX, verificamos se date_approved não é null (pagamento foi aprovado)
        // Para outros métodos, verificamos se status é "approved"
        const isPixPayment = payment.payment_method_id === "pix";
        const isApproved = isPixPayment 
          ? payment.date_approved !== null 
          : payment.status === "approved";
        
        console.log("É pagamento PIX:", isPixPayment);
        console.log("Pagamento aprovado:", isApproved);
        
        if (isApproved) {
          const userId = payment.external_reference;
          if (!userId) {
            console.error("external_reference não encontrado no pagamento");
            return new Response(JSON.stringify({
              error: "external_reference não encontrado"
            }), {
              status: 400,
              headers
            });
          }
          
          // Aplica o pagamento no banco de forma atômica e idempotente:
          // cada pagamento aprovado estende 30 dias a partir do maior
          // entre agora e o fim atual (renovação antecipada não perde os
          // dias que faltavam), e o mesmo payment_id nunca estende duas
          // vezes, mesmo se o Mercado Pago repetir o aviso.
          const { data: applied, error: applyError } = await supabase.rpc(
            "apply_mercadopago_payment",
            {
              p_payment_id: String(paymentId),
              p_user_id: userId,
              p_amount: payment.transaction_amount ?? null,
              p_payment_method_id: payment.payment_method_id ?? null,
              p_date_approved: payment.date_approved ?? null,
              p_days: 30
            }
          );

          if (applyError) {
            console.error("Erro ao aplicar pagamento:", applyError);
            return new Response(JSON.stringify({
              error: "Erro ao aplicar pagamento: " + applyError.message
            }), {
              status: 500,
              headers
            });
          }

          const result = Array.isArray(applied) ? applied[0] : applied;
          console.log("Pagamento MercadoPago processado:", {
            paymentId,
            userId,
            method: isPixPayment ? "pix" : payment.payment_method_id,
            amount: payment.transaction_amount,
            duplicate: result?.duplicate ?? false,
            previousEndDate: result?.previous_end_date ?? null,
            newEndDate: result?.new_end_date ?? null
          });
        } else {
          console.log("Pagamento não aprovado, status:", payment.status);
          if (isPixPayment) {
            console.log("Pagamento PIX ainda pendente, date_approved:", payment.date_approved);
          }
        }
      } else {
        console.log("Tipo de evento não é payment:", body.type);
      }
      
      return new Response(JSON.stringify({
        received: true
      }), {
        status: 200,
        headers
      });
    } catch (error) {
      console.error("Erro no webhook:", error);
      return new Response(JSON.stringify({
        error: error.message
      }), {
        status: 500,
        headers
      });
    }
  }
  return new Response(JSON.stringify({
    error: "Method not allowed"
  }), {
    status: 405,
    headers
  });
}); 