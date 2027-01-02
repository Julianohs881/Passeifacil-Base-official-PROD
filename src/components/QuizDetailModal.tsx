import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { createOpenDuelChallenge, isOpenDuelDuplicateError } from "@/lib/gamification";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Book, School, User, Play, Swords, User as UserIcon } from "lucide-react";
import { Quiz } from "@/types";
import { useAuth } from "@/context/AuthContext";

interface QuizDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  quiz: Quiz | null;
  onStartQuiz: (quizId: string) => void;
}

const QuizDetailModal: React.FC<QuizDetailModalProps> = ({
  isOpen,
  onClose,
  quiz,
  onStartQuiz,
}) => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [challenging, setChallenging] = useState(false);
  const [challengeError, setChallengeError] = useState<string | null>(null);
  
  if (!quiz) return null;

  const ehFlashcards = quiz.kind === "flashcards" || /^flashcards\b/i.test(String(quiz.title || ""));
  const ehSmart = quiz.kind === "smart_study" || /^estudo inteligente\b/i.test(String(quiz.title || ""));
  // Quiz privado de usuário: duelo grátis direto daqui, sem
  // precisar entrar no quiz para achar o botão Desafiar.
  // Estudo Inteligente nao entra em duelo: e estudo salvo do aluno.
  const ownPrivateQuiz = Boolean(
    !ehSmart &&
    user &&
    (quiz as any).visibility !== "public" &&
    !(quiz as any).from_student_submissions &&
    !/^banco enviado pelos alunos/i.test(String(quiz.title || ""))
  );
  const handleChallenge = async () => {
    if (challenging) return;
    setChallenging(true);
    setChallengeError(null);
    const { id, error } = await createOpenDuelChallenge(
      ehFlashcards ? quiz.title : (quiz.course || quiz.title), 10, quiz.id
    );
    setChallenging(false);
    if (id) {
      onClose();
      navigate(`/duelo/${id}`);
    } else if (error?.includes("quiz_publico_duelo_comunidade")) {
      setChallengeError("Esse quiz está público: o duelo dele é da comunidade e pede Premium. Duelo grátis é no quiz privado de usuário.");
    } else if (error?.includes("quiz_provas_enviadas_duelo_comunidade")) {
      setChallengeError("Quiz de provas enviadas entra no duelo da comunidade e pede Premium. Duelo grátis é no quiz privado de usuário.");
    } else if (isOpenDuelDuplicateError(error)) {
      onClose();
      navigate("/desafios#convites-abertos");
    } else if (error && error.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().includes("questoes insuficientes")) {
      setChallengeError("Esse quiz ainda não tem 10 questões para o duelo.");
    } else {
      setChallengeError(`Não deu para desafiar agora: ${error || "tente de novo"}`);
    }
  };

  const handleStartQuiz = () => {
    onClose();
    if (ehSmart) navigate(`/estudo-inteligente/${quiz.id}`);
    else if (ehFlashcards) navigate(`/flashcards/${quiz.id}`);
    else onStartQuiz(quiz.id);
  };

  // Verificar se é um ExtendedQuiz (tem campo createdBy)
  const extendedQuiz = quiz as any;
  const creatorName = extendedQuiz.createdBy || (user && user.id === quiz.user_id ? "Você" : "Usuário");

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="box-border max-h-[90dvh] w-[calc(100vw-2rem)] max-w-[520px] grid-cols-[minmax(0,1fr)] overflow-x-hidden overflow-y-auto rounded-[2rem] p-5 sm:p-7">
        <DialogHeader className="min-w-0 px-6">
          <DialogTitle className="pf-type-card-title min-w-0 break-words text-2xl sm:text-[28px] leading-tight text-center text-[#0B1F3A] [overflow-wrap:anywhere]">
            {quiz.title}
          </DialogTitle>
          <DialogDescription className="text-center font-semibold text-slate-500">
            {ehSmart ? "Estudo Inteligente" : ehFlashcards ? "Flashcards" : "Detalhes do quiz"}
          </DialogDescription>
        </DialogHeader>
        
        <div className="min-w-0 space-y-3 overflow-x-hidden py-4 max-h-[60vh] overflow-y-auto">
          {/* Informações do curso */}
          {quiz.faculty && (
            <div className="flex items-center space-x-3 p-2 sm:p-3 bg-[#F6F8FB] rounded-2xl">
              <School className="h-4 w-4 sm:h-5 sm:w-5 text-gray-600 flex-shrink-0" />
              <div className="min-w-0">
                <p className="font-extrabold text-[#0B1F3A] text-sm sm:text-base">Faculdade</p>
                <p className="text-xs sm:text-sm font-semibold text-slate-500 truncate">{quiz.faculty}</p>
              </div>
            </div>
          )}
          
          {quiz.course && (
            <div className="flex items-center space-x-3 p-2 sm:p-3 bg-[#F6F8FB] rounded-2xl">
              <Book className="h-4 w-4 sm:h-5 sm:w-5 text-gray-600 flex-shrink-0" />
              <div className="min-w-0">
                <p className="font-extrabold text-[#0B1F3A] text-sm sm:text-base">Curso/Matéria</p>
                <p className="text-xs sm:text-sm font-semibold text-slate-500 truncate">{quiz.course}</p>
              </div>
            </div>
          )}
          
          {quiz.course_year && (
            <div className="flex items-center space-x-3 p-2 sm:p-3 bg-[#F6F8FB] rounded-2xl">
              <User className="h-4 w-4 sm:h-5 sm:w-5 text-gray-600 flex-shrink-0" />
              <div className="min-w-0">
                <p className="font-extrabold text-[#0B1F3A] text-sm sm:text-base">Ano/Série</p>
                <p className="text-xs sm:text-sm font-semibold text-slate-500 truncate">{quiz.course_year}</p>
              </div>
            </div>
          )}

          {/* Criador do quiz */}
          <div className="flex items-center space-x-3 p-2 sm:p-3 bg-[#F6F8FB] rounded-2xl">
            <UserIcon className="h-4 w-4 sm:h-5 sm:w-5 text-gray-600 flex-shrink-0" />
            <div className="min-w-0">
              <p className="font-extrabold text-[#0B1F3A] text-sm sm:text-base">Criado por</p>
              <p className="text-xs sm:text-sm font-semibold text-slate-500 truncate">{creatorName}</p>
            </div>
          </div>
          
          {/* Descrição */}
          <div className="min-w-0 rounded-2xl border border-green-200 bg-green-50 p-4">
            <h4 className="font-extrabold text-[#0B1F3A] mb-2 text-sm sm:text-base">Sobre este quiz</h4>
            <p className="break-words text-sm font-semibold leading-relaxed text-green-800 line-clamp-3 [overflow-wrap:anywhere]">
              {quiz.description || "Este quiz contém questões relacionadas ao conteúdo estudado. Teste seus conhecimentos e veja como está seu aprendizado!"}
            </p>
          </div>
        </div>
        
        {user && !ownPrivateQuiz && (
          <p className="mt-3 text-center text-xs font-semibold text-slate-500">
            {(quiz as any).visibility === "public"
              ? "Quiz público: o duelo dele é da comunidade e pede Premium. Duelo grátis é no quiz privado de usuário."
              : "Duelo grátis é no quiz privado de usuário, fora das provas enviadas."}
          </p>
        )}
        {challengeError && <p className="mt-3 rounded-xl border-2 border-[#FFB2B2] bg-white px-3 py-2 text-sm font-extrabold text-[#EA2B2B]">{challengeError}</p>}
        <DialogFooter className="min-w-0 flex-col flex-wrap gap-2 mt-6 sticky bottom-0 bg-white pt-4 border-t sm:flex-row">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            className="w-full min-w-0 flex-1 whitespace-normal order-2 sm:w-auto sm:order-1"
          >
            Cancelar
          </Button>
          {ownPrivateQuiz && (
            <Button
              type="button"
              variant="outline"
              disabled={challenging}
              onClick={handleChallenge}
              className="w-full min-w-0 flex-1 whitespace-normal order-1 sm:w-auto sm:order-2 border-2 border-[#58CC02] font-extrabold text-[#46A302] shadow-[0_3px_0_#58CC02] hover:bg-[#F0FBE6]"
            >
              <Swords className="mr-2 h-4 w-4" />
              {challenging ? "Criando convite..." : "Desafiar grátis"}
            </Button>
          )}
          <Button
            onClick={handleStartQuiz}
            className="w-full min-w-0 flex-1 whitespace-normal order-1 sm:w-auto sm:order-2"
          >
            <Play className="mr-2 h-4 w-4" />
            {ehSmart ? "Continuar estudando" : ehFlashcards ? "Iniciar" : "Iniciar quiz"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default QuizDetailModal;
