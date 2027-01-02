import { useState } from "react";
import { Link } from "react-router-dom";
import { Check, X, Trophy, RotateCcw, Flame, Zap, ArrowRight, Sparkles } from "lucide-react";
import PasseiCharacter from "./PasseiCharacters";
import { trackEvent } from "@/lib/analytics";

const questions = [
  { tag: "Nutrição clínica · aquecimento", q: "Paciente no pós-operatório, sem náusea, foi liberado para dieta oral. Qual é a progressão inicial mais segura?", options: ["Líquida completa com leite e suplemento proteico", "Pastosa com frango desfiado e purê de batata", "Líquida clara em pequenos volumes fracionados", "Branda com arroz, feijão e carne moída"], answer: 2, why: "A líquida clara em pequenos volumes testa a tolerância do trato digestivo. Tolerou bem, aí sim a dieta avança de consistência.", cheer: "Boa! Começou do jeito certo." },
  { tag: "Nutrição · ferro", q: "Paciente com anemia ferropriva almoça arroz com feijão. Qual acompanhamento aumenta a absorção do ferro dessa refeição?", options: ["Vinagrete de tomate, pimentão e limão", "Queijo coalho grelhado com orégano", "Chá mate gelado sem açúcar", "Iogurte natural com aveia em flocos"], answer: 0, why: "A vitamina C do tomate, do pimentão e do limão aumenta a absorção do ferro do feijão. Cálcio e polifenóis do chá fazem o contrário.", cheer: "Isso! Dupla que funciona de verdade." },
  { tag: "Nutrição clínica · pressão alta", q: "Paciente hipertenso quer reduzir o sódio sem perder sabor. Qual troca funciona melhor no dia a dia?", options: ["Presunto fatiado por peito de peru fatiado", "Tempero pronto por ervas, alho e limão", "Queijo minas frescal por requeijão cremoso", "Molho shoyu por molho inglês na salada"], answer: 1, why: "Ervas, alho e limão dão sabor sem sódio. Embutidos, requeijão e molhos prontos continuam carregados de sal escondido.", cheer: "Acertou onde dói: no sal escondido." },
  { tag: "Nutrição · diabetes", q: "Paciente com diabetes tipo 2 quer um lanche da tarde com menor pico de glicemia. Qual opção segura melhor?", options: ["Tapioca com banana, canela e mel", "Vitamina de leite com aveia e mamão", "Iogurte natural com castanhas e morango", "Pão integral com geleia diet de morango"], answer: 2, why: "Proteína, gordura boa e fibra desaceleram a subida da glicose. Tapioca, mel, vitamina e pão concentram carboidrato de absorção mais rápida.", cheer: "Boa escolha, a glicemia agradece!" },
  { tag: "Nutrição clínica · pra fechar", q: "Idoso acamado, sem doença renal, perdendo massa muscular e comendo pouco. Com a energia ajustada, qual conduta priorizar?", options: ["Elevar o açúcar simples nas refeições principais", "Fracionar proteína boa ao longo do dia", "Restringir a proteína para poupar os rins", "Trocar refeições por sucos naturais coados"], answer: 1, why: "Proteína fracionada ao longo do dia estimula a manutenção do músculo. Sem ela, o corpo consome a própria massa magra.", cheer: "Fechou bem demais!" },
];

const letters = ["A", "B", "C", "D"];

