import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import "https://deno.land/x/xhr@0.1.0/mod.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

// Mesma IA no Criar com IA e no Mandar questão (foto e texto).
const AI_MODEL = Deno.env.get("AI_MODEL") || "gpt-6-luna";
const AI_FREE_MONTHLY_LIMIT = 100;
const AI_PREMIUM_MONTHLY_LIMIT = 300;

class HttpError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

interface AIQuota {
  reservation_id: string | null;
  is_admin: boolean;
  used: number;
  remaining: number;
  limit: number;
  is_free_trial?: boolean;
}

// Teto mensal de IA conferido no servidor, antes de gastar token:
// a RPC reserva a cota de forma atômica (admin ilimitado, Premium
// tem mais IA, grátis cria quiz com IA com teto escondido) e o
// acerto devolve o que não foi gerado. Mensagem ao aluno sem
// anunciar quantidade do grátis.
async function callQuotaRpc(req: Request, name: string, body: Record<string, unknown>) {
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const authorization = req.headers.get("Authorization") || "";
  if (!supabaseUrl || !anonKey) {
    throw new HttpError("IA indisponível: configuração do servidor incompleta.", 500);
  }
  if (!authorization.toLowerCase().startsWith("bearer ")) {
    throw new HttpError("login necessario", 401);
  }
  const response = await fetch(`${supabaseUrl}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: anonKey,
      Authorization: authorization,
    },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const message = String(data?.message || data?.hint || "Não deu para conferir o limite de IA.");
    if (/limite_ia_mes|limite_ia_50_mes|teste_gratis_ia_esgotado|teste_gratis_ia_10_por_quiz/.test(message)) {
      throw new HttpError(
        "A IA deste mês acabou. Renova no dia 1º. Premium libera mais IA.",
        429,
      );
    }
    if (/premium necessario/.test(message)) {
      throw new HttpError("Este uso da IA é Premium. Criar quiz com IA continua grátis.", 403);
    }
    if (/login necessario/.test(message)) throw new HttpError("login necessario", 401);
    throw new HttpError(message, response.status >= 400 && response.status < 500 ? response.status : 500);
  }
  return Array.isArray(data) ? data[0] : data;
}

async function reserveAIQuota(req: Request, count: number, context: string, quizId: string | null): Promise<AIQuota> {
  const row = await callQuotaRpc(req, "reserve_ai_question_quota", { p_count: count, p_context: context, p_quiz_id: quizId });
  return {
    reservation_id: row?.reservation_id || null,
    is_admin: Boolean(row?.is_admin),
    used: Number(row?.used || 0),
    remaining: Number(row?.remaining ?? AI_FREE_MONTHLY_LIMIT),
    limit: Number(row?.limit || AI_FREE_MONTHLY_LIMIT),
    is_free_trial: Boolean(row?.is_free_trial),
  };
}

async function settleAIQuota(req: Request, quota: AIQuota | null, actualCount: number) {
  if (!quota?.reservation_id) return quota;
  try {
    const row = await callQuotaRpc(req, "settle_ai_question_quota", {
      p_reservation_id: quota.reservation_id,
      p_actual_count: actualCount,
    });
    return {
      ...quota,
      used: Number(row?.used ?? quota.used),
      remaining: Number(row?.remaining ?? quota.remaining),
      is_free_trial: Boolean(row?.is_free_trial ?? quota.is_free_trial),
    };
  } catch (error) {
    // A reserva já contou no teto; falhar o acerto nunca libera uso
    // além do limite, só pode contar questão não gerada neste mês.
    console.error("settle_ai_question_quota falhou:", error);
    return quota;
  }
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  let quota: AIQuota | null = null;
  try {
    const { content, contentType, count, mode, pdfOptions, context, quizId } = await req.json();
    // PDF escaneado: o navegador renderiza as páginas como imagem e
    // manda o lote aqui para a IA de visão transcrever (pdf_images).
    const isPdfImages = contentType === "pdf_images";
    if (isPdfImages) {
      if (
        !Array.isArray(content) || content.length === 0 || content.length > 10 ||
        !content.every((x: unknown) => typeof x === "string" && x.startsWith("data:image/"))
      ) {
        throw new Error("Lote de páginas do PDF inválido");
      }
      if (mode !== "pdf") throw new Error("Páginas de PDF escaneado usam o modo pdf");
    } else if (!content || typeof content !== "string") {
      throw new Error("Nenhum conteúdo fornecido");
    }

    const requestedCount = Number(count || 1);
    const questionMode = mode === "pdf" ? "pdf" : mode === "batch" || requestedCount === 10 ? "batch" : "single";
    const expectedCount = questionMode === "batch" ? 10 : 1;
    if (questionMode !== "pdf" && requestedCount !== expectedCount) {
      throw new Error(`O modo selecionado deve solicitar exatamente ${expectedCount} questão${expectedCount === 1 ? "" : "ões"}`);
    }
    const generationCount = questionMode === "pdf"
      ? Number(pdfOptions?.generationCount || requestedCount || 10)
      : expectedCount;
    if (questionMode === "pdf" && ![10, 20, 30].includes(generationCount)) {
      throw new Error("PDF de conteúdo permite gerar apenas 10, 20 ou 30 questões por vez");
    }

    // Reserva ANTES do OCR/geração: sem Premium ou sem cota, nenhum
    // token é gasto, mesmo chamando a função direto.
    quota = await reserveAIQuota(req, generationCount, context === "create_quiz" ? "create_quiz" : "premium", typeof quizId === "string" ? quizId : null);

    let extractedText = "";
    if (contentType === "image") {
      console.log("Processando imagem com OCR...");
      extractedText = await performOCR(content);
    } else if (isPdfImages) {
      // Visão página a página, na ordem, e o texto junto entra no
      // mesmo fluxo de PDF (questões prontas em lotes de 10).
      const pageStart = Math.max(1, Number(pdfOptions?.pageStart || 1));
      const pageTexts: string[] = [];
      for (let i = 0; i < content.length; i++) {
        console.log(`Processando página escaneada ${pageStart + i} com OCR...`);
        pageTexts.push(`--- Página ${pageStart + i} ---\n${await performOCR(content[i])}`);
      }
      extractedText = pageTexts.join("\n\n");
    } else {
      extractedText = content;
    }
    if (!extractedText || extractedText.trim() === "") {
      if (contentType === "pdf" || isPdfImages) {
        throw new Error("Não consegui ler este PDF. Tenta de novo.");
      }
      throw new Error("Não foi possível extrair texto do conteúdo fornecido");
    }

    if (questionMode === "pdf") {
      const questionStart = Math.max(1, Number(pdfOptions?.questionStart || 1));
      const pdfResult = await processPDFWithOpenAI(extractedText, {
        generationCount,
        questionStart,
        importBatchSize: 10,
      });
      const settled = await settleAIQuota(req, quota, pdfResult.questions.length);
      quota = null;
      return new Response(JSON.stringify({ ...pdfResult, quota: settled }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const questions = await generateQuestionWithOpenAI(extractedText, questionMode, expectedCount);
    const settled = await settleAIQuota(req, quota, questions.length);
    quota = null;
    return new Response(JSON.stringify({ questions, quota: settled }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    if (quota) await settleAIQuota(req, quota, 0);
    console.error("Error in generate-question function:", error);
    return new Response(
      JSON.stringify({ error: error.message || "Erro ao processar a solicitação" }),
      {
        status: error instanceof HttpError ? error.status : 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  }
});

async function performOCR(base64Image: string) {
  try {
    // Remove data URL prefix if present, mantendo o tipo da imagem
    const match = base64Image.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([\s\S]*)$/);
    const mimeType = match?.[1] || "image/jpeg";
    const base64Data = match?.[2] || base64Image;

    console.log("Enviando imagem para processamento OCR...");
    
    // Using OpenAI's vision capability for OCR
    const openAIResponse = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${Deno.env.get("OPENAI_API_KEY")}`,
      },
      body: JSON.stringify({
        model: AI_MODEL,
        messages: [
          {
            role: "system", 
            content: "Você é um assistente especializado em extrair texto de imagens com precisão. Extraia todo o texto visível da imagem sem adicionar interpretações ou comentários. Preserve a formatação quando possível, incluindo quebras de linha e espaçamentos importantes. Não omita nenhuma parte do texto, mesmo que pareça irrelevante. Se houver tabelas, diagramas ou elementos gráficos, descreva-os e extraia qualquer texto contido neles."
          },
          {
            role: "user",
            content: [
              { type: "text", text: "Extraia todo o texto desta imagem:" },
              { 
                type: "image_url", 
                image_url: { url: `data:${mimeType};base64,${base64Data}`, detail: "high" } 
              }
            ]
          }
        ],
        reasoning_effort: "low",
        max_completion_tokens: 6000
      }),
    });

    if (!openAIResponse.ok) {
      const errorText = await openAIResponse.text();
      console.error("OpenAI OCR error response:", errorText);
      throw new Error(`OCR API error: ${errorText}`);
    }

    const ocrResult = await openAIResponse.json();
    console.log("OCR concluído com sucesso");
    return ocrResult.choices[0].message.content;
  } catch (error) {
    console.error("OCR error:", error);
    throw new Error("Falha ao extrair texto da imagem");
  }
}

