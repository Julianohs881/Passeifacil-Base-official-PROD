import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Brain } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/hooks/use-toast";
import SmartStudyPlayer from "@/components/SmartStudy/SmartStudyPlayer";
import type { SmartItem, SmartProgress, SmartStatus, SmartTopic } from "@/lib/smartStudy";

// Erro tecnico nunca aparece para o aluno (29/12/2026): JSON,
// parse, position e afins viram frase simples.
function mensagemAmigavelGeracao(message: string): string {
  const texto = String(message || "").trim();
  if (!texto || /json|parse|position|expected|unexpected token|openai|api error|failed to fetch|network|supabase|postgres|relation|column/i.test(texto)) {
    return "Não deu para gerar agora. Tenta de novo em instantes.";
  }
  return texto;
}

interface SessionRow {
  id: string;
  quiz_id: string;
  subject: string;
  topics: SmartTopic[];
  current_position: number;
  difficulty_level: number;
  total_points: number;
}

export default function SmartStudy() {
  const { quizId } = useParams<{ quizId: string }>();
  const { user } = useAuth();
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [quiz, setQuiz] = useState<any>(null);
  const [session, setSession] = useState<SessionRow | null>(null);
  const [items, setItems] = useState<SmartItem[]>([]);
  const [progress, setProgress] = useState<SmartProgress[]>([]);
  const [generatingMore, setGeneratingMore] = useState(false);
  const progressRef = useRef<SmartProgress[]>([]);
  progressRef.current = progress;

  useEffect(() => {
    if (!quizId || !user) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      const [{ data: quizRow }, { data: sessionRow }] = await Promise.all([
        supabase.from("quizzes").select("*").eq("id", quizId).maybeSingle(),
        supabase.from("smart_study_sessions").select("*").eq("quiz_id", quizId).eq("user_id", user.id).maybeSingle(),
      ]);
      if (cancelled) return;
      setQuiz(quizRow);
      setSession(sessionRow as SessionRow | null);
      if (sessionRow) {
        const [{ data: itemRows }, { data: progressRows }] = await Promise.all([
          supabase.from("smart_study_items").select("*").eq("session_id", sessionRow.id).order("position"),
          supabase.from("smart_study_progress").select("*").eq("session_id", sessionRow.id).eq("user_id", user.id),
        ]);
        if (cancelled) return;
        setItems((itemRows || []) as SmartItem[]);
        setProgress((progressRows || []) as SmartProgress[]);
      }
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [quizId, user]);

  const sourceUrl = useMemo(
    () => (quiz?.youtube_video_id ? `https://www.youtube.com/watch?v=${quiz.youtube_video_id}` : null),
    [quiz],
  );

  async function handleProgress(item: SmartItem, status: SmartStatus, points: number, answer: Record<string, any>) {
    if (!session || !user) return;
    const entry: SmartProgress = { item_id: item.id, status, points_earned: points, answer };
    const nextProgress = [...progressRef.current.filter((p) => p.item_id !== item.id), entry];
    setProgress(nextProgress);
    const totalPoints = nextProgress.reduce((s, p) => s + (p.points_earned || 0), 0);

    // Dificuldade sobe com sequencia de acertos e desce quando
    // erra seguido. Vale para o proximo lote gerado.
    const byPosition = [...items].sort((a, b) => a.position! - b.position!);
    const statuses = byPosition
      .map((i) => nextProgress.find((p) => p.item_id === i.id)?.status)
      .filter(Boolean) as SmartStatus[];
    const last3 = statuses.slice(-3);
    const last2 = statuses.slice(-2);
    let difficulty = session.difficulty_level || 1;
    if (last3.length === 3 && last3.every((s) => s === "correct")) difficulty = Math.min(3, difficulty + 1);
    if (last2.length === 2 && last2.every((s) => s === "wrong" || s === "shown")) difficulty = Math.max(1, difficulty - 1);

    setSession((old) => (old ? { ...old, total_points: totalPoints, difficulty_level: difficulty, current_position: item.position ?? old.current_position } : old));
    const { error } = await supabase.from("smart_study_progress").upsert(
      {
        session_id: session.id,
        item_id: item.id,
        user_id: user.id,
        status,
        points_earned: points,
        answer,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "session_id,item_id" },
    );
    if (error) {
      toast({ title: "Não deu para salvar o progresso", description: "Sua resposta ficou na tela. Tenta de novo em instantes.", variant: "destructive" });
      return;
    }
    await supabase
      .from("smart_study_sessions")
      .update({
        total_points: totalPoints,
        difficulty_level: difficulty,
        current_position: item.position ?? session.current_position,
        updated_at: new Date().toISOString(),
      })
      .eq("id", session.id);
  }

  // Erro parcial no relacionar pares: grava o erro para a
  // Duda conferir no servidor, sem fechar o item na tela.
  // O resultado final sobrescreve esta linha ao terminar.
  async function handleMistake(item: SmartItem, answer: Record<string, any>) {
    if (!session || !user) return;
    await supabase.from("smart_study_progress").upsert(
      {
        session_id: session.id,
        item_id: item.id,
        user_id: user.id,
        status: "wrong",
        points_earned: 0,
        answer,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "session_id,item_id" },
    );
  }

  async function handleReset(itemIds: string[]) {
    if (!session || !user || !itemIds.length) return;
    const nextProgress = progressRef.current.filter((p) => !itemIds.includes(p.item_id));
    setProgress(nextProgress);
    const totalPoints = nextProgress.reduce((sum, p) => sum + (p.points_earned || 0), 0);
    setSession((old) => (old ? { ...old, total_points: totalPoints } : old));
    const { error } = await supabase
      .from("smart_study_progress")
      .delete()
      .eq("session_id", session.id)
      .eq("user_id", user.id)
      .in("item_id", itemIds);
    if (error) {
      toast({ title: "Não deu para reiniciar", description: "Tenta de novo em instantes.", variant: "destructive" });
      return;
    }
    await supabase
      .from("smart_study_sessions")
      .update({ total_points: totalPoints, updated_at: new Date().toISOString() })
      .eq("id", session.id);
  }

  async function handlePosition(position: number) {
    if (!session) return;
    setSession((old) => (old ? { ...old, current_position: position } : old));
    await supabase
      .from("smart_study_sessions")
      .update({ current_position: position, updated_at: new Date().toISOString() })
      .eq("id", session.id);
  }

  async function generateMore() {
    if (!session || generatingMore) return;
    setGeneratingMore(true);
    try {
      const wrongConcepts = items
        .filter((i) => ["wrong", "shown", "skipped"].includes(progress.find((p) => p.item_id === i.id)?.status || ""))
        .map((i) => i.concept);
      const rightConcepts = items
        .filter((i) => progress.find((p) => p.item_id === i.id)?.status === "correct")
        .map((i) => i.concept);
      const { data, error } = await supabase.functions.invoke("generate-question", {
        body: {
          content: "continuar do mesmo material",
          contentType: "text",
          count: 8,
          mode: "batch",
          context: "create_quiz",
          purpose: "smart_study",
          quizId,
          smartStudy: {
            action: "more",
            sessionId: session.id,
            subject: session.subject,
            difficultyLevel: session.difficulty_level,
            focusConcepts: [...new Set(wrongConcepts)].slice(0, 8),
            avoidConcepts: [...new Set(rightConcepts)].slice(0, 12),
          },
        },
      });
      if (error) {
        let message = (data as { error?: string })?.error || "";
        try {
          const ctx = (error as any)?.context;
          const parsed = ctx?.clone ? await ctx.clone().json() : null;
          message = parsed?.error || message;
        } catch { /* mantém */ }
        throw new Error(message || "Não deu para gerar mais agora.");
      }
      const newItems = ((data as { smart_items?: SmartItem[] })?.smart_items || []) as SmartItem[];
      if ((data as { exhausted?: boolean })?.exhausted) {
        toast({
          title: "Você já cobriu esse material",
          description: "Não tem questão nova sem repetir. Refaz as erradas ou sobe outro material para continuar.",
        });
        return;
      }
      if (!newItems.length) throw new Error("Não deu para gerar mais agora.");
      setItems((old) => [...old, ...newItems]);
      const newTopics = ((data as { topics?: SmartTopic[] })?.topics || []) as SmartTopic[];
      setSession((old) => {
        if (!old) return old;
        const merged = [...(old.topics || [])];
        for (const topic of newTopics) {
          if (!merged.some((t) => t.name === topic.name)) merged.push(topic);
        }
        return { ...old, topics: merged.slice(0, 8) };
      });
      toast({ title: "Mais um lote pronto", description: "Os conceitos que você errou voltam primeiro, em outros formatos." });
    } catch (e) {
      toast({
        title: "Não deu para gerar mais",
        description: mensagemAmigavelGeracao(e instanceof Error ? e.message : ""),
        variant: "destructive",
      });
    } finally {
      setGeneratingMore(false);
    }
  }

  if (loading) {
    return <div className="container py-10 text-center font-bold text-gray-500">Carregando seu Estudo Inteligente...</div>;
  }

  if (!session) {
    return (
      <div className="container py-10">
        <div className="mx-auto max-w-md rounded-[2rem] border-2 border-[#E5E5E5] bg-white p-6 text-center">
          <Brain className="mx-auto h-10 w-10 text-[#9333EA]" />
          <h1 className="mt-3 text-xl font-black text-[#3C3C3C]">Estudo Inteligente não encontrado</h1>
          <p className="mt-2 text-sm font-semibold text-gray-500">
            Ele pode ter sido criado em outra conta, ou ainda não foi gerado.
          </p>
          <Link to="/quizzes" className="mt-4 inline-flex h-11 items-center rounded-2xl bg-[#58CC02] px-5 font-black text-white shadow-[0_4px_0_#46A302]">
            Voltar para Estudar
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="container py-4 sm:py-6">
      <SmartStudyPlayer
        title={String(quiz?.title || "Estudo Inteligente").replace(/^estudo inteligente\s*-\s*/i, "")}
        subject={session.subject || quiz?.course || ""}
        topics={session.topics || []}
        items={items}
        initialProgress={progress}
        initialPosition={session.current_position || 0}
        sessionId={session.id}
        quizId={quizId}
        sourceUrl={sourceUrl}
        generatingMore={generatingMore}
        onProgress={handleProgress}
        onMistake={handleMistake}
        onPositionChange={handlePosition}
        onMore={generateMore}
        onReset={handleReset}
      />
    </div>
  );
}
