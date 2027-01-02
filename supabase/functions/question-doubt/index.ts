import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

// Duda: IA de dúvida só desta questão, depois do erro.
// Escopo travado no servidor: enunciado, alternativas, gabarito e
// matéria vêm do banco pelo id da questão, nunca do cliente. O
// aluno só manda o id, a alternativa que marcou e uma dúvida
// curta. Sem resposta errada registrada, a Duda não abre: nada de
// ajuda em prova em andamento. Mesma OPENAI_API_KEY e mesmo
// modelo do Criar com IA, chave só no servidor.
const AI_MODEL = Deno.env.get("AI_MODEL") || "gpt-6-luna";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

class HttpError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function env(name: string) {
  const value = Deno.env.get(name);
  if (!value) throw new HttpError("A Duda está indisponível agora.", 500);
  return value;
}

// Leitura com service role: gabarito e cache nunca dependem do
// que o cliente mandou.
async function serviceGet(path: string) {
  const response = await fetch(`${env("SUPABASE_URL")}/rest/v1/${path}`, {
    headers: {
      apikey: env("SUPABASE_SERVICE_ROLE_KEY"),
      Authorization: `Bearer ${env("SUPABASE_SERVICE_ROLE_KEY")}`,
    },
  });
  if (!response.ok) throw new HttpError("A Duda está indisponível agora.", 500);
  return await response.json();
}

async function currentUser(req: Request) {
  const authorization = req.headers.get("Authorization") || "";
  if (!authorization.toLowerCase().startsWith("bearer ")) {
    throw new HttpError("login necessario", 401);
  }
  const response = await fetch(`${env("SUPABASE_URL")}/auth/v1/user`, {
    headers: {
      apikey: env("SUPABASE_ANON_KEY"),
      Authorization: authorization,
    },
  });
  if (!response.ok) throw new HttpError("login necessario", 401);
  const user = await response.json();
  if (!user?.id) throw new HttpError("login necessario", 401);
  return { id: String(user.id), authorization };
}

// Primeiro nome do perfil para a Duda chamar o aluno pelo nome.
// A saudação vai fora do cache compartilhado: explicação guardada
// nunca carrega nome de um aluno para outro.
async function studentFirstName(userId: string) {
  try {
    const rows = await serviceGet(`profiles?id=eq.${userId}&select=name`);
    const raw = String(rows?.[0]?.name || "").trim();
    const first = raw.split(/\s+/)[0]?.replace(/[^\p{L}'-]/gu, "") || "";
    if (first.length < 2 || first.length > 30) return "";
    return first.charAt(0).toUpperCase() + first.slice(1);
  } catch {
    return "";
  }
}

function friendlyOpening(firstName: string) {
  return firstName
    ? `Oi, ${firstName}! Sem problema errar essa, é assim que fixa. Bora entender rapidinho.`
    : "Sem problema errar essa, é assim que fixa. Bora entender rapidinho.";
}

// Teto escondido por aluno, reservado antes de gastar token.
// Cache não passa por aqui.
async function reserveDoubt(authorization: string) {
  const response = await fetch(
    `${env("SUPABASE_URL")}/rest/v1/rpc/reserve_question_doubt`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: env("SUPABASE_ANON_KEY"),
        Authorization: authorization,
      },
      body: "{}",
    },
  );
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new HttpError("A Duda está indisponível agora.", 500);
  }
  const row = Array.isArray(data) ? data[0] : data;
  if (!row?.allowed) {
    throw new HttpError(
      "Você já usou bastante a Duda este mês. Ela volta no dia 1º. Enquanto isso, manda a dúvida em Perguntas que a turma ajuda.",
      429,
    );
  }
}


