/**
 * Questão de Verdadeiro/Falso: exatamente 2 opções que, normalizadas
 * (sem acento, caixa, pontuação nem espaço sobrando), são uma
 * "verdadeiro" e uma "falso" — em qualquer ordem. Aceita também as
 * formas curtas V/F e true/false vindas de importação.
 * Qualquer outra dupla de opções segue como alternativa comum.
 */
export type TrueFalseKind = "V" | "F";

const TRUE_WORDS = new Set(["verdadeiro", "v", "true"]);
const FALSE_WORDS = new Set(["falso", "f", "false"]);

function normalizeOption(option: string): string {
  return (option || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z]/g, "")
    .trim();
}

export function trueFalseKind(option: string): TrueFalseKind | null {
  const normalized = normalizeOption(option);
  if (TRUE_WORDS.has(normalized)) return "V";
  if (FALSE_WORDS.has(normalized)) return "F";
  return null;
}

/** Retorna ["V","F"] / ["F","V"] na ordem das opções, ou null. */
export function detectTrueFalse(
  options: string[] | null | undefined
): TrueFalseKind[] | null {
  if (!options || options.length !== 2) return null;
  const kinds = options.map(trueFalseKind);
  if (kinds.includes(null)) return null;
  if (kinds[0] === kinds[1]) return null;
  return kinds as TrueFalseKind[];
}

export function trueFalseLabel(kind: TrueFalseKind): string {
  return kind === "V" ? "Verdadeiro" : "Falso";
}
