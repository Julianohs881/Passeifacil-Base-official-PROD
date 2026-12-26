// Cor determinística por matéria/curso, para os cards da Comunidade e de Meus Quizzes.
// Paleta harmoniosa no espírito de plataformas de estudo: cada matéria ganha uma cor própria.
export interface SubjectColor {
  /** classes para o círculo/ícone */
  badge: string;
  /** classes para a faixa superior do card */
  bar: string;
  /** classes para texto de destaque */
  text: string;
  /** classes para fundo suave */
  soft: string;
  /** cor sólida da base inferior do card */
  base: string;
}

const PALETTE: SubjectColor[] = [
  { badge: "bg-[#58cc02] text-white", bar: "bg-[#58cc02]", text: "text-green-700", soft: "bg-green-50", base: "#58cc02" },
  { badge: "bg-[#1cb0f6] text-white", bar: "bg-[#1cb0f6]", text: "text-sky-700", soft: "bg-sky-50", base: "#1cb0f6" },
  { badge: "bg-[#a570ff] text-white", bar: "bg-[#a570ff]", text: "text-violet-700", soft: "bg-violet-50", base: "#a570ff" },
  { badge: "bg-[#ffc800] text-white", bar: "bg-[#ffc800]", text: "text-amber-700", soft: "bg-amber-50", base: "#ffc800" },
  { badge: "bg-[#ff6b9d] text-white", bar: "bg-[#ff6b9d]", text: "text-rose-700", soft: "bg-rose-50", base: "#ff6b9d" },
  { badge: "bg-[#00c2a8] text-white", bar: "bg-[#00c2a8]", text: "text-teal-700", soft: "bg-teal-50", base: "#00c2a8" },
  { badge: "bg-[#5b6cff] text-white", bar: "bg-[#5b6cff]", text: "text-indigo-700", soft: "bg-indigo-50", base: "#5b6cff" },
  { badge: "bg-[#ff9600] text-white", bar: "bg-[#ff9600]", text: "text-orange-700", soft: "bg-orange-50", base: "#ff9600" },
];

export function subjectColor(name?: string | null): SubjectColor {
  const key = (name || "quiz").trim().toLowerCase();
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return PALETTE[hash % PALETTE.length];
}

const normalizeSubjectText = (value?: string | null) =>
  (value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/**
 * A matéria pequena só entra quando acrescenta informação.
 * "Alimentos Funcionais" não repete embaixo do mesmo título e
 * "Prova de Nutrição Humana" já diz a matéria. Já "Prova de Marketing"
 * pode mostrar "Marketing", que é curto e ajuda a filtrar com o olho.
 */
export function shouldShowQuizSubject(title?: string | null, subject?: string | null) {
  const cleanTitle = normalizeSubjectText(title);
  const cleanSubject = normalizeSubjectText(subject);
  if (!cleanSubject) return false;
  if (cleanTitle === cleanSubject) return false;
  if (cleanSubject.includes(" ") && cleanTitle.includes(cleanSubject)) return false;
  return true;
}
