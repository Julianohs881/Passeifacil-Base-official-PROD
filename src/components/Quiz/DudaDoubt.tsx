import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Send, X } from "lucide-react";
import { DUDA_AVATAR } from "@/assets/dudaAvatar";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { reportQuestionDispute } from "@/lib/suporteRevisao";

// Duda: IA de dúvida só desta questão, depois do erro. Nada de
// chat genérico: o servidor busca enunciado, alternativas e
// gabarito pelo id da questão, confere que o aluno errou de
// verdade e trava a conversa no tema da questão. Se o aluno não
// concordar, a dúvida vai para Perguntas com o contexto pronto,
// e ele confirma antes de publicar.
// A resposta aparece limpa para o aluno: se a IA mandar
// marcação tipo **negrito**, ela sai na exibição e fica só o
// texto, inclusive em resposta antiga vinda do cache.
const cleanDudaText = (text: string) =>
  text
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/\*([^*\n]+)\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\*\*/g, "");

interface DudaDoubtProps {
  questionId: string;
  quizId: string;
  quizTitle?: string;
  subject?: string;
  course?: string;
  selectedIndex: number;
  mode?: "quiz" | "flashcard" | "smart_study";
  attemptId?: string | null;
}

const DudaDoubt = ({
  questionId,
  quizId,
  quizTitle,
  subject,
  course,
  selectedIndex,
  mode = "quiz",
  attemptId,
}: DudaDoubtProps) => {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  // Quiz e Estudo Inteligente não têm barra inferior, então a
  // Duda desce pra logo acima da barra de ação no rodapé.
  const semBarraInferior =
    pathname.startsWith("/quiz/") || pathname.startsWith("/estudo-inteligente/");
  const [open, setOpen] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [doubt, setDoubt] = useState("");
  const [loading, setLoading] = useState(false);
  const [answer, setAnswer] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Modal aberto: fundo travado e Esc fecha, como nos outros
  // modais. Ao fechar, a rolagem da página volta ao normal.
  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open ]);

  const askDuda = async () => {
    if (loading) return;
    setLoading(true);
    setError(null);
    try {
      const { data, error: invokeError } = await supabase.functions.invoke(
        "question-doubt",
        {
          body: {
            questionId,
            selectedIndex,
            mode,
            attemptId: attemptId || undefined,
            doubt: doubt.trim().slice(0, 500),
          },
        },
      );
      if (invokeError) {
        let message = "A Duda não conseguiu responder agora. Tenta de novo em instantes.";
        try {
          const body = await (invokeError as { context?: Response }).context?.json();
          if (body?.error) message = String(body.error);
        } catch {
          // mantém a mensagem padrão
        }
        throw new Error(message);
      }
      if (!data?.explanation) {
        throw new Error("A Duda não conseguiu responder agora. Tenta de novo em instantes.");
      }
      setAnswer(cleanDudaText(String(data.explanation)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "A Duda não conseguiu responder agora.");
    } finally {
      setLoading(false);
    }
  };

  const sendToQuestions = async () => {
    // Além do fluxo atual, a discordância fica registrada na fila
    // de revisão do Admin/especialista. Se registrar falhar, o
    // aluno segue para Perguntas do mesmo jeito, sem travar.
    // Item do Estudo Inteligente nao e questao do banco: sem fila
    // de revisao, mas vai anexado em Perguntas igual aos outros.
    if (mode !== "smart_study") {
      await reportQuestionDispute({
        questionId,
        quizId,
        selectedIndex,
        doubt: doubt.trim(),
        subject: subject || course || "",
      });
    }
    const doubtText = doubt.trim();
    const text = (
      "Não concordo com o gabarito desta questão da prova. " +
      (doubtText ? `Minha dúvida: ${doubtText} ` : "") +
      "Alguém pode conferir e explicar?"
    ).slice(0, 600);
    const params = new URLSearchParams({
      aba: "perguntas",
      perguntar: "1",
      quiz: quizId || "",
      questao: questionId,
      origem: mode,
      prova: quizTitle || "",
      materia: subject || "",
      curso: course || subject || "",
      duvida: text,
    });
    navigate(`/explore?${params.toString()}`);
  };

  if (dismissed) return null;

  if (!open) {
    // Acima da barra de ação (Anterior/Próxima), sem cobrir botão
    // nenhum. Sem barra inferior ela fica logo acima da ação; nos
    // flashcards, acima da navegação inferior. Desktop igual.
    return (
      <div className={`pointer-events-none fixed ${semBarraInferior ? "bottom-[calc(env(safe-area-inset-bottom)+5rem)]" : "bottom-[calc(env(safe-area-inset-bottom)+11.25rem)]"} right-3 z-50 flex items-end gap-2 sm:right-5 md:bottom-[calc(env(safe-area-inset-bottom)+6rem)]`}>
        <div className="pointer-events-auto relative mb-3 rounded-2xl rounded-br-sm border-2 border-[#BFE9FF] border-b-4 border-b-[#1CB0F6] bg-white py-1.5 pl-3 pr-7 shadow-lg">
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="text-sm font-black text-[#1CB0F6]"
          >
            Quer ajuda da Duda?
          </button>
          <button
            type="button"
            aria-label="Fechar a Duda nesta questão"
            onClick={() => setDismissed(true)}
            className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full text-[#AFAFAF] hover:bg-[#F2FAFF] hover:text-[#777777]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
        <button
          type="button"
          aria-label="Perguntar pra Duda"
          onClick={() => setOpen(true)}
          className="pointer-events-auto h-16 w-16 shrink-0 overflow-hidden rounded-full border-[3px] border-[#1CB0F6] bg-white shadow-[0_4px_0_#1899D6,0_10px_24px_rgba(0,0,0,0.18)] transition hover:scale-105 active:translate-y-0.5 motion-safe:animate-[pf-bob_2.4s_ease-in-out_infinite]"
        >
          <img src={DUDA_AVATAR} alt="Duda" className="h-full w-full object-cover" />
        </button>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-[#0B2A3C]/45 p-3 backdrop-blur-[6px]"
      onClick={() => setOpen(false)}
      role="presentation"
    >
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Duda, dúvida desta questão"
      onClick={(event) => event.stopPropagation()}
      className="max-h-[88dvh] w-full max-w-md overflow-y-auto rounded-[2rem] border-2 border-[#BFE9FF] border-b-4 border-b-[#1CB0F6] bg-white p-5 shadow-2xl duration-200 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:zoom-in-95"
    >
      <div className="flex items-start gap-3">
        <img src={DUDA_AVATAR} alt="Duda" className="h-16 w-16 shrink-0 rounded-full border-2 border-[#1CB0F6] bg-white object-cover" />
        <div className="min-w-0 flex-1">
          <p className="font-black text-[#3C3C3C]">Duda · dúvida {mode === "flashcard" ? "deste cartão" : mode === "smart_study" ? "deste item" : "desta questão"}</p>
        </div>
        <button type="button" aria-label="Fechar a Duda" onClick={() => setOpen(false)} className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#AFAFAF] hover:bg-[#F2FAFF] hover:text-[#777777]">
          <X className="h-5 w-5" />
        </button>
      </div>
      {!answer && (
        <>
          <textarea
            value={doubt}
            onChange={(event) => setDoubt(event.target.value.slice(0, 500))}
            rows={3}
            placeholder={mode === "flashcard" ? "O que você não entendeu neste cartão? Pode deixar em branco que ela explica direto." : "O que você não entendeu nesta questão? Pode deixar em branco que ela explica direto."}
            className="mt-3 w-full resize-none rounded-2xl border-2 border-[#E5E5E5] bg-white px-3 py-2 text-sm font-semibold text-[#3C3C3C] outline-none placeholder:text-[#AFAFAF] focus:border-[#1CB0F6]"
          />
          <Button
            type="button"
            onClick={askDuda}
            disabled={loading}
            className="mt-2 h-11 w-full rounded-2xl border-b-4 border-b-[#1899D6] bg-[#1CB0F6] text-base font-black uppercase tracking-wide text-white shadow-none transition hover:bg-[#35BDF8] active:translate-y-[2px] active:border-b-2"
          >
            {loading ? "A Duda está pensando..." : "Perguntar pra Duda"}
          </Button>
        </>
      )}

      {answer && (
        <div className="mt-3 whitespace-pre-line rounded-2xl bg-[#F2FAFF] px-3 py-2.5 text-sm font-semibold leading-relaxed text-[#3C3C3C]">
          {answer}
        </div>
      )}

      {error && (
        <p className="mt-3 rounded-xl border-2 border-[#FFB2B2] border-b-4 border-b-[#FF4B4B] bg-white px-3 py-2 text-sm font-extrabold text-[#EA2B2B]">
          {error}
        </p>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        {answer && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="rounded-full border-2 border-[#E5E5E5] border-b-4 border-b-[#D9D9D9] bg-white font-extrabold text-[#777777] shadow-none hover:bg-[#F7F7F7] active:translate-y-0.5 active:border-b-2"
            onClick={() => {
              setAnswer(null);
              setDoubt("");
              setError(null);
            }}
          >
            Perguntar outra coisa
          </Button>
        )}
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="rounded-full border-2 border-[#FFD7D7] border-b-4 border-b-[#FFB2B2] bg-white font-extrabold text-[#EA2B2B] shadow-none hover:bg-[#FFF7F7] active:translate-y-0.5 active:border-b-2"
          onClick={() => void sendToQuestions()}
        >
          <Send className="mr-1.5 h-4 w-4" />Enviar dúvida pros colegas?
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="rounded-full border-2 border-[#E5E5E5] border-b-4 border-b-[#D9D9D9] bg-white font-extrabold text-[#777777] shadow-none hover:bg-[#F7F7F7] active:translate-y-0.5 active:border-b-2"
          onClick={() => setOpen(false)}
        >
          Fechar
        </Button>
      </div>
    </div>
    </div>
  );
};

export default DudaDoubt;
