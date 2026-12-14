/**
 * Importação de questões em lote para administrador.
 *
 * O Juliano gera as questões numa IA fora do Passei Fácil, cola o texto
 * padronizado na tela de importação e sobe em lote, sem gastar os tokens
 * da IA do site. Este arquivo só interpreta e confere o texto: nada é
 * gravado aqui. A gravação acontece na página, depois da prévia e da
 * confirmação dele, no mesmo padrão das questões criadas manualmente
 * (statement, options, correct_index, explanation).
 */

export interface ParsedQuestion {
  index: number;
  statement: string;
  options: string[];
  correctIndex: number | null;
  subject: string;
  explanation: string;
  errors: string[];
  needsReview: boolean;
  duplicateInBatch: boolean;
  duplicateInQuiz: boolean;
}

export const MAX_QUESTIONS_PER_BATCH = 200;

export const QUESTION_TEMPLATE = `Pergunta: Qual é a função da mitocôndria?
A) Produzir energia
B) Guardar o DNA
C) Fazer a digestão
D) Produzir hormônios
Correta: A
Matéria: Biologia
Explicação: A mitocôndria produz a maior parte da energia da célula.

---
Pergunta: Quanto é 2 + 2?
A) 3
B) 4
C) 5
D) 6
Correta: B
Matéria: Matemática`;

export const EXTERNAL_AI_PROMPT = `ANTES DE QUALQUER COISA, faça somente esta pergunta e aguarde a minha resposta: "Quer que eu coloque as questões também aqui no chat ou prefere só o arquivo .txt para baixar?" Não crie nem entregue nenhuma questão antes de eu responder. Depois que eu escolher, siga as regras abaixo: se eu escolher o arquivo, entregue um arquivo .txt para baixar com as questões no formato indicado; se eu escolher o chat, cole as questões aqui no chat no mesmo formato.

Crie 20 questões de múltipla escolha sobre [MATÉRIA E TEMA], nível [faculdade/ensino médio], com 4 alternativas cada e só uma correta. Você deve responder cada questão que criar: a linha Correta vem sempre preenchida com a letra da resposta certa, nunca em branco e nunca com ?. Confira cada gabarito antes de responder e inclua uma explicação curta de por que aquela alternativa é a correta.


Depois da minha escolha, entregue SOMENTE no formato abaixo, sem introdução, sem comentários e sem numeração nas perguntas. Separe cada questão com uma linha contendo apenas ---

Pergunta: texto da pergunta
A) alternativa
B) alternativa
C) alternativa
D) alternativa
Correta: B
Matéria: nome da matéria
Explicação: explicação curta da resposta

---
Pergunta: próxima pergunta
...`;

export const TRANSCRIPTION_PROMPT = `ANTES DE QUALQUER COISA, faça somente esta pergunta e aguarde a minha resposta: "Quer que eu coloque as questões também aqui no chat ou prefere só o arquivo .txt para baixar?" Não transcreva nem entregue nenhuma questão antes de eu responder. Depois que eu escolher, siga as regras abaixo: se eu escolher o arquivo, entregue um arquivo .txt para baixar com as questões no formato indicado; se eu escolher o chat, cole as questões aqui no chat no mesmo formato.

Transcreva as questões das imagens ou do PDF que vou enviar, exatamente como elas estão, para eu importar no Passei Fácil.

Regras obrigatórias:
- Transcreva na íntegra tudo o que existe e está legível, sem resumir e sem corrigir. Nunca altere o que está legível.
- Se faltar texto ou alguma parte da questão na imagem ou no PDF, complete somente a parte que falta, com base no contexto do enunciado e das alternativas. Só complete quando estiver faltando.
- Tudo o que você completar deve ser registrado na linha Explicação da questão, começando exatamente com "Parte completada pela IA:", dizendo o que foi completado, para eu revisar antes de importar.
- Se faltar tanto que não dê para completar com segurança, não invente: mantenha Correta: ? e avise na linha Explicação o que está faltando.
- Mantenha o enunciado completo, incluindo texto de apoio, citações, tabelas descritas em texto e comandos, quando fizerem parte da questão. Preserve as quebras de linha do texto de apoio.
- Liste as alternativas na ordem original, com o texto completo de cada uma.
- Responda cada questão e traga a resposta na linha Correta. Se houver gabarito na fonte, use ele. Se não houver, resolva a questão você mesmo e indique a alternativa correta. A linha Correta nunca fica em branco.
- Só escreva Correta: ? se você não tiver certeza da resposta ou se faltar parte essencial da questão. Nunca chute disfarçado de certeza: na dúvida, Correta: ? para eu revisar na prévia.
- Informe a matéria somente quando ela estiver identificável na fonte. Se não estiver, omita a linha Matéria.
- Inclua uma Explicação curta justificando por que a alternativa indicada é a correta, para eu conferir na prévia. Se houver gabarito comentado na fonte, use ele. O registro de parte completada ou de trecho faltando continua obrigatório quando houver.


Depois da minha escolha, entregue SOMENTE no formato abaixo, sem introdução, sem comentários fora do formato e sem numeração nas perguntas. Separe cada questão com uma linha contendo apenas ---

Pergunta: enunciado completo da questão, com o texto de apoio nas linhas seguintes quando houver
A) alternativa
B) alternativa
C) alternativa
D) alternativa
E) alternativa, somente se existir na fonte
Correta: B
Matéria: nome da matéria, somente se identificável
Explicação: justificativa curta da resposta correta, ou registro começando com "Parte completada pela IA:" quando algo tiver sido completado

---
Pergunta: próxima questão transcrita
...`;

