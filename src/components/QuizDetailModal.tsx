import React from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Book, School, User, Play, User as UserIcon } from "lucide-react";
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
  const { user, isPro } = useAuth();
  
  if (!quiz) return null;

  const handleStartQuiz = () => {
    onStartQuiz(quiz.id);
    onClose();
  };

  // Verificar se é um ExtendedQuiz (tem campo createdBy)
  const extendedQuiz = quiz as any;
  const creatorName = extendedQuiz.createdBy || (user && user.id === quiz.user_id ? "Você" : "Usuário");

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] w-[95vw] max-w-[520px] overflow-y-auto rounded-[2rem] p-7">
        <DialogHeader>
          <DialogTitle className="font-display text-2xl sm:text-[28px] font-extrabold leading-tight text-center text-[#0B1F3A]">
            {quiz.title.toUpperCase()}
          </DialogTitle>
          <DialogDescription className="text-center text-gray-600">
            Detalhes do quiz
          </DialogDescription>
        </DialogHeader>
        
        <div className="space-y-3 py-4 max-h-[60vh] overflow-y-auto">
          {/* Informações do curso */}
          {quiz.faculty && (
            <div className="flex items-center space-x-3 p-2 sm:p-3 bg-[#F6F8FB] rounded-2xl">
              <School className="h-4 w-4 sm:h-5 sm:w-5 text-gray-600 flex-shrink-0" />
              <div className="min-w-0">
                <p className="font-bold text-[#0B1F3A] text-sm sm:text-base">Faculdade</p>
                <p className="text-xs sm:text-sm text-gray-600 truncate">{quiz.faculty}</p>
              </div>
            </div>
          )}
          
          {quiz.course && (
            <div className="flex items-center space-x-3 p-2 sm:p-3 bg-[#F6F8FB] rounded-2xl">
              <Book className="h-4 w-4 sm:h-5 sm:w-5 text-gray-600 flex-shrink-0" />
              <div className="min-w-0">
                <p className="font-bold text-[#0B1F3A] text-sm sm:text-base">Curso/Matéria</p>
                <p className="text-xs sm:text-sm text-gray-600 truncate">{quiz.course}</p>
              </div>
            </div>
          )}
          
          {quiz.course_year && (
            <div className="flex items-center space-x-3 p-2 sm:p-3 bg-[#F6F8FB] rounded-2xl">
              <User className="h-4 w-4 sm:h-5 sm:w-5 text-gray-600 flex-shrink-0" />
              <div className="min-w-0">
                <p className="font-bold text-[#0B1F3A] text-sm sm:text-base">Ano/Série</p>
                <p className="text-xs sm:text-sm text-gray-600 truncate">{quiz.course_year}</p>
              </div>
            </div>
          )}

          {/* Criador do quiz */}
          <div className="flex items-center space-x-3 p-2 sm:p-3 bg-[#F6F8FB] rounded-2xl">
            <UserIcon className="h-4 w-4 sm:h-5 sm:w-5 text-gray-600 flex-shrink-0" />
            <div className="min-w-0">
              <p className="font-bold text-[#0B1F3A] text-sm sm:text-base">Criado por</p>
              <p className="text-xs sm:text-sm text-gray-600 truncate">{creatorName}</p>
            </div>
          </div>
          
          {/* Aviso do limite do plano gratuito, antes de começar */}
          {!isPro() && user && user.id !== quiz.user_id && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
              <p className="text-xs sm:text-sm text-amber-800">
                No plano gratuito, você pode responder até 3 questões deste quiz.
                Com o Premium, responde o quiz completo.
              </p>
            </div>
          )}

          {/* Descrição */}
          <div className="rounded-2xl border border-green-200 bg-green-50 p-4">
            <h4 className="font-medium text-[#0B1F3A] mb-2 text-sm sm:text-base">Sobre este quiz</h4>
            <p className="text-xs sm:text-sm text-green-800 line-clamp-3">
              {quiz.description || "Este quiz contém questões relacionadas ao conteúdo estudado. Teste seus conhecimentos e veja como está seu aprendizado!"}
            </p>
          </div>
        </div>
        
        <DialogFooter className="flex-col sm:flex-row gap-2 mt-6 sticky bottom-0 bg-white pt-4 border-t">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            className="w-full sm:w-auto order-2 sm:order-1"
          >
            Cancelar
          </Button>
          <Button
            onClick={handleStartQuiz}
            className="w-full sm:w-auto bg-green-600 hover:bg-green-700 order-1 sm:order-2"
          >
            <Play className="mr-2 h-4 w-4" />
            Iniciar Quiz
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default QuizDetailModal;
