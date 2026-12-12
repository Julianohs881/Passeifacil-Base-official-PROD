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
}

const PALETTE: SubjectColor[] = [
  { badge: "bg-green-500 text-white", bar: "bg-green-500", text: "text-green-700", soft: "bg-green-50" },
  { badge: "bg-sky-500 text-white", bar: "bg-sky-500", text: "text-sky-700", soft: "bg-sky-50" },
  { badge: "bg-green-500 text-white", bar: "bg-green-500", text: "text-violet-700", soft: "bg-violet-50" },
  { badge: "bg-amber-500 text-white", bar: "bg-amber-500", text: "text-amber-700", soft: "bg-amber-50" },
  { badge: "bg-rose-500 text-white", bar: "bg-rose-500", text: "text-rose-700", soft: "bg-rose-50" },
  { badge: "bg-teal-500 text-white", bar: "bg-teal-500", text: "text-teal-700", soft: "bg-teal-50" },
  { badge: "bg-indigo-500 text-white", bar: "bg-indigo-500", text: "text-indigo-700", soft: "bg-indigo-50" },
  { badge: "bg-orange-500 text-white", bar: "bg-orange-500", text: "text-orange-700", soft: "bg-orange-50" },
];

export function subjectColor(name?: string | null): SubjectColor {
  const key = (name || "quiz").trim().toLowerCase();
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return PALETTE[hash % PALETTE.length];
}
