import { supabase } from "@/integrations/supabase/client";

/**
 * Mandar prova: aluno envia fotos/PDF direto no Passei Fácil.
 * Dedupe sem IA e sem token: SHA-256 do arquivo, dHash perceptual da
 * foto e hash do texto extraído do PDF no navegador. Repetida nem
 * sobe arquivo. Nova entra na fila do admin; aprovada vira questão do
 * banco e só então rende pontos.
 */

const db = supabase as any;
export const EXAM_BUCKET = "provas-enviadas";
export const EXAM_POINTS_HINT = 10;
export const MAX_EXAM_FILES = 30;
export const MAX_EXAM_FILE_MB = 20;

export type ExamFileStatus = "pendente" | "duplicada" | "aprovada" | "rejeitada";

export interface MyExamSubmission {
  id: string;
  subject: string;
  institution: string;
  course: string;
  exam_year: number | null;
  notes: string;
  created_at: string;
  total: number;
  pendentes: number;
  aprovadas: number;
  duplicadas: number;
  rejeitadas: number;
  points: number;
}

export interface ExamQueueFile {
  id: string;
  submission_id: string;
  user_id: string;
  student_name: string;
  subject: string;
  institution: string;
  course: string;
  exam_year: number | null;
  storage_path: string;
  file_name: string;
  mime_type: string;
  file_size: number;
  extracted_text: string;
  status: ExamFileStatus;
  duplicate_reason: string;
  statement: string;
  options: string[];
  correct_index: number;
  explanation: string;
  topic: string;
  difficulty: string;
  points_awarded: number;
  approved_question_id: string | null;
  review_notes: string;
  created_at: string;
  subject_suspect?: boolean;
  suspect_reason?: string;
  suggested_subject?: string;
  completeness_score?: number;
  original_completeness_score?: number | null;
  ai_completed?: boolean;
  ai_completed_fields?: string[];
  missing_fields?: string[];
  completeness_notes?: string;
  possible_upgrade?: boolean;
  upgrade_candidate_reason?: string;
  matched_question_id?: string | null;
  match_similarity?: number | null;
  replace_matched?: boolean;
  replaced_question_id?: string | null;
  matched_statement?: string | null;
  matched_completeness_score?: number | null;
  matched_ai_completed?: boolean | null;
  upgrade_verdict?: string;
  workflow_stage?: ExamWorkflowStage;
  ai_error?: string;
  ai_model?: string;
  ai_summary?: string;
  ai_questions_found?: number;
  ai_next_question_start?: number;
  draft_total?: number;
  draft_pending?: number;
  draft_approved?: number;
}

export const COMPLETENESS_FIELDS = [
  { id: "enunciado", label: "Enunciado" },
  { id: "alternativas", label: "Alternativas" },
  { id: "gabarito", label: "Gabarito" },
  { id: "explicacao", label: "Explicação" },
] as const;

export const MISSING_FIELDS = [
  ...COMPLETENESS_FIELDS,
  { id: "imagem", label: "Imagem cortada" },
] as const;

/** Mesmo score do servidor: enunciado 35, alternativas 25+10, gabarito 15, explicação 15. */
export function completenessScore(input: {
  statement: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}): number {
  const stmtLen = input.statement.trim().length;
  let score =
    stmtLen >= 160 ? 35 : stmtLen >= 90 ? 30 : stmtLen >= 50 ? 24
    : stmtLen >= 25 ? 16 : stmtLen >= 10 ? 8 : 0;
  const n = input.options.length;
  score += n >= 5 ? 25 : n === 4 ? 24 : n === 3 ? 18 : n === 2 ? 10 : n === 1 ? 4 : 0;
  if (n > 0) {
    const avg = input.options.reduce((sum, o) => sum + o.trim().length, 0) / n;
    score += avg >= 12 ? 10 : avg >= 6 ? 8 : avg >= 3 ? 5 : avg > 0 ? 2 : 0;
    const distinct = new Set(input.options.map((o) => normalizeText(o))).size;
    if (distinct < n) score -= 5;
  }
  if (input.correctIndex >= 0 && input.correctIndex < n) score += 15;
  const explLen = input.explanation.trim().length;
  score += explLen >= 80 ? 15 : explLen >= 30 ? 12 : explLen >= 10 ? 8 : explLen > 0 ? 4 : 0;
  return Math.max(0, Math.min(100, score));
}

