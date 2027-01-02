export type SmartFormat =
  | "multiple_choice"
  | "true_false"
  | "matching"
  | "ordering"
  | "select_all"
  | "fill_blank"
  | "classify"
  | "flashcard";

export interface SmartTopic {
  name: string;
  goal?: string;
}

export interface SmartItem {
  id: string;
  session_id?: string;
  position?: number;
  format: SmartFormat;
  topic: string;
  concept: string;
  concept_key: string;
  difficulty: number;
  points: number;
  prompt: string;
  payload: Record<string, any>;
  explanation: string;
  source_start_seconds?: number | null;
}

export type SmartStatus = "correct" | "wrong" | "skipped" | "shown";

export interface SmartProgress {
  item_id: string;
  status: SmartStatus;
  points_earned: number;
  attempts?: number;
  answer?: Record<string, any>;
}

export const SMART_FORMAT_LABEL: Record<SmartFormat, string> = {
  multiple_choice: "Múltipla escolha",
  true_false: "Verdadeiro ou falso",
  matching: "Relacionar pares",
  ordering: "Ordenar etapas",
  select_all: "Selecione todas",
  fill_blank: "Completar a lacuna",
  classify: "Classificar em grupos",
  flashcard: "Flashcard",
};

// Embaralha sempre do mesmo jeito para o mesmo item: voltar na
// tela nao muda a ordem das definicoes e etapas.
export function smartShuffle<T>(values: T[], seedText: string): T[] {
  const out = [...values];
  let seed = 0;
  for (let i = 0; i < seedText.length; i++) seed = (seed * 31 + seedText.charCodeAt(i)) >>> 0;
  const next = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  if (out.length > 1 && out.every((v, i) => v === values[i])) {
    [out[0], out[1]] = [out[1], out[0]];
  }
  return out;
}

// Item salvo antes da trava de repeticao (29/12/2026): definicao
// igual ou quase igual no relacionar pares deixa o aluno sem como
// saber qual combina. Item quebrado e ainda nao respondido sai
// da fila em vez de travar a sessao.
function smartTokens(text: string): Set<string> {
  return new Set(
    text
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9 ]+/g, " ")
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => (w.length > 3 && w.endsWith("s") ? w.slice(0, -1) : w)),
  );
}

export function smartTextsTooSimilar(a: string, b: string, limit = 0.65): boolean {
  const ta = smartTokens(a);
  const tb = smartTokens(b);
  if (!ta.size || !tb.size) return true;
  const common = [...ta].filter((w) => tb.has(w)).length;
  const union = new Set([...ta, ...tb]).size;
  if (common / union >= limit) return true;
  const smaller = Math.min(ta.size, tb.size);
  return smaller >= 3 && common === smaller;
}

function hasRepeatedTexts(texts: string[], limit = 0.65): boolean {
  for (let i = 0; i < texts.length; i++) {
    for (let j = i + 1; j < texts.length; j++) {
      if (smartTextsTooSimilar(texts[i], texts[j], limit)) return true;
    }
  }
  return false;
}

export function isBrokenSmartItem(item: SmartItem): boolean {
  const p = item.payload || {};
  if (item.format === "matching") {
    const pairs = Array.isArray(p.pairs) ? p.pairs : [];
    if (pairs.length !== 4) return true;
    return (
      hasRepeatedTexts(pairs.map((x: any) => String(x?.left || "")), 0.8) ||
      hasRepeatedTexts(pairs.map((x: any) => String(x?.right || "")))
    );
  }
  if (item.format === "classify") {
    const groups = Array.isArray(p.groups) ? p.groups.map(String) : [];
    const groupItems = Array.isArray(p.items) ? p.items : [];
    return (
      hasRepeatedTexts(groups, 0.8) ||
      hasRepeatedTexts(groupItems.map((x: any) => String(x?.text || "")), 0.8)
    );
  }
  if (item.format === "select_all") {
    const statements = Array.isArray(p.statements) ? p.statements : [];
    return hasRepeatedTexts(statements.map((x: any) => String(x?.text || "")), 0.8);
  }
  return false;
}
