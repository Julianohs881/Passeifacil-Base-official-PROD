import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Copy,
  Download,
  FileUp,
  ShieldCheck,
  Upload,
} from "lucide-react";
import {
  EXTERNAL_AI_PROMPT,
  MAX_QUESTIONS_PER_BATCH,
  ParsedQuestion,
  QUESTION_TEMPLATE,
  SITE_CONVERSION_PROMPT,
  TRANSCRIPTION_PROMPT,
  normalizeStatement,
  parseQuestionsText,
  refreshBatchDuplicates,
  buildNewQuizPayload,
  friendlyDbError,
  isUuid,
  withCorrectAnswer,
  withEditedText,
} from "@/lib/questionImport";

/**
 * Importação de questões em lote, só para administrador.
 *
 * O Juliano gera as questões numa IA fora do Passei Fácil, cola o texto
 * padronizado aqui e sobe em lote sem gastar os tokens da IA do site.
 * Nada é gravado na prévia: primeiro ele confere questão por questão,
 * com erros e repetidas apontados, e só depois confirma a subida.
 * As questões entram no mesmo padrão das criadas manualmente.
 * Nesta etapa o destino é uma prova do próprio administrador, que é o
 * que as regras atuais do banco permitem sem abrir escrita nova.
 */

interface OwnQuiz {
  id: string;
  title: string;
  course: string | null;
  faculty: string | null;
  course_year: string | null;
  visibility: string | null;
}

const inputClass =
  "w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-[#0B1F3A] outline-none focus:border-green-600 focus:ring-2 focus:ring-green-100";

