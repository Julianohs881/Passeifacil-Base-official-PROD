import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Brain, Check, Eye, GripVertical, Play, SkipForward, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FlashcardFlip } from "@/components/Flashcards";
import QuestionExplanation from "@/components/Question/QuestionExplanation";
import DudaDoubt from "@/components/Quiz/DudaDoubt";
import GeracaoEtapas from "@/components/GeracaoEtapas";
import { formatoMinuto, linkTrechoYoutube } from "@/lib/youtube";
import {
  SMART_FORMAT_LABEL,
  isBrokenSmartItem,
  smartShuffle,
  type SmartItem,
  type SmartProgress,
  type SmartStatus,
  type SmartTopic,
} from "@/lib/smartStudy";

interface Props {
  title: string;
  subject?: string;
  topics: SmartTopic[];
  items: SmartItem[];
  initialProgress?: SmartProgress[];
  initialPosition?: number;
  sessionId?: string | null;
  quizId?: string;
  sourceUrl?: string | null;
  demo?: boolean;
  generatingMore?: boolean;
  onProgress?: (item: SmartItem, status: SmartStatus, points: number, answer: Record<string, any>) => void;
  // Erro parcial no relacionar pares: registra o erro no
  // servidor sem fechar o item, para a Duda poder aparecer
  // ja no primeiro par errado, nao so no fim do item.
  onMistake?: (item: SmartItem, answer: Record<string, any>) => void;
  onPositionChange?: (position: number) => void;
  onMore?: () => void;
  onReset?: (itemIds: string[]) => void;
}

const FORMAT_HELP: Record<string, string> = {
  multiple_choice: "Toque na alternativa correta.",
  true_false: "Toque em Verdadeiro ou Falso.",
  matching: "Um termo por vez. Toque na definição certa dele.",
  ordering: "Arraste as etapas para a ordem certa e toque em Conferir ordem.",
  select_all: "Marque todas as opções corretas e toque em Conferir.",
  fill_blank: "Toque na palavra que completa a frase.",
  classify: "Toque num item e depois no grupo dele. No fim, toque em Conferir grupos.",
  flashcard: "Pensa na resposta, toca no cartão pra virar e marca se acertou.",
};

// Sem transicao de cor nos botoes de resposta: no celular o
// verde do acerto desvanecia ja com o proximo termo na tela,
// parecendo tela sobreposta. Hover so com mouse de verdade:
// no toque o iPhone gruda o hover no botao que entra embaixo
// do dedo, e o proximo termo nascia com borda verde (31/12/2026).
const baseBtn =
  "rounded-2xl border-2 px-3.5 py-2.5 text-left text-[15px] font-bold transition-none [-webkit-tap-highlight-color:transparent] disabled:cursor-default sm:px-4 sm:py-3 sm:text-base";
const idleBtn =
  "border-[#E5E5E5] bg-white text-[#3C3C3C] [@media(hover:hover)]:hover:border-[#58CC02] [@media(hover:hover)]:hover:bg-[#F0FBE6]";
const rightBtn = "border-[#58CC02] bg-[#D7FFB8] text-green-900";
const wrongBtn = "border-[#FFB2B2] bg-[#FFEFEF] text-red-800";
const pickedBtn = "border-[#58CC02] bg-[#D7FFB8] text-[#2F6B00]";
// Frases curtas de incentivo, em rotacao pela quantidade de
// respostas do mesmo tipo ja dadas: nunca repete duas seguidas.
const FRASES_ACERTO = [
  "Isso aí!",
  "Boa!",
  "Continue assim!",
  "Mandou bem!",
  "Isso!",
  "Segue firme!",
  "Acertou!",
  "Boa demais!",
  "Tá indo bem!",
];
const FRASES_ERRO = [
  "Quase!",
  "Sem problema, segue!",
  "Essa era pegadinha!",
  "Bora pra próxima!",
  "Não foi dessa vez, mas o conceito volta em outro formato.",
];
function fraseEmRotacao(frases: string[], quantasAntes: number) {
  return frases[quantasAntes % frases.length];
}

// Explicacao do Ordenar tem que ser sobre a sequencia, por que
// cada etapa vem nessa ordem, nao fato generico do tema
// (31/12/2026). Item novo ja nasce assim pela geracao; item
// antigo com explicacao generica mostra a sequencia montada
// das proprias etapas, sem inventar causa que nao esta la.
const MARCADORES_SEQUENCIA = /\b(antes|depois|primeiro|primeira|em seguida|so entao|só então|por isso|depende|vem|chega|comeca|começa|termina|fecha|ultimo|último|ultima|última)\b/i;
function explicacaoDoItem(item: SmartItem): string {
  if (item.format !== "ordering") return item.explanation;
  const topicos = (item.explanation || "").split(/\n+/).filter(Boolean);
  const sobreSequencia = topicos.filter((t) => MARCADORES_SEQUENCIA.test(t)).length;
  if (sobreSequencia >= 2) return item.explanation;
  const etapas = ((item.payload.steps || []) as string[]).filter(Boolean);
  if (etapas.length < 2) return item.explanation;
  const meio = etapas.slice(1, -1);
  return [
    `Começa com: ${etapas[0]}`,
    ...(meio.length ? [`Depois vem: ${meio.join(" Em seguida: ")}`] : []),
    `Fecha com: ${etapas[etapas.length - 1]}`,
  ].join("\n");
}

