import { useMemo, useState } from "react";
import { ArrowRight, Check, Play, RotateCcw, X } from "lucide-react";
import { formatoMinuto, linkTrechoYoutube } from "@/lib/youtube";
import { supabase } from "@/integrations/supabase/client";
import DudaDoubt from "@/components/Quiz/DudaDoubt";

export type Flashcard = {
  id?: string;
  statement: string;
  options: string[];
  correct_index: number;
  explanation?: string;
  source_url?: string | null;
  source_start_seconds?: number | null;
};

// Bloquinho de notas: cada cartão de uma cor pastel diferente,
// girando amarelo, rosa, azul, verde, lilás e pêssego.
const CORES = [
  "bg-[#fff3a3] shadow-[0_6px_0_#e8d46b]",
  "bg-[#ffd6e8] shadow-[0_6px_0_#eda9c6]",
  "bg-[#c7e9ff] shadow-[0_6px_0_#93c8e8]",
  "bg-[#cdf3c0] shadow-[0_6px_0_#9bd98a]",
  "bg-[#e4d7ff] shadow-[0_6px_0_#bda6ec]",
  "bg-[#ffe3c2] shadow-[0_6px_0_#eec08d]",
];


// Cartão quadrado de bloquinho que vira em 3D ao tocar: frente
// pergunta curta, verso resposta curta com explicação breve.
export function FlashcardFlip({
  pergunta,
  resposta,
  explicacao,
  virado,
  onVirar,
  indice = 0,
}: {
  pergunta: string;
  resposta: string;
  explicacao?: string;
  virado: boolean;
  onVirar: () => void;
  indice?: number;
}) {
  const cor = CORES[indice % CORES.length];
  const tamanho = (texto: string) =>
    texto.length > 320 ? "text-sm sm:text-base" : texto.length > 180 ? "text-base sm:text-lg" : "text-xl sm:text-2xl";
  const face = (rotulo: string, texto: string, extra?: string) => (
    <>
      <span aria-hidden className="absolute inset-x-0 top-0 h-5 rounded-t-md bg-black/5" />
      <span className="text-xs font-extrabold uppercase tracking-wide opacity-60">{rotulo}</span>
      <span className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto py-3">
        <span className={`block font-extrabold leading-snug ${tamanho(texto)}`}>{texto}</span>
        {extra && (
          <span className="mx-auto mt-3 block max-w-sm text-sm font-semibold leading-relaxed opacity-95">
            {extra}
          </span>
        )}
      </span>
    </>
  );
  return (
    <div className="relative mx-auto aspect-[4/3] w-full max-w-[21rem] [perspective:1200px] sm:aspect-square sm:max-w-[26rem]">
      <div aria-hidden className={`absolute inset-0 translate-x-2 translate-y-2 rotate-1 rounded-md opacity-70 ${CORES[(indice + 2) % CORES.length]}`} />
      <div aria-hidden className={`absolute inset-0 translate-x-1 translate-y-1 -rotate-1 rounded-md opacity-85 ${CORES[(indice + 1) % CORES.length]}`} />
      <button
        type="button"
        onClick={onVirar}
        aria-label={virado ? `Resposta: ${resposta}. Voltar para a pergunta` : `Pergunta: ${pergunta}. Virar e ver a resposta`}
        aria-pressed={virado}
        className="absolute inset-0 text-center text-[#3c3c3c] transition-transform duration-500 ease-[cubic-bezier(0.4,0.1,0.2,1)] [transform-style:preserve-3d] motion-reduce:transition-none"
        style={{ transform: virado ? "rotateY(180deg)" : "rotateY(0deg)" }}
      >
        {/* Face escondida fora do leitor de tela: a resposta nao
            vaza antes de virar o cartao. */}
        <span aria-hidden={virado} className={`absolute inset-0 flex flex-col rounded-md p-4 pt-6 [backface-visibility:hidden] sm:p-6 sm:pt-8 ${cor}`}>
          {face("Pergunta · toca pra virar", pergunta)}
        </span>
        <span aria-hidden={!virado} className={`absolute inset-0 flex flex-col rounded-md p-4 pt-6 [backface-visibility:hidden] [transform:rotateY(180deg)] sm:p-6 sm:pt-8 ${cor}`}>
          {face("Resposta", resposta, explicacao)}
        </span>
      </button>
    </div>
  );
}

