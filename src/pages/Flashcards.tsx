import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import Flashcards, { type Flashcard } from "@/components/Flashcards";

export default function FlashcardsPage() {
  const { quizId } = useParams<{ quizId: string }>();
  const [titulo, setTitulo] = useState("Flashcards");
  const [curso, setCurso] = useState("");
  const [cards, setCards] = useState<Flashcard[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");

  useEffect(() => {
    if (!quizId) return;
    let cancelado = false;
    (async () => {
      const [{ data: quiz }, { data: questoes, error }] = await Promise.all([
        supabase.from("quizzes").select("title, course").eq("id", quizId).single(),
        supabase
          .from("questions")
          .select("id, statement, options, correct_index, explanation, source_url, source_start_seconds")
          .eq("quiz_id", quizId),
      ]);
      if (cancelado) return;
      if (error || !questoes?.length) {
        setErro("Não achei os flashcards desse quiz.");
      } else {
        setTitulo(quiz?.title || "Flashcards");
        setCurso(quiz?.course || "");
        setCards(questoes as Flashcard[]);
      }
      setCarregando(false);
    })();
    return () => { cancelado = true; };
  }, [quizId]);

  return (
    <main className="container mx-auto max-w-2xl px-4 py-8">
      <h1 className="text-center text-3xl font-extrabold text-[#3c3c3c]">{titulo}</h1>
      <p className="mt-1 text-center font-semibold text-gray-500">
        Toca no cartão, vira a resposta e marca Errei ou Acertei.
      </p>
      <div className="mt-6">
        {carregando ? (
          <p className="text-center font-bold text-gray-500">Carregando flashcards...</p>
        ) : erro ? (
          <p className="text-center font-bold text-red-600">{erro}</p>
        ) : (
          <Flashcards cards={cards} quizId={quizId || ""} quizTitle={titulo} subject={curso} course={curso} />
        )}
      </div>
    </main>
  );
}