export function completenessLabel(score: number): string {
  if (score >= 85) return "completa";
  if (score >= 65) return "quase completa";
  if (score >= 40) return "incompleta aproveitável";
  return "muito incompleta";
}

interface PreparedFile {
  file: File;
  fileHash: string;
  imageDhash: string;
  textHash: string;
  extractedText: string;
  duplicateReason: string;
}

async function sha256Hex(data: ArrayBuffer | string): Promise<string> {
  const buffer =
    typeof data === "string" ? new TextEncoder().encode(data) : data;
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function normalizeText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** dHash 64 bits: foto igual ou quase igual cai na mesma impressão. */
async function imageDhash(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) return "";
  try {
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement("canvas");
    canvas.width = 9;
    canvas.height = 8;
    const ctx = canvas.getContext("2d");
    if (!ctx) return "";
    ctx.drawImage(bitmap, 0, 0, 9, 8);
    const { data } = ctx.getImageData(0, 0, 9, 8);
    const gray: number[] = [];
    for (let i = 0; i < data.length; i += 4) {
      gray.push(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
    }
    let bits = "";
    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 8; col++) {
        bits += gray[row * 9 + col] > gray[row * 9 + col + 1] ? "1" : "0";
      }
    }
    let hex = "";
    for (let i = 0; i < 64; i += 4) {
      hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
    }
    return hex;
  } catch {
    return "";
  }
}

/** Texto do PDF extraído no navegador, sem IA. Foto não tem OCR aqui. */
async function pdfText(file: File): Promise<string> {
  if (file.type !== "application/pdf") return "";
  try {
    const pdfjs = await import("pdfjs-dist");
    const workerUrl = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url"))
      .default;
    pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
    const doc = await pdfjs.getDocument({
      data: new Uint8Array(await file.arrayBuffer()),
    }).promise;
    const parts: string[] = [];
    const pages = Math.min(doc.numPages, 10);
    for (let pageNo = 1; pageNo <= pages; pageNo++) {
      const page = await doc.getPage(pageNo);
      const content = await page.getTextContent();
      parts.push(
        content.items
          .map((item: any) => ("str" in item ? item.str : ""))
          .join(" ")
      );
      if (parts.join(" ").length > 8000) break;
    }
    return parts.join("\n").slice(0, 8000);
  } catch {
    return "";
  }
}

export async function prepareExamFile(file: File): Promise<PreparedFile> {
  const [fileHash, dhash, rawText] = await Promise.all([
    file.arrayBuffer().then(sha256Hex),
    imageDhash(file),
    pdfText(file),
  ]);
  const extractedText = rawText.trim();
  const normalized = normalizeText(extractedText);
  const textHash = normalized.length >= 40 ? await sha256Hex(normalized) : "";
  const { data, error } = await db.rpc("check_exam_file_duplicate", {
    p_file_hash: fileHash,
    p_image_dhash: dhash,
    p_text_hash: textHash,
    p_extracted_text: extractedText,
  });
  const duplicateReason =
    !error && Array.isArray(data) && data[0]?.is_duplicate
      ? String(data[0].reason || "ja enviada")
      : "";
  return {
    file,
    fileHash,
    imageDhash: dhash,
    textHash,
    extractedText,
    duplicateReason,
  };
}