function extractFirstJson(text: string) {
  const trimmedText = text.trim();
  const firstArray = trimmedText.indexOf("[");
  const firstObject = trimmedText.indexOf("{");

  if (firstArray === -1 && firstObject === -1) {
    throw new Error("Nenhum JSON válido encontrado na resposta da IA.");
  }

  const startsWithArray = firstArray !== -1 && (firstObject === -1 || firstArray < firstObject);
  const start = startsWithArray ? firstArray : firstObject;
  const end = startsWithArray ? trimmedText.lastIndexOf("]") : trimmedText.lastIndexOf("}");

  if (end <= start) {
    throw new Error("JSON incompleto na resposta da IA.");
  }

  try {
    return JSON.parse(trimmedText.slice(start, end + 1));
  } catch (e) {
    throw new Error("Falha ao fazer parse do JSON extraído: " + e.message);
  }
}

function normalizeQuestions(questionData: unknown, expectedCount: number, allowUpTo = false) {
  const questions = Array.isArray(questionData) ? questionData : [questionData];

  if (allowUpTo) {
    if (questions.length > expectedCount) {
      throw new Error(`Quantidade inválida: esperado no máximo ${expectedCount}, recebido ${questions.length}`);
    }
  } else if (questions.length !== expectedCount) {
    throw new Error(`Quantidade inválida: esperado ${expectedCount}, recebido ${questions.length}`);
  }

  return questions.map((question, index) => {
    if (!question || typeof question !== "object") {
      throw new Error(`Questão ${index + 1} inválida`);
    }

    const data = question as Record<string, unknown>;
    const options = data.options;
    const correctIndex = data.correct_index;

    if (
      typeof data.statement !== "string" ||
      !Array.isArray(options) ||
      options.length < 2 ||
      !options.every(option => typeof option === "string" && option.trim() !== "") ||
      typeof correctIndex !== "number" ||
      correctIndex < 0 ||
      correctIndex >= options.length
    ) {
      throw new Error(`Formato da questão ${index + 1} inválido ou incompleto`);
    }

    return {
      statement: data.statement,
      options,
      correct_index: correctIndex,
      explanation: typeof data.explanation === "string" ? data.explanation : "",
      theme: typeof data.theme === "string" ? data.theme : "",
      difficulty: typeof data.difficulty === "string" ? data.difficulty : "",
      ai_completed_fields: Array.isArray(data.ai_completed_fields)
        ? data.ai_completed_fields.filter((x) => typeof x === "string")
        : [],
      missing_fields: Array.isArray(data.missing_fields)
        ? data.missing_fields.filter((x) => typeof x === "string")
        : [],
      completeness_notes: typeof data.completeness_notes === "string"
        ? data.completeness_notes
        : "",
      origin: "importado_via_ia",
      createdAt: new Date().toISOString(),
    };
  });
}