export const SITE_CONVERSION_PROMPT = `ANTES DE QUALQUER COISA, faça somente esta pergunta e aguarde a minha resposta: "Quer que eu coloque as questões também aqui no chat ou prefere só o arquivo .txt para baixar?" Não converta nem entregue nenhuma questão antes de eu responder. Depois que eu escolher, siga as regras abaixo: se eu escolher o arquivo, entregue um arquivo .txt para baixar com as questões no formato indicado; se eu escolher o chat, cole as questões aqui no chat no mesmo formato.

Converta as questões que vou colar abaixo, copiadas de outro site, para o formato de importação do Passei Fácil.

Regras obrigatórias:
- Converta todas as questões copiadas, na mesma ordem, sem pular nenhuma.
- Mantenha cada enunciado completo, incluindo texto de apoio quando fizer parte da questão, sem resumir e sem alterar o conteúdo.
- Liste as alternativas na ordem original, com o texto completo de cada uma. Se a questão tiver alternativa E, mantenha. Se tiver só A até D, não invente a E.
- Responda cada questão e traga a resposta na linha Correta. Se a resposta estiver no texto copiado, inclusive em gabarito separado no fim da página, use ela. Se não houver gabarito, resolva a questão você mesmo e indique a alternativa correta. A linha Correta nunca fica em branco.
- Só escreva Correta: ? se você não tiver certeza da resposta. Nunca chute disfarçado de certeza: na dúvida, Correta: ? para eu revisar na prévia.
- Informe a matéria somente quando ela estiver identificável no texto copiado. Se não estiver, omita a linha Matéria.
- Inclua uma Explicação curta justificando por que a alternativa indicada é a correta, para eu conferir na prévia. Se houver gabarito comentado no texto copiado, use ele.
- Ignore menus, propagandas, botões, comentários de usuários e qualquer texto da página que não faça parte das questões.
- Se alguma questão copiada estiver incompleta, converta o que existe, escreva Correta: ? e avise na linha Explicação o que está faltando. Não invente o trecho que falta.


Depois da minha escolha, entregue SOMENTE no formato abaixo, sem introdução, sem comentários fora do formato e sem numeração nas perguntas. Separe cada questão com uma linha contendo apenas ---

Pergunta: enunciado completo da questão, com o texto de apoio nas linhas seguintes quando houver
A) alternativa
B) alternativa
C) alternativa
D) alternativa
E) alternativa, somente se existir na fonte
Correta: B
Matéria: nome da matéria, somente se identificável
Explicação: justificativa curta da resposta correta

---
Pergunta: próxima questão convertida
...

QUESTÕES COPIADAS DO SITE:
[cole aqui o texto copiado do site, incluindo o gabarito separado do fim da página, se houver]`;