export default function SmartStudyPlayer({
  title,
  subject,
  topics,
  items: rawItems,
  initialProgress = [],
  initialPosition = 0,
  sessionId,
  quizId = "",
  sourceUrl,
  demo = false,
  generatingMore = false,
  onProgress,
  onMistake,
  onPositionChange,
  onMore,
  onReset,
}: Props) {
  // Item antigo com definicao repetida e ainda nao respondido sai
  // da fila: aluno nao fica preso num relacionar impossivel.
  const answeredAtStart = new Set(initialProgress.map((p) => p.item_id));
  const items = rawItems.filter((i) => answeredAtStart.has(i.id) || !isBrokenSmartItem(i));
  const [order, setOrder] = useState<string[]>(() => items.map((i) => i.id));
  const [index, setIndex] = useState(() => {
    const done = new Set(initialProgress.map((p) => p.item_id));
    const firstOpen = items.findIndex((i) => !done.has(i.id));
    const wanted = Math.min(Math.max(initialPosition, 0), Math.max(items.length - 1, 0));
    // Retoma de onde parou; se aquela ja foi respondida e ha
    // aberta depois, cai na primeira aberta.
    if (items[wanted] && !done.has(items[wanted].id)) return wanted;
    return firstOpen >= 0 ? firstOpen : wanted;
  });
  const [progress, setProgress] = useState<Record<string, SmartProgress>>(() =>
    Object.fromEntries(initialProgress.map((p) => [p.item_id, p])),
  );
  // Estado da resposta do item atual, por formato.
  const [picked, setPicked] = useState<number | boolean | null>(null);
  const [checked, setChecked] = useState<number[]>([]);
  const [matched, setMatched] = useState<Record<string, string>>({});
  // Par errado pisca vermelho e solta os dois, nunca trava.
  // A definicao ja tentada e errada para aquele termo continua
  // em vermelho suave quando o termo e escolhido de novo, pra
  // nao repetir o mesmo erro. Para outro termo ela volta ao
  // normal, porque pode ser a certa dele.
  const [matchWrong, setMatchWrong] = useState<{ left: string; right: string } | null>(null);
  const [matchTriedWrong, setMatchTriedWrong] = useState<Record<string, string[]>>({});
  const [matchMistakes, setMatchMistakes] = useState(0);
  // Relacionar um termo por vez (31/12/2026): termo em cima,
  // 4 definicoes embaixo, tocou corrigiu e segue pro proximo.
  // Vale para item ja criado: usa os mesmos pares salvos.
  const [matchIndex, setMatchIndex] = useState(0);
  const [matchFeedback, setMatchFeedback] = useState<{ right: string; correct: boolean } | null>(null);
  const [matchAnswers, setMatchAnswers] = useState<Record<string, string>>({});
  const matchTimerRef = useRef<number | null>(null);
  const [steps, setSteps] = useState<string[]>([]);
  // Arrastar etapa no Ordenar: mouse ou dedo, setinhas ficam.
  const [dragStep, setDragStep] = useState<string | null>(null);
  const dragRef = useRef<{ step: string; startY: number; height: number } | null>(null);
  const [groups, setGroups] = useState<Record<string, string>>({});
  const [groupPick, setGroupPick] = useState<string | null>(null);
  // Grupo branco durante a escolha, sem cor de acerto ou erro.
  // Verde e vermelho so depois de Conferir grupos.
  const [flipped, setFlipped] = useState(false);
  const [revealed, setRevealed] = useState(false);
  // Resultado em tela separada: so depois do botao Ver resultado.
  const [showResult, setShowResult] = useState(false);
  // Ultima pergunta: fica na correcao. O Ver resultado nasce
  // travado por um instante pra toque duplicado ou fantasma
  // nao pular direto pro resultado sem ver acerto ou erro.
  const [resultLocked, setResultLocked] = useState(false);
  // Voltou com progresso: pergunta antes de abrir a pergunta.
  const [askResume, setAskResume] = useState(() => !demo && initialProgress.length > 0);
  // Item ao qual o estado de resposta acima pertence. Serve para
  // limpar a cor ANTES de pintar o proximo item (31/12/2026):
  // sem isso o verde do acerto vazava um instante no item novo.
  const [stateItemId, setStateItemId] = useState<string | null>(null);

  // Lote novo entra no fim da fila sem perder a posicao.
  useEffect(() => {
    setOrder((old) => {
      const known = new Set(old);
      const added = items.filter((i) => !known.has(i.id)).map((i) => i.id);
      return added.length ? [...old, ...added] : old;
    });
  }, [items]);

  const byId = useMemo(() => Object.fromEntries(items.map((i) => [i.id, i])), [items]);
  const item = byId[order[index]] || items[index];
  // Trocou de item: zera o estado de resposta durante a
  // renderizacao, antes de pintar. O efeito abaixo roda depois
  // da pintura e deixava um quadro com a cor do item anterior
  // (verde piscando no proximo). Vale para todos os formatos.
  if (item && stateItemId !== item.id) {
    setStateItemId(item.id);
    setPicked(null);
    setChecked([]);
    setMatched({});
    setMatchWrong(null);
    setMatchTriedWrong({});
    setMatchMistakes(0);
    setMatchIndex(0);
    setMatchFeedback(null);
    setMatchAnswers({});
    setGroups({});
    setGroupPick(null);
    setFlipped(false);
    setRevealed(false);
    setSteps(
      item.format === "ordering"
        ? smartShuffle((item.payload.steps || []) as string[], item.id)
        : [],
    );
  }
  const result = item ? progress[item.id] : undefined;
  const done = Boolean(result) || revealed;
  // Quantas respostas do mesmo tipo vieram antes na fila, para
  // a frase de incentivo girar sem repetir duas vezes seguidas.
  const acertosAntes = order
    .slice(0, index)
    .filter((id) => progress[id]?.status === "correct").length;
  const errosAntes = order
    .slice(0, index)
    .filter((id) => progress[id]?.status === "wrong").length;

  useEffect(() => {
    if (!item) return;
    setPicked(null);
    setChecked([]);
    setMatched({});
    setMatchWrong(null);
    setMatchTriedWrong({});
    setMatchMistakes(0);
    setMatchIndex(0);
    setMatchFeedback(null);
    setMatchAnswers({});
    if (matchTimerRef.current) window.clearTimeout(matchTimerRef.current);
    setGroups({});
    setGroupPick(null);
    setFlipped(false);
    setRevealed(false);
    if (item.format === "ordering") {
      setSteps(smartShuffle((item.payload.steps || []) as string[], item.id));
    } else {
      setSteps([]);
    }
    // Item ja respondido volta mostrando o gabarito, sem pontuar de novo.
    const saved = progress[item.id];
    if (saved && saved.status !== "skipped") {
      reveal(item, saved.answer);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item?.id]);

  // Estatistica so dos itens desta sessao: progresso de item
  // antigo/fora da lista nao entra (era o 32/32 com 8+15).
  // Pulado e "mostrou resposta" entram na conta a parte, pra
  // respondidos sempre fechar com acertos+erros+outros.
  const progressDaSessao = items.map((i) => progress[i.id]).filter(Boolean);
  const answered = progressDaSessao.length;
  const acertos = progressDaSessao.filter((p) => p.status === "correct").length;
  const erros = progressDaSessao.filter((p) => p.status === "wrong").length;
  const outros = answered - acertos - erros;
  const outrosTexto = outros > 0 ? ` e ${outros} ${outros === 1 ? "pulado ou com resposta mostrada" : "pulados ou com resposta mostrada"}` : "";
  const percent = items.length ? Math.min(100, Math.round((answered / items.length) * 100)) : 0;

  const topicRows = topics.map((topic) => {
    const topicItems = items.filter((i) => i.topic === topic.name);
    const topicDone = topicItems.filter((i) => progress[i.id]).length;
    const topicAcertos = topicItems.filter((i) => progress[i.id]?.status === "correct").length;
    const topicErros = topicItems.filter((i) => progress[i.id]?.status === "wrong").length;
    return { ...topic, acertos: topicAcertos, erros: topicErros, done: topicDone, count: topicItems.length };
  }).filter((t) => t.count > 0);

  function reveal(current: SmartItem, savedAnswer?: Record<string, any>) {
    setRevealed(true);
    const p = current.payload;
    if (current.format === "multiple_choice" || current.format === "fill_blank") setPicked(p.correct_index);
    if (current.format === "true_false") setPicked(p.correct);
    if (current.format === "matching") {
      setMatched(Object.fromEntries((p.pairs || []).map((x: any) => [x.left, x.right])));
      setMatchIndex((p.pairs || []).length);
    }
    if (current.format === "ordering") {
      // Volta mostrando a ordem que o aluno montou, pra posicao
      // errada ficar vermelha e certa verde. Sem resposta salva
      // (Mostrar resposta), mostra direto a ordem certa.
      const savedSteps = Array.isArray(savedAnswer?.steps) ? savedAnswer.steps : null;
      setSteps(savedSteps && savedSteps.length ? [...savedSteps] : [...(p.steps || [])]);
    }
    if (current.format === "select_all") {
      setChecked((p.statements || []).map((x: any, i: number) => (x.correct ? i : -1)).filter((i: number) => i >= 0));
    }
    if (current.format === "classify") {
      setGroups(Object.fromEntries((p.items || []).map((x: any) => [x.text, x.group])));
    }
    if (current.format === "flashcard") setFlipped(true);
  }

  function finish(status: SmartStatus, points: number, answer: Record<string, any>) {
    if (!item || progress[item.id]) return;
    const entry: SmartProgress = { item_id: item.id, status, points_earned: points, answer };
    setShowResult(false);
    setResultLocked(true);
    window.setTimeout(() => setResultLocked(false), 1200);
    setProgress((old) => ({ ...old, [item.id]: entry }));
    onProgress?.(item, status, points, answer);
    if (status !== "correct") {
      // Conceito errado reencontra o aluno em outro formato:
      // o par do mesmo conceito vem para perto na fila.
      setOrder((old) => {
        const pairAt = old.findIndex(
          (id, at) => at > index && byId[id]?.concept_key === item.concept_key && !progress[id],
        );
        if (pairAt < 0) return old;
        const next = [...old];
        const [pair] = next.splice(pairAt, 1);
        next.splice(Math.min(index + 3, next.length), 0, pair);
        return next;
      });
    }
  }


  // Relacionar pares um termo por vez: termo em cima, 4
  // definicoes embaixo. Tocou, corrigiu na hora: certo verde,
  // errado vermelho com a certa em verde, e segue pro proximo
  // termo sozinho. No fim, se errou algum, conta erro.
  function tryMatch(right: string) {
    if (!item || done || matchFeedback) return;
    const pairs = item.payload.pairs || [];
    const pair = pairs[matchIndex];
    if (!pair) return;
    const correct = pair.right === right;
    const answers = { ...matchAnswers, [pair.left]: right };
    const mistakes = correct ? matchMistakes : matchMistakes + 1;
    setMatchAnswers(answers);
    setMatchFeedback({ right, correct });
    if (!correct) {
      setMatchMistakes(mistakes);
      setMatchTriedWrong((old) => ({ ...old, [pair.left]: [...(old[pair.left] || []), right] }));
      setMatchWrong({ left: pair.left, right });
      if (matchMistakes === 0) {
        onMistake?.(item, { pairs: answers, mistakes, wrong_pair: pair.left });
      }
    } else {
      setMatched((old) => ({ ...old, [pair.left]: right }));
    }
    matchTimerRef.current = window.setTimeout(() => {
      // Tira o foco do botao tocado antes do proximo termo
      // entrar, pra nenhum estado do toque vazar pra ele.
      (document.activeElement as HTMLElement | null)?.blur?.();
      setMatchFeedback(null);
      setMatchWrong(null);
      if (matchIndex + 1 >= pairs.length) {
        setMatchIndex(pairs.length);
        setRevealed(true);
        finish(mistakes > 0 ? "wrong" : "correct", mistakes > 0 ? 0 : item.points, { pairs: answers, mistakes });
      } else {
        setMatchIndex(matchIndex + 1);
      }
    }, correct ? 750 : 1500);
  }

  function answerSimple(correct: boolean, answer: Record<string, any>) {
    if (!item || done) return;
    setRevealed(true);
    finish(correct ? "correct" : "wrong", correct ? item.points : 0, answer);
  }

  function showAnswer() {
    if (!item || done) return;
    reveal(item);
    finish("shown", 0, { shown: true });
  }

  function skip() {
    if (!item || done) return;
    finish("skipped", 0, { skipped: true });
    goNext();
  }

  function refazerErradas() {
    const erradas = items.filter((i) => progress[i.id]?.status === "wrong").map((i) => i.id);
    if (!erradas.length) return;
    setProgress((old) => {
      const next = { ...old };
      erradas.forEach((id) => delete next[id]);
      return next;
    });
    setShowResult(false);
    onReset?.(erradas);
    setOrder([...erradas, ...order.filter((id) => !erradas.includes(id))]);
    setIndex(0);
    onPositionChange?.(byId[erradas[0]]?.position ?? 0);
  }

  function comecarDeNovo() {
    const todos = items.map((i) => i.id);
    setProgress({});
    setShowResult(false);
    setAskResume(false);
    onReset?.(todos);
    setOrder(todos);
    setIndex(0);
    onPositionChange?.(items[0]?.position ?? 0);
  }

  function goNext() {
    const next = Math.min(index + 1, order.length - 1);
    setIndex(next);
    onPositionChange?.(byId[order[next]]?.position ?? next);
  }

  function goBack() {
    const prev = Math.max(index - 1, 0);
    setIndex(prev);
    onPositionChange?.(byId[order[prev]]?.position ?? prev);
  }

  if (!item) {
    return <p className="py-10 text-center font-bold text-gray-500">Nenhum item gerado ainda.</p>;
  }

  const isLast = index >= order.length - 1;
  const isMatching = item.format === "matching";
  const allDone = answered >= items.length && items.length > 0;


  if (askResume) {
    return (
      <section className="mx-auto w-full max-w-2xl px-1 pt-2 sm:pt-6">
        <div className="rounded-[2rem] border-2 border-[#D7FFB8] bg-[#F0FBE6] p-4 text-center sm:p-5">
          <Sparkles className="mx-auto h-8 w-8 text-[#46A302]" />
          <p className="mt-2 text-xl font-black text-green-900">Você já começou esse estudo</p>
          <p className="mt-1 text-sm font-bold text-green-800">
            {answered} de {items.length} respondidos · {acertos} {acertos === 1 ? "acerto" : "acertos"} e {erros} {erros === 1 ? "erro" : "erros"}{outrosTexto}
          </p>
          {!allDone && item && (
            <p className="mx-auto mt-3 line-clamp-2 max-w-md text-left text-sm font-bold text-green-900">
              <span className="font-black">Próxima: </span>{item.prompt}
            </p>
          )}
          <div className="mt-3 flex flex-col items-center gap-2">
            <Button
              type="button"
              onClick={() => { setAskResume(false); if (allDone) setShowResult(true); }}
              className="h-12 w-full max-w-sm rounded-2xl bg-[#58CC02] px-6 font-black shadow-[0_4px_0_#46A302] hover:bg-[#61E002]"
            >
              Retomar de onde parou
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={comecarDeNovo}
              className="h-12 w-full max-w-sm rounded-2xl border-2 bg-white px-6 font-black text-gray-600"
            >
              Começar novamente
            </Button>
          </div>
        </div>
      </section>
    );
  }

  if (showResult && allDone) {
    return (
      <section className="mx-auto w-full max-w-2xl px-1 pt-4 sm:pt-6">
        <div className="mt-6 rounded-[2rem] border-2 border-[#D7FFB8] bg-[#F0FBE6] p-5 text-center">
          <Sparkles className="mx-auto h-8 w-8 text-[#46A302]" />
          <p className="mt-2 text-xl font-black text-green-900">
            Você acertou {acertos} de {items.length} · {acertos} {acertos === 1 ? "acerto" : "acertos"} e {erros} {erros === 1 ? "erro" : "erros"}{outrosTexto}
          </p>
          <p className="mt-1 text-sm font-bold text-green-800">
            {demo
              ? "Cria a conta grátis pra salvar seu progresso e continuar gerando do mesmo material."
              : "Quer continuar? Gera mais um lote do mesmo material, com os conceitos que você errou voltando primeiro."}
          </p>
          <div className="mt-4">
            <GeracaoEtapas ativo={generatingMore} />
          </div>
          <div className="mt-4 flex flex-col items-center gap-2">
            {!demo && onMore && (
              <Button
                type="button"
                disabled={generatingMore}
                onClick={() => { setShowResult(false); onMore(); }}
                className="h-12 w-full max-w-sm rounded-2xl bg-[#58CC02] px-6 font-black shadow-[0_4px_0_#46A302] hover:bg-[#61E002]"
              >
                {generatingMore ? "Gerando mais..." : "Gerar mais do mesmo material"}
              </Button>
            )}
            {erros > 0 && (
              <Button
                type="button"
                variant="outline"
                onClick={refazerErradas}
                className="h-12 w-full max-w-sm rounded-2xl border-2 border-[#FFB2B2] bg-white px-6 font-black text-red-700 hover:bg-[#FFEFEF]"
              >
                Refazer as erradas
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              onClick={comecarDeNovo}
              className="h-12 w-full max-w-sm rounded-2xl border-2 bg-white px-6 font-black text-gray-600"
            >
              Começar de novo
            </Button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="mx-auto w-full max-w-2xl">
      <div className={`${demo ? "" : "sticky top-[72px] z-30"} rounded-b-3xl border-2 border-t-0 border-[#E5E5E5] bg-white px-3 shadow-[0_10px_24px_rgba(60,60,60,0.08)] py-1.5 sm:px-4 sm:py-3`}>
        <div className="flex items-center gap-2">
          <Brain className="h-5 w-5 shrink-0 text-[#9333EA]" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-black text-[#3C3C3C]">{title}</p>
            <p className="text-xs font-bold text-gray-400">
              {subject ? `${subject} · ` : ""}{answered} de {items.length} respondidos
            </p>
          </div>
          <span className="rounded-full bg-[#F3E8FF] px-2.5 py-0.5 text-xs font-black text-[#9333EA] sm:px-3 sm:py-1 sm:text-sm">
            {acertos} {acertos === 1 ? "acerto" : "acertos"} · {erros} {erros === 1 ? "erro" : "erros"}
          </span>
        </div>
        <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-[#E5E5E5] sm:mt-2 sm:h-3" aria-label={`Progresso ${percent}%`}>
          <div className="h-full rounded-full bg-[#58CC02] transition-all" style={{ width: `${percent}%` }} />
        </div>
        <details className="mt-1 sm:mt-2">
          <summary className="cursor-pointer text-xs font-extrabold text-[#46A302]">
            Progresso por tópico
          </summary>
          <div className="mt-2 grid gap-2">
            {topicRows.map((t) => (
              <div key={t.name}>
                <div className="flex justify-between gap-2 text-xs font-bold text-gray-600">
                  <span className="truncate">{t.name}</span>
                  <span className="shrink-0">{t.acertos} {t.acertos === 1 ? "acerto" : "acertos"} · {t.erros} {t.erros === 1 ? "erro" : "erros"}</span>
                </div>
                <div className="mt-1 h-2 overflow-hidden rounded-full bg-[#E5E5E5]">
                  <div
                    className="h-full rounded-full bg-[#58CC02]"
                    style={{ width: `${t.count ? Math.round((t.done / t.count) * 100) : 0}%` }}
                  />
                </div>
                {t.goal && <p className="mt-0.5 text-[11px] font-semibold text-gray-400">{t.goal}</p>}
              </div>
            ))}
            <p className="text-[11px] font-semibold leading-relaxed text-gray-400">
              Acerto e erro contam aqui. Pular e mostrar resposta não contam como erro.
              Errou um conceito, ele volta depois em outro formato.
            </p>
          </div>
        </details>
      </div>

      <div className={`px-1 pt-2.5 sm:pt-6 ${demo ? "pb-4" : "pb-[calc(8.5rem+env(safe-area-inset-bottom))] md:pb-32"}`}>
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-[#F3E8FF] px-3 py-1 text-xs font-black text-[#9333EA]">
            {SMART_FORMAT_LABEL[item.format]}
          </span>
          <span className="rounded-full bg-[#E8F9DF] px-3 py-1 text-xs font-black text-[#46A302]">
            {item.topic}
          </span>
        </div>

        <h2 className="mt-2 text-lg font-black leading-snug text-[#3C3C3C] sm:mt-4 sm:text-2xl">{item.prompt}</h2>
        {FORMAT_HELP[item.format] && (
          <p className="mt-1.5 text-xs font-extrabold text-gray-400">{FORMAT_HELP[item.format]}</p>
        )}

        {/* key por item: botoes remontam limpos, sem herdar a
            transicao de cor (verde/vermelho) do item anterior. */}
        <div key={item.id} className={`${isMatching ? "mt-2.5" : "mt-3.5"} sm:mt-5`}>
          {(item.format === "multiple_choice" || item.format === "fill_blank") && (
            <div className="grid gap-2.5">
              {(item.payload.options || []).map((option: string, i: number) => {
                const isRight = i === item.payload.correct_index;
                const isPicked = picked === i;
                return (
                  <button
                    key={i}
                    type="button"
                    disabled={done}
                    onClick={() => { setPicked(i); answerSimple(isRight, { selected_index: i }); }}
                    className={`${baseBtn} ${done && isRight ? rightBtn : done && isPicked ? wrongBtn : idleBtn}`}
                  >
                    <span className="flex items-center justify-between gap-2">
                      {option}
                      {done && isRight && <Check className="h-5 w-5 shrink-0" />}
                      {done && isPicked && !isRight && <X className="h-5 w-5 shrink-0" />}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {item.format === "true_false" && (
            <div className="grid grid-cols-2 gap-3">
              {[true, false].map((value) => {
                const isRight = value === item.payload.correct;
                const isPicked = picked === value;
                return (
                  <button
                    key={String(value)}
                    type="button"
                    disabled={done}
                    onClick={() => { setPicked(value); answerSimple(isRight, { selected: value }); }}
                    className={`${baseBtn} py-4 text-center text-lg font-black sm:py-6 sm:text-xl ${done && isRight ? rightBtn : done && isPicked ? wrongBtn : idleBtn}`}
                  >
                    {value ? "Verdadeiro" : "Falso"}
                  </button>
                );
              })}
            </div>
          )}

          {item.format === "matching" && (() => {
            const pairs = item.payload.pairs || [];
            if (done || matchIndex >= pairs.length) {
              return (
                <div className="grid gap-2.5">
                  {pairs.map((pair: any) => {
                    const chosen = matchAnswers[pair.left];
                    const wrongHere = chosen && chosen !== pair.right;
                    return (
                      <div key={pair.left} className={`${baseBtn} ${wrongHere ? wrongBtn : rightBtn}`}>
                        <span className="block font-black">{pair.left}</span>
                        <span className="mt-0.5 block text-sm font-bold opacity-90">{pair.right}</span>
                        {wrongHere && <span className="mt-0.5 block text-xs font-bold line-through opacity-70">{chosen}</span>}
                      </div>
                    );
                  })}
                </div>
              );
            }
            const pair = pairs[matchIndex];
            const definitions = smartShuffle(pairs.map((x: any) => x.right as string), `${item.id}-${pair.left}`);
            return (
              // key por termo: as mesmas 4 definicoes remontam a
              // cada termo, entao o verde do termo anterior nao
              // pisca no proximo (transicao de cor herdada).
              <div key={`${item.id}-termo-${matchIndex}`} className="grid gap-2.5">
                <p className="text-center text-xs font-extrabold text-gray-400">
                  Termo {matchIndex + 1} de {pairs.length}
                  {matchMistakes > 0 ? ` · Erros até aqui: ${matchMistakes}` : ""}
                </p>
                <div className="rounded-2xl border-2 border-[#F3E8FF] bg-[#FAF5FF] px-4 py-3.5 text-center text-xl font-black text-[#3C3C3C] sm:py-4 sm:text-2xl">
                  {pair.left}
                </div>
                {definitions.map((right: string) => {
                  const isCorrectDef = right === pair.right;
                  const isChosen = matchFeedback?.right === right;
                  return (
                    <button
                      key={`${matchIndex}-${right}`}
                      type="button"
                      disabled={Boolean(matchFeedback)}
                      onClick={(e) => { e.currentTarget.blur(); tryMatch(right); }}
                      className={`${baseBtn} ${matchFeedback && isCorrectDef ? rightBtn : matchFeedback && isChosen ? wrongBtn : idleBtn}`}
                    >
                      <span className="flex items-center justify-between gap-2">
                        {right}
                        {matchFeedback && isCorrectDef && <Check className="h-5 w-5 shrink-0" />}
                        {matchFeedback && isChosen && !isCorrectDef && <X className="h-5 w-5 shrink-0" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            );
          })()}

          {item.format === "ordering" && (
            <div className="grid gap-2.5">
              {steps.map((step, i) => {
                const rightHere = done && (item.payload.steps || [])[i] === step;
                return (
                  <div
                    key={step}
                    onPointerDown={(e) => {
                      if (done) return;
                      if ((e.target as HTMLElement).closest("button")) return;
                      dragRef.current = {
                        step,
                        startY: e.clientY,
                        height: (e.currentTarget as HTMLElement).offsetHeight + 10,
                      };
                      setDragStep(step);
                      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                    }}
                    onPointerMove={(e) => {
                      const drag = dragRef.current;
                      if (!drag || drag.step !== step) return;
                      const from = steps.indexOf(step);
                      const to = Math.max(
                        0,
                        Math.min(steps.length - 1, from + Math.round((e.clientY - drag.startY) / drag.height)),
                      );
                      if (to === from) return;
                      const next = [...steps];
                      const [moved] = next.splice(from, 1);
                      next.splice(to, 0, moved);
                      setSteps(next);
                      drag.startY += (to - from) * drag.height;
                    }}
                    onPointerUp={() => {
                      dragRef.current = null;
                      setDragStep(null);
                    }}
                    onPointerCancel={() => {
                      dragRef.current = null;
                      setDragStep(null);
                    }}
                    className={`${baseBtn} flex touch-none select-none items-center gap-3 ${
                      done ? (rightHere ? rightBtn : wrongBtn) : idleBtn
                    } ${dragStep === step ? "relative z-10 scale-[1.02] shadow-lg" : ""} ${
                      done ? "" : "cursor-grab active:cursor-grabbing"
                    }`}
                  >
                    {!done && <GripVertical className="h-5 w-5 shrink-0 text-gray-300" />}
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#F3E8FF] font-black text-[#9333EA]">
                      {i + 1}
                    </span>
                    <span className="min-w-0 flex-1">{step}</span>
                    {done && (rightHere ? <Check className="h-5 w-5 shrink-0" /> : <X className="h-5 w-5 shrink-0" />)}
                    {!done && (
                      <span className="flex shrink-0 flex-col">
                        <button
                          type="button"
                          aria-label={`Subir ${step}`}
                          disabled={i === 0}
                          onClick={() => {
                            const next = [...steps];
                            [next[i - 1], next[i]] = [next[i], next[i - 1]];
                            setSteps(next);
                          }}
                          className="rounded-full p-1 text-gray-400 hover:bg-gray-100 disabled:opacity-30"
                        >
                          <ArrowUp className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Descer ${step}`}
                          disabled={i === steps.length - 1}
                          onClick={() => {
                            const next = [...steps];
                            [next[i + 1], next[i]] = [next[i], next[i + 1]];
                            setSteps(next);
                          }}
                          className="rounded-full p-1 text-gray-400 hover:bg-gray-100 disabled:opacity-30"
                        >
                          <ArrowDown className="h-4 w-4" />
                        </button>
                      </span>
                    )}
                  </div>
                );
              })}
              {!done && (
                <Button
                  type="button"
                  onClick={() => {
                    const correct = steps.every((s, i) => s === (item.payload.steps || [])[i]);
                    setRevealed(true);
                    // Nao troca pela ordem certa: a ordem do aluno
                    // fica na tela, posicao certa verde e errada
                    // vermelha, e a ordem certa aparece embaixo.
                    // Trocar deixava tudo verde ao errar (31/12/2026).
                    finish(correct ? "correct" : "wrong", correct ? item.points : 0, { steps });
                  }}
                  className="mt-1 h-12 rounded-2xl bg-[#58CC02] font-black shadow-[0_4px_0_#46A302] hover:bg-[#61E002]"
                >
                  Conferir ordem
                </Button>
              )}
              {done && steps.some((s, i) => s !== (item.payload.steps || [])[i]) && (
                <div className="mt-1 rounded-2xl border-2 border-[#58CC02] bg-[#F0FBE6] px-4 py-3">
                  <p className="text-sm font-black text-green-900">Ordem certa</p>
                  <ol className="mt-1.5 grid gap-1.5">
                    {(item.payload.steps || []).map((step: string, i: number) => (
                      <li key={`${i}-${step}`} className="flex items-center gap-2.5 text-[15px] font-bold text-green-900">
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#58CC02] text-xs font-black text-white">
                          {i + 1}
                        </span>
                        <span className="min-w-0 flex-1">{step}</span>
                      </li>
                    ))}
                  </ol>
                </div>
              )}
            </div>
          )}

          {item.format === "select_all" && (
            <div className="grid gap-2.5">
              {(item.payload.statements || []).map((statement: any, i: number) => {
                const isChecked = checked.includes(i);
                return (
                  <button
                    key={i}
                    type="button"
                    disabled={done}
                    aria-pressed={isChecked}
                    onClick={() => setChecked((old) => (isChecked ? old.filter((x) => x !== i) : [...old, i]))}
                    className={`${baseBtn} ${done && statement.correct ? rightBtn : done && isChecked ? wrongBtn : isChecked ? pickedBtn : idleBtn}`}
                  >
                    <span className="flex items-start gap-3">
                      <span className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-2 ${isChecked ? "border-[#58CC02] bg-[#58CC02] text-white" : "border-[#E5E5E5] bg-white"}`}>
                        {isChecked && <Check className="h-4 w-4" />}
                      </span>
                      {statement.text}
                    </span>
                  </button>
                );
              })}
              {!done && (
                <Button
                  type="button"
                  disabled={checked.length === 0}
                  onClick={() => {
                    const correctSet = (item.payload.statements || [])
                      .map((s: any, i: number) => (s.correct ? i : -1))
                      .filter((i: number) => i >= 0);
                    const correct = checked.length === correctSet.length && correctSet.every((i: number) => checked.includes(i));
                    setRevealed(true);
                    finish(correct ? "correct" : "wrong", correct ? item.points : 0, { selected: checked });
                  }}
                  className="mt-1 h-12 rounded-2xl bg-[#58CC02] font-black shadow-[0_4px_0_#46A302] hover:bg-[#61E002]"
                >
                  Conferir
                </Button>
              )}
            </div>
          )}

          {item.format === "classify" && (
            <div className="grid gap-3">
              <div className="flex flex-wrap gap-2">
                {(item.payload.items || []).map((entry: any) => {
                  const placed = groups[entry.text];
                  const rightHere = placed === entry.group;
                  return (
                    <button
                      key={entry.text}
                      type="button"
                      disabled={done}
                      onClick={() => setGroupPick(entry.text)}
                      className={`${baseBtn} px-3.5 py-2.5 ${done ? (rightHere ? rightBtn : wrongBtn) : groupPick === entry.text ? pickedBtn : idleBtn}`}
                    >
                      {entry.text}
                      {placed && <span className="ml-2 text-xs font-black opacity-70">{placed}</span>}
                    </button>
                  );
                })}
              </div>
              {!done && (
                <>
                  <p className="text-center text-xs font-bold text-gray-400">
                    {groupPick ? `Agora toca no grupo de ${groupPick}.` : "Toca num item e depois no grupo dele."}
                  </p>
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                    {(item.payload.groups || []).map((group: string) => (
                      <button
                        key={group}
                        type="button"
                        disabled={!groupPick}
                        onClick={() => {
                          if (!groupPick) return;
                          setGroups((old) => ({ ...old, [groupPick]: group }));
                          setGroupPick(null);
                        }}
                        className={`${baseBtn} border-dashed bg-white text-center ${groupPick ? "border-[#BFBFBF] text-[#3C3C3C] [@media(hover:hover)]:hover:border-[#58CC02]" : "border-[#E5E5E5] text-gray-400"}`}
                      >
                        {group}
                      </button>
                    ))}
                  </div>
                  <Button
                    type="button"
                    disabled={Object.keys(groups).length !== (item.payload.items || []).length}
                    onClick={() => {
                      const correct = (item.payload.items || []).every((entry: any) => groups[entry.text] === entry.group);
                      setRevealed(true);
                      finish(correct ? "correct" : "wrong", correct ? item.points : 0, { groups });
                    }}
                    className="h-12 rounded-2xl bg-[#58CC02] font-black shadow-[0_4px_0_#46A302] hover:bg-[#61E002]"
                  >
                    Conferir grupos
                  </Button>
                </>
              )}
            </div>
          )}

          {item.format === "flashcard" && (
            <div>
              {/* Mesmo cartão post-it dos flashcards: bloco pastel
                  quadrado, pilha atrás e virada em 3D. A cor gira
                  pela posição na fila. A explicação continua em
                  tópicos embaixo, depois de marcar Errei/Acertei. */}
              <FlashcardFlip
                pergunta={item.payload.front}
                resposta={item.payload.back}
                virado={flipped}
                onVirar={() => setFlipped((f) => !f)}
                indice={index}
              />
              {!flipped && (
                <p className="mt-4 text-center text-sm font-semibold text-gray-400">
                  Pensa na resposta e toca no cartão pra virar.
                </p>
              )}
              {flipped && !done && (
                <div className="mt-3 grid grid-cols-2 gap-3">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => { setRevealed(true); finish("wrong", 0, { flashcard: "errei" }); }}
                    className="h-12 rounded-2xl border-2 border-[#FFB2B2] font-black text-[#EA2B2B]"
                  >
                    Errei
                  </Button>
                  <Button
                    type="button"
                    onClick={() => { setRevealed(true); finish("correct", item.points, { flashcard: "acertei" }); }}
                    className="h-12 rounded-2xl bg-[#58CC02] font-black shadow-[0_4px_0_#46A302] hover:bg-[#61E002]"
                  >
                    Acertei
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>

        {result && result.status !== "skipped" && (
          <p className={`mt-3.5 rounded-2xl px-4 py-2.5 text-center font-black sm:mt-5 sm:py-3 ${result.status === "correct" ? "bg-[#D7FFB8] text-green-900" : "bg-[#FFEFEF] text-red-800"}`}>
            {result.status === "correct"
              ? fraseEmRotacao(FRASES_ACERTO, acertosAntes)
              : result.status === "shown"
                ? "Resposta mostrada. Sem punição."
                : result.points_earned > 0
                  ? `${fraseEmRotacao(FRASES_ERRO, errosAntes)} Você completou, mesmo com erro.`
                  : fraseEmRotacao(FRASES_ERRO, errosAntes)}
          </p>
        )}
        {result?.status === "skipped" && (
          <p className="mt-3.5 rounded-2xl bg-gray-100 px-4 py-2.5 text-center font-black text-gray-600 sm:mt-5 sm:py-3">
            Você pulou este. Sem punição.
          </p>
        )}

        {(done || result) && (
          <QuestionExplanation explanation={explicacaoDoItem(item)} isVisible />
        )}

        {done && sourceUrl && item.source_start_seconds !== null && item.source_start_seconds !== undefined && (
          <a
            href={linkTrechoYoutube(sourceUrl, item.source_start_seconds)}
            target="_blank"
            rel="noreferrer"
            className="mt-3 inline-flex items-center gap-1.5 rounded-full border-2 border-[#E5E5E5] px-3 py-1.5 text-xs font-extrabold text-[#46A302] hover:bg-[#D7FFB8]"
          >
            <Play className="h-3.5 w-3.5" /> Ver no vídeo · {formatoMinuto(item.source_start_seconds)}
          </a>
        )}

      </div>

      <div className={`${demo ? "sticky bottom-3 rounded-3xl border-2" : "fixed inset-x-0 bottom-0 border-t-2"} z-40 border-[#E5E5E5] bg-white px-3 pb-[calc(env(safe-area-inset-bottom)+0.625rem)] pt-2.5 shadow-[0_-10px_24px_rgba(60,60,60,0.08)] sm:px-4 sm:pb-[calc(env(safe-area-inset-bottom)+0.75rem)] sm:pt-3`}>
        <div className="mx-auto flex w-full min-w-0 max-w-2xl items-center gap-2">
          <Button type="button" variant="outline" disabled={index === 0} onClick={goBack} className="h-10 min-w-0 flex-1 basis-0 whitespace-normal rounded-2xl border-2 px-2 text-[13px] font-extrabold leading-tight sm:h-11 sm:px-4 sm:text-base">
            Anterior
          </Button>
          {!done && !result ? (
            <>
              <Button type="button" variant="outline" onClick={skip} className="h-10 min-w-0 flex-1 basis-0 whitespace-normal rounded-2xl border-2 px-2 text-[13px] font-extrabold leading-tight text-gray-500 sm:h-11 sm:px-4 sm:text-base">
                <SkipForward className="mr-1 h-4 w-4 shrink-0" /> Pular
              </Button>
              <Button type="button" variant="outline" onClick={showAnswer} className="h-10 min-w-0 flex-1 basis-0 whitespace-normal rounded-2xl border-2 px-2 text-[13px] font-extrabold leading-tight text-gray-500 sm:h-11 sm:px-4 sm:text-base">
                <Eye className="mr-1 h-4 w-4 shrink-0" /> Mostrar resposta
              </Button>
            </>
          ) : !isLast ? (
            <Button type="button" onClick={goNext} className="h-11 min-w-0 flex-[2] basis-0 whitespace-normal rounded-2xl bg-[#58CC02] px-2 text-sm font-black leading-tight shadow-[0_4px_0_#46A302] hover:bg-[#61E002] sm:px-4 sm:text-base">
              Próxima pergunta
            </Button>
          ) : allDone ? (
            <Button type="button" disabled={resultLocked} onClick={() => { if (!resultLocked) setShowResult(true); }} className="h-11 min-w-0 flex-[2] basis-0 whitespace-normal rounded-2xl bg-[#58CC02] px-2 text-sm font-black leading-tight shadow-[0_4px_0_#46A302] hover:bg-[#61E002] disabled:opacity-100 sm:px-4 sm:text-base">
              Ver resultado
            </Button>
          ) : !demo && onMore ? (
            <Button type="button" disabled={generatingMore} onClick={onMore} className="h-11 min-w-0 flex-[2] basis-0 whitespace-normal rounded-2xl bg-[#58CC02] px-2 text-sm font-black leading-tight shadow-[0_4px_0_#46A302] hover:bg-[#61E002] sm:px-4 sm:text-base">
              {generatingMore ? "Gerando mais..." : "Gerar mais do mesmo material"}
            </Button>
          ) : (
            <span className="flex-1 text-center text-sm font-extrabold text-gray-400">
              {demo ? "Fim do teste" : "Fim deste lote"}
            </span>
          )}
        </div>
      </div>

      {sessionId && item && ((result && (result.status === "wrong" || result.status === "shown")) || matchMistakes > 0) && (
        <DudaDoubt
          key={item.id}
          questionId={item.id}
          quizId={quizId}
          quizTitle={title}
          subject={subject}
          selectedIndex={-1}
          mode="smart_study"
          attemptId={sessionId}
        />
      )}
    </section>
  );
}