export async function submitExam(input: {
  userId: string;
  subject: string;
  institution: string;
  course: string;
  examYear: string;
  notes: string;
  files: File[];
  onProgress?: (message: string) => void;
}): Promise<{
  ok: boolean;
  novas: number;
  duplicadas: number;
  error: string | null;
}> {
  const prepared: PreparedFile[] = [];
  for (const [index, file] of input.files.entries()) {
    input.onProgress?.(
      `Conferindo ${index + 1} de ${input.files.length}: ${file.name}`
    );
    prepared.push(await prepareExamFile(file));
  }

  const payload: Array<Record<string, unknown>> = [];
  const uploadedPaths: string[] = [];
  for (const item of prepared) {
    let storagePath = "";
    if (!item.duplicateReason) {
      const safeName = item.file.name
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .replace(/[^a-zA-Z0-9._-]/g, "_");
      storagePath = `${input.userId}/${Date.now()}-${item.fileHash.slice(0, 12)}-${safeName}`;
      input.onProgress?.(`Enviando ${item.file.name}`);
      const { error } = await db.storage
        .from(EXAM_BUCKET)
        .upload(storagePath, item.file, {
          contentType: item.file.type || undefined,
        });
      if (error) {
        if (uploadedPaths.length) {
          await db.storage.from(EXAM_BUCKET).remove(uploadedPaths);
        }
        return {
          ok: false,
          novas: 0,
          duplicadas: 0,
          error: error.message || "Não deu para enviar o arquivo agora.",
        };
      }
      uploadedPaths.push(storagePath);
    }
    payload.push({
      storage_path: storagePath,
      file_name: item.file.name,
      mime_type: item.file.type || "",
      file_size: item.file.size,
      file_hash: item.fileHash,
      image_dhash: item.imageDhash,
      text_hash: item.textHash,
      extracted_text: item.extractedText,
    });
  }

  const { data, error } = await db.rpc("create_exam_submission", {
    p_subject: input.subject.trim(),
    p_institution: input.institution.replace(/\s+/g, " ").trim(),
    p_course: input.course.trim(),
    p_exam_year: input.examYear ? Number(input.examYear) : null,
    p_notes: input.notes.trim(),
    p_files: payload,
  });
  if (error) {
    if (uploadedPaths.length) {
      await db.storage.from(EXAM_BUCKET).remove(uploadedPaths);
    }
    return {
      ok: false,
      novas: 0,
      duplicadas: 0,
      error: error.message || "Não deu para registrar o envio agora.",
    };
  }
  const row = Array.isArray(data) ? data[0] : null;
  return {
    ok: true,
    novas: Number(row?.novas || 0),
    duplicadas: Number(row?.duplicadas || 0),
    error: null,
  };
}

export async function fetchKnownSubjects(): Promise<string[]> {
  const { data, error } = await db.rpc("known_subjects");
  if (error || !Array.isArray(data)) return [];
  return data.map((row: any) => String(row.subject || "")).filter(Boolean);
}

export async function fetchMyExamSubmissions(): Promise<{
  rows: MyExamSubmission[];
  error: string | null;
}> {
  const { data, error } = await db.rpc("my_exam_submissions", {
    p_limit: 20,
  });
  if (error) {
    return { rows: [], error: error.message || "Não deu para carregar seus envios." };
  }
  return { rows: (data as MyExamSubmission[]) || [], error: null };
}

export async function fetchExamQueue(
  status: string,
  search: string
): Promise<{ rows: ExamQueueFile[]; error: string | null }> {
  const { data, error } = await db.rpc("exam_submission_queue", {
    p_status: status,
    p_search: search.trim() || null,
    p_limit: 50,
  });
  if (error) {
    return { rows: [], error: error.message || "Não deu para carregar a fila." };
  }
  return { rows: (data as ExamQueueFile[]) || [], error: null };
}

export async function examFileSignedUrl(path: string): Promise<string> {
  if (!path) return "";
  const { data } = await db.storage
    .from(EXAM_BUCKET)
    .createSignedUrl(path, 60 * 30);
  return data?.signedUrl || "";
}