function cleanLine(line: string): string {
  return line.replace(/\*\*/g, "").replace(/^#+\s*/, "").trim();
}

export function normalizeStatement(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

interface Draft {
  statement: string;
  options: string[];
  correctLetter: string;
  correctUnknown: boolean;
  subject: string;
  explanation: string;
  lastField: "statement" | "option" | "explanation" | null;
}

function newDraft(): Draft {
  return {
    statement: "",
    options: [],
    correctLetter: "",
    correctUnknown: false,
    subject: "",
    explanation: "",
    lastField: null,
  };
}

function hasContent(d: Draft): boolean {
  return Boolean(d.statement || d.options.length || d.correctLetter || d.correctUnknown);
}

/**
 * Interpreta o texto colado. Aceita variações razoáveis: a) minúsculo,
 * Correta: b, Gabarito: B, matéria herdada do lote quando não vier na
 * questão, questões separadas por linha em branco ou ---.
 */
export function parseQuestionsText(
  text: string,
  batchSubject: string
): ParsedQuestion[] {
  const drafts: Draft[] = [];
  let current = newDraft();
  let blankPending = false;

  const pushCurrent = () => {
    if (hasContent(current)) drafts.push(current);
    current = newDraft();
    blankPending = false;
  };

  for (const rawLine of text.split(/\r?\n/)) {
    const line = cleanLine(rawLine);
    if (!line) {
      // Linha em branco dentro de enunciado longo vira quebra de parágrafo
      // quando o texto continua. Entre questões, ela é só separador.
      if (current.lastField === "statement" || current.lastField === "explanation") {
        blankPending = true;
      }
      continue;
    }
    if (/^-{3,}$/.test(line) || /^={3,}$/.test(line)) {
      pushCurrent();
      continue;
    }
    const hadBlankLine = blankPending;
    blankPending = false;

    const questionMatch = line.match(
      /^(?:pergunta|quest[aã]o)\s*\d*\s*[:.)-]\s*(.*)$/i
    );
    if (questionMatch) {
      if (hasContent(current)) pushCurrent();
      current.statement = questionMatch[1].trim();
      current.lastField = "statement";
      continue;
    }

    const unknownCorrectMatch = line.match(
      /^(?:correta|gabarito|resposta(?:\s+correta)?)\s*[:.)-]\s*\?\s*$/i
    );
    if (unknownCorrectMatch) {
      current.correctLetter = "";
      current.correctUnknown = true;
      current.lastField = null;
      continue;
    }

    const correctMatch = line.match(
      /^(?:correta|gabarito|resposta(?:\s+correta)?)\s*[:.)-]\s*\(?([a-eA-E])\b/i
    );
    if (correctMatch) {
      current.correctLetter = correctMatch[1].toUpperCase();
      current.correctUnknown = false;
      current.lastField = null;
      continue;
    }

    const subjectMatch = line.match(
      /^(?:mat[eé]ria|assunto|disciplina)\s*[:.)-]\s*(.+)$/i
    );
    if (subjectMatch) {
      current.subject = subjectMatch[1].trim();
      current.lastField = null;
      continue;
    }

    const explanationMatch = line.match(
      /^(?:explica[cç][aã]o|coment[aá]rio|justificativa)\s*[:.)-]\s*(.*)$/i
    );
    if (explanationMatch) {
      current.explanation = explanationMatch[1].trim();
      current.lastField = "explanation";
      continue;
    }

    const optionMatch = line.match(/^\(?([a-eA-E])\s*[).:-]\s+(.+)$/);
    if (optionMatch && current.statement) {
      current.options.push(optionMatch[2].trim());
      current.lastField = "option";
      continue;
    }

    // Linha de continuação do campo anterior (pergunta ou alternativa
    // quebrada em duas linhas pela IA externa).
    if (current.lastField === "statement") {
      const separator = hadBlankLine ? "\n\n" : "\n";
      current.statement = current.statement
        ? `${current.statement}${separator}${line}`
        : line;
    } else if (current.lastField === "option" && current.options.length) {
      const last = current.options.length - 1;
      current.options[last] = `${current.options[last]} ${line}`.trim();
    } else if (current.lastField === "explanation") {
      const separator = hadBlankLine ? "\n\n" : "\n";
      current.explanation = current.explanation
        ? `${current.explanation}${separator}${line}`
        : line;
    } else if (!current.statement) {
      // Texto solto antes de qualquer "Pergunta:": trata como enunciado,
      // para a conferência apontar o que faltar em vez de sumir com ele.
      current.statement = line.replace(/^\d+\s*[).:-]\s*/, "");
      current.lastField = "statement";
    }
  }
  pushCurrent();

  const seen = new Map<string, number>();
  return drafts.map((draft, i) => {
    const statement = draft.statement.trim();
    const options = draft.options.map((o) => o.trim());
    const correctIndex = draft.correctLetter
      ? draft.correctLetter.charCodeAt(0) - 65
      : null;

    const key = normalizeStatement(statement);
    const duplicateInBatch = Boolean(key && seen.has(key));
    if (key && !seen.has(key)) seen.set(key, i);

    const question: ParsedQuestion = {
      index: i + 1,
      statement,
      options,
      correctIndex,
      subject: draft.subject || batchSubject.trim(),
      explanation: draft.explanation.trim(),
      errors: [],
      needsReview: draft.correctUnknown,
      duplicateInBatch,
      duplicateInQuiz: false,
    };
    question.errors = validateQuestion(question);
    return question;
  });
}