export default function MiniQuiz() {
  const [stage, setStage] = useState<"intro" | "play" | "done">("intro");
  const [step, setStep] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [answers, setAnswers] = useState<boolean[]>([]);
  const current = questions[Math.min(step, questions.length - 1)];
  const score = answers.filter(Boolean).length;
  const streak = (() => { let s = 0; for (let i = answers.length - 1; i >= 0 && answers[i]; i--) s++; return s; })();
  const xp = score * 20 + Math.max(0, streak - 1) * 5;
  const isRight = picked !== null && picked === current.answer;

  const pick = (i: number) => {
    if (picked !== null) return;
    setPicked(i);
    setAnswers((a) => [...a, i === current.answer]);
  };
  const next = () => {
    setPicked(null);
    if (step + 1 >= questions.length) { trackEvent("miniquiz_complete", { acertos: score }); setStage("done"); }
    else setStep(step + 1);
  };
  const restart = () => { setStage("play"); setStep(0); setPicked(null); setAnswers([]); };

  const speech =
    stage === "intro" ? "Separei 5 questões de verdade pra você. Quero ver quantas você acerta!"
    : stage === "done" ? (score >= 4 ? "Olha só esse placar! Imagina com a matéria da sua prova..." : score >= 3 ? "Foi bem! Com um treininho por dia, isso só sobe." : "Sem drama: é assim que começa. Errar aqui é de graça.")
    : picked === null ? (step === 0 ? "Começou! Respira e manda ver." : step === questions.length - 1 ? "Última! Capricha nessa." : "E aí, qual você escolhe?")
    : isRight ? current.cheer : "Ops, essa escapou. Olha o porquê aqui do lado.";

  const variant = stage === "done" ? "celebrate" : picked === null ? "think" : isRight ? "correct" : "scratch";

  return (
    <section className="px-4 py-14 sm:px-6" aria-label="Quiz de conhecimento">
      <div className="mx-auto grid w-full max-w-5xl overflow-hidden rounded-[2rem] border-2 border-border bg-card shadow-sm md:grid-cols-[300px_1fr]">
        <div className="flex flex-col items-center justify-center gap-3 bg-[#e8f7d9] px-6 py-8 text-center">
          <div className="relative max-w-[240px] rounded-2xl bg-white px-4 py-3 text-sm font-bold leading-snug text-[#23401a] shadow-sm">
            {speech}
            <span className="absolute -bottom-2 left-1/2 h-4 w-4 -translate-x-1/2 rotate-45 bg-white" />
          </div>
          <PasseiCharacter variant={variant} bodyColor="#58cc02" className="h-40 w-40" label="" />
          <div className="flex items-center gap-2 text-sm font-extrabold text-[#2f6b12]">
            <span className="inline-flex items-center gap-1 rounded-full bg-white px-3 py-1"><Zap className="h-4 w-4 text-amber-500" /> {xp} XP</span>
            <span className="inline-flex items-center gap-1 rounded-full bg-white px-3 py-1"><Flame className={"h-4 w-4 " + (streak >= 2 ? "text-orange-500" : "text-muted-foreground")} /> {streak} {streak === 1 ? "seguida" : "seguidas"}</span>
          </div>
        </div>

        <div className="p-5 sm:p-8">
          {stage === "intro" && (
            <div className="flex h-full flex-col items-start justify-center">
              <p className="inline-flex items-center gap-1.5 text-sm font-extrabold uppercase tracking-wide text-primary"><Sparkles className="h-4 w-4" /> Teste agora, sem cadastro</p>
              <h2 className="mt-2 text-3xl font-extrabold leading-tight sm:text-4xl">Bora testar seu conhecimento?</h2>
              <p className="mt-3 max-w-md text-base font-semibold leading-relaxed text-muted-foreground">É um quiz real, com 5 questões do tipo que cai na prova. Você responde, vê na hora se acertou e entende o porquê. Leva menos de um minuto.</p>
              <button type="button" onClick={() => { trackEvent("miniquiz_start"); setStage("play"); }} className="mt-6 inline-flex items-center gap-2 rounded-2xl bg-primary px-7 py-3.5 text-base font-extrabold text-primary-foreground shadow-[0_4px_0_rgba(0,0,0,0.18)] transition hover:brightness-105 active:translate-y-0.5">
                Começar o quiz <ArrowRight className="h-5 w-5" />
              </button>
              <p className="mt-3 text-sm font-semibold text-muted-foreground">Sem cadastro e sem e-mail. É só responder.</p>
            </div>
          )}

          {stage === "play" && (
            <div>
              <div className="flex items-center justify-between text-sm font-extrabold">
                <span>Pergunta {step + 1} de {questions.length}</span>
                <span className="text-muted-foreground">{score} {score === 1 ? "acerto" : "acertos"} até aqui</span>
              </div>
              <div className="mt-3 flex gap-1.5" role="progressbar" aria-valuenow={answers.length} aria-valuemin={0} aria-valuemax={questions.length} aria-label="Progresso do quiz">
                {questions.map((_, i) => (
                  <span key={i} className={"h-2.5 flex-1 rounded-full transition-all " + (i < answers.length ? (answers[i] ? "bg-green-500" : "bg-red-400") : i === step ? "bg-primary/50" : "bg-muted")} />
                ))}
              </div>
              <p className="mt-6 inline-block rounded-full bg-primary/10 px-3 py-1 text-xs font-extrabold uppercase tracking-wide text-primary">{current.tag}</p>
              <h3 className="mt-3 text-xl font-extrabold leading-snug sm:text-2xl">{current.q}</h3>
              <div className="mt-5 grid gap-2.5 sm:grid-cols-2">
                {current.options.map((opt, i) => {
                  const isAnswer = i === current.answer;
                  const isPicked = i === picked;
                  const cls = picked === null
                    ? "border-border hover:-translate-y-0.5 hover:border-primary hover:bg-primary/5"
                    : isAnswer ? "border-green-600 bg-green-50 text-green-900"
                    : isPicked ? "border-red-500 bg-red-50 text-red-900"
                    : "border-border opacity-55";
                  return (
                    <button key={opt} type="button" onClick={() => pick(i)} disabled={picked !== null} className={"flex w-full items-center gap-3 rounded-2xl border-2 px-4 py-3.5 text-left font-bold transition " + cls}>
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-muted text-sm font-extrabold">{letters[i]}</span>
                      <span className="flex-1">{opt}</span>
                      {picked !== null && isAnswer && <Check className="h-5 w-5 shrink-0 text-green-600" />}
                      {picked !== null && isPicked && !isAnswer && <X className="h-5 w-5 shrink-0 text-red-500" />}
                    </button>
                  );
                })}
              </div>
              {picked !== null && (
                <div className={"mt-5 rounded-2xl border-2 p-4 " + (isRight ? "border-green-200 bg-green-50" : "border-amber-200 bg-amber-50")} role="status">
                  <p className="font-extrabold">{isRight ? "Acertou! +20 XP" : "Não foi dessa vez — e tá tudo bem."}</p>
                  <p className="mt-1 font-semibold leading-relaxed text-muted-foreground">{current.why}</p>
                  <button type="button" onClick={next} className="mt-4 inline-flex items-center gap-2 rounded-2xl bg-primary px-6 py-3 font-extrabold text-primary-foreground shadow-[0_4px_0_rgba(0,0,0,0.18)] transition hover:brightness-105 active:translate-y-0.5">
                    {step + 1 >= questions.length ? "Ver meu resultado" : "Próxima pergunta"} <ArrowRight className="h-5 w-5" />
                  </button>
                </div>
              )}
            </div>
          )}

          {stage === "done" && (
            <div className="flex h-full flex-col items-start justify-center">
              <p className="inline-flex items-center gap-2 text-sm font-extrabold uppercase tracking-wide text-primary"><Trophy className="h-5 w-5 text-amber-500" /> Seu resultado</p>
              <h3 className="mt-2 text-3xl font-extrabold leading-tight sm:text-4xl">Você acertou {score} de {questions.length}{score === questions.length ? ". Gabaritou!" : "!"}</h3>
              <div className="mt-5 flex items-center gap-2" aria-label={"Resumo das respostas: " + score + " acertos"}>
                {answers.map((ok, i) => (
                  <span key={i} className={"flex h-10 w-10 items-center justify-center rounded-full text-white " + (ok ? "bg-green-500" : "bg-red-400")}>
                    {ok ? <Check className="h-5 w-5" /> : <X className="h-5 w-5" />}
                  </span>
                ))}
                <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-amber-100 px-3 py-1.5 text-sm font-extrabold text-amber-800"><Zap className="h-4 w-4" /> {xp} XP</span>
              </div>
              <p className="mt-5 max-w-md font-semibold leading-relaxed text-muted-foreground">
                {score >= 4 ? "Mandou muito bem. Agora imagina esse mesmo treino com as questões da sua prova, revisando só o que você erra."
                : score >= 3 ? "Tá no caminho! É exatamente pra isso que serve treinar um pouquinho por dia: o que hoje escapa, amanhã fica."
                : "Ninguém começa acertando tudo. Aqui, cada erro vira revisão — e é assim que o conteúdo fixa de verdade."}
              </p>
              <div className="mt-6 flex flex-wrap gap-3">
                <Link to="/register" className="inline-flex items-center gap-2 rounded-2xl bg-primary px-7 py-3.5 font-extrabold text-primary-foreground shadow-[0_4px_0_rgba(0,0,0,0.18)] transition hover:brightness-105 active:translate-y-0.5">Quero treinar assim <ArrowRight className="h-5 w-5" /></Link>
                <button type="button" onClick={restart} className="inline-flex items-center gap-2 rounded-2xl border-2 border-border px-6 py-3.5 font-extrabold transition hover:border-primary hover:text-primary"><RotateCcw className="h-5 w-5" /> Jogar de novo</button>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