export async function saveExamTranscription(input: {
  id: string;
  statement: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  topic: string;
  difficulty: string;
  aiCompletedFields?: string[];
  missingFields?: string[];
  completenessNotes?: string;
  replaceMatched?: boolean;
}): Promise<{ ok: boolean; error: string | null }> {
  const { error } = await db.rpc("save_exam_file_transcription", {
    p_id: input.id,
    p_statement: input.statement,
    p_options: input.options,
    p_correct_index: input.correctIndex,
    p_explanation: input.explanation,
    p_topic: input.topic,
    p_difficulty: input.difficulty,
    p_ai_completed_fields: input.aiCompletedFields || [],
    p_missing_fields: input.missingFields || [],
    p_completeness_notes: input.completenessNotes || "",
    p_original_completeness_score: null,
    p_replace_matched: input.replaceMatched !== false,
  });
  return { ok: !error, error: error?.message || null };
}

export async function bulkReviewExamFiles(
  ids: string[],
  action: "aprovar" | "rejeitar" | "duplicada" | "reabrir",
  notes = ""
): Promise<{
  ok: boolean;
  processed: number;
  approved: number;
  replaced: number;
  duplicates: number;
  points: number;
  skipped: number;
  error: string | null;
}> {
  const { data, error } = await db.rpc("bulk_review_exam_files", {
    p_ids: ids,
    p_action: action,
    p_notes: notes.trim() || null,
  });
  const row = Array.isArray(data) ? data[0] : null;
  return {
    ok: !error,
    processed: Number(row?.processed || 0),
    approved: Number(row?.approved || 0),
    replaced: Number(row?.replaced || 0),
    duplicates: Number(row?.duplicates || 0),
    points: Number(row?.points || 0),
    skipped: Number(row?.skipped || 0),
    error: error?.message || null,
  };
}

export async function setExamSubmissionSubject(
  submissionId: string,
  subject: string
): Promise<{ ok: boolean; error: string | null }> {
  const { error } = await db.rpc("set_exam_submission_subject", {
    p_submission_id: submissionId,
    p_subject: subject.trim(),
  });
  return { ok: !error, error: error?.message || null };
}

export function examStatusLabel(status: string): string {
  if (status === "aprovada") return "Aprovada · entrou no banco";
  if (status === "duplicada") return "Duplicada · já tinha";
  if (status === "rejeitada") return "Não aproveitada";
  return "Aguardando revisão";
}

/* Mandar questão em 2 passos com a MESMA IA do Criar com IA:
   passo 1 admin aprova a foto/PDF, a Edge Function generate-question
   (mesma chave, gpt-5-mini na visão e no texto, admin sem
   limite mensal) transcreve e completa; passo 2 admin confere os
   rascunhos e o OK final publica no quiz da comunidade e pontua. */

export type ExamWorkflowStage =
  | "aguardando_foto" | "aprovada_para_ia" | "transcrevendo"
  | "aguardando_conferencia" | "erro_ia" | "concluida";

export interface ExamDraftQuestion {
  id: string;
  file_id: string;
  position: number;
  statement: string;
  options: string[];
  correct_index: number;
  explanation: string;
  topic: string;
  difficulty: string;
  completeness_score: number;
  ai_completed: boolean;
  ai_completed_fields: string[];
  missing_fields: string[];
  completeness_notes: string;
  replace_matched: boolean;
  status: string;
  points_awarded: number;
}

export async function approveExamFileForAI(id: string) {
  const { data, error } = await db.rpc("approve_exam_file_for_ai", { p_id: id });
  return { ok: !error && data !== false, error: error?.message || null };
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Não deu para ler a imagem."));
    reader.readAsDataURL(blob);
  });
}

async function openPdf(blob: Blob): Promise<any> {
  const pdfjs = await import("pdfjs-dist");
  const workerUrl = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  return pdfjs.getDocument({
    data: new Uint8Array(await blob.arrayBuffer()),
  }).promise;
}