export default function Flashcards({
  cards,
  quizId = "",
  quizTitle,
  subject,
  course,
}: {
  cards: Flashcard[];
  quizId?: string;
  quizTitle?: string;
  subject?: string;
  course?: string;
}) {
  const [rodada, setRodada] = useState<number[]>(() => cards.map((_, i) => i));
  const [posicao, setPosicao] = useState(0);
  const [virado, setVirado] = useState(false);
  const [resultados, setResultados] = useState<Record<number, boolean>>({});
  const [errouAtual, setErrouAtual] = useState<{ indice: number; attemptId: string | null } | null>(null);

  const atual = rodada[posicao];
  const card = cards[atual];
  const acertou = useMemo(
    () => rodada.filter((i) => resultados[i] === true).length,
    [rodada, resultados]
  );
  const errou = useMemo(
    () => rodada.filter((i) => resultados[i] === false).length,
    [rodada, resultados]
  );
  const acabou = posicao >= rodada.length;

  const continuar = () => {
    setErrouAtual(null);
    setVirado(false);
    setPosicao((p) => p + 1);
  };

  const marcar = async (ok: boolean) => {
    setResultados((r) => ({ ...r, [atual]: ok }));
    if (ok) {
      setVirado(false);
      setPosicao((p) => p + 1);
      return;
    }
    // Errou: fica neste cartão, a Duda flutuante aparece e o
    // aluno continua quando quiser. O erro fica registrado no
    // banco para o servidor liberar a explicação só deste cartão.
    setErrouAtual({ indice: atual, attemptId: null });
    if (card?.id) {
      try {
        const { data: auth } = await supabase.auth.getUser();
        if (auth.user) {
          const { data } = await supabase
            .from("flashcard_attempts")
            .insert({
              user_id: auth.user.id,
              question_id: card.id,
              quiz_id: quizId || null,
              is_correct: false,
            })
            .select("id")
            .single();
          if (data?.id) {
            setErrouAtual((atualErro) =>
              atualErro && atualErro.indice === atual
                ? { ...atualErro, attemptId: data.id }
                : atualErro,
            );
          }
        }
      } catch {
        // Sem registro a Duda avisa; o estudo não trava.
      }
    }
  };

  const repetir = (soErradas: boolean) => {
    const proximas = soErradas
      ? rodada.filter((i) => resultados[i] === false)
      : cards.map((_, i) => i);
    setRodada(proximas);
    setResultados({});
    setErrouAtual(null);
    setPosicao(0);
    setVirado(false);
  };

  if (!cards.length) return null;

  if (acabou) {
    return (
      <div className="rounded-[2rem] border-2 border-[#e5e5e5] bg-white p-6 text-center">
        <p className="text-2xl font-extrabold text-[#3c3c3c]">Acabou os flashcards</p>
        <p className="mt-2 font-bold text-[#46a302]">Você acertou {acertou}</p>
        <p className="font-bold text-red-500">Você errou {errou}</p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          {errou > 0 && (
            <button type="button" onClick={() => repetir(true)}
              className="flex h-12 items-center rounded-2xl bg-[#58cc02] px-5 text-sm font-extrabold text-white shadow-[0_4px_0_#46a302] hover:bg-[#61e002]">
              <RotateCcw className="mr-2 h-4 w-4" /> Repetir só as erradas
            </button>
          )}
          <button type="button" onClick={() => repetir(false)}
            className="flex h-12 items-center rounded-2xl border-2 border-[#e5e5e5] px-5 text-sm font-extrabold text-[#46a302] shadow-[0_4px_0_#e5e5e5] hover:bg-[#D7FFB8]">
            <RotateCcw className="mr-2 h-4 w-4" /> Repetir todas
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="grid gap-3 sm:gap-4">
      <div>
        <p className="text-center text-sm font-extrabold text-gray-500">
          Flashcard {posicao + 1} de {rodada.length} · Acertou {acertou} · Errou {errou}
        </p>
        <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-[#e5e5e5]" role="progressbar" aria-valuenow={posicao} aria-valuemin={0} aria-valuemax={rodada.length} aria-label="Progresso dos flashcards">
          <div className="h-full rounded-full bg-[#58cc02] transition-all" style={{ width: `${rodada.length ? Math.round((posicao / rodada.length) * 100) : 0}%` }} />
        </div>
      </div>
      {card.source_url && (
        <a href={linkTrechoYoutube(card.source_url, card.source_start_seconds)} target="_blank" rel="noreferrer"
          className="mx-auto inline-flex items-center gap-1.5 rounded-full border-2 border-[#e5e5e5] px-3.5 py-1.5 text-xs font-extrabold text-[#46a302] hover:bg-[#D7FFB8]">
          <Play className="h-3.5 w-3.5" /> Ver no vídeo · {formatoMinuto(card.source_start_seconds)}
        </a>
      )}
      <FlashcardFlip
        pergunta={card.statement}
        resposta={card.options[card.correct_index]}
        explicacao={card.explanation}
        virado={virado}
        onVirar={() => setVirado((v) => !v)}
        indice={atual}
      />
      {errouAtual && errouAtual.indice === atual ? (
        <>
          <button type="button" onClick={continuar}
            className="flex h-12 w-full items-center justify-center rounded-2xl bg-[#58cc02] px-5 text-sm font-extrabold text-white shadow-[0_4px_0_#46a302] hover:bg-[#61e002]">
            Continuar <ArrowRight className="ml-2 h-4 w-4" />
          </button>
          {card.id && (
            <DudaDoubt
              key={card.id}
              questionId={card.id}
              quizId={quizId}
              quizTitle={quizTitle}
              subject={subject}
              course={course}
              selectedIndex={-1}
              mode="flashcard"
              attemptId={errouAtual.attemptId}
            />
          )}
        </>
      ) : virado ? (
        <div className="flex gap-2">
          <button type="button" onClick={() => void marcar(false)}
            className="flex h-12 flex-1 items-center justify-center rounded-2xl bg-red-500 px-5 text-sm font-extrabold text-white shadow-[0_4px_0_#dc2626] hover:bg-red-400">
            <X className="mr-2 h-4 w-4" /> Errei
          </button>
          <button type="button" onClick={() => void marcar(true)}
            className="flex h-12 flex-1 items-center justify-center rounded-2xl bg-[#58cc02] px-5 text-sm font-extrabold text-white shadow-[0_4px_0_#46a302] hover:bg-[#61e002]">
            <Check className="mr-2 h-4 w-4" /> Acertei
          </button>
        </div>
      ) : null}
    </div>
  );
}
