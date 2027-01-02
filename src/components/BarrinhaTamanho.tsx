import { useEffect, useState } from "react";

// Barrinha contínua tipo Mac: o aluno arrasta e deixa no tamanho
// que quiser, de 80% a 130%. 100% é o médio compacto. A mesma
// preferência vale em Meus Quizzes, Comunidade e Perguntas.
export const TAMANHO_MIN = 80;
export const TAMANHO_MAX = 130;
// No trecho final de diminuir, os cards viram lista compacta.
export const TAMANHO_LISTA_MAX = 85;
export const ehListaCards = (tamanho: number) => tamanho <= TAMANHO_LISTA_MAX;
const PADRAO = 100;
const CHAVE = "passei-tamanho-cards";

const lerSalvo = (): number => {
  try {
    const salvo = localStorage.getItem(CHAVE);
    if (!salvo) return PADRAO;
    // Migra quem já tinha escolhido nos 3 tamanhos antigos.
    if (salvo === "pequeno") return TAMANHO_MIN;
    if (salvo === "medio") return PADRAO;
    if (salvo === "grande") return TAMANHO_MAX;
    const numero = Number(salvo);
    return Number.isFinite(numero)
      ? Math.min(TAMANHO_MAX, Math.max(TAMANHO_MIN, Math.round(numero)))
      : PADRAO;
  } catch {
    return PADRAO;
  }
};

export const useTamanhoCards = () => {
  const [tamanho, setTamanho] = useState<number>(lerSalvo);

  useEffect(() => {
    try {
      localStorage.setItem(CHAVE, String(tamanho));
    } catch {
      // preferência é só conforto, sem travar a tela
    }
  }, [tamanho]);

  return [tamanho, setTamanho] as const;
};

// Recolhida num botão pequeno no canto para não cobrir cards nem
// botões. Ao abrir, o slider continua igual, virando lista no mínimo.
export const BarrinhaTamanho = ({
  tamanho,
  onChange,
  rotulo,
}: {
  tamanho: number;
  onChange: (tamanho: number) => void;
  rotulo: string;
}) => {
  const [aberta, setAberta] = useState(false);
  // Recolhida, ela some enquanto a página rola para não cobrir o card
  // que está passando embaixo, e volta quando a rolagem para. Aberta
  // (arrastando o slider), fica visível o tempo todo.
  const [rolando, setRolando] = useState(false);
  useEffect(() => {
    if (aberta) { setRolando(false); return; }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const aoRolar = () => {
      setRolando(true);
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => setRolando(false), 700);
    };
    window.addEventListener("scroll", aoRolar, { passive: true });
    return () => {
      window.removeEventListener("scroll", aoRolar);
      if (timer) clearTimeout(timer);
    };
  }, [aberta]);
  if (!aberta) {
    return (
      <button
        type="button"
        onClick={() => setAberta(true)}
        aria-label="Ajustar tamanho dos cards"
        title="Tamanho dos cards"
        className={`fixed bottom-24 right-4 z-40 flex h-10 w-10 items-center justify-center rounded-full border-2 border-[#e5e5e5] bg-white text-sm font-black text-[#46a302] shadow-[0_3px_0_#e5e5e5] transition-all duration-200 sm:bottom-6 ${rolando ? "pointer-events-none translate-y-3 opacity-0" : "opacity-100"}`}
      >
        A<span className="text-[10px]">A</span>
      </button>
    );
  }
  return (
    <div className="fixed bottom-24 right-4 z-40 flex items-center justify-center gap-2 rounded-full border border-black/10 bg-white/95 px-3 py-2.5 text-[#999] shadow-lg backdrop-blur sm:bottom-6">
      <span className="text-xs font-extrabold" aria-hidden="true">A</span>
      <input
        type="range"
        min={TAMANHO_MIN}
        max={TAMANHO_MAX}
        step={1}
        value={tamanho}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-label={rotulo}
        aria-valuetext={ehListaCards(tamanho) ? "Lista" : `${tamanho}%`}
        className="w-32 cursor-pointer touch-none accent-[#58cc02] sm:w-40"
      />
      <span className="text-base font-extrabold" aria-hidden="true">A</span>
      <span className="min-w-10 text-xs font-bold text-[#777]">
        {ehListaCards(tamanho) ? "Lista" : `${tamanho}%`}
      </span>
      <button type="button" onClick={() => setAberta(false)} aria-label="Fechar ajuste de tamanho" className="flex h-7 w-7 items-center justify-center rounded-full bg-[#f7f7f7] text-sm font-black text-[#777]">×</button>
    </div>
  );
};