/** Texto inteiro do PDF no navegador para a IA transcrever em lotes. */
async function fullPdfText(doc: any): Promise<string> {
  const parts: string[] = [];
  const pages = Math.min(doc.numPages, 60);
  for (let pageNo = 1; pageNo <= pages; pageNo++) {
    const page = await doc.getPage(pageNo);
    const content = await page.getTextContent();
    parts.push(content.items.map((item: any) => ("str" in item ? item.str : "")).join(" "));
    page.cleanup?.();
    if (parts.join(" ").length > 120000) break;
  }
  return parts.join("\n").slice(0, 120000).trim();
}

/**
 * PDF escaneado (sem texto selecionável): desenha cada página como
 * imagem aqui no navegador, para a IA de visão ler. O aluno não
 * precisa mandar foto das páginas.
 */
async function renderPdfPages(doc: any, firstPage: number, lastPage: number): Promise<string[]> {
  const images: string[] = [];
  for (let pageNo = firstPage; pageNo <= lastPage; pageNo++) {
    const page = await doc.getPage(pageNo);
    const base = page.getViewport({ scale: 1 });
    // ~1600px de largura: letra da prova legível sem imagem pesada.
    const scale = Math.min(3, Math.max(1.5, 1600 / base.width));
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Não deu para desenhar as páginas do PDF neste navegador.");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport, canvas } as any).promise;
    images.push(canvas.toDataURL("image/jpeg", 0.85));
    page.cleanup?.();
  }
  return images;
}

