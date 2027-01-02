import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { RotateCcw, CheckCircle2, XCircle } from "lucide-react";
import { fetchWrongQuestions, WrongQuestion } from "@/lib/gamification";
import QuestionExplanation from "@/components/Question/QuestionExplanation";

/** Revisão simples das questões que o aluno errou (lote de 10). */
export default function Review() {
  const [questions, setQuestions] = useState<WrongQuestion[]>([]);
  const [index, setIndex] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [hits, setHits] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchWrongQuestions(10).then((qs) => { setQuestions(qs); setLoading(false); });
  }, []);

  if (loading) return <div className="mx-auto max-w-2xl p-6 text-center">Carregando revisão...</div>;
  if (questions.length === 0) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-10 text-center">
        <CheckCircle2 className="mx-auto h-10 w-10 text-green-600" />
        <h1 className="mt-3 text-xl font-extrabold text-[#0B1F3A]">Nenhuma questão errada para revisar</h1>
        <p className="mt-1 text-slate-600">Responda uma prova e as que você errar aparecem aqui.</p>
        <Link to="/explore"><Button className="mt-5 bg-green-600 font-bold hover:bg-green-700">Ver provas</Button></Link>
      </div>
    );
  }

  const q = questions[index];
  const done = index >= questions.length;

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-8">
      <div className="rounded-3xl border border-green-100 bg-white p-6 shadow-sm">
        <div className="flex items-center gap-2 text-xl font-extrabold text-[#0B1F3A]">
          <RotateCcw className="h-6 w-6 text-green-600" /> Revisão das erradas
        </div>
        {done ? (
          <div className="mt-5">
            <p className="font-semibold">Você acertou {hits} de {questions.length} na revisão.</p>
            <Link to="/desafios"><Button className="mt-4 bg-green-600 font-bold hover:bg-green-700">Voltar aos desafios</Button></Link>
          </div>
        ) : (
          <div className="mt-5">
            <p className="text-sm font-bold text-slate-500">{index + 1} de {questions.length} · {q.quiz_title}</p>
            <p className="mt-2 whitespace-pre-wrap font-semibold text-[#0B1F3A]">{q.statement}</p>
            <div className="mt-4 space-y-2">
              {q.options.map((opt, i) => {
                const isCorrect = i === q.correct_index;
                const show = picked !== null;
                return (
                  <button key={`${q.id}-${i}`} disabled={show}
                    onClick={(e) => { e.currentTarget.blur(); setPicked(i); if (isCorrect) setHits(hits + 1); }}
                    className={`w-full select-none touch-manipulation rounded-xl border p-3 text-left [-webkit-tap-highlight-color:transparent] focus:outline-none ${
                      show && isCorrect ? "border-green-500 bg-green-50" :
                      show && picked === i ? "border-red-400 bg-red-50" :
                      // Hover só com mouse: no celular ele fica preso
                      // e a próxima questão nasce verde.
                      "border-slate-200 [@media(hover:hover)]:hover:border-green-500"}`}>
                    {opt}
                    {show && isCorrect && <CheckCircle2 className="ml-2 inline h-4 w-4 text-green-600" />}
                    {show && picked === i && !isCorrect && <XCircle className="ml-2 inline h-4 w-4 text-red-500" />}
                  </button>
                );
              })}
            </div>
            {picked !== null && q.explanation && (
              <QuestionExplanation explanation={q.explanation} isVisible />
            )}
            {picked !== null && (
              <Button className="mt-4 bg-green-600 font-bold hover:bg-green-700"
                      onClick={() => { setPicked(null); setIndex(index + 1); }}>
                {index + 1 < questions.length ? "Próxima" : "Ver resultado"}
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
