import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { ArrowLeft, Crown, History, Search, ShieldCheck, Trash2, UserCog, UserPlus } from "lucide-react";
import {
  AdminProfileResult,
  ModerationLogEntry,
  Specialist,
  adminSearchProfiles,
  fetchModerationLog,
  fetchQuestions,
  relativeTime,
  fetchSpecialists,
  grantSpecialist,
  isCommunityAdmin,
  revokeSpecialist,
} from "@/components/Community/communityApi";
import { AuthorAvatar, SpecialistSeal } from "@/components/Community/AuthorBadges";
import {
  AppAdmin,
  fetchAppAdmins,
  grantAppAdmin,
  revokeAppAdmin,
} from "@/lib/appAdmin";

/**
 * Painel do Juliano: título de Especialista e acesso de administrador.
 * Só ele concede ou remove os dois, mesmo existindo outros admins com
 * acesso total. A tela só aparece para o e-mail dele, mas a proteção de
 * verdade está no banco: policies e funções exigem o e-mail do dono.
 */
const CommunityAdmin = () => {
  const { user, isAdmin, isOwner } = useAuth();
  const { toast } = useToast();
  const admin = isAdmin || isOwner || isCommunityAdmin(user?.email);

  const [term, setTerm] = useState("");
  const [results, setResults] = useState<AdminProfileResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);
  const [selected, setSelected] = useState<AdminProfileResult | null>(null);
  const [subject, setSubject] = useState("");
  const [knownSubjects, setKnownSubjects] = useState<string[]>([]);
  const [specialists, setSpecialists] = useState<Specialist[]>([]);
  const [loadingSpecialists, setLoadingSpecialists] = useState(true);
  const [moderationLog, setModerationLog] = useState<ModerationLogEntry[] | null>(null);
  const [loadingLog, setLoadingLog] = useState(true);
  const [saving, setSaving] = useState(false);
  const [admins, setAdmins] = useState<AppAdmin[] | null>(null);
  const [adminsError, setAdminsError] = useState<"missing" | "other" | null>(null);
  const [loadingAdmins, setLoadingAdmins] = useState(true);
  const [savingAdmin, setSavingAdmin] = useState(false);

  const loadSpecialists = async () => {
    setLoadingSpecialists(true);
    setSpecialists(await fetchSpecialists());
    setLoadingSpecialists(false);
  };

  const loadAdmins = async () => {
    setLoadingAdmins(true);
    const result = await fetchAppAdmins();
    setAdmins(result.admins);
    setAdminsError(result.errorKind);
    setLoadingAdmins(false);
  };

  useEffect(() => {
    if (!admin) return;
    loadSpecialists();
    // A lista de administradores é só do dono (trava no banco). Admin
    // que não é dono não chama a função, para não ver erro na tela.
    if (isOwner) loadAdmins();
    else setLoadingAdmins(false);
    fetchModerationLog(50).then((log) => {
      setModerationLog(log);
      setLoadingLog(false);
    });
    fetchQuestions().then((questions) => {
      if (questions) {
        setKnownSubjects(
          [...new Set(questions.map((q) => q.subject).filter(Boolean))].sort()
        );
      }
    });
  }, [admin, isOwner]);

  const subjectsForSelected = useMemo(
    () =>
      selected
        ? specialists.filter((s) => s.user_id === selected.id).map((s) => s.subject)
        : [],
    [selected, specialists]
  );

  if (!admin) {
    return (
      <div className="container max-w-3xl py-12">
        <div className="rounded-3xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center">
          <ShieldCheck className="mx-auto mb-4 h-10 w-10 text-slate-300" />
          <h1 className="font-display text-2xl font-extrabold text-[#0B1F3A]">
            Área restrita
          </h1>
          <p className="mt-2 text-sm text-slate-500">
            Este painel é só para a administração da Comunidade.
          </p>
          <Button asChild className="mt-5 rounded-full bg-green-600 font-bold text-white hover:bg-green-700">
            <Link to="/explore?aba=perguntas">Voltar para a Comunidade</Link>
          </Button>
        </div>
      </div>
    );
  }

  const handleSearch = async () => {
    if (term.trim().length < 2) {
      toast({ title: "Digite pelo menos 2 letras", description: "Busque por nome ou e-mail do aluno." });
      return;
    }
    setSearching(true);
    const found = await adminSearchProfiles(term);
    setSearching(false);
    setSearched(true);
    if (found === null) {
      toast({
        title: "Busca indisponível",
        description: "A migration da Comunidade v2 ainda não foi aplicada neste ambiente.",
        variant: "destructive",
      });
      setResults([]);
      return;
    }
    setResults(found);
  };

  const handleGrant = async () => {
    if (!selected || !user) return;
    if (subject.trim().length < 2) {
      toast({ title: "Informe a matéria", description: "O título de Especialista é por matéria." });
      return;
    }
    setSaving(true);
    const ok = await grantSpecialist({
      userId: selected.id,
      subject,
      grantedBy: user.id,
    });
    setSaving(false);
    if (!ok) {
      toast({
        title: "Não foi possível conceder",
        description: "Confira se a migration foi aplicada e tente de novo.",
        variant: "destructive",
      });
      return;
    }
    toast({
      title: `${selected.name} agora é Especialista em ${subject.trim()}`,
      description: "O selo dourado já aparece nas conversas dessa matéria.",
    });
    setSubject("");
    loadSpecialists();
  };

  const handleGrantAdmin = async () => {
    if (!selected) return;
    setSavingAdmin(true);
    const ok = await grantAppAdmin(selected.id);
    setSavingAdmin(false);
    if (!ok) {
      toast({
        title: "Não foi possível conceder",
        description: "Confira se a atualização de administradores foi aplicada e tente de novo.",
        variant: "destructive",
      });
      return;
    }
    toast({
      title: `${selected.name} agora é administrador`,
      description: "Acesso total a todas as funções, sem pagar assinatura.",
    });
    loadAdmins();
  };

  const handleRevokeAdmin = async (appAdmin: AppAdmin) => {
    const ok = await revokeAppAdmin(appAdmin.user_id);
    if (!ok) {
      toast({ title: "Não foi possível remover", variant: "destructive" });
      return;
    }
    toast({
      title: "Acesso de administrador removido",
      description: `${appAdmin.name} voltou ao plano normal dele.`,
    });
    loadAdmins();
  };

  const handleRevoke = async (specialist: Specialist) => {
    const ok = await revokeSpecialist({
      userId: specialist.user_id,
      subject: specialist.subject,
    });
    if (!ok) {
      toast({ title: "Não foi possível remover", variant: "destructive" });
      return;
    }
    toast({
      title: "Título removido",
      description: `${specialist.authorName} não é mais Especialista em ${specialist.subject}.`,
    });
    loadSpecialists();
  };

  return (
    <div className="container max-w-4xl py-8 sm:py-12">
      <Button asChild variant="ghost" className="mb-5 rounded-full font-bold text-[#0B1F3A] hover:bg-green-50">
        <Link to="/explore?aba=perguntas">
          <ArrowLeft className="mr-2 h-4 w-4" /> Comunidade
        </Link>
      </Button>

      <div className="flex items-center gap-3">
        <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-100 text-amber-600">
          <Crown className="h-6 w-6" />
        </span>
        <div>
          <h1 className="font-display text-3xl font-extrabold text-[#0B1F3A]">
            {isOwner ? "Especialistas e administradores" : "Especialistas"}
          </h1>
          <p className="text-sm text-slate-500">
            {isOwner ? "Só você concede ou remove título de Especialista e acesso de administrador. Administrador tem acesso total, sem pagar assinatura." : "Título de Especialista por matéria na Comunidade."}
          </p>
        </div>
      </div>

      <section className="mt-8 rounded-3xl border border-slate-200/80 bg-white p-6 shadow-[0_2px_10px_rgba(11,31,58,0.05)]">
        <h2 className="flex items-center gap-2 font-display text-lg font-extrabold text-[#0B1F3A]">
          <UserPlus className="h-5 w-5 text-green-600" /> Conceder título
        </h2>
        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <Search className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
            <Input
              placeholder="Buscar aluno por nome ou e-mail"
              value={term}
              onChange={(e) => setTerm(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleSearch()}
              className="h-12 rounded-full pl-12"
            />
          </div>
          <Button
            onClick={handleSearch}
            disabled={searching}
            className="h-12 rounded-full bg-[#0B1F3A] px-6 font-bold text-white hover:bg-[#14305c]"
          >
            {searching ? "Buscando..." : "Buscar"}
          </Button>
        </div>

        {searched && results.length === 0 && (
          <p className="mt-4 text-sm text-slate-500">Nenhum aluno encontrado com esse termo.</p>
        )}

        {results.length > 0 && (
          <ul className="mt-4 space-y-2">
            {results.map((profile) => (
              <li key={profile.id}>
                <button
                  onClick={() => setSelected(profile)}
                  className={`flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-left ring-1 transition-colors ${
                    selected?.id === profile.id
                      ? "bg-green-50 ring-green-400"
                      : "bg-slate-50 ring-slate-100 hover:bg-green-50"
                  }`}
                >
                  <AuthorAvatar name={profile.name || "Aluno"} avatar={profile.avatar_url} />
                  <span className="min-w-0">
                    <span className="block truncate font-extrabold text-[#0B1F3A]">
                      {profile.name || "Aluno"}
                    </span>
                    <span className="block truncate text-sm text-slate-500">{profile.email}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}

        {selected && (
          <div className="mt-5 rounded-2xl bg-amber-50 p-4 ring-1 ring-amber-200">
            <p className="text-sm font-bold text-[#0B1F3A]">
              Dar título para {selected.name || "Aluno"}
            </p>
            {subjectsForSelected.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {subjectsForSelected.map((s) => (
                  <SpecialistSeal key={s} subject={s} />
                ))}
              </div>
            )}
            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <Input
                placeholder="Matéria, ex.: Anatomia"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                list="community-subjects"
                className="h-12 flex-1 rounded-full bg-white"
              />
              <datalist id="community-subjects">
                {knownSubjects.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
              <Button
                onClick={handleGrant}
                disabled={saving}
                className="h-12 rounded-full bg-amber-500 px-6 font-bold text-white hover:bg-amber-600"
              >
                <Crown className="mr-2 h-4 w-4" />
                {saving ? "Concedendo..." : "Dar título de Especialista"}
              </Button>
            </div>
            {isOwner && (
            <div className="mt-3 flex flex-col gap-2 border-t border-amber-200 pt-3 sm:flex-row sm:items-center">
              <p className="flex-1 text-sm text-slate-600">
                Acesso total a todas as funções, sem assinatura, para quem você confia.
              </p>
              <Button
                onClick={handleGrantAdmin}
                disabled={savingAdmin}
                className="h-12 shrink-0 rounded-full bg-[#0B1F3A] px-6 font-bold text-white hover:bg-[#14305c]"
              >
                <UserCog className="mr-2 h-4 w-4" />
                {savingAdmin ? "Concedendo..." : "Dar acesso de administrador"}
              </Button>
            </div>
            )}
          </div>
        )}
      </section>

      <section className="mt-6 rounded-3xl border border-slate-200/80 bg-white p-6 shadow-[0_2px_10px_rgba(11,31,58,0.05)]">
        <h2 className="font-display text-lg font-extrabold text-[#0B1F3A]">
          Especialistas atuais ({specialists.length})
        </h2>
        {loadingSpecialists ? (
          <div className="mt-4 space-y-2">
            <Skeleton className="h-14 rounded-2xl" />
            <Skeleton className="h-14 rounded-2xl" />
          </div>
        ) : specialists.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">
            Nenhum especialista ainda. Conceda o primeiro título acima ou aguarde um aluno bater o
            critério automático e aceitar o convite.
          </p>
        ) : (
          <ul className="mt-4 space-y-2">
            {specialists.map((specialist) => (
              <li
                key={`${specialist.user_id}-${specialist.subject}`}
                className="flex items-center gap-3 rounded-2xl bg-slate-50 px-4 py-3"
              >
                <AuthorAvatar
                  name={specialist.authorName || "Aluno"}
                  avatar={specialist.authorAvatar}
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-extrabold text-[#0B1F3A]">
                    {specialist.authorName}
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    <SpecialistSeal subject={specialist.subject} />
                    <span className="text-xs font-semibold text-slate-400">
                      {specialist.source === "automatic" ? "convite automático" : "concedido por você"}
                    </span>
                  </div>
                </div>
                <Button
                  variant="ghost"
                  onClick={() => handleRevoke(specialist)}
                  className="shrink-0 rounded-full font-bold text-rose-600 hover:bg-rose-50"
                >
                  <Trash2 className="mr-1.5 h-4 w-4" /> Remover
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>
      {isOwner && (
      <section className="mt-6 rounded-3xl border border-slate-200/80 bg-white p-6 shadow-[0_2px_10px_rgba(11,31,58,0.05)]">
        <h2 className="flex items-center gap-2 font-display text-lg font-extrabold text-[#0B1F3A]">
          <ShieldCheck className="h-5 w-5 text-green-600" /> Administradores
        </h2>
        <p className="mt-1 text-sm text-slate-500">
          Acesso total a todas as funções, sem pagar assinatura. Busque o aluno acima para
          conceder. Só você gerencia esta lista, e o seu acesso é permanente.
        </p>
        {loadingAdmins ? (
          <div className="mt-4 space-y-2">
            <Skeleton className="h-14 rounded-2xl" />
            <Skeleton className="h-14 rounded-2xl" />
          </div>
        ) : admins === null ? (
          <p className="mt-3 text-sm text-slate-500">
            {adminsError === "missing"
              ? "Lista indisponível: a atualização de administradores ainda não foi aplicada neste ambiente. O seu acesso total já vale pelo seu e-mail."
              : "Não foi possível carregar a lista de administradores agora. Recarregue a página para tentar de novo. O seu acesso total continua valendo pelo seu e-mail."}
          </p>
        ) : (
          <ul className="mt-4 space-y-2">
            {admins.map((appAdmin) => (
              <li
                key={appAdmin.user_id}
                className="flex items-center gap-3 rounded-2xl bg-slate-50 px-4 py-3"
              >
                <AuthorAvatar name={appAdmin.name || "Aluno"} avatar={appAdmin.avatar_url} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-extrabold text-[#0B1F3A]">{appAdmin.name}</p>
                  <p className="truncate text-sm text-slate-500">{appAdmin.email}</p>
                  <p className="mt-0.5 text-xs font-semibold text-slate-400">
                    {appAdmin.is_owner
                      ? "Dono, acesso permanente"
                      : `Concedido por ${appAdmin.granted_by_name || "você"}${
                          appAdmin.created_at ? ` ${relativeTime(appAdmin.created_at)}` : ""
                        }`}
                  </p>
                </div>
                {appAdmin.is_owner ? (
                  <span className="flex shrink-0 items-center gap-1.5 rounded-full bg-green-100 px-3 py-1.5 text-xs font-extrabold text-green-700">
                    <ShieldCheck className="h-3.5 w-3.5" /> Permanente
                  </span>
                ) : (
                  <Button
                    variant="ghost"
                    onClick={() => handleRevokeAdmin(appAdmin)}
                    className="shrink-0 rounded-full font-bold text-rose-600 hover:bg-rose-50"
                  >
                    <Trash2 className="mr-1.5 h-4 w-4" /> Remover
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      )}
      <section className="mt-6 rounded-3xl border border-slate-200/80 bg-white p-6 shadow-[0_2px_10px_rgba(11,31,58,0.05)]">
        <h2 className="flex items-center gap-2 font-display text-lg font-extrabold text-[#0B1F3A]">
          <History className="h-5 w-5 text-green-600" /> Histórico de moderação
        </h2>
        <p className="mt-1 text-sm text-slate-500">
          Tudo que especialistas e a administração editaram ou excluíram de outros alunos.
        </p>
        {loadingLog ? (
          <div className="mt-4 space-y-2">
            <Skeleton className="h-12 rounded-2xl" />
            <Skeleton className="h-12 rounded-2xl" />
          </div>
        ) : moderationLog === null ? (
          <p className="mt-3 text-sm text-slate-500">
            Histórico indisponível: a atualização de poderes do especialista ainda não foi
            aplicada neste ambiente.
          </p>
        ) : moderationLog.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">
            Nenhuma ação de moderação registrada ainda.
          </p>
        ) : (
          <ul className="mt-4 space-y-2">
            {moderationLog.map((entry) => {
              const targetLabel =
                entry.target_type === "question"
                  ? "pergunta"
                  : entry.target_type === "answer"
                    ? "resposta"
                    : entry.target_type === "activity"
                      ? "atividade"
                      : "prova";
              const title =
                (entry.details?.title_after as string) ||
                (entry.details?.title as string) ||
                "";
              return (
                <li
                  key={entry.id}
                  className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-2xl bg-slate-50 px-4 py-3 text-sm"
                >
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold ${
                      entry.action === "delete"
                        ? "bg-rose-100 text-rose-700"
                        : "bg-green-100 text-green-700"
                    }`}
                  >
                    {entry.action === "delete" ? "Excluiu" : "Editou"}
                  </span>
                  <span className="font-bold text-[#0B1F3A]">{entry.actor_name}</span>
                  <span className="text-slate-600">
                    {targetLabel}
                    {title ? `: "${title}"` : ""}
                    {entry.subject ? ` em ${entry.subject}` : ""}
                  </span>
                  <span className="ml-auto text-xs text-slate-400">
                    {relativeTime(entry.created_at)}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
};

export default CommunityAdmin;