export async function transcribeExamFileWithAI(
  row: ExamQueueFile,
  questionStart = 1
): Promise<{ ok: boolean; saved: number; found: number; nextStart: number; error: string | null }> {
  const fail = async (message: string) => {
    await db.rpc("fail_exam_file_ai", { p_id: row.id, p_error: message });
    return { ok: false, saved: 0, found: 0, nextStart: questionStart, error: message };
  };
  let pdfDoc: any = null;
  try {
    const url = await examFileSignedUrl(row.storage_path);
    if (!url) return fail("Arquivo sem link para a IA ler.");
    const response = await fetch(url);
    if (!response.ok) return fail("Não deu para baixar o arquivo para a IA.");
    const blob = await response.blob();
    const isPdf = row.mime_type === "application/pdf" || row.file_name.toLowerCase().endsWith(".pdf");

    // Mesma Edge Function, mesma chave e mesmos modelos do Criar com IA.
    const invokeAI = async (body: Record<string, unknown>) => {
      const { data, error } = await supabase.functions.invoke("generate-question", { body });
      if (error) {
        let message = data?.error || "";
        try {
          const ctx = (error as any)?.context;
          const parsed = ctx?.clone ? await ctx.clone().json() : null;
          message = parsed?.error || message;
        } catch { /* mantém a mensagem original */ }
        throw new Error(message || error.message || "A IA não conseguiu transcrever agora.");
      }
      if (data?.error) throw new Error(String(data.error));
      return data;
    };

    let questions: any[] = [];
    let summary: any = null;
    let found = 0;
    let nextStart = questionStart;
    let append = questionStart > 1;
    let summaryMessage = "";

    if (isPdf) {
      pdfDoc = await openPdf(blob);
      const text = await fullPdfText(pdfDoc);
      if (text.length >= 200) {
        const data = await invokeAI({
          content: text, contentType: "pdf", count: 10, mode: "pdf",
          pdfOptions: { generationCount: 10, questionStart, importBatchSize: 10 },
        });
        questions = Array.isArray(data) ? data : data?.questions;
        summary = Array.isArray(data) ? null : data?.summary;
        if (!Array.isArray(questions) || questions.length === 0) {
          return fail("A IA não retornou questões deste arquivo.");
        }
        found = Number(summary?.questionsFound || questions.length);
        const remaining = Number(summary?.remainingQuestions || 0);
        nextStart = remaining > 0 ? questionStart + questions.length : found + 1;
        summaryMessage = summary?.message || "";
      } else {
        // PDF escaneado: renderiza as páginas como imagem aqui e a IA
        // de visão transcreve, em lotes de 5 páginas, sem pedir foto
        // das páginas para o aluno.
        const totalPages = Math.min(Number(pdfDoc.numPages || 0), 60);
        if (!totalPages) return fail("Não deu para abrir as páginas deste PDF.");
        append = false;
        let foundTotal = 0;
        for (let firstPage = 1; firstPage <= totalPages && questions.length < 50; firstPage += 5) {
          const lastPage = Math.min(firstPage + 4, totalPages);
          const images = await renderPdfPages(pdfDoc, firstPage, lastPage);
          let start = 1;
          for (let guard = 0; guard < 6 && questions.length < 50; guard++) {
            const data = await invokeAI({
              content: images, contentType: "pdf_images", count: 10, mode: "pdf",
              pdfOptions: {
                generationCount: 10, questionStart: start,
                importBatchSize: 10, pageStart: firstPage,
              },
            });
            const batch = Array.isArray(data) ? data : data?.questions;
            const batchSummary = Array.isArray(data) ? null : data?.summary;
            if (!Array.isArray(batch) || batch.length === 0) break;
            if (start === 1) {
              foundTotal += Number(batchSummary?.questionsFound || batch.length);
            }
            questions.push(...batch);
            // Apostila escaneada: gera 10 do primeiro lote e para,
            // sem gerar 10 novas por lote de páginas.
            if (batchSummary?.pdfType === "study_content") {
              firstPage = totalPages + 1;
              break;
            }
            const remaining = Number(batchSummary?.remainingQuestions || 0);
            if (remaining <= 0) break;
            start += batch.length;
          }
        }
        if (questions.length === 0) {
          return fail("A IA de visão não achou questão nas páginas deste PDF. Confere se o arquivo abre e tenta de novo.");
        }
        questions = questions.slice(0, 50);
        found = Math.max(foundTotal, questions.length);
        nextStart = found + 1;
        summaryMessage =
          `${questions.length} questão(ões) transcrita(s) das páginas do PDF escaneado pela IA de visão` +
          (Number(pdfDoc.numPages || 0) > 60 ? " (primeiras 60 páginas)" : "") + ".";
      }
    } else {
      const data = await invokeAI({
        content: await blobToDataUrl(blob), contentType: "image",
        count: 1, mode: "single",
      });
      questions = Array.isArray(data) ? data : data?.questions;
      summary = Array.isArray(data) ? null : data?.summary;
      if (!Array.isArray(questions) || questions.length === 0) {
        return fail("A IA não retornou questões deste arquivo.");
      }
      found = Number(summary?.questionsFound || questions.length);
      nextStart = found + 1;
      summaryMessage = summary?.message || "";
    }

    const { data: saved, error: saveError } = await db.rpc("save_exam_ai_drafts", {
      p_file_id: row.id,
      p_questions: questions,
      p_model: "gpt-5-mini",
      p_summary: summaryMessage || `${questions.length} questão(ões) transcrita(s) pela IA do Criar com IA.`,
      p_questions_found: found,
      p_next_question_start: nextStart,
      p_append: append,
    });
    if (saveError) return fail(saveError.message || "Não deu para salvar os rascunhos da IA.");
    return { ok: true, saved: Number(saved || questions.length), found, nextStart, error: null };
  } catch (err: any) {
    return fail(err?.message || "A IA não conseguiu transcrever agora. Tenta de novo.");
  } finally {
    try { await pdfDoc?.destroy?.(); } catch { /* PDF já fechado */ }
  }
}

export async function fetchExamDrafts(fileId: string): Promise<ExamDraftQuestion[]> {
  const { data, error } = await db.rpc("exam_ai_drafts", { p_file_id: fileId });
  if (error || !Array.isArray(data)) return [];
  return data as ExamDraftQuestion[];
}

