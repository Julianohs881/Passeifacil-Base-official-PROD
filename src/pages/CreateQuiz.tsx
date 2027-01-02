import { useState, useEffect } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { Quiz, VisibilityOption } from "@/types";
import AddQuizModal from "@/components/QuizForms/AddQuizModal";
import ErrorBoundary from "@/components/ErrorBoundary";
import AIQuestionModal, {
  type AIContentType,
  type AIGenerateOptions,
  type AIQuestionMode,
} from "@/components/CreateWithAI/AIQuestionModal";
import { useAIQuestion } from "@/components/CreateWithAI/useAIQuestion";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Check, Copy, MessageCircle, Swords } from "lucide-react";
import { createOpenDuelChallenge, isOpenDuelDuplicateError } from "@/lib/gamification";
import { duelInviteText, whatsappShareUrl } from "@/lib/shareLink";

// Criar quiz novo é direto com IA: abre a tela da IA (1 questão, 10
// questões ou PDF), sem formulário manual de título/faculdade/ano/
// descrição/visibilidade. Nome, matéria, curso e faculdade são
// opcionais, sempre aparecem na mesma tela e vêm vazios.
// O formulário manual ficou só para editar um quiz que já existe.
const CreateQuiz = () => {
  const [isModalOpen, setIsModalOpen] = useState(true);
  const navigate = useNavigate();
  const location = useLocation();
  const entrada = (location.state as { entrada?: { texto?: string; destino?: string; arquivo?: { name: string; type: string; dataUrl: string } } } | null)?.entrada;
  const { user } = useAuth();
  const { toast } = useToast();
  const { quizId } = useParams<{ quizId: string }>();
  const isNewQuiz = !quizId;
  const [editingQuiz, setEditingQuiz] = useState<Quiz | null>(null);
  const [isLoadingQuiz, setIsLoadingQuiz] = useState(!!quizId);
  const [isCreatingQuiz, setIsCreatingQuiz] = useState(false);
  // Duelo pela caixa: terminou de gerar, abre a caixinha
  // "Pronto para batalha" em vez de cair respondendo o quiz.
  const [prontoBatalha, setProntoBatalha] = useState<{ quizId: string; titulo: string; materia: string } | null>(null);
  const [criandoDesafio, setCriandoDesafio] = useState(false);
  const [desafioUrl, setDesafioUrl] = useState<string | null>(null);
  const [desafioCopiado, setDesafioCopiado] = useState(false);
  const [desafioErro, setDesafioErro] = useState<string | null>(null);
  const { isLoading: isGenerating, processingStep, createQuestionWithAI } =
    useAIQuestion({ quizId: "", onSuccess: () => {} });

  useEffect(() => {
    const fetchQuiz = async () => {
      if (quizId) {
        try {
          const { data, error } = await supabase
            .from("quizzes")
            .select("*")
            .eq("id", quizId)
            .single();

          if (error) throw error;

          setEditingQuiz({
            ...data,
            color: "bg-gray-50",
            visibility: (data.visibility === "public" ? "public" : "private") as VisibilityOption
          } as Quiz);
        } catch (error) {
          console.error("Erro ao carregar quiz para edição:", error);
          toast({
            title: "Erro",
            description: "Não foi possível carregar os dados do quiz.",
            variant: "destructive",
          });
          navigate("/quizzes");
        } finally {
          setIsLoadingQuiz(false);
        }
      } else {
        setIsLoadingQuiz(false);
      }
    };

    fetchQuiz();
  }, [quizId, navigate, toast]);

  // Criar com IA é grátis para aluno logado. O teto mensal fica no
  // servidor, sem anunciar quantidade; Premium libera mais IA.

  const handleSaveQuiz = async (quizData: Omit<Quiz, "id" | "user_id" | "created_at">) => {
    try {
      if (!user) {
        toast({
          title: "Erro",
          description: "Você precisa estar logado para criar um quiz.",
          variant: "destructive",
        });
        navigate("/login");
        return;
      }

      if (!editingQuiz) return;

      const result = await supabase
        .from("quizzes")
        .update(quizData)
        .eq("id", editingQuiz.id)
        .select("*")
        .single();

      if (result.error) throw result.error;

      toast({
        title: "Quiz atualizado com sucesso!",
        description: "",
      });

      navigate(`/quiz/${result.data.id}`);
    } catch (error) {
      console.error("Erro ao salvar quiz:", error);
      toast({
        title: "Erro ao atualizar quiz",
        description: "Ocorreu um erro ao salvar o quiz. Tente novamente.",
        variant: "destructive",
      });
    }
  };

  const handleGenerateNewQuiz = async (
    content: string,
    contentType: AIContentType,
    mode: AIQuestionMode,
    options?: AIGenerateOptions
  ): Promise<boolean> => {
    if (!user) {
      toast({
        title: "Erro",
        description: "Você precisa estar logado para criar um quiz.",
        variant: "destructive",
      });
      navigate("/login");
      return false;
    }

    const subject = options?.quizSubject?.trim() || "";
    const contentTitle = contentType === "text"
      ? content.replace(/\s+/g, " ").trim().slice(0, 60).trim()
      : "";
    // Simulado é o mesmo quiz com cara de prova: nasce nomeado como
    // simulado e cai na tela de responder, que já tem cronômetro e
    // resultado com nota. Sem produto novo.
    const ehSimulado = entrada?.destino === "simulado";
    const ehFlashcards = entrada?.destino === "flashcards";
    const ehSmart = entrada?.destino === "smart_study";
    const baseTitle =
      options?.quizTitle?.trim() ||
      (subject ? `Prova de ${subject}` : "") ||
      contentTitle ||
      "Quiz com IA";
    const title = ehSimulado && !/^simulado/i.test(baseTitle)
      ? `Simulado - ${baseTitle.replace(/^Prova de /i, "")}`
      : ehFlashcards && !/^flashcards/i.test(baseTitle)
        ? `Flashcards - ${baseTitle.replace(/^Prova de /i, "")}`
        : ehSmart && !/^estudo inteligente/i.test(baseTitle)
          ? `Estudo Inteligente - ${baseTitle.replace(/^Prova de /i, "")}`
          : baseTitle;

    setIsCreatingQuiz(true);
    let newQuizId: string | null = null;
    try {
      const { data, error } = await supabase
        .from("quizzes")
        .insert({
          title,
          color: "bg-gray-50",
          visibility: "private",
          course: options?.quizCourse?.trim() || subject || title,
          faculty: options?.quizFaculty?.trim() || null,
          share_code: null,
          kind: ehSmart ? "smart_study" : ehFlashcards ? "flashcards" : "quiz",
          user_id: user.id,
        })
        .select("id")
        .single();

      if (error) throw error;
      newQuizId = data.id;
    } catch (error) {
      console.error("Erro ao criar quiz:", error);
      toast({
        title: "Erro ao criar quiz",
        description: "Ocorreu um erro ao criar o quiz. Tente novamente.",
        variant: "destructive",
      });
      return false;
    } finally {
      setIsCreatingQuiz(false);
    }

    const success = await createQuestionWithAI(content, contentType, mode, options, newQuizId);

    if (!success) {
      // IA não gerou: apaga o quiz vazio para não poluir Meus quizzes
      // nem contar IA à toa (o servidor devolve a reserva).
      const { count } = await supabase
        .from("questions")
        .select("id", { count: "exact", head: true })
        .eq("quiz_id", newQuizId);
      const { count: smartCount } = ehSmart
        ? await supabase
            .from("smart_study_sessions")
            .select("id", { count: "exact", head: true })
            .eq("quiz_id", newQuizId)
        : { count: 0 };
      if (!count && !smartCount) {
        await supabase.from("quizzes").delete().eq("id", newQuizId);
      }
      return false;
    }

    if (entrada?.destino === "duelo") {
      // Pronto para batalha: não cai respondendo o quiz. A
      // caixinha chama o desafio normal desse quiz.
      setIsModalOpen(false);
      setProntoBatalha({
        quizId: newQuizId,
        titulo: title,
        materia: options?.quizCourse?.trim() || subject || title,
      });
      return true;
    }
    toast({
      title: entrada?.destino === "simulado" ? "Simulado criado com sucesso!" : entrada?.destino === "flashcards" ? "Flashcards criados com sucesso!" : entrada?.destino === "smart_study" ? "Estudo Inteligente criado!" : "Quiz criado com sucesso!",
      description: entrada?.destino === "smart_study"
          ? "Uma pergunta por tela, de 8 jeitos diferentes."
          : entrada?.destino === "flashcards"
          ? "Toca no cartão pra virar a resposta."
          : entrada?.destino === "simulado"
            ? "Cronômetro rodando. Boa prova!"
          : "As questões já estão prontas para responder.",
    });
    navigate(entrada?.destino === "flashcards" ? `/flashcards/${newQuizId}` : entrada?.destino === "smart_study" ? `/estudo-inteligente/${newQuizId}` : `/quiz/${newQuizId}`);
    return true;
  };

  const desafieOponente = async () => {
    if (!prontoBatalha || criandoDesafio) return;
    setCriandoDesafio(true);
    setDesafioErro(null);
    const { id, error } = await createOpenDuelChallenge(prontoBatalha.materia, 10, prontoBatalha.quizId);
    setCriandoDesafio(false);
    if (id) {
      setDesafioUrl(`${window.location.origin}/duelo/${id}`);
      toast({ title: "Desafio criado", description: "Manda o link para um colega aceitar." });
    } else if (isOpenDuelDuplicateError(error)) {
      setDesafioErro("Você já tem um convite aberto. Ele está em Desafios, aguardando alguém aceitar.");
    } else if (error && error.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().includes("questoes insuficientes")) {
      setDesafioErro("Esse quiz ainda não tem 10 questões para o duelo.");
    } else {
      setDesafioErro(`Não deu para criar o desafio agora: ${error || "tente de novo"}`);
    }
  };

  const copiarDesafio = async () => {
    if (!desafioUrl) return;
    try {
      await navigator.clipboard.writeText(desafioUrl);
      setDesafioCopiado(true);
      toast({ title: "Link do desafio copiado" });
      setTimeout(() => setDesafioCopiado(false), 2000);
    } catch {
      toast({ title: "Não consegui copiar o link", description: desafioUrl, variant: "destructive" });
    }
  };

  const handleCloseModal = () => {
    setIsModalOpen(false);
    navigate("/quizzes");
  };

  if (isLoadingQuiz) {
    return <div className="container py-8" aria-label="Carregando" />;
  }

  return (
    <div className="container py-8">
      <ErrorBoundary>
        {isNewQuiz ? (
          <AIQuestionModal
            variant={entrada?.destino === "duelo" ? "newDuel" : entrada?.destino === "flashcards" ? "newFlashcards" : entrada?.destino === "smart_study" ? "newSmartStudy" : "newQuiz"}
            maxPdfGenerationCount={30}
            isOpen={isModalOpen}
            onClose={handleCloseModal}
            isLoading={isGenerating || isCreatingQuiz}
            processingStep={isCreatingQuiz ? (entrada?.destino === "duelo" ? "Criando seu duelo..." : entrada?.destino === "flashcards" ? "Criando seus flashcards..." : entrada?.destino === "smart_study" ? "Criando seu Estudo Inteligente..." : "Criando seu quiz...") : processingStep}
            onGenerate={handleGenerateNewQuiz}
            initialContent={entrada?.arquivo?.dataUrl || entrada?.texto || ""}
            initialContentType={entrada?.arquivo ? (entrada.arquivo.type === "application/pdf" ? "pdf" : "image") : "text"}
            initialFileName={entrada?.arquivo?.name || ""}
          />
        ) : (
          <AddQuizModal
            isOpen={isModalOpen}
            onClose={handleCloseModal}
            onSave={handleSaveQuiz}
            quiz={editingQuiz}
          />
        )}

        <Dialog open={!!prontoBatalha} onOpenChange={(open) => { if (!open) navigate("/quizzes"); }}>
          <DialogContent className="max-w-sm rounded-3xl text-center">
            <DialogHeader>
              <DialogTitle className="flex items-center justify-center gap-2 text-2xl font-black">
                <Swords className="h-6 w-6 text-green-600" /> Pronto para batalha
              </DialogTitle>
              <DialogDescription>
                {prontoBatalha?.titulo} · questões geradas. Chama um colega e os dois respondem ao mesmo tempo.
              </DialogDescription>
            </DialogHeader>
            {desafioErro && (
              <p className="rounded-2xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">{desafioErro}</p>
            )}
            {!desafioUrl ? (
              <div className="space-y-2">
                <Button type="button" className="w-full rounded-full py-6 text-base font-black" onClick={desafieOponente} disabled={criandoDesafio}>
                  <Swords className="mr-2 h-5 w-5" />
                  {criandoDesafio ? "Criando desafio..." : "Desafie seu oponente"}
                </Button>
                <Button type="button" variant="outline" className="w-full rounded-full font-bold" onClick={() => navigate("/quizzes")}>
                  Agora não
                </Button>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <Input value={desafioUrl} readOnly onFocus={(e) => e.currentTarget.select()} className="bg-white text-center text-sm" aria-label="Link do desafio" />
                  <Button type="button" variant="outline" size="icon" className="shrink-0 rounded-full bg-white" onClick={copiarDesafio} title="Copiar link do desafio" aria-label="Copiar link do desafio">
                    {desafioCopiado ? <Check className="h-4 w-4 text-green-600" /> : <Copy className="h-4 w-4" />}
                  </Button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Button asChild className="rounded-full font-bold">
                    <a href={whatsappShareUrl(duelInviteText(prontoBatalha?.materia || "", desafioUrl, true))} target="_blank" rel="noreferrer">
                      <MessageCircle className="mr-2 h-4 w-4" /> WhatsApp
                    </a>
                  </Button>
                  <Button type="button" variant="outline" className="rounded-full font-bold" onClick={() => navigate(desafioUrl.replace(window.location.origin, ""))}>
                    Abrir duelo
                  </Button>
                </div>
              </div>
            )}
          </DialogContent>
        </Dialog>
      </ErrorBoundary>
    </div>
  );
};

export default CreateQuiz;