/**
 * Confere uma questão da prévia e devolve os problemas dela.
 * Usado na leitura do texto e de novo a cada clique ou edição na prévia,
 * para as contagens de prontas e pendentes atualizarem na hora.
 */
export function validateQuestion(q: ParsedQuestion): string[] {
  const errors: string[] = [];
  const statement = q.statement.trim();
  const options = q.options.map((o) => o.trim());

  if (!statement) errors.push("Pergunta vazia.");
  else if (statement.length < 5)
    errors.push("Pergunta muito curta, confira o enunciado.");
  if (options.length < 2)
    errors.push("Menos de 2 alternativas. Coloque pelo menos A) e B).");
  if (options.some((o) => !o)) errors.push("Tem alternativa vazia.");
  if (q.needsReview && q.correctIndex === null)
    errors.push(
      "Gabarito pendente de revisão: veio \"Correta: ?\". Clique na alternativa correta aqui na prévia para liberar esta questão."
    );
  else if (q.correctIndex === null)
    errors.push(
      "Faltou a resposta correta. Clique na alternativa correta aqui na prévia."
    );
  else if (q.correctIndex >= options.length)
    errors.push(
      `A correta é a letra ${String.fromCharCode(65 + q.correctIndex)}, mas só existem ${options.length} alternativas. Clique numa alternativa existente para corrigir.`
    );
  const normalizedOptions = options.map(normalizeStatement);
  if (new Set(normalizedOptions).size !== normalizedOptions.length)
    errors.push("Tem alternativas repetidas na mesma questão.");
  if (q.duplicateInBatch)
    errors.push("Pergunta repetida dentro deste lote.");

  return errors;
}

/**
 * Marca a alternativa clicada na prévia como a correta.
 * Serve para corrigir gabarito errado e para liberar questão que veio
 * com "Correta: ?", que sai da pendência e entra nas prontas.
 */
export function withCorrectAnswer(
  q: ParsedQuestion,
  optionIndex: number
): ParsedQuestion {
  if (optionIndex < 0 || optionIndex >= q.options.length) return q;
  const updated: ParsedQuestion = {
    ...q,
    correctIndex: optionIndex,
    needsReview: false,
  };
  updated.errors = validateQuestion(updated);
  return updated;
}

/**
 * Aplica edição de texto feita na prévia e reconfere a questão.
 * Repetidas dentro do lote são recalculadas em refreshBatchDuplicates.
 */
export function withEditedText(
  q: ParsedQuestion,
  patch: Partial<Pick<ParsedQuestion, "statement" | "options" | "explanation">>
): ParsedQuestion {
  const updated: ParsedQuestion = { ...q, ...patch };
  updated.errors = validateQuestion(updated);
  return updated;
}