export async function saveExamDraft(draft: ExamDraftQuestion, options: string[]) {
  const { error } = await db.rpc("save_exam_ai_draft", {
    p_id: draft.id, p_statement: draft.statement, p_options: options,
    p_correct_index: draft.correct_index, p_explanation: draft.explanation,
    p_topic: draft.topic, p_difficulty: draft.difficulty,
    p_ai_completed_fields: draft.ai_completed_fields || [],
    p_missing_fields: draft.missing_fields || [],
    p_replace_matched: draft.replace_matched !== false,
  });
  return { ok: !error, error: error?.message || null };
}

export interface StudentBankQuiz {
  id: string;
  title: string;
  course: string | null;
  faculty: string | null;
  question_count: number;
  created_at: string;
}

/** Quizzes criados a partir das questões aprovadas, para renomear. */
export async function fetchStudentBankQuizzes(): Promise<StudentBankQuiz[]> {
  const { data, error } = await db.rpc("student_bank_quizzes");
  if (error || !Array.isArray(data)) return [];
  return data as StudentBankQuiz[];
}

export async function renameStudentBankQuiz(quizId: string, title: string) {
  const { error } = await db.rpc("rename_student_bank_quiz", {
    p_quiz_id: quizId,
    p_title: title.trim(),
  });
  return { ok: !error, error: error?.message || null };
}

export async function finalApproveExamDrafts(ids: string[], quizTitle: string) {
  const { data, error } = await db.rpc("final_approve_exam_drafts", {
    p_ids: ids,
    p_quiz_title: quizTitle.trim(),
  });
  const row = Array.isArray(data) ? data[0] : null;
  return {
    ok: !error, approved: Number(row?.approved || 0),
    replaced: Number(row?.replaced || 0), duplicates: Number(row?.duplicates || 0),
    points: Number(row?.points || 0), skipped: Number(row?.skipped || 0),
    error: error?.message || null,
  };
}

export async function rejectExamDrafts(ids: string[]) {
  const { error } = await db.rpc("reject_exam_drafts", { p_ids: ids });
  return { ok: !error, error: error?.message || null };
}

/* Opção economizar: em vez da IA do site (token da API), o admin abre
   o ChatGPT com prompt pronto + link assinado do arquivo (30 min),
   o ChatGPT devolve um código JSON, ele cola aqui e os rascunhos
   caem na mesma conferência do passo 2. A IA do site continua. */

export function chatGptPrompt(row: ExamQueueFile, signedUrl: string, questionStart = 1): string {
  return [
    `Transcreva as questões de prova do arquivo deste link (válido por 30 minutos): ${signedUrl}`,
    `Arquivo: ${row.file_name} · Matéria: ${row.subject} · Faculdade: ${row.institution}${row.course ? ` · Curso: ${row.course}` : ""}${row.exam_year ? ` · Ano: ${row.exam_year}` : ""}.`,
    questionStart > 1
      ? `Comece a partir da questão ${questionStart} do arquivo, sem repetir as anteriores.`
      : "Transcreva todas as questões que encontrar no arquivo, na ordem.",
    "Se o link não abrir para você, me peça para anexar o arquivo nesta conversa e aguarde o anexo.",
    "Questão de faculdade quase nunca vem completa: se faltar parte do enunciado, alternativa, gabarito ou explicação, complete pelo contexto para o aluno poder estudar, e marque o que você completou em ai_completed_fields e o que faltava em missing_fields (valores: enunciado, alternativas, gabarito, explicacao, imagem).",
    "Confira o gabarito de cada questão e explique em 1 ou 2 frases curtas por que a alternativa certa está certa.",
    "Responda SOMENTE com um bloco de código JSON, sem texto antes ou depois, neste formato exato:",
    "```json",
    '[{"statement":"enunciado completo","options":["alternativa A","alternativa B","alternativa C","alternativa D"],"correct_index":0,"explanation":"por que a certa está certa","topic":"assunto","difficulty":"media","ai_completed_fields":[],"missing_fields":[],"completeness_notes":""}]',
    "```",
    "correct_index é a posição da alternativa certa começando do 0. difficulty só pode ser facil, media ou dificil. Não invente questão que não está no arquivo: complete só o que falta da questão que existe.",
  ].join("\n\n");
}

