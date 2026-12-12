import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import "https://deno.land/x/xhr@0.1.0/mod.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

serve(async (req) => {
  // Handle CORS preflight requests
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const { content, contentType, count, mode, pdfOptions } = await req.json();

    if (!content) {
      throw new Error("Nenhum conteúdo fornecido");
    }

    let extractedText = "";

    // Process based on content type
    if (contentType === "image") {
      // For images, use OCR to extract text
      console.log("Processando imagem com OCR...");
      extractedText = await performOCR(content);
    } else if (contentType === "pdf") {
      console.log("Processando texto extraído de PDF...");
      extractedText = content;
    } else {
      // For direct text input
      console.log("Processando texto direto...");
      extractedText = content;
    }

    if (!extractedText || extractedText.trim() === "") {
      if (contentType === "pdf") {
        throw new Error("Não foi possível extrair texto do PDF. Envie um PDF com texto selecionável ou envie as páginas como imagem.");
      }

      throw new Error("Não foi possível extrair texto do conteúdo fornecido");
    }

    const requestedCount = Number(count || 1);
    const questionMode = mode === "pdf" ? "pdf" : mode === "batch" || requestedCount === 10 ? "batch" : "single";
    const expectedCount = questionMode === "batch" ? 10 : 1;

    if (questionMode !== "pdf" && requestedCount !== expectedCount) {
      throw new Error(`O modo selecionado deve solicitar exatamente ${expectedCount} questão${expectedCount === 1 ? "" : "ões"}`);
    }

    if (questionMode === "pdf") {
      const generationCount = Number(pdfOptions?.generationCount || requestedCount || 10);

      if (![10, 20, 30].includes(generationCount)) {
        throw new Error("PDF de conteúdo permite gerar apenas 10, 20 ou 30 questões por vez");
      }

      const questionStart = Math.max(1, Number(pdfOptions?.questionStart || 1));
      const importBatchSize = 10;
      const pdfResult = await processPDFWithOpenAI(extractedText, {
        generationCount,
        questionStart,
        importBatchSize,
      });

      return new Response(JSON.stringify(pdfResult), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    console.log(`Texto extraído com sucesso, gerando ${expectedCount} questão(ões)...`);

    // Generate question using OpenAI
    const generatedQuestion = await generateQuestionWithOpenAI(extractedText, questionMode, expectedCount);
    
    console.log("Questão gerada com sucesso");

    return new Response(JSON.stringify(generatedQuestion), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("Error in generate-question function:", error);
    return new Response(
      JSON.stringify({ error: error.message || "Erro ao processar a solicitação" }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  }
});

async function performOCR(base64Image: string) {
  try {
    // Remove data URL prefix if present
    const base64Data = base64Image.includes("base64,") 
      ? base64Image.split("base64,")[1] 
      : base64Image;

    console.log("Enviando imagem para processamento OCR...");
    
    // Using OpenAI's vision capability for OCR
    const openAIResponse = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${Deno.env.get("OPENAI_API_KEY")}`,
      },
      body: JSON.stringify({
        model: "gpt-4o",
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
                image_url: { url: `data:image/jpeg;base64,${base64Data}` } 
              }
            ]
          }
        ],
        max_tokens: 4000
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
   - difficulty: "facil", "medio" ou "dificil"`;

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
      model: "gpt-4o-mini",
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
      temperature: 0.2,
      max_tokens: options.generationCount === 30 ? 14000 : 9000,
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
        model: "gpt-4o-mini",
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
        temperature: mode === "single" ? 0.2 : 0.7,
        max_tokens: mode === "single" ? 4000 : 9000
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
