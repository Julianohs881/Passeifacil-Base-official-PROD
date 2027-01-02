import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { Quiz, VisibilityOption } from "@/types";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Brain, FileUp, Layers, Search, Sparkles, Swords, X } from "lucide-react";
import QuizCard from "@/components/QuizCard";

import ProfileIncompleteAlert from "@/components/ProfileIncompleteAlert";
import FreePlanLimits from "@/components/FreePlanLimits";
import { HomePageHeader } from "./HomePageHeader";
import { ImportCodeDialog } from "@/components/Share/ImportCodeDialog";
import { QuizGrid } from "./QuizGrid";
import OrientationBanner from "@/components/OrientationBanner";
import { useToast } from "@/hooks/use-toast";
import { useFreePlanLimits } from "@/hooks/useFreePlanLimits";
import EscolherArquivo from "@/components/EscolherArquivo";

const Home = () => {
  const [quizzes, setQuizzes] = useState<Quiz[]>([]);
  const [loading, setLoading] = useState(true);
  const [isImportDialogOpen, setIsImportDialogOpen] = useState(false);
  // Entrada única: joga foto/PDF ou escreve e escolhe o que vira.
  const [entradaTexto, setEntradaTexto] = useState("");
  const [entradaArquivo, setEntradaArquivo] = useState<{ name: string; type: string; dataUrl: string } | null>(null);
  const [arrastando, setArrastando] = useState(false);
  const [buscaCards, setBuscaCards] = useState("");
  const [tipoCards, setTipoCards] = useState<"todos" | "quiz" | "flashcards" | "smart_study">("todos");
  const { user } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();
  const {
    createdQuizzesCount,
    canCreateQuiz,
    getRemainingCreatedQuizzes,
    showUpgradeToast,
    refreshCounts,
    limits
  } = useFreePlanLimits();

  useEffect(() => {
    if (!user) {
      navigate("/login");
      return;
    }

    fetchQuizzes();
  }, [user]);

  const fetchQuizzes = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from("quizzes")
        .select("*")
        .eq("user_id", user!.id)
        .order("created_at", { ascending: false });

      if (error) {
        console.error("Erro ao buscar quizzes:", error);
        return;
      }

      // Buscar nome do usuário atual
      const { data: profile } = await supabase
        .from("profiles")
        .select("name")
        .eq("id", user!.id)
        .single();

      const userName = profile?.name || "Você";

      // Definir cor padrão para todos os quizzes e adicionar nome do criador
      const parsedQuizzes: Quiz[] = (data || []).map(quiz => {
        console.log("Quiz carregado:", quiz); // Debug: verificar campos
        return {
          ...quiz,
          color: "bg-gray-50", // Cor padrão fixa
          // Ensure visibility is either "public" or "private" (if not, default to "private")
          visibility: (quiz.visibility === "public" ? "public" : "private") as VisibilityOption,
          // Adicionar campo createdBy para compatibilidade com o modal
          createdBy: userName
        };
      });
      
      setQuizzes(parsedQuizzes);
      refreshCounts();
    } finally {
      setLoading(false);
    }
  };

  const pegarArquivo = (file: File | undefined) => {
    if (!file) return;
    const ok = file.type.startsWith("image/") || file.type === "application/pdf";
    if (!ok || file.size > 10 * 1024 * 1024) {
      toast({ title: "Arquivo fora do aceito", description: "Foto ou PDF de até 10 MB.", variant: "destructive" });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setEntradaArquivo({ name: file.name, type: file.type, dataUrl: String(reader.result) });
    reader.readAsDataURL(file);
  };

  const irParaEntrada = (destino: "quiz" | "simulado" | "duelo" | "flashcards" | "smart_study") => {
    const texto = entradaTexto.trim();
    if (!texto && !entradaArquivo) {
      if (destino === "duelo") {
        // Duelo só depois de gerar: sem prova nem tema, pede antes
        // e não navega para a página de duelo sem questão.
        toast({
          title: "Manda a prova ou escreve o tema",
          description: "Primeiro a gente gera as questões, depois você chama alguém pro duelo.",
        });
      } else {
        navigate("/quizzes/new?mode=ai", { state: { entrada: { texto, destino } } });
      }
      return;
    }
    navigate("/quizzes/new?mode=ai", {
      state: { entrada: { texto, destino, arquivo: entradaArquivo || undefined } },
    });
  };

  const handleCreateQuiz = () => {
    // Criar novo quiz é direto com IA, grátis para aluno logado.
    // O teto mensal fica no servidor, sem anunciar quantidade.
    navigate("/quizzes/new?mode=ai");
  };

  const handleDeleteQuiz = async (id: string) => {
    try {
      const { error } = await supabase
        .from("quizzes")
        .delete()
        .eq("id", id);
      
      if (error) throw error;
      
      // Update local state by filtering out the deleted quiz
      setQuizzes(quizzes.filter(quiz => quiz.id !== id));
      refreshCounts();
      toast({
        title: "Quiz excluído",
        description: "Quiz excluído com sucesso!",
      });
    } catch (error) {
      console.error("Error deleting quiz:", error);
      toast({
        title: "Erro ao excluir",
        description: "Não foi possível excluir este quiz.",
        variant: "destructive",
      });
    }
  };

  const handleEditQuiz = (quiz: Quiz) => {
    // Navigate to edit page or open edit modal
    navigate(`/quizzes/${quiz.id}/edit`);
  };



  const handleToggleVisibility = async (quiz: Quiz, newVisibility: VisibilityOption) => {
    try {
      const { error } = await supabase
        .from("quizzes")
        .update({ visibility: newVisibility })
        .eq("id", quiz.id);

      if (error) throw error;
      
      // Update the local state to reflect the change
      setQuizzes(quizzes.map(q => 
        q.id === quiz.id ? { ...q, visibility: newVisibility } : q
      ));
      
      toast({
        title: "Visibilidade alterada",
        description: `Quiz agora é ${newVisibility === 'public' ? 'público' : 'privado'}.`,
      });
    } catch (error) {
      console.error("Error toggling visibility:", error);
      toast({
        title: "Erro ao alterar visibilidade",
        description: "Não foi possível alterar a visibilidade deste quiz.",
        variant: "destructive",
      });
    }
  };

  const handleStartQuiz = (quizId: string) => {
    // Navegar para a página do quiz para iniciar
    navigate(`/quiz/${quizId}`);
  };

  const handleOpenImportDialog = () => {
    setIsImportDialogOpen(true);
  };

  const handleCloseImportDialog = () => {
    setIsImportDialogOpen(false);
  };

  const handleImportSuccess = () => {
    fetchQuizzes();
  };

  const normalizar = (v?: string | null) =>
    (v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const tipoDoQuiz = (quiz: Quiz) =>
    quiz.kind === "flashcards" || /^flashcards\b/i.test(quiz.title || "")
      ? "flashcards"
      : quiz.kind === "smart_study" || /^estudo inteligente\b/i.test(quiz.title || "")
        ? "smart_study"
        : "quiz";
  const quizzesVisiveis = quizzes.filter((quiz) => {
    if (tipoCards !== "todos" && tipoDoQuiz(quiz) !== tipoCards) return false;
    const termo = normalizar(buscaCards.trim());
    if (!termo) return true;
    return [quiz.title, quiz.course, quiz.faculty].some((v) => normalizar(v).includes(termo));
  });

  return (
    <div className="pf-quiz-list-page container py-7 sm:py-10">
      <OrientationBanner />

      <HomePageHeader
        onOpenCreateQuiz={handleCreateQuiz}
        onOpenImportDialog={handleOpenImportDialog}
      />

      {/* Perfil incompleto é lembrete secundário: não empurra a
          ação principal da primeira tela. */}
      <ProfileIncompleteAlert />

      <Card className="mt-4 rounded-[2rem] border-2 border-dashed border-green-300 bg-white shadow-none">
        <CardHeader>
          <CardTitle className="pf-type-card-title text-2xl text-[#3c3c3c]">
            Manda sua prova, foto ou link da aula
          </CardTitle>
          <CardDescription>
            Foto, PDF, tema ou link do YouTube. Depois escolhe o que ele vira.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          {entradaArquivo ? (
            <div
              onDragOver={(e) => { e.preventDefault(); setArrastando(true); }}
              onDragLeave={() => setArrastando(false)}
              onDrop={(e) => { e.preventDefault(); setArrastando(false); pegarArquivo(e.dataTransfer.files?.[0]); }}
              className={`flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-4 py-3.5 text-center transition-colors ${arrastando ? "border-[#58cc02] bg-[#D7FFB8]" : "border-green-300 bg-green-50"}`}
            >
              <FileUp className="h-7 w-7 text-[#58cc02]" />
              <span className="max-w-full truncate text-sm font-extrabold text-green-800">{entradaArquivo.name}</span>
              <span className="text-xs font-semibold text-gray-500">Arquivo pronto. Agora escolhe o que ele vira aqui embaixo.</span>
              <div className="mt-1 flex items-center gap-2">
                <EscolherArquivo accept="image/*,application/pdf" ariaLabel="Trocar foto ou PDF da prova" onFile={pegarArquivo} className="cursor-pointer rounded-full border-2 border-green-300 bg-white px-3.5 py-1.5 text-xs font-extrabold text-[#46a302] hover:bg-[#D7FFB8]">Trocar arquivo</EscolherArquivo>
                <button type="button" aria-label="Tirar arquivo" onClick={() => setEntradaArquivo(null)} className="rounded-full border-2 border-green-300 bg-white p-1.5 text-green-700 hover:bg-green-100">
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          ) : (
            <button type="button" aria-label="Criar quiz com IA" onClick={() => irParaEntrada("quiz")}
              onDragOver={(e) => { e.preventDefault(); setArrastando(true); }}
              onDragLeave={() => setArrastando(false)}
              onDrop={(e) => { e.preventDefault(); setArrastando(false); pegarArquivo(e.dataTransfer.files?.[0]); }}
              className={`flex cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed px-4 py-3.5 text-center transition-colors ${arrastando ? "border-[#58cc02] bg-[#D7FFB8]" : "border-[#e5e5e5] hover:bg-gray-50"}`}
            >
              <FileUp className="h-7 w-7 text-[#58cc02]" />
              <span className="text-sm font-extrabold text-[#46a302]">Criar quiz com foto ou PDF</span>
              <span className="text-xs font-semibold text-gray-400">Foto ou PDF da prova, até 10 MB</span>
            </button>
          )}
          <textarea
            value={entradaTexto}
            onChange={(e) => setEntradaTexto(e.target.value)}
            placeholder="Escreve o tema ou cola o link da aula"
            aria-label="Tema ou dúvida"
            className="h-14 w-full rounded-2xl border-2 border-[#e5e5e5] p-3 font-semibold text-gray-700 outline-none transition-colors placeholder:font-semibold placeholder:text-gray-400 focus:border-[#58cc02]"
          />
          <div className="flex flex-wrap gap-2">
            {([
              { destino: "quiz" as const, rotulo: "Quiz", Icone: Sparkles, principal: true },
              { destino: "flashcards" as const, rotulo: "Flashcards", Icone: Layers, principal: false },
              { destino: "smart_study" as const, rotulo: "Estudo Inteligente", Icone: Brain, principal: false },
              { destino: "duelo" as const, rotulo: "Duelo", Icone: Swords, principal: false },
            ]).map(({ destino, rotulo, Icone, principal }) => (
              <Button
                key={destino}
                onClick={() => irParaEntrada(destino)}
                variant={principal ? undefined : "outline"}
                className={`pf-type-button h-12 flex-1 basis-[calc(50%-4px)] rounded-2xl px-3 py-2 text-sm sm:basis-0 ${
                  principal
                    ? "bg-[#58cc02] text-white shadow-[0_4px_0_#46a302] hover:bg-[#61e002] active:translate-y-1 active:shadow-none"
                    : destino === "smart_study"
                      ? "border-2 border-[#E9D5FF] text-[#9333EA] shadow-[0_4px_0_#E9D5FF] hover:bg-[#FAF5FF] active:translate-y-1 active:shadow-none"
                      : "border-2 border-[#e5e5e5] text-[#46a302] shadow-[0_4px_0_#e5e5e5] hover:bg-[#D7FFB8] active:translate-y-1 active:shadow-none"
                }`}
                disabled={(destino === "quiz" || destino === "flashcards" || destino === "smart_study") && !canCreateQuiz()}
              >
                <span className="flex items-center justify-center gap-1.5 text-center font-black leading-tight">
                  <Icone className="h-4 w-4 shrink-0" />
                  {rotulo}
                </span>
              </Button>
            ))}
          </div>
        </CardContent>
      </Card>

      {loading ? (
        <div className="mt-6 grid gap-5 grid-cols-1 md:grid-cols-2 xl:grid-cols-3" aria-label="Carregando seus quizzes">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="animate-pulse overflow-hidden rounded-[24px] border-2 border-[#e5e5e5] bg-white shadow-[0_5px_0_#e5e5e5]">
              <div className="space-y-3 p-5">
                <div className="h-11 w-11 rounded-2xl bg-slate-200" />
                <div className="h-5 w-4/5 rounded-full bg-slate-200" />
                <div className="h-4 w-3/5 rounded-full bg-slate-100" />
                <div className="h-11 w-full rounded-full bg-slate-100" />
              </div>
            </div>
          ))}
        </div>
      ) : quizzes.length > 0 ? (
        <div className="mt-6">
          <div className="mb-3 grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
            <div>
              <label htmlFor="buscar-meus-cards" className="mb-1 block text-xs font-extrabold text-[#777]">Buscar nos meus estudos</label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" aria-hidden />
                <input
                  id="buscar-meus-cards"
                  type="search"
                  value={buscaCards}
                  onChange={(e) => setBuscaCards(e.target.value)}
                  placeholder="Nome, matéria ou faculdade"
                  className="h-11 w-full rounded-2xl border-2 border-[#e5e5e5] bg-white pl-11 pr-3 font-semibold text-[#4b4b4b] shadow-[0_3px_0_#e5e5e5] outline-none placeholder:font-semibold placeholder:text-[#afafaf] focus:border-[#58cc02]"
                />
              </div>
            </div>
            <div>
              <label htmlFor="filtrar-tipo-cards" className="mb-1 block text-xs font-extrabold text-[#777]">Tipo</label>
              <select
                id="filtrar-tipo-cards"
                value={tipoCards}
                onChange={(e) => setTipoCards(e.target.value as typeof tipoCards)}
                className="h-11 w-full rounded-2xl border-2 border-[#e5e5e5] bg-white px-3 font-bold text-[#4b4b4b] shadow-[0_3px_0_#e5e5e5] outline-none focus:border-[#58cc02] sm:w-auto"
              >
                <option value="todos">Todos</option>
                <option value="quiz">Quiz</option>
                <option value="flashcards">Flashcards</option>
                <option value="smart_study">Estudo Inteligente</option>
              </select>
            </div>
          </div>
          <p className="text-sm font-bold text-[#777]" role="status">
            {quizzesVisiveis.length} de {quizzes.length} {quizzes.length === 1 ? "estudo" : "estudos"}
          </p>
          {quizzesVisiveis.length === 0 ? (
            <div className="mt-3 rounded-3xl border-2 border-dashed border-[#e5e5e5] bg-white px-5 py-8 text-center">
              <p className="font-extrabold text-[#4b4b4b]">Nada com essa busca</p>
              <button type="button" onClick={() => { setBuscaCards(""); setTipoCards("todos"); }} className="mt-2 font-black text-[#46a302] underline decoration-2 underline-offset-4">
                Limpar busca e filtro
              </button>
            </div>
          ) : (
          <QuizGrid
            quizzes={quizzesVisiveis}
            onOpenCreateQuiz={handleCreateQuiz}
            onDeleteQuiz={handleDeleteQuiz}
            onEditQuiz={handleEditQuiz}
            onToggleVisibility={handleToggleVisibility}
            onStartQuiz={handleStartQuiz}
          />
          )}
        </div>
      ) : null}

      <ImportCodeDialog 
        isOpen={isImportDialogOpen}
        onClose={handleCloseImportDialog}
        onSuccess={handleImportSuccess}
      />
    </div>
  );
};

export default Home;