// Registro de custo de IA para o painel do dono: chamada, tokens
// e custo estimado pelo preco configurado no servidor
// (AI_COST_INPUT_USD_PER_1M_TOKENS /
// AI_COST_OUTPUT_USD_PER_1M_TOKENS). Sem preco configurado, custo
// 0 e nada de preco inventado. Falhar aqui nunca quebra a Duda.
async function logAiUsage(input: {
  userId: string;
  promptTokens: number;
  completionTokens: number;
  cached: boolean;
}) {
  try {
    const inputPrice = Number(Deno.env.get("AI_COST_INPUT_USD_PER_1M_TOKENS") || 0);
    const outputPrice = Number(Deno.env.get("AI_COST_OUTPUT_USD_PER_1M_TOKENS") || 0);
    const cost = (input.promptTokens / 1_000_000) * inputPrice +
      (input.completionTokens / 1_000_000) * outputPrice;
    await fetch(`${env("SUPABASE_URL")}/rest/v1/ai_usage_log`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: env("SUPABASE_SERVICE_ROLE_KEY"),
        Authorization: `Bearer ${env("SUPABASE_SERVICE_ROLE_KEY")}`,
        Prefer: "return=minimal",
      },
      body: JSON.stringify({
        user_id: input.userId,
        source: "duda",
        model: AI_MODEL,
        prompt_tokens: input.promptTokens,
        completion_tokens: input.completionTokens,
        estimated_cost_usd: Number(cost.toFixed(6)),
        cached: input.cached,
      }),
    });
  } catch (error) {
    console.error("registro de custo da Duda falhou:", error);
  }
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }
  try {
    const { questionId, selectedIndex, doubt, mode, attemptId } = await req.json();
    const isFlashcard = mode === "flashcard";
    const isSmart = mode === "smart_study";
    if (
      typeof questionId !== "string" ||
      !/^[0-9a-f-]{36}$/i.test(questionId) ||
      typeof selectedIndex !== "number" ||
      selectedIndex < (isFlashcard || isSmart ? -1 : 0) ||
      selectedIndex > 10 ||
      ((isFlashcard || isSmart) &&
        (typeof attemptId !== "string" || !/^[0-9a-f-]{36}$/i.test(attemptId)))
    ) {
      throw new HttpError("Questão inválida.", 400);
    }
    const doubtText = typeof doubt === "string" ? doubt.trim().slice(0, 500) : "";
    const user = await currentUser(req);
    const opening = friendlyOpening(await studentFirstName(user.id));

    // Estudo Inteligente: item e erro vem das tabelas proprias,
    // conferidos pelo dono. Duda so depois de errar ou mostrar a
    // resposta, e so daquele item.
    if (isSmart) {
      const items = await serviceGet(
        `smart_study_items?id=eq.${questionId}&session_id=eq.${attemptId}&user_id=eq.${user.id}&select=id,format,topic,concept,prompt,payload,explanation`,
      );
      const item = items?.[0];
      if (!item) throw new HttpError("Item não encontrado.", 404);
      const progress = await serviceGet(
        `smart_study_progress?session_id=eq.${attemptId}&item_id=eq.${questionId}&user_id=eq.${user.id}&select=status,answer`,
      );
      const status = progress?.[0]?.status;
      if (status !== "wrong" && status !== "shown") {
        throw new HttpError("Responde primeiro. Se errar, a Duda explica onde foi o erro.", 403);
      }
      await reserveDoubt(user.authorization);
      const systemPrompt = [
        "Você é a Duda, a IA de dúvidas do Passei Fácil. Você explica UM item do Estudo Inteligente para um aluno que acabou de errar, com tom acolhedor, como uma colega que ajuda, sem bronca e sem fazer o aluno se sentir mal por errar.",
        "A saudação com o nome do aluno e o incentivo já vão antes da sua resposta: não cumprimente de novo e comece direto na explicação. Nada de frase pronta de IA, tipo Claro, Ótima pergunta, Vamos mergulhar ou Espero ter ajudado.",
        "Só fale deste item e do conceito dele. Dúvida de outro assunto: recuse em uma frase e volte para este item.",
        "O gabarito e a explicação cadastrada são a verdade do item. Nunca mude o gabarito.",
        "Se o item parecer errado ou ambíguo, diga com honestidade e sugira mandar a dúvida pros colegas.",
        "Explique curto, português simples: por que a resposta certa é certa e onde a resposta do aluno erra. No máximo 3 tópicos curtos ou 6 frases.",
        "Texto puro, sem markdown, sem **negrito**, sem títulos e sem links.",
      ].join("\n");
      const userPrompt = [
        item.topic ? `Tópico: ${item.topic}` : "",
        item.concept ? `Conceito: ${item.concept}` : "",
        `Formato: ${item.format}`,
        `Enunciado:\n${item.prompt}`,
        `Gabarito e dados do item: ${JSON.stringify(item.payload)}`,
        item.explanation ? `Explicação cadastrada: ${item.explanation}` : "",
        `Resposta registrada do aluno: ${JSON.stringify(progress[0].answer || {})}`,
        doubtText
          ? `Dúvida do aluno sobre este item: ${doubtText}`
          : "O aluno não escreveu dúvida: explique direto por que a certa é certa e onde a dele erra.",
      ].filter(Boolean).join("\n\n");
      const openAIResponse = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${env("OPENAI_API_KEY")}`,
        },
        body: JSON.stringify({
          model: AI_MODEL,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userPrompt },
          ],
          reasoning_effort: "low",
          max_completion_tokens: 700,
        }),
      });
      if (!openAIResponse.ok) {
        console.error("Duda smart OpenAI error:", await openAIResponse.text());
        throw new HttpError("A Duda não conseguiu responder agora. Tenta de novo em instantes.", 502);
      }
      const result = await openAIResponse.json();
      const explanation = String(result?.choices?.[0]?.message?.content || "")
        .replace(/\*\*([^*]+)\*\*/g, "$1")
        .replace(/__([^_]+)__/g, "$1")
        .replace(/\*([^*\n]+)\*/g, "$1")
        .replace(/`([^`]+)`/g, "$1")
        .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
        .replace(/^#{1,6}\s+/gm, "")
        .replace(/\*\*/g, "")
        .trim();
      if (!explanation) throw new HttpError("A Duda não conseguiu responder agora. Tenta de novo em instantes.", 502);
      await logAiUsage({
        userId: user.id,
        promptTokens: Number(result?.usage?.prompt_tokens || 0),
        completionTokens: Number(result?.usage?.completion_tokens || 0),
        cached: false,
      });
      return jsonResponse({ explanation: `${opening}\n\n${explanation}`, cached: false });
    }

    const questions = await serviceGet(
      `questions?id=eq.${questionId}&select=id,quiz_id,statement,options,correct_index,explanation`,
    );
    const question = questions?.[0];
    if (!question || !Array.isArray(question.options)) {
      throw new HttpError("Questão não encontrada.", 404);
    }
    if (!isFlashcard && selectedIndex >= question.options.length) {
      throw new HttpError("Alternativa inválida.", 400);
    }
    if (!isFlashcard && selectedIndex === question.correct_index) {
      throw new HttpError("Você acertou esta questão. A Duda entra quando a resposta é errada.", 400);
    }

    // Só depois do erro registrado: sem resposta errada no banco,
    // nada de explicação. Isso trava ajuda em prova em andamento
    // e chamada direta à função para pescar gabarito.
    if (isFlashcard) {
      // Flashcard: só depois do Errei registrado neste cartão.
      const attempts = await serviceGet(
        `flashcard_attempts?id=eq.${attemptId}&user_id=eq.${user.id}&question_id=eq.${questionId}&select=is_correct,created_at`,
      );
      const attempt = attempts?.[0];
      const recent = attempt?.created_at &&
        Date.now() - new Date(attempt.created_at).getTime() < 7 * 24 * 60 * 60 * 1000;
      if (!attempt || attempt.is_correct !== false || !recent) {
        throw new HttpError(
          "Marca Errei no cartão primeiro. Aí a Duda explica a resposta.",
          403,
        );
      }
    } else {
      const answers = await serviceGet(
        `quiz_answers?user_id=eq.${user.id}&question_id=eq.${questionId}&select=selected_option,is_correct`,
      );
      const recorded = answers?.[0];
      if (!recorded || recorded.is_correct !== false) {
        throw new HttpError(
          "Responde a questão primeiro. Se errar, a Duda explica onde foi o erro.",
          403,
        );
      }
    }

    // Explicação padrão guardada: mesma questão e mesma
    // alternativa marcada não gastam token de novo nem contam
    // no teto do aluno.
    const isStandardDoubt = doubtText.length === 0;
    if (isStandardDoubt) {
      const cached = await serviceGet(
        `question_doubt_cache?question_id=eq.${questionId}&selected_index=eq.${selectedIndex}&select=explanation`,
      );
      if (cached?.[0]?.explanation) {
        await logAiUsage({
          userId: user.id,
          promptTokens: 0,
          completionTokens: 0,
          cached: true,
        });
        return jsonResponse({ explanation: `${opening}\n\n${cached[0].explanation}`, cached: true });
      }
    }

    await reserveDoubt(user.authorization);

    const quizzes = question.quiz_id
      ? await serviceGet(
          `quizzes?id=eq.${question.quiz_id}&select=title,course`,
        )
      : [];
    const subject = quizzes?.[0]?.course || quizzes?.[0]?.title || "";
    const letters = ["A", "B", "C", "D", "E", "F"];
    const optionsText = question.options
      .map((option: string, index: number) => `${letters[index] || index + 1}) ${option}`)
      .join("\n");

    const systemPrompt = [
      isFlashcard
        ? "Você é a Duda, a IA de dúvidas do Passei Fácil. Você explica UM flashcard para um aluno que acabou de marcar Errei, com tom acolhedor, como uma colega que ajuda, sem bronca e sem fazer o aluno se sentir mal por errar."
        : "Você é a Duda, a IA de dúvidas do Passei Fácil. Você explica UMA questão de prova para um aluno que acabou de errar, com tom acolhedor, como uma colega que ajuda, sem bronca e sem fazer o aluno se sentir mal por errar.",
      "Regras que você nunca quebra:",
      "1. Só fale desta questão e do conteúdo dela. Se a dúvida do aluno for de outro assunto, recuse com educação em uma frase e volte para esta questão. Não responda pergunta fora do tema, nem parcialmente.",
      "2. O gabarito informado é a verdade da questão. Nunca mude o gabarito, nunca diga que outra alternativa é a correta e nunca afirme certeza além do gabarito.",
      "3. Se a questão parecer errada, ambígua ou com gabarito duvidoso, diga isso com honestidade, explique o que dá para entender e sugira tocar em \"Não concordo, mandar pra Perguntas\" para a turma e o especialista conferirem.",
      "4. Explique curto e direto, em português simples de aluno: por que a alternativa correta é correta e onde a alternativa que ele marcou erra. No máximo 6 frases curtas ou 3 tópicos curtos. Sem enrolação, sem repetir o enunciado inteiro.",
      "5. Nunca faça a prova pelo aluno, nunca responda outra questão e nunca ajude em cola.",
      "6. Responda em texto puro, sem markdown: nada de **negrito**, títulos com #, crases ou links. Só frases simples, porque a resposta aparece direto na tela do aluno.",
      "7. A saudação com o nome do aluno e o incentivo já vão antes da sua resposta: não cumprimente de novo e comece direto na explicação. Nada de frase pronta de IA, tipo Claro, Ótima pergunta, Vamos mergulhar ou Espero ter ajudado.",
    ].join("\n");

    const userPrompt = [
      subject ? `Matéria/curso: ${subject}` : "",
      `Enunciado:\n${question.statement}`,
      `Alternativas:\n${optionsText}`,
      `Gabarito conferido: alternativa ${letters[question.correct_index] || question.correct_index + 1}`,
      question.explanation ? `Explicação cadastrada da questão: ${question.explanation}` : "",
      isFlashcard
        ? "O aluno virou o cartão, viu a resposta e marcou Errei."
        : `Alternativa que o aluno marcou e errou: ${letters[selectedIndex] || selectedIndex + 1}`,
      doubtText
        ? `Dúvida do aluno sobre ${isFlashcard ? "este cartão" : "esta questão"}: ${doubtText}`
        : isFlashcard
          ? "O aluno não escreveu dúvida: explique direto por que a resposta do cartão é essa, com um jeito fácil de lembrar."
          : "O aluno não escreveu dúvida: explique direto por que a correta é correta e onde a dele erra.",
    ]
      .filter(Boolean)
      .join("\n\n");

    const openAIResponse = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env("OPENAI_API_KEY")}`,
      },
      body: JSON.stringify({
        model: AI_MODEL,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        reasoning_effort: "low",
        max_completion_tokens: 700,
      }),
    });
    if (!openAIResponse.ok) {
      console.error("Duda OpenAI error:", await openAIResponse.text());
      throw new HttpError("A Duda não conseguiu responder agora. Tenta de novo em instantes.", 502);
    }
    const result = await openAIResponse.json();
    // Texto puro para o aluno: tira marcação crua tipo **negrito**
    // antes de responder e de guardar no cache.
    const explanation = String(result?.choices?.[0]?.message?.content || "")
      .replace(/\*\*([^*]+)\*\*/g, "$1")
      .replace(/__([^_]+)__/g, "$1")
      .replace(/\*([^*\n]+)\*/g, "$1")
      .replace(/`([^`]+)`/g, "$1")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/^#{1,6}\s+/gm, "")
      .replace(/\*\*/g, "")
      .trim();
    if (!explanation) {
      throw new HttpError("A Duda não conseguiu responder agora. Tenta de novo em instantes.", 502);
    }

    await logAiUsage({
      userId: user.id,
      promptTokens: Number(result?.usage?.prompt_tokens || 0),
      completionTokens: Number(result?.usage?.completion_tokens || 0),
      cached: false,
    });

    if (isStandardDoubt) {
      await fetch(`${env("SUPABASE_URL")}/rest/v1/question_doubt_cache`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: env("SUPABASE_SERVICE_ROLE_KEY"),
          Authorization: `Bearer ${env("SUPABASE_SERVICE_ROLE_KEY")}`,
          Prefer: "resolution=ignore-duplicates",
        },
        body: JSON.stringify({
          question_id: questionId,
          selected_index: selectedIndex,
          explanation,
        }),
      }).catch((error) => console.error("cache da Duda falhou:", error));
    }

    return jsonResponse({ explanation: `${opening}\n\n${explanation}`, cached: false });
  } catch (error) {
    console.error("question-doubt error:", error);
    return jsonResponse(
      { error: error instanceof Error ? error.message : "A Duda está indisponível agora." },
      error instanceof HttpError ? error.status : 500,
    );
  }
});