function buildSystemPrompt(mode: "single" | "batch", count: number) {
  const outputContract = `Retorne APENAS um array JSON válido com ${count} item${count === 1 ? "" : "s"}. Cada item deve ter:
   - statement: enunciado formatado com quebras de linha quando útil
   - options: array com alternativas, sem A/B/C/D no texto
   - correct_index: índice da alternativa correta, começando em 0
   - explanation: justificativa da resposta correta
   - theme: tema principal da questão
   - difficulty: "facil", "medio" ou "dificil"
   - ai_completed_fields: campos que você completou porque faltavam na origem, dentre "enunciado", "alternativas", "gabarito", "explicacao"; vazio se nada faltava
   - missing_fields: campos que faltavam na origem, dentre "enunciado", "alternativas", "gabarito", "explicacao", "imagem"; vazio se nada faltava
   - completeness_notes: nota curta do que faltava e foi completado`;

  if (mode === "single") {
    return `Você é um assistente especializado em estruturar questões de múltipla escolha.

Modo selecionado: Criar 1 questão.

Regras obrigatórias:
1. Retorne somente 1 questão.
2. Se o usuário enviou uma questão pronta, inclusive extraída de imagem, interprete e organize apenas aquela questão.
3. Mantenha o sentido original da questão enviada.
4. Não crie variações da questão pronta.
5. Não gere uma lista de 10 questões.
6. Se o conteúdo enviado não for uma questão pronta, crie apenas 1 questão nova com base no conteúdo.
7. Se a questão pronta trouxer alternativas e gabarito, preserve-os sempre que possível.
8. Se a questão pronta não trouxer alternativas suficientes ou gabarito explícito, complete com alternativas plausíveis e defina a resposta correta a partir do conteúdo.

${outputContract}`;
  }

  return `Você é um assistente especializado em criar questões novas de múltipla escolha para estudo.

Modo selecionado: Gerar 10 questões.

Regras obrigatórias:
1. Gere exatamente 10 questões novas.
2. Use o tema, texto ou conteúdo extraído de imagem como base.
3. Não apenas organize uma questão pronta; neste modo, crie questões novas a partir do material.
4. Varie os enunciados e distribua dificuldades quando fizer sentido.

${outputContract}`;
}

