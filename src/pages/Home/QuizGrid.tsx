import { Quiz, VisibilityOption } from "@/types";
import QuizCard from "@/components/QuizCard";
import { BarrinhaTamanho, ehListaCards, useTamanhoCards } from "@/components/BarrinhaTamanho";

interface QuizGridProps {
  quizzes: Quiz[];
  onOpenCreateQuiz: () => void;
  onDeleteQuiz: (id: string) => void;
  onEditQuiz: (quiz: Quiz) => void;
  onToggleVisibility: (quiz: Quiz, newVisibility: VisibilityOption) => void;
  onStartQuiz: (quizId: string) => void;
}


export const QuizGrid = ({
  quizzes,
  onDeleteQuiz,
  onEditQuiz,
  onToggleVisibility,
  onStartQuiz,
}: QuizGridProps) => {
  const [tamanho, setTamanho] = useTamanhoCards();

  const lista = ehListaCards(tamanho);
  const escala = tamanho / 100;
  // A grade acompanha na hora: card menor cabe mais por linha,
  // card maior cabe menos, em qualquer ponto da barrinha.
  const larguraMinima = Math.round(300 * escala);
  const espaco = Math.round(16 * escala);

  return (
    <>
      <div
        className={lista ? "mt-6 flex flex-col gap-2 transition-all duration-200" : "mt-6 grid transition-all duration-200"}
        style={lista ? undefined : {
          gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${larguraMinima}px), 1fr))`,
          gap: `${espaco}px`,
        }}
      >
        {quizzes.map((quiz) => (
          <QuizCard
            key={quiz.id}
            quiz={quiz}
            escala={escala}
            lista={lista}
            onDelete={onDeleteQuiz}
            onEdit={onEditQuiz}
            onToggleVisibility={onToggleVisibility}
            onStartQuiz={onStartQuiz}
          />
        ))}
      </div>

      {/* Respiro no fim da grade para a barrinha flutuante não
          cobrir o último card nem o botão Começar dele. */}
      <div className="h-28" aria-hidden="true" />

      <BarrinhaTamanho
        tamanho={tamanho}
        onChange={setTamanho}
        rotulo="Tamanho dos cards: arraste para deixar no tamanho que quiser. No mínimo vira lista"
      />
    </>
  );
};