const AdminImport = () => {
  const { user, isAdmin, loading } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();

  const [text, setText] = useState("");
  const [batchSubject, setBatchSubject] = useState("");
  const [destination, setDestination] = useState<"existing" | "new">("new");
  const [ownQuizzes, setOwnQuizzes] = useState<OwnQuiz[]>([]);
  const [selectedQuizId, setSelectedQuizId] = useState("");
  const [newTitle, setNewTitle] = useState("");
  const [newCourse, setNewCourse] = useState("");
  const [newFaculty, setNewFaculty] = useState("");
  const [newYear, setNewYear] = useState("");
  const [newVisibility, setNewVisibility] = useState<"public" | "private">(
    "public"
  );
  // Área de interesse é cadastro do banco: só entra id escolhido da
  // lista. A matéria escrita em texto vai no campo curso, sem quebrar.
  const [newAreaId, setNewAreaId] = useState("");
  const [interestAreas, setInterestAreas] = useState<
    { id: string; name: string }[]
  >([]);
  const [preview, setPreview] = useState<ParsedQuestion[] | null>(null);
  const [checking, setChecking] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importedQuizId, setImportedQuizId] = useState<string | null>(null);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);

  // Rascunho da importação: se a página recarregar ou a subida falhar,
  // o texto, os campos e a prévia já conferida voltam como estavam,
  // sem precisar colar tudo de novo nem refazer os cliques de gabarito.
  const DRAFT_KEY = "admin_import_draft";
  const [draftLoaded, setDraftLoaded] = useState(false);
  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem(DRAFT_KEY);
      if (raw) {
        const d = JSON.parse(raw);
        if (typeof d.text === "string") setText(d.text);
        if (typeof d.batchSubject === "string") setBatchSubject(d.batchSubject);
        if (d.destination === "existing" || d.destination === "new")
          setDestination(d.destination);
        if (typeof d.newTitle === "string") setNewTitle(d.newTitle);
        if (typeof d.newCourse === "string") setNewCourse(d.newCourse);
        if (typeof d.newFaculty === "string") setNewFaculty(d.newFaculty);
        if (typeof d.newYear === "string") setNewYear(d.newYear);
        if (d.newVisibility === "public" || d.newVisibility === "private")
          setNewVisibility(d.newVisibility);
        if (typeof d.newAreaId === "string" && isUuid(d.newAreaId))
          setNewAreaId(d.newAreaId);
        if (Array.isArray(d.preview) && d.preview.length) setPreview(d.preview);
      }
    } catch {
      // Rascunho ilegível é ignorado, a tela abre limpa.
    }
    setDraftLoaded(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!draftLoaded) return;
    try {
      window.sessionStorage.setItem(
        DRAFT_KEY,
        JSON.stringify({
          text,
          batchSubject,
          destination,
          newTitle,
          newCourse,
          newFaculty,
          newYear,
          newVisibility,
          newAreaId,
          preview,
        })
      );
    } catch {
      // Sem espaço no navegador, segue sem rascunho.
    }
  }, [
    draftLoaded,
    text,
    batchSubject,
    destination,
    newTitle,
    newCourse,
    newFaculty,
    newYear,
    newVisibility,
    newAreaId,
    preview,
  ]);

  useEffect(() => {
    if (!isAdmin || !user?.id) return;
    supabase
      .from("quizzes")
      .select("id, title, course, faculty, course_year, visibility")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(200)
      .then(({ data }) => {
        const quizzes = (data as OwnQuiz[]) || [];
        setOwnQuizzes(quizzes);
        if (quizzes.length) setSelectedQuizId(quizzes[0].id);
      });
    supabase
      .from("interest_areas")
      .select("id, name")
      .order("name")
      .then(({ data }) => {
        const areas = ((data as { id: string; name: string }[]) || []).filter(
          (area) => isUuid(area.id) && area.name
        );
        setInterestAreas(areas);
      });
  }, [isAdmin, user?.id]);

  const validQuestions = useMemo(
    () =>
      (preview || []).filter((q) => q.errors.length === 0 && !q.duplicateInQuiz),
    [preview]
  );
  const pendingReviewQuestions = useMemo(
    () => (preview || []).filter((q) => q.needsReview),
    [preview]
  );

  // Prévia interativa: clicar numa alternativa marca ela como a correta,
  // corrigindo gabarito errado e liberando questão que veio com Correta: ?.
  const chooseCorrect = (questionIndex: number, optionIndex: number) => {
    setPreview((current) =>
      current
        ? current.map((q) =>
            q.index === questionIndex ? withCorrectAnswer(q, optionIndex) : q
          )
        : current
    );
  };

  const editQuestionText = (
    questionIndex: number,
    patch: Partial<Pick<ParsedQuestion, "statement" | "options" | "explanation">>
  ) => {
    setPreview((current) =>
      current
        ? refreshBatchDuplicates(
            current.map((q) =>
              q.index === questionIndex ? withEditedText(q, patch) : q
            )
          )
        : current
    );
  };

  const copyText = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast({ title: `${label} copiado` });
    } catch {
      toast({
        title: "Não consegui copiar",
        description: "Selecione o texto na tela e copie manualmente.",
        variant: "destructive",
      });
    }
  };

  const downloadTemplate = () => {
    const blob = new Blob([QUESTION_TEMPLATE], {
      type: "text/plain;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "modelo-questoes-passei-facil.txt";
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".txt")) {
      toast({
        title: "Arquivo não aceito",
        description: "Envie um arquivo .txt no mesmo formato do modelo.",
        variant: "destructive",
      });
      return;
    }
    setText(await file.text());
    setPreview(null);
    toast({ title: "Arquivo carregado", description: file.name });
  };

  const buildPreview = async () => {
    if (!text.trim()) {
      toast({
        title: "Cole as questões primeiro",
        description: "Cole o texto padronizado ou envie um arquivo .txt.",
        variant: "destructive",
      });
      return;
    }
    const parsed = parseQuestionsText(text, batchSubject);
    if (!parsed.length) {
      toast({
        title: "Nenhuma questão reconhecida",
        description: "Confira se o texto segue o modelo da tela.",
        variant: "destructive",
      });
      return;
    }
    if (parsed.length > MAX_QUESTIONS_PER_BATCH) {
      toast({
        title: "Lote muito grande",
        description: `O limite é ${MAX_QUESTIONS_PER_BATCH} questões por lote. Este texto tem ${parsed.length}. Divida em lotes menores.`,
        variant: "destructive",
      });
      return;
    }

    setChecking(true);
    try {
      // Repetidas já existentes na prova destino, quando ela já existe.
      if (destination === "existing" && selectedQuizId) {
        const { data } = await supabase
          .from("questions")
          .select("statement")
          .eq("quiz_id", selectedQuizId)
          .limit(2000);
        const existing = new Set(
          ((data as { statement: string }[]) || []).map((q) =>
            normalizeStatement(q.statement)
          )
        );
        for (const q of parsed) {
          if (existing.has(normalizeStatement(q.statement))) {
            q.duplicateInQuiz = true;
          }
        }
      }
      setPreview(parsed);
      setImportedQuizId(null);
    } finally {
      setChecking(false);
    }
  };

  const confirmImport = async () => {
    if (!preview || !validQuestions.length || !user?.id) return;
    if (destination === "existing" && !selectedQuizId) {
      toast({ title: "Escolha a prova destino", variant: "destructive" });
      return;
    }
    if (destination === "new" && newTitle.trim().length < 3) {
      toast({
        title: "Dê um título para a prova nova",
        variant: "destructive",
      });
      return;
    }

    setImporting(true);
    try {
      let quizId = selectedQuizId;
      if (destination === "new") {
        const { data: newQuiz, error } = await supabase
          .from("quizzes")
          .insert(
            buildNewQuizPayload({
              title: newTitle,
              course: newCourse,
              faculty: newFaculty,
              courseYear: newYear,
              subject: batchSubject,
              visibility: newVisibility,
              userId: user.id,
              areaOfInterestId: newAreaId || null,
            })
          )
          .select("id")
          .single();
        if (error || !newQuiz)
          throw new Error(
            friendlyDbError(
              error,
              "Erro ao criar a prova nova. Sua prévia continua aqui, confira os campos da prova e tente de novo sem colar tudo outra vez."
            )
          );
        quizId = newQuiz.id;
      }

      const rows = validQuestions.map((q) => ({
        quiz_id: quizId,
        statement: q.statement,
        options: q.options,
        correct_index: q.correctIndex,
        explanation: q.explanation || null,
      }));
      for (let i = 0; i < rows.length; i += 50) {
        const { error } = await supabase
          .from("questions")
          .insert(rows.slice(i, i + 50));
        if (error) {
          throw new Error(
            friendlyDbError(
              error,
              i === 0
                ? "Erro ao subir as questões. Nada foi gravado neste lote. Sua prévia continua aqui para tentar de novo."
                : `Subiram ${i} questões e o restante falhou. Confira a prova antes de tentar de novo para não duplicar.`
            )
          );
        }
      }

      try {
        window.sessionStorage.removeItem(DRAFT_KEY);
      } catch {
        // segue
      }
      setImportedQuizId(quizId);
      toast({
        title: "Questões importadas",
        description: `${rows.length} questões subiram para a prova, sem usar a IA do Passei Fácil.`,
      });
    } catch (e) {
      toast({
        title: "Importação não concluída",
        description: e instanceof Error ? e.message : "Tente novamente.",
        variant: "destructive",
      });
    } finally {
      setImporting(false);
    }
  };

  if (!loading && user && !isAdmin) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center">
        <ShieldCheck className="mx-auto h-10 w-10 text-green-600" />
        <h1 className="mt-4 text-2xl font-extrabold text-[#0B1F3A]">
          Área do administrador
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          A importação de questões em lote é só para administradores do
          Passei Fácil.
        </p>
        <Button
          className="mt-6 rounded-full bg-green-600 hover:bg-green-700"
          onClick={() => navigate("/quizzes")}
        >
          Voltar para Meus Quizzes
        </Button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <Link
        to="/quizzes"
        className="inline-flex items-center gap-1 text-sm font-semibold text-green-700 hover:underline"
      >
        <ArrowLeft className="h-4 w-4" /> Meus Quizzes
      </Link>
      <h1 className="mt-3 text-3xl font-extrabold text-[#0B1F3A]">
        Importar questões em lote
      </h1>
      <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-600">
        Gere ou transcreva as questões numa IA fora do Passei Fácil, inclusive
        a partir de imagens e PDF de provas enviados pelos usuários, cole o
        texto no formato abaixo ou envie o arquivo .txt e suba tudo de uma
        vez, sem gastar os tokens da IA do site. Primeiro você confere a
        prévia, questão por questão. Nada é gravado antes da sua confirmação.
      </p>

      <div className="mt-6 grid gap-4 md:grid-cols-2">
        <section className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-100">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-extrabold text-[#0B1F3A]">Modelo do formato</h2>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                className="rounded-full"
                onClick={() => copyText(QUESTION_TEMPLATE, "Modelo")}
              >
                <Copy className="mr-1 h-3.5 w-3.5" /> Copiar modelo
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="rounded-full"
                onClick={downloadTemplate}
              >
                <Download className="mr-1 h-3.5 w-3.5" /> Baixar .txt
              </Button>
            </div>
          </div>
          <pre className="mt-3 max-h-72 overflow-auto whitespace-pre-wrap rounded-2xl bg-slate-50 p-3 text-xs leading-relaxed text-slate-700">
            {QUESTION_TEMPLATE}
          </pre>
          <p className="mt-3 text-xs leading-relaxed text-slate-500">
            Aceita a) minúsculo, Gabarito: B no lugar de Correta, alternativa E
            opcional e explicação opcional. Enunciado longo, com texto de
            apoio em várias linhas, pode vir logo depois de Pergunta: e antes
            das alternativas. Quando o gabarito não for conhecido, use
            Correta: ? e a questão fica pendente de revisão, fora da subida
            até você clicar na alternativa correta na prévia.
            Separe as questões com uma linha --- ou linha em branco. Limite de{" "}
            {MAX_QUESTIONS_PER_BATCH} questões por lote.
          </p>
        </section>

        <section className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-100">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-extrabold text-[#0B1F3A]">
              Prompt para a IA externa
            </h2>
            <Button
              size="sm"
              variant="outline"
              className="rounded-full"
              onClick={() => copyText(EXTERNAL_AI_PROMPT, "Prompt")}
            >
              <Copy className="mr-1 h-3.5 w-3.5" /> Copiar prompt
            </Button>
          </div>
          <pre className="mt-3 max-h-72 overflow-auto whitespace-pre-wrap rounded-2xl bg-slate-50 p-3 text-xs leading-relaxed text-slate-700">
            {EXTERNAL_AI_PROMPT}
          </pre>
          <p className="mt-3 text-xs leading-relaxed text-slate-500">
            Cole esse prompt no ChatGPT ou em outra IA, troque a matéria e o
            tema, copie a resposta e cole aqui embaixo. O prompt manda a IA
            responder cada questão e trazer a resposta na linha Correta.
          </p>
        </section>
      </div>

      <section className="mt-4 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-100">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-extrabold text-[#0B1F3A]">
            Transcrever questões de imagem ou PDF
          </h2>
          <Button
            size="sm"
            variant="outline"
            className="rounded-full"
            onClick={() =>
              copyText(TRANSCRIPTION_PROMPT, "Prompt de transcrição")
            }
          >
            <Copy className="mr-1 h-3.5 w-3.5" /> Copiar prompt
          </Button>
        </div>
        <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm leading-relaxed text-slate-600">
          <li>
            Na IA externa, envie as imagens ou o PDF das questões junto com
            este prompt.
          </li>
          <li>
            Copie a resposta da IA ou salve a resposta num arquivo .txt.
          </li>
          <li>
            Cole o texto ou envie o arquivo aqui embaixo, confira a prévia e
            só então confirme a subida.
          </li>
        </ol>
        <p className="mt-3 text-xs leading-relaxed text-slate-500">
          O prompt manda transcrever na íntegra o que está legível. Se faltar
          texto ou parte da questão, a IA completa só o que falta, com base no
          enunciado e nas alternativas, e registra na Explicação começando com
          "Parte completada pela IA:", para você revisar na prévia. A IA
          também responde cada questão e traz a resposta na linha Correta,
          mesmo sem gabarito na fonte. Só quando ela não tiver certeza ela
          escreve Correta: ?, e aí a questão aparece na prévia como pendente
          de revisão: é só clicar na alternativa correta para liberar.
        </p>
        <pre className="mt-3 max-h-80 overflow-auto whitespace-pre-wrap rounded-2xl bg-slate-50 p-3 text-xs leading-relaxed text-slate-700">
          {TRANSCRIPTION_PROMPT}
        </pre>
      </section>

      <section className="mt-4 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-100">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-extrabold text-[#0B1F3A]">
            Converter questões copiadas de outro site
          </h2>
          <Button
            size="sm"
            variant="outline"
            className="rounded-full"
            onClick={() =>
              copyText(SITE_CONVERSION_PROMPT, "Prompt de conversão")
            }
          >
            <Copy className="mr-1 h-3.5 w-3.5" /> Copiar prompt
          </Button>
        </div>
        <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm leading-relaxed text-slate-600">
          <li>
            No outro site, selecione e copie as questões. Se o gabarito estiver
            separado no fim da página, copie ele junto.
          </li>
          <li>
            Na IA externa, cole este prompt e, no fim dele, o texto copiado do
            site.
          </li>
          <li>
            Copie a resposta da IA ou salve num arquivo .txt, importe aqui
            embaixo e confira a prévia antes de confirmar.
          </li>
        </ol>
        <p className="mt-3 text-xs leading-relaxed text-slate-500">
          O prompt converte todas as questões copiadas de uma vez para o
          formato de importação, ignorando menu e propaganda da página, e
          manda a IA responder cada questão trazendo a resposta na linha
          Correta, mesmo sem gabarito na fonte. Só sem certeza ela escreve
          Correta: ?, e você libera clicando na alternativa correta na
          prévia.
        </p>
        <pre className="mt-3 max-h-80 overflow-auto whitespace-pre-wrap rounded-2xl bg-slate-50 p-3 text-xs leading-relaxed text-slate-700">
          {SITE_CONVERSION_PROMPT}
        </pre>
      </section>

      <section className="mt-4 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-100">
        <h2 className="font-extrabold text-[#0B1F3A]">1. Cole as questões</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_auto]">
          <Input
            value={batchSubject}
            onChange={(e) => setBatchSubject(e.target.value)}
            placeholder="Matéria do lote, usada quando a questão não trouxer a dela. Ex.: Biologia"
            className="rounded-xl"
          />
          <label className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-full border border-slate-200 px-4 py-2 text-sm font-semibold text-[#0B1F3A] hover:bg-slate-50">
            <FileUp className="h-4 w-4" /> Enviar arquivo .txt
            <input
              type="file"
              accept=".txt,text/plain"
              className="hidden"
              onChange={(e) => handleFile(e.target.files?.[0])}
            />
          </label>
        </div>
        <textarea
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setPreview(null);
          }}
          rows={14}
          placeholder={"Pergunta: enunciado completo, com texto de apoio nas linhas seguintes se houver\nA) ...\nB) ...\nC) ...\nD) ...\nCorreta: B, ou Correta: ? se o gabarito ainda não foi conferido\nMatéria: ..."}
          className={`${inputClass} mt-3 font-mono text-xs leading-relaxed`}
        />

        <h2 className="mt-6 font-extrabold text-[#0B1F3A]">
          2. Escolha o destino
        </h2>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button
            variant={destination === "new" ? "default" : "outline"}
            className={
              destination === "new"
                ? "rounded-full bg-green-600 hover:bg-green-700"
                : "rounded-full"
            }
            onClick={() => setDestination("new")}
          >
            Criar prova nova
          </Button>
          <Button
            variant={destination === "existing" ? "default" : "outline"}
            className={
              destination === "existing"
                ? "rounded-full bg-green-600 hover:bg-green-700"
                : "rounded-full"
            }
            onClick={() => setDestination("existing")}
          >
            Prova existente minha
          </Button>
        </div>

        {destination === "existing" ? (
          <select
            value={selectedQuizId}
            onChange={(e) => {
              setSelectedQuizId(e.target.value);
              setPreview(null);
            }}
            className={`${inputClass} mt-3`}
          >
            {ownQuizzes.length === 0 && (
              <option value="">Você ainda não tem provas suas</option>
            )}
            {ownQuizzes.map((quiz) => (
              <option key={quiz.id} value={quiz.id}>
                {quiz.title}
                {quiz.course ? ` · ${quiz.course}` : ""}
                {quiz.visibility === "public" ? " · pública" : " · privada"}
              </option>
            ))}
          </select>
        ) : (
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <Input
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Título da prova. Ex.: Prova de Biologia, capítulo 3"
              className="rounded-xl sm:col-span-2"
            />
            <Input
              value={newCourse}
              onChange={(e) => setNewCourse(e.target.value)}
              placeholder="Matéria ou curso. Ex.: Biologia"
              className="rounded-xl"
            />
            <Input
              value={newFaculty}
              onChange={(e) => setNewFaculty(e.target.value)}
              placeholder="Faculdade, opcional"
              className="rounded-xl"
            />
            <Input
              value={newYear}
              onChange={(e) => setNewYear(e.target.value)}
              placeholder="Ano ou período, opcional. Ex.: 2º ano"
              className="rounded-xl"
            />
            <select
              value={newVisibility}
              onChange={(e) =>
                setNewVisibility(e.target.value as "public" | "private")
              }
              className={inputClass}
            >
              <option value="public">
                Pública, aparece na aba Provas para assinantes
              </option>
              <option value="private">Privada, só para você</option>
            </select>
            <select
              value={newAreaId}
              onChange={(e) => setNewAreaId(e.target.value)}
              className={`${inputClass} sm:col-span-2`}
            >
              <option value="">
                Área de interesse cadastrada, opcional. Sem área também cria
              </option>
              {interestAreas.map((area) => (
                <option key={area.id} value={area.id}>
                  {area.name}
                </option>
              ))}
            </select>
            <p className="text-xs text-slate-500 sm:col-span-2">
              A matéria escrita acima vai como curso da prova. A área de
              interesse é um cadastro do site, por isso ela só entra se
              você escolher uma da lista. Deixar sem área não impede a
              criação.
            </p>
          </div>
        )}

        <Button
          className="mt-6 rounded-full bg-[#0B1F3A] px-6 hover:bg-[#12294d]"
          onClick={buildPreview}
          disabled={checking}
        >
          {checking ? "Conferindo..." : "Conferir e ver a prévia"}
        </Button>
      </section>

      {preview && (
        <section className="mt-4 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-slate-100">
          <h2 className="font-extrabold text-[#0B1F3A]">
            3. Prévia, nada gravado ainda
          </h2>
          <p className="mt-2 rounded-2xl bg-green-50 px-3 py-2 text-sm font-semibold text-green-900 ring-1 ring-green-100">
            Confira cada questão. Para corrigir o gabarito, clique na
            alternativa correta. Depois aprove para criar o quiz.
          </p>
          <p className="mt-2 text-sm text-slate-600">
            {preview.length}{" "}
            {preview.length === 1 ? "questão lida" : "questões lidas"} ·{" "}
            <strong className="text-green-700">
              {validQuestions.length} prontas para subir
            </strong>{" "}
            · {pendingReviewQuestions.length} pendentes de revisão de
            gabarito ·{" "}
            {preview.length -
              validQuestions.length -
              pendingReviewQuestions.length}{" "}
            com outro problema ou repetida. Pendente sem clique e questão com
            problema ficam de fora da subida.
          </p>

          <div className="mt-4 space-y-3">
            {preview.map((q) => {
              const blocked = q.errors.length > 0 || q.duplicateInQuiz;
              return (
                <article
                  key={q.index}
                  className={`rounded-2xl p-4 ring-1 ${
                    q.needsReview
                      ? "bg-amber-50 ring-amber-200"
                      : blocked
                        ? "bg-red-50 ring-red-100"
                        : "bg-slate-50 ring-slate-100"
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
                    <span className="text-[#0B1F3A]">Questão {q.index}</span>
                    {q.subject && (
                      <span className="rounded-full bg-white px-2 py-0.5 text-slate-600 ring-1 ring-slate-200">
                        {q.subject}
                      </span>
                    )}
                    {q.needsReview ? (
                      <span className="inline-flex items-center gap-1 text-amber-800">
                        <AlertTriangle className="h-3.5 w-3.5" /> Pendente de
                        revisão, não sobe
                      </span>
                    ) : blocked ? (
                      <span className="inline-flex items-center gap-1 text-red-700">
                        <AlertTriangle className="h-3.5 w-3.5" /> Não sobe
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-green-700">
                        <CheckCircle2 className="h-3.5 w-3.5" /> Pronta
                      </span>
                    )}
                  </div>
                  {editingIndex === q.index ? (
                    <div className="mt-2 space-y-2">
                      <textarea
                        value={q.statement}
                        rows={Math.min(8, Math.max(2, q.statement.split("\n").length))}
                        onChange={(e) =>
                          editQuestionText(q.index, {
                            statement: e.target.value,
                          })
                        }
                        className={`${inputClass} text-sm font-semibold`}
                        aria-label={`Editar enunciado da questão ${q.index}`}
                      />
                      {q.options.map((option, i) => (
                        <div key={i} className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => chooseCorrect(q.index, i)}
                            aria-pressed={i === q.correctIndex}
                            title="Clique para marcar como correta"
                            className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ring-1 ${
                              i === q.correctIndex
                                ? "bg-green-600 text-white ring-green-600"
                                : "bg-white text-slate-600 ring-slate-200 hover:ring-green-500"
                            }`}
                          >
                            {String.fromCharCode(65 + i)}
                            {i === q.correctIndex ? " ✓" : ""}
                          </button>
                          <Input
                            value={option}
                            onChange={(e) =>
                              editQuestionText(q.index, {
                                options: q.options.map((o, j) =>
                                  j === i ? e.target.value : o
                                ),
                              })
                            }
                            className="rounded-xl"
                            aria-label={`Editar alternativa ${String.fromCharCode(65 + i)} da questão ${q.index}`}
                          />
                        </div>
                      ))}
                      <textarea
                        value={q.explanation}
                        rows={2}
                        onChange={(e) =>
                          editQuestionText(q.index, {
                            explanation: e.target.value,
                          })
                        }
                        placeholder="Explicação, opcional"
                        className={`${inputClass} text-xs`}
                        aria-label={`Editar explicação da questão ${q.index}`}
                      />
                      <Button
                        size="sm"
                        variant="outline"
                        className="rounded-full"
                        onClick={() => setEditingIndex(null)}
                      >
                        Concluir edição
                      </Button>
                    </div>
                  ) : (
                    <>
                      <p className="mt-2 whitespace-pre-wrap text-sm font-semibold text-[#0B1F3A]">
                        {q.statement || "(pergunta vazia)"}
                      </p>
                      <ul className="mt-2 space-y-1 text-sm">
                        {q.options.map((option, i) => {
                          const isCorrect = i === q.correctIndex;
                          return (
                            <li key={i}>
                              <button
                                type="button"
                                onClick={() => chooseCorrect(q.index, i)}
                                aria-pressed={isCorrect}
                                title={
                                  isCorrect
                                    ? "Alternativa marcada como correta"
                                    : "Clique para marcar como correta"
                                }
                                className={`flex w-full items-start gap-2 whitespace-pre-wrap rounded-lg px-2 py-1.5 text-left transition ${
                                  isCorrect
                                    ? "bg-green-100 font-bold text-green-900 ring-1 ring-green-300"
                                    : "text-slate-600 ring-1 ring-transparent hover:bg-white hover:ring-green-300"
                                }`}
                              >
                                <span className="flex-1">
                                  {String.fromCharCode(65 + i)}) {option}
                                </span>
                                {isCorrect ? (
                                  <span className="shrink-0 rounded-full bg-green-600 px-2 py-0.5 text-[11px] font-bold text-white">
                                    ✓ correta
                                  </span>
                                ) : (
                                  <span className="shrink-0 text-[11px] font-semibold text-slate-400">
                                    clique se for a correta
                                  </span>
                                )}
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                      {q.explanation && (
                        <p className="mt-2 whitespace-pre-wrap text-xs text-slate-500">
                          Explicação: {q.explanation}
                        </p>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        className="mt-1 rounded-full px-2 text-xs font-semibold text-green-700 hover:bg-green-50"
                        onClick={() => setEditingIndex(q.index)}
                      >
                        Editar texto da questão
                      </Button>
                    </>
                  )}
                  {q.duplicateInQuiz && (
                    <p className="mt-2 text-xs font-semibold text-amber-700">
                      Já existe uma pergunta igual na prova destino. Fica de
                      fora para não duplicar.
                    </p>
                  )}
                  {q.errors.map((error) => (
                    <p
                      key={error}
                      className={`mt-1 text-xs font-semibold ${
                        q.needsReview ? "text-amber-800" : "text-red-700"
                      }`}
                    >
                      {error}
                    </p>
                  ))}
                </article>
              );
            })}
          </div>

          {importedQuizId ? (
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-1 text-sm font-bold text-green-700">
                <CheckCircle2 className="h-4 w-4" /> Importação concluída
              </span>
              <Button
                className="rounded-full bg-green-600 hover:bg-green-700"
                onClick={() => navigate(`/quiz/${importedQuizId}`)}
              >
                Abrir a prova
              </Button>
            </div>
          ) : (
            <Button
              className="mt-6 rounded-full bg-green-600 px-6 hover:bg-green-700"
              onClick={confirmImport}
              disabled={importing || validQuestions.length === 0}
            >
              <Upload className="mr-2 h-4 w-4" />
              {importing
                ? "Criando..."
                : destination === "new"
                  ? `Aprovar e criar o quiz com ${validQuestions.length} ${
                      validQuestions.length === 1 ? "questão" : "questões"
                    }`
                  : `Aprovar e subir ${validQuestions.length} ${
                      validQuestions.length === 1 ? "questão" : "questões"
                    }`}
            </Button>
          )}
        </section>
      )}
    </div>
  );
};

export default AdminImport;