export function chatGptUrl(prompt: string): string {
  return `https://chatgpt.com/?q=${encodeURIComponent(prompt)}`;
}

/** Aceita o código colado com ou sem cercas ```json, array ou {questions:[...]}. */
export function parsePastedQuestions(text: string): { questions: any[]; error: string | null } {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  if (!cleaned) return { questions: [], error: "Cola o código que o ChatGPT devolveu." };
  let parsed: any;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("[");
    const end = cleaned.lastIndexOf("]");
    if (start < 0 || end <= start) {
      return { questions: [], error: "Não achei o código JSON no texto colado. Cola só o bloco de código que o ChatGPT devolveu." };
    }
    try {
      parsed = JSON.parse(cleaned.slice(start, end + 1));
    } catch {
      return { questions: [], error: "O código colado está quebrado. Copia de novo o bloco inteiro do ChatGPT." };
    }
  }
  const list = Array.isArray(parsed) ? parsed : parsed?.questions;
  if (!Array.isArray(list) || list.length === 0) {
    return { questions: [], error: "O código não traz nenhuma questão." };
  }
  const questions = list
    .map((q: any) => ({
      statement: String(q?.statement || q?.enunciado || "").trim(),
      options: (Array.isArray(q?.options) ? q.options : Array.isArray(q?.alternativas) ? q.alternativas : [])
        .map((o: any) => String(o).trim()).filter(Boolean),
      correct_index: Number.isFinite(Number(q?.correct_index)) ? Number(q.correct_index) : 0,
      explanation: String(q?.explanation || q?.explicacao || ""),
      topic: String(q?.topic || q?.theme || q?.assunto || ""),
      difficulty: ["facil", "media", "dificil"].includes(String(q?.difficulty || "").toLowerCase())
        ? String(q.difficulty).toLowerCase() : "media",
      ai_completed_fields: Array.isArray(q?.ai_completed_fields) ? q.ai_completed_fields.map(String) : [],
      missing_fields: Array.isArray(q?.missing_fields) ? q.missing_fields.map(String) : [],
      completeness_notes: String(q?.completeness_notes || ""),
    }))
    .filter((q) => q.statement.length >= 10 && q.options.length >= 2)
    .slice(0, 50);
  if (questions.length === 0) {
    return { questions: [], error: "Nenhuma questão aproveitável no código: precisa de enunciado e pelo menos 2 alternativas." };
  }
  return { questions, error: null };
}

/** Importa o código do ChatGPT como rascunhos da mesma conferência (passo 2). */
export async function importChatGptQuestions(
  row: ExamQueueFile,
  pasted: string,
  append: boolean
): Promise<{ ok: boolean; saved: number; error: string | null }> {
  const { questions, error } = parsePastedQuestions(pasted);
  if (error) return { ok: false, saved: 0, error };
  // Passo 1 continua valendo: aprovar o arquivo antes de qualquer transcrição.
  if (!row.workflow_stage || row.workflow_stage === "aguardando_foto" || row.workflow_stage === "erro_ia") {
    const approved = await approveExamFileForAI(row.id);
    if (!approved.ok) {
      return { ok: false, saved: 0, error: approved.error || "Não deu para aprovar o arquivo antes de importar." };
    }
  }
  const { data, error: saveError } = await db.rpc("save_exam_ai_drafts", {
    p_file_id: row.id,
    p_questions: questions,
    p_model: "ChatGPT (manual, sem token do site)",
    p_summary: `${questions.length} questão(ões) transcrita(s) no ChatGPT e colada(s) aqui, sem gastar token da IA do site.`,
    p_questions_found: questions.length,
    p_next_question_start: questions.length + 1,
    p_append: append,
  });
  if (saveError) return { ok: false, saved: 0, error: saveError.message || "Não deu para salvar os rascunhos." };
  return { ok: true, saved: Number(data || questions.length), error: null };
}