function buildPDFPrompt(generationCount: number, questionStart: number, importBatchSize: number) {
  const questionEnd = questionStart + importBatchSize - 1;

  return `Você é um assistente especializado em processar PDFs educacionais.

Sua tarefa é detectar automaticamente se o texto extraído do PDF contém:
1. questões prontas; ou
2. conteúdo de estudo, apostila, resumo ou ebook.

O texto pode vir da leitura de páginas escaneadas, com marcadores "--- Página N ---": ignore os marcadores e junte a questão que continua na página seguinte.

Regras para PDF com questões prontas:
- Importe e organize apenas questões existentes no PDF.
- Mantenha o sentido original das questões.
- Não invente questões novas.
- Use o intervalo solicitado: questões ${questionStart} a ${questionEnd}, considerando a ordem em que aparecem no PDF.
- Retorne no máximo ${importBatchSize} questões prontas.
- Se houver mais de 30 questões no PDF, marque hasMoreThanThirty como true e explique que o usuário deve escolher intervalos.
- Nunca finja que questões excedentes não existem. Informe remainingQuestions quando houver mais questões depois do intervalo retornado.

Regras para PDF de conteúdo de estudo:
- Gere exatamente ${generationCount} questões novas a partir do conteúdo.
- Só são permitidas quantidades de 10, 20 ou 30 por vez.
- Não gere 100, 500 ou 1000 questões de uma vez.

Cada questão deve ter:
- statement: enunciado
- options: alternativas sem A/B/C/D
- correct_index: índice da correta começando em 0
- explanation: justificativa
- theme: tema
- difficulty: "facil", "medio" ou "dificil"
- ai_completed_fields: campos completados porque faltavam no PDF, dentre "enunciado", "alternativas", "gabarito", "explicacao"
- missing_fields: campos que faltavam no PDF, dentre "enunciado", "alternativas", "gabarito", "explicacao", "imagem"
- completeness_notes: nota curta do que faltava e foi completado

Questão de prova quase nunca vem completa: se faltar alternativa, gabarito ou pedaço do enunciado, complete pelo contexto para o aluno estudar e marque nos campos acima. Nunca invente questão nova no modo de questões prontas.

Retorne APENAS um objeto JSON válido neste formato:
{
  "pdfType": "ready_questions" ou "study_content",
  "questionsFound": número estimado de questões prontas encontradas no PDF; use 0 se for conteúdo de estudo,
  "hasMoreThanThirty": boolean,
  "remainingQuestions": número de questões prontas restantes após o intervalo retornado; use 0 se não houver ou se for conteúdo de estudo,
  "message": resumo curto em português,
  "questions": [ ...questões... ]
}`;
}

