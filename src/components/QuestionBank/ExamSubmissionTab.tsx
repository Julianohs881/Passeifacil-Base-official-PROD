import { useCallback, useEffect, useRef, useState } from "react";
import {
  BadgeCheck,
  ChevronDown,
  CopyCheck,
  FileUp,
  Loader2,
  Send,
  Star,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/hooks/use-toast";
import {
  EXAM_POINTS_HINT,
  MAX_EXAM_FILES,
  MAX_EXAM_FILE_MB,
  MyExamSubmission,
  fetchKnownSubjects,
  fetchMyExamSubmissions,
  submitExam,
} from "@/lib/examSubmission";

/**
 * Mandar prova: o aluno só joga as fotos/PDF e diz matéria e faculdade.
 * Repetida o sistema reconhece sozinho, sem gastar revisão. Questão
 * nova aprovada entra no banco e rende pontos.
 */
export default function ExamSubmissionTab({ inModal = false, arquivoInicial }: { inModal?: boolean; arquivoInicial?: { name: string; type: string; dataUrl: string } }) {
  const { user } = useAuth();
  const { toast } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [subject, setSubject] = useState("");
  const [institution, setInstitution] = useState("");
  const [course, setCourse] = useState("");
  const [examYear, setExamYear] = useState("");
  const [notes, setNotes] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [sending, setSending] = useState(false);
  const [progress, setProgress] = useState("");
  const [rows, setRows] = useState<MyExamSubmission[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [knownSubjects, setKnownSubjects] = useState<string[]>([]);
  const [enviosAbertos, setEnviosAbertos] = useState(false);

  const load = useCallback(async () => {
    if (!user) return;
    const result = await fetchMyExamSubmissions();
    setRows(result.rows);
    setLoadError(result.error);
  }, [user]);

  useEffect(() => {
    void load();
    void fetchKnownSubjects().then(setKnownSubjects);
  }, [load]);

  // Arquivo jogado na entrada única da home já entra aqui.
  useEffect(() => {
    if (!arquivoInicial) return;
    let cancelled = false;
    (async () => {
      const blob = await (await fetch(arquivoInicial.dataUrl)).blob();
      if (cancelled) return;
      setFiles((current) => current.length ? current : [new File([blob], arquivoInicial.name, { type: arquivoInicial.type })]);
    })();
    return () => { cancelled = true; };
  }, [arquivoInicial]);

  const pickFiles = (list: FileList | null) => {
    if (!list) return;
    const accepted = Array.from(list).filter((file) => {
      const okType =
        file.type.startsWith("image/") || file.type === "application/pdf";
      const okSize = file.size <= MAX_EXAM_FILE_MB * 1024 * 1024;
      if (!okType || !okSize) {
        toast({
          title: "Arquivo fora do aceito",
          description: `${file.name}: foto ou PDF de até ${MAX_EXAM_FILE_MB} MB.`,
          variant: "destructive",
        });
      }
      return okType && okSize;
    });
    setFiles((current) =>
      [...current, ...accepted].slice(0, MAX_EXAM_FILES)
    );
  };

  const send = async () => {
    if (!user || sending) return;
    if (!subject.trim() || !institution.trim() || files.length === 0) {
      toast({
        title: "Falta pouquinho",
        description: "Matéria, faculdade e pelo menos uma foto ou PDF.",
        variant: "destructive",
      });
      return;
    }
    setSending(true);
    setProgress("Conferindo se já tem igual no banco...");
    const result = await submitExam({
      userId: user.id,
      subject,
      institution,
      course,
      examYear,
      notes,
      files,
      onProgress: setProgress,
    });
    setSending(false);
    setProgress("");
    if (!result.ok) {
      toast({
        title: "Não deu para enviar",
        description: result.error || "Tenta de novo em instantes.",
        variant: "destructive",
      });
      return;
    }
    toast({
      title: "Prova enviada 🎉",
      description:
        result.duplicadas > 0
          ? `${result.novas} nova(s) para revisão e ${result.duplicadas} repetida(s) que o sistema já reconheceu.`
          : `${result.novas} arquivo(s) na fila de revisão. Aprovou, ganhou ${EXAM_POINTS_HINT} pts por questão nova.`,
    });
    setFiles([]);
    setNotes("");
    void load();
  };

  if (!user) return null;

  return (
    <div className="space-y-6 font-sans">
      <section
        className={
          inModal
            ? "rounded-3xl border-2 border-[#d7ffb8] bg-[#f7fff0] p-4 shadow-[0_4px_0_#d7ffb8] sm:p-5"
            : "rounded-3xl border-2 border-[#d7ffb8] bg-[#f7fff0] p-5 shadow-[0_4px_0_#d7ffb8] sm:p-6"
        }
      >
        {!inModal && (
          <>
            <h2 className="flex items-center gap-2 font-display text-2xl font-black lowercase text-[#58cc02]">
              <FileUp className="h-6 w-6" /> mandar prova
            </h2>
            <p className="mt-1 text-sm font-semibold text-[#777]">
              Foto ou PDF vira treino para a turma.
            </p>
          </>
        )}

        <p className={`${inModal ? "" : "mt-3 "}flex items-center gap-1.5 text-xs font-bold text-[#777]`}>
          <Star className="h-4 w-4 fill-[#ffc800] text-[#ffc800]" />
          Questão nova aprovada rende {EXAM_POINTS_HINT} pontos.
        </p>

        <input
          ref={fileRef}
          type="file"
          accept="image/*,application/pdf"
          multiple
          className="hidden"
          onChange={(e) => {
            pickFiles(e.target.files);
            e.target.value = "";
          }}
        />
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="mt-3 flex w-full flex-col items-center gap-1.5 rounded-3xl border-2 border-dashed border-[#58cc02] bg-white px-4 py-6 text-center shadow-[0_4px_0_#d7ffb8] transition hover:bg-[#f7fff0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#58cc02] focus-visible:ring-offset-2"
        >
          <FileUp className="h-8 w-8 text-[#58cc02]" />
          <span className="font-display text-base font-black text-[#4b4b4b]">
            Toque para escolher foto ou PDF
          </span>
          <span className="text-xs font-semibold text-[#777]">
            Até {MAX_EXAM_FILES} arquivos · {MAX_EXAM_FILE_MB} MB cada
          </span>
        </button>

        {files.length > 0 && (
          <ul className="mt-3 space-y-2">
            {files.map((file, index) => (
              <li
                key={`${file.name}-${index}`}
                className="flex items-center gap-2 rounded-2xl border-2 border-[#e5e5e5] bg-white px-3 py-2 text-sm"
              >
                <span className="min-w-0 flex-1 truncate font-bold text-[#4b4b4b]">
                  {file.name}
                </span>
                <span className="text-xs font-semibold text-[#999]">
                  {(file.size / 1024 / 1024).toFixed(1)} MB
                </span>
                <button
                  type="button"
                  aria-label={`Tirar ${file.name}`}
                  onClick={() =>
                    setFiles((current) =>
                      current.filter((_, i) => i !== index)
                    )
                  }
                  className="rounded-full p-1 text-[#999] hover:bg-red-50 hover:text-red-600"
                >
                  <X className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        )}

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-extrabold text-[#4b4b4b]">
            Matéria *
            <Input
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Ex.: Dietoterapia"
              list="materias-conhecidas"
              className="mt-1 h-12 rounded-2xl border-2 border-[#e5e5e5] bg-white font-semibold shadow-[0_3px_0_#e5e5e5]"
            />
            <datalist id="materias-conhecidas">
              {knownSubjects.map((known) => (
                <option key={known} value={known} />
              ))}
            </datalist>
          </label>
          <label className="text-sm font-extrabold text-[#4b4b4b]">
            Faculdade *
            <Input
              value={institution}
              onChange={(e) => setInstitution(e.target.value)}
              placeholder="Ex.: UniCesumar"
              className="mt-1 h-12 rounded-2xl border-2 border-[#e5e5e5] bg-white font-semibold shadow-[0_3px_0_#e5e5e5]"
            />
          </label>
        </div>

        <details className="group mt-3 rounded-2xl border-2 border-[#e5e5e5] bg-white px-4 py-3 shadow-[0_3px_0_#e5e5e5]">
          <summary className="cursor-pointer list-none font-display text-sm font-black text-[#4b4b4b] marker:hidden">
            Mais detalhes <span className="font-sans text-xs font-bold text-[#999]">(opcional)</span>
          </summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="text-sm font-extrabold text-[#4b4b4b]">
              Curso
              <Input
                value={course}
                onChange={(e) => setCourse(e.target.value)}
                placeholder="Ex.: Nutrição"
                className="mt-1 h-12 rounded-2xl border-2 border-[#e5e5e5] bg-white font-semibold"
              />
            </label>
            <label className="text-sm font-extrabold text-[#4b4b4b]">
              Ano da prova
              <Input
                value={examYear}
                onChange={(e) =>
                  setExamYear(e.target.value.replace(/\D/g, "").slice(0, 4))
                }
                placeholder="2026"
                inputMode="numeric"
                className="mt-1 h-12 rounded-2xl border-2 border-[#e5e5e5] bg-white font-semibold"
              />
            </label>
          </div>
          <label className="mt-3 block text-sm font-extrabold text-[#4b4b4b]">
            Recado para a revisão
            <Input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ex.: prova do 2º bimestre, gabarito no fim"
              className="mt-1 h-12 rounded-2xl border-2 border-[#e5e5e5] bg-white font-semibold"
            />
          </label>
        </details>

        <details className="mt-3 px-1">
          <summary className="cursor-pointer list-none text-sm font-black text-[#46a302] marker:hidden">
            Como funciona
          </summary>
          <div className="mt-2 space-y-1.5 text-sm font-semibold leading-relaxed text-[#777]">
            <p>A prova cai na fila de aprovação e só entra no banco depois que a equipe conferir.</p>
            <p>Foto cortada ou faltando alternativa pode mandar: a gente aproveita o que dá para estudar.</p>
            <p>Questão repetida o sistema reconhece. Se mandar uma versão mais completa depois, ela melhora a que já está no banco.</p>
            <p>Matéria nova pode mandar também. Ela aparece para treinar depois da aprovação.</p>
          </div>
        </details>

        <Button
          onClick={send}
          disabled={sending}
          className="mt-4 h-12 w-full rounded-2xl bg-[#58cc02] font-display text-base font-black uppercase tracking-wide text-white shadow-[0_4px_0_#46a302] transition hover:bg-[#61e002] active:translate-y-0.5 active:shadow-[0_2px_0_#46a302] sm:w-auto sm:px-8"
        >
          {sending ? (
            <Loader2 className="mr-2 h-5 w-5 animate-spin" />
          ) : (
            <Send className="mr-2 h-5 w-5" />
          )}
          {sending ? progress || "Enviando..." : "Mandar prova"}
        </Button>
      </section>

      <section>
        <button
          type="button"
          onClick={() => setEnviosAbertos((aberto) => !aberto)}
          aria-expanded={enviosAbertos}
          className="flex w-full items-center gap-2 text-left"
        >
          <h3 className="font-display text-lg font-extrabold text-[#0B1F3A]">
            Meus envios
          </h3>
          {rows.length > 0 && (
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-bold text-slate-600">
              {rows.length}
            </span>
          )}
          <ChevronDown
            className={`ml-auto h-5 w-5 text-slate-400 transition-transform ${enviosAbertos ? "rotate-180" : ""}`}
          />
        </button>
        {enviosAbertos && (
          <>
        {loadError && (
          <p className="mt-2 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-800">
            Envio novo ainda não liberado nesta versão. Tenta mais tarde.
          </p>
        )}
        {!loadError && rows.length === 0 && (
          <p className="mt-2 text-sm text-slate-500">
            Nada enviado ainda. A primeira prova aprovada já rende pontos.
          </p>
        )}
        <div className="mt-3 space-y-3">
          {rows.map((row) => (
            <article
              key={row.id}
              className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm"
            >
              <div className="flex flex-wrap items-center gap-2">
                <strong className="text-[#0B1F3A]">{row.subject}</strong>
                <span className="text-sm text-slate-500">
                  {row.institution}
                  {row.course ? ` · ${row.course}` : ""}
                  {row.exam_year ? ` · ${row.exam_year}` : ""}
                </span>
                <span className="ml-auto text-xs text-slate-400">
                  {new Date(row.created_at).toLocaleDateString("pt-BR")}
                </span>
              </div>
              <div className="mt-3 flex flex-wrap gap-2 text-xs font-bold">
                <span className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-600">
                  {row.total} arquivo(s)
                </span>
                {row.pendentes > 0 && (
                  <span className="rounded-full bg-amber-100 px-2.5 py-1 text-amber-800">
                    {row.pendentes} aguardando revisão
                  </span>
                )}
                {row.aprovadas > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-green-100 px-2.5 py-1 text-green-800">
                    <BadgeCheck className="h-3.5 w-3.5" /> {row.aprovadas}{" "}
                    no banco
                  </span>
                )}
                {row.duplicadas > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-slate-600">
                    <CopyCheck className="h-3.5 w-3.5" /> {row.duplicadas}{" "}
                    repetida(s)
                  </span>
                )}
                {row.rejeitadas > 0 && (
                  <span className="rounded-full bg-red-50 px-2.5 py-1 text-red-700">
                    {row.rejeitadas} não aproveitada(s)
                  </span>
                )}
                {row.points > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-yellow-100 px-2.5 py-1 text-yellow-800">
                    <Star className="h-3.5 w-3.5" /> +{row.points} pts
                  </span>
                )}
              </div>
            </article>
          ))}
        </div>
          </>
        )}
      </section>
    </div>
  );
}
