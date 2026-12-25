import { useCallback, useEffect, useRef, useState } from "react";
import {
  BadgeCheck,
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
 * Mandar questão: o aluno só joga as fotos/PDF e diz matéria e faculdade.
 * Repetida o sistema reconhece sozinho, sem gastar revisão. Questão
 * nova aprovada entra no banco e rende pontos.
 */
export default function ExamSubmissionTab({ inModal = false }: { inModal?: boolean }) {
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
      title: "Questão enviada 🎉",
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
    <div className="space-y-6">
      <section
        className={
          inModal
            ? "rounded-3xl border border-green-200 bg-gradient-to-r from-green-50 to-emerald-50 p-4 sm:p-5"
            : "rounded-3xl border border-green-200 bg-gradient-to-r from-green-50 to-emerald-50 p-5 sm:p-6"
        }
      >
        {!inModal && (
          <h2 className="flex items-center gap-2 font-display text-xl font-extrabold text-[#0B1F3A]">
            <FileUp className="h-6 w-6 text-green-700" /> Mandar questão
          </h2>
        )}
        <p className={`${inModal ? "" : "mt-2 "}max-w-2xl text-sm text-slate-600`}>
          Joga as fotos ou o PDF da prova da sua faculdade, mesmo se a foto
          estiver cortada ou faltando alternativa: a gente aproveita o que dá
          para estudar. Se você mandar a mesma questão mais completa depois,
          ela melhora a que já está no banco. Questão nova ou versão mais
          completa aprovada rende{" "}
          <strong className="text-green-700">
            {EXAM_POINTS_HINT} pontos
          </strong>{" "}
          por questão.
        </p>

        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-bold text-[#0B1F3A]">
            Matéria *
            <Input
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Ex.: Dietoterapia"
              list="materias-conhecidas"
              className="mt-1 bg-white"
            />
            <datalist id="materias-conhecidas">
              {knownSubjects.map((known) => (
                <option key={known} value={known} />
              ))}
            </datalist>
            <span className="mt-1 block text-xs font-normal text-slate-500">
              Escolhe da lista se a matéria já existe. Matéria nova pode
              mandar também: ela só aparece para treinar depois da aprovação.
            </span>
          </label>
          <label className="text-sm font-bold text-[#0B1F3A]">
            Faculdade *
            <Input
              value={institution}
              onChange={(e) => setInstitution(e.target.value)}
              placeholder="Ex.: UniCesumar"
              className="mt-1 bg-white"
            />
          </label>
          <label className="text-sm font-bold text-[#0B1F3A]">
            Curso
            <Input
              value={course}
              onChange={(e) => setCourse(e.target.value)}
              placeholder="Ex.: Nutrição"
              className="mt-1 bg-white"
            />
          </label>
          <label className="text-sm font-bold text-[#0B1F3A]">
            Ano da prova
            <Input
              value={examYear}
              onChange={(e) =>
                setExamYear(e.target.value.replace(/\D/g, "").slice(0, 4))
              }
              placeholder="2026"
              inputMode="numeric"
              className="mt-1 bg-white"
            />
          </label>
        </div>

        <label className="mt-3 block text-sm font-bold text-[#0B1F3A]">
          Recado para a revisão
          <Input
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Ex.: prova do 2º bimestre, gabarito no fim"
            className="mt-1 bg-white"
          />
        </label>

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
          className="mt-4 flex w-full flex-col items-center gap-2 rounded-3xl border-2 border-dashed border-green-300 bg-white px-4 py-8 text-center transition hover:border-green-500"
        >
          <FileUp className="h-8 w-8 text-green-700" />
          <span className="font-extrabold text-[#0B1F3A]">
            Toque para escolher fotos ou PDF
          </span>
          <span className="text-xs text-slate-500">
            Até {MAX_EXAM_FILES} arquivos, {MAX_EXAM_FILE_MB} MB cada. Uma
            foto por questão ajuda a aprovar mais rápido.
          </span>
        </button>

        {files.length > 0 && (
          <ul className="mt-3 space-y-2">
            {files.map((file, index) => (
              <li
                key={`${file.name}-${index}`}
                className="flex items-center gap-2 rounded-2xl bg-white px-3 py-2 text-sm shadow-sm"
              >
                <span className="min-w-0 flex-1 truncate font-semibold text-[#0B1F3A]">
                  {file.name}
                </span>
                <span className="text-xs text-slate-400">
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
                  className="rounded-full p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                >
                  <X className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        )}

        <Button
          onClick={send}
          disabled={sending}
          className="mt-4 h-12 w-full rounded-full bg-green-600 text-base font-extrabold text-white hover:bg-green-700 sm:w-auto sm:px-8"
        >
          {sending ? (
            <Loader2 className="mr-2 h-5 w-5 animate-spin" />
          ) : (
            <Send className="mr-2 h-5 w-5" />
          )}
          {sending ? progress || "Enviando..." : "Mandar questão"}
        </Button>
      </section>

      <section>
        <h3 className="font-display text-lg font-extrabold text-[#0B1F3A]">
          Meus envios
        </h3>
        {loadError && (
          <p className="mt-2 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-800">
            Envio novo ainda não liberado nesta versão. Tenta mais tarde.
          </p>
        )}
        {!loadError && rows.length === 0 && (
          <p className="mt-2 text-sm text-slate-500">
            Nada enviado ainda. A primeira questão aprovada já rende pontos.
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
      </section>
    </div>
  );
}