/** Recalcula repetidas dentro do lote depois de uma edição na prévia. */
export function refreshBatchDuplicates(
  questions: ParsedQuestion[]
): ParsedQuestion[] {
  const seen = new Set<string>();
  return questions.map((q) => {
    const key = normalizeStatement(q.statement);
    const duplicateInBatch = Boolean(key && seen.has(key));
    if (key) seen.add(key);
    if (duplicateInBatch === q.duplicateInBatch) return q;
    const updated = { ...q, duplicateInBatch };
    updated.errors = validateQuestion(updated);
    return updated;
  });
}

/**
 * Monta os dados da prova nova como a criação normal de quiz
 * (AddQuizModal), que já funciona no site.
 *
 * Tipos conferidos no banco: title, color, visibility, faculty,
 * course_year, course e share_code são texto (ou nulo). Já
 * area_of_interest é UUID de interest_areas e subarea_of_interest é
 * UUID de interest_subareas: na tela normal o aluno escolhe numa lista
 * e o que vai para o banco é o id do cadastro, nunca o nome escrito.
 * A importação mandava a matéria em texto ("Alimentos") em
 * area_of_interest e o banco recusava com "invalid input syntax for
 * type uuid". Por isso a matéria do lote, que é texto livre, vai em
 * course, e area_of_interest só entra quando vier um id válido
 * escolhido da lista de áreas cadastradas. Campo opcional vazio é
 * omitido, como na criação normal.
 */
export interface NewQuizImportFields {
  title: string;
  course: string;
  faculty: string;
  courseYear: string;
  subject: string;
  visibility: "public" | "private";
  userId: string;
  /** Id de interest_areas escolhido da lista, nunca texto livre. */
  areaOfInterestId?: string | null;
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string | null | undefined): boolean {
  return Boolean(value && UUID_PATTERN.test(value.trim()));
}

export function buildNewQuizPayload(fields: NewQuizImportFields) {
  const course = fields.course.trim() || fields.subject.trim();
  const areaId = fields.areaOfInterestId?.trim();
  return {
    title: fields.title.trim(),
    color: "bg-gray-50",
    visibility: fields.visibility,
    faculty: fields.faculty.trim() || undefined,
    course_year: fields.courseYear.trim() || undefined,
    course: course || undefined,
    // Só id válido de área cadastrada. Texto livre aqui quebra a prova.
    area_of_interest: isUuid(areaId) ? areaId : undefined,
    share_code: null,
    user_id: fields.userId,
  };
}

/**
 * Traduz o erro do banco para português simples, sem esconder o motivo.
 * Antes a tela mostrava só "Erro ao criar a prova nova" e ninguém sabia
 * o que ajustar. Agora o motivo real aparece junto.
 */
export function friendlyDbError(
  error: { code?: string; message?: string; details?: string; hint?: string } | null | undefined,
  fallback: string
): string {
  if (!error) return fallback;
  const raw = [error.message, error.details, error.hint]
    .filter(Boolean)
    .join(" ");
  let simple = "";
  if (error.code === "PGRST204" || /column .* (does not exist|not found)/i.test(raw)) {
    simple = "O banco recusou um campo que a importação enviou e a tabela não tem.";
  } else if (error.code === "42501" || /row-level security/i.test(raw)) {
    simple = "O banco bloqueou por permissão. Confira se você está logado com a sua conta de administrador.";
  } else if (
    error.code === "22P02" ||
    /invalid input syntax for type uuid/i.test(raw)
  ) {
    simple =
      "Um campo que espera código de cadastro recebeu texto. Confira a área de interesse e tente de novo.";
  } else if (error.code === "23502" || /null value/i.test(raw)) {
    simple = "Faltou um campo obrigatório da prova. Confira o título e tente de novo.";
  } else if (error.code === "23514" || /check constraint/i.test(raw)) {
    simple = "Algum campo da prova veio com valor que o banco não aceita. Confira título, curso, faculdade e ano.";
  } else if (error.code === "23505" || /duplicate key/i.test(raw)) {
    simple = "Já existe um registro igual no banco.";
  }
  const detail = raw.trim();
  if (simple && detail) return `${simple} Detalhe do banco: ${detail}`;
  if (simple) return simple;
  if (detail) return `${fallback} Motivo do banco: ${detail}`;
  return fallback;
}