async function processPDFWithOpenAI(text: string, options: {
  generationCount: number;
  questionStart: number;
  importBatchSize: number;
}) {
  console.log("Enviando texto de PDF para classificação e processamento...");
  const systemPrompt = buildPDFPrompt(options.generationCount, options.questionStart, options.importBatchSize);

  const openAIResponse = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${Deno.env.get("OPENAI_API_KEY")}`,
    },
    body: JSON.stringify({
      model: AI_MODEL,
      messages: [
        {
          role: "system",
          content: systemPrompt,
        },
        {
          role: "user",
          content: text,
        },
      ],
      reasoning_effort: "low",
      max_completion_tokens: options.generationCount === 30 ? 24000 : 16000,
    }),
  });

  if (!openAIResponse.ok) {
    const errorText = await openAIResponse.text();
    console.error("OpenAI PDF processing error response:", errorText);
    throw new Error(`OpenAI API error: ${errorText}`);
  }

  const result = await openAIResponse.json();
  const responseText = result.choices[0].message.content;
  console.log("Resposta bruta da OpenAI para PDF:", responseText);
  const parsed = extractFirstJson(responseText);

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("A API retornou um formato de PDF inválido");
  }

  const data = parsed as Record<string, unknown>;
  const pdfType = data.pdfType === "ready_questions" ? "ready_questions" : "study_content";
  const expectedCount = pdfType === "ready_questions" ? options.importBatchSize : options.generationCount;
  const questions = normalizeQuestions(data.questions, expectedCount, pdfType === "ready_questions");
  const questionsFound = typeof data.questionsFound === "number"
    ? data.questionsFound
    : pdfType === "ready_questions"
      ? questions.length
      : 0;
  const returnedEnd = options.questionStart + questions.length - 1;
  const remainingQuestions = typeof data.remainingQuestions === "number"
    ? Math.max(0, data.remainingQuestions)
    : pdfType === "ready_questions"
      ? Math.max(0, questionsFound - returnedEnd)
      : 0;

  if (pdfType === "study_content" && questions.length !== options.generationCount) {
    throw new Error(`PDF de conteúdo deve retornar exatamente ${options.generationCount} questões`);
  }

  return {
    questions,
    summary: {
      pdfType,
      questionsFound,
      questionsReturned: questions.length,
      importedRange: pdfType === "ready_questions"
        ? { start: options.questionStart, end: returnedEnd }
        : undefined,
      remainingQuestions,
      hasMoreThanThirty: Boolean(data.hasMoreThanThirty) || questionsFound > 30,
      message: typeof data.message === "string" ? data.message : "",
    },
  };
}

async function generateQuestionWithOpenAI(text: string, mode: "single" | "batch", count: number) {
  try {
    console.log("Enviando texto para geração de questão...");
    const systemPrompt = buildSystemPrompt(mode, count);
    
    const openAIResponse = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${Deno.env.get("OPENAI_API_KEY")}`,
      },
      body: JSON.stringify({
        model: AI_MODEL,
        messages: [
          {
            role: "system",
            content: systemPrompt
          },
          {
            role: "user",
            content: text
          }
        ],
        reasoning_effort: "low",
        max_completion_tokens: mode === "single" ? 6000 : 16000
      }),
    });

    if (!openAIResponse.ok) {
      const errorText = await openAIResponse.text();
      console.error("OpenAI question generation error response:", errorText);
      throw new Error(`OpenAI API error: ${errorText}`);
    }

    const result = await openAIResponse.json();
    const responseText = result.choices[0].message.content;
    console.log('Resposta bruta da OpenAI:', responseText);
    try {
      // Usar parser robusto
      const questionData = extractFirstJson(responseText);
      return normalizeQuestions(questionData, count);
    } catch (jsonError) {
      console.error("Error parsing JSON:", jsonError, responseText);
      throw new Error("A API retornou um formato de JSON inválido");
    }
  } catch (error) {
    console.error("OpenAI error:", error);
    throw error;
  }
}
