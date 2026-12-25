import { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Crown, Flame, ShieldCheck } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import PointsCard from "./PointsCard";
import {
  Specialist,
  UserCommunityStats,
  badgesForStats,
  emptyStats,
  fetchEditorRoles,
  fetchHelpStreak,
  fetchSpecialists,
  fetchUsersStats,
} from "./communityApi";

export function initials(name: string): string {
  const parts = (name || "Aluno").trim().split(/\s+/);
  return ((parts[0]?.[0] || "A") + (parts[1]?.[0] || "")).toUpperCase();
}

export function AuthorAvatar({
  name,
  avatar,
  size = "md",
}: {
  name: string;
  avatar?: string | null;
  size?: "sm" | "md" | "lg";
}) {
  const cls =
    size === "lg"
      ? "h-16 w-16 text-xl"
      : size === "sm"
        ? "h-8 w-8 text-xs"
        : "h-10 w-10 text-sm";
  if (avatar) {
    return (
      <img
        src={avatar}
        alt={name}
        className={`${cls} shrink-0 rounded-full object-cover ring-2 ring-green-100`}
      />
    );
  }
  return (
    <span
      className={`${cls} flex shrink-0 items-center justify-center rounded-full bg-[#0B1F3A] font-extrabold text-white ring-2 ring-green-100`}
    >
      {initials(name)}
    </span>
  );
}

/** Equipe do Passei Fácil: dono é Admin, quem ele nomeou (luan) é Editor. */
export function EditorSeal({ role }: { role?: "admin" | "editor" | null }) {
  if (!role) return null;
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-[#0B1F3A] px-2 py-0.5 text-[11px] font-extrabold text-white ring-1 ring-[#0B1F3A]">
      <ShieldCheck className="h-3 w-3" /> {role === "admin" ? "Admin" : "Editor"}
    </span>
  );
}

export function SpecialistSeal({ subject }: { subject: string }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-extrabold text-amber-800 ring-1 ring-amber-300">
      <Crown className="h-3 w-3" /> Especialista em {subject}
    </span>
  );
}

/** Selo dourado na resposta de quem é especialista da matéria da pergunta. */
export function AnsweredBySpecialistSeal() {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-400 px-3 py-1 text-xs font-extrabold text-[#0B1F3A] ring-1 ring-amber-500">
      <Crown className="h-3.5 w-3.5" /> Respondida por especialista
    </span>
  );
}

export function BadgeChips({ stats, max = 3 }: { stats: UserCommunityStats; max?: number }) {
  const badges = badgesForStats(stats).slice(0, max);
  if (badges.length === 0) return null;
  return (
    <span className="inline-flex flex-wrap gap-1">
      {badges.map((badge) => (
        <span
          key={badge.id}
          title={badge.description}
          className="inline-flex items-center gap-1 rounded-full bg-green-50 px-2 py-0.5 text-[11px] font-bold text-green-800 ring-1 ring-green-200"
        >
          <span aria-hidden>{badge.emoji}</span> {badge.label}
        </span>
      ))}
    </span>
  );
}

/** Perfil simples do aluno na Comunidade: conquistas e contagens. */
export function AuthorProfileDialog({
  userId,
  name,
  avatar,
  open,
  onOpenChange,
}: {
  userId: string | null;
  name: string;
  avatar?: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { user } = useAuth();
  const [stats, setStats] = useState<UserCommunityStats>(emptyStats());
  const [specialistSubjects, setSpecialistSubjects] = useState<string[]>([]);
  const [editorRole, setEditorRole] = useState<"admin" | "editor" | null>(null);
  const [helpStreak, setHelpStreak] = useState(0);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open || !userId) return;
    setLoading(true);
    Promise.all([
      fetchUsersStats([userId]),
      fetchSpecialists(),
      fetchEditorRoles([userId]),
      fetchHelpStreak(userId),
    ]).then(([statsMap, specialists, roles, streak]) => {
      setStats(statsMap[userId] || emptyStats());
      setSpecialistSubjects(
        specialists.filter((s: Specialist) => s.user_id === userId).map((s) => s.subject)
      );
      setEditorRole(roles[userId] || null);
      setHelpStreak(streak?.current_streak || 0);
      setLoading(false);
    });
  }, [open, userId]);

  const badges = badgesForStats(stats);
  const totalVotes = stats.trustReceived + stats.distrustReceived;
  const trustPercent =
    totalVotes > 0 ? Math.round((stats.trustReceived / totalVotes) * 100) : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-3xl sm:max-w-md">
        <DialogHeader>
          <div className="flex items-center gap-3">
            <AuthorAvatar name={name} avatar={avatar} size="lg" />
            <div className="min-w-0 text-left">
              <DialogTitle className="truncate font-display text-xl font-extrabold text-[#0B1F3A]">
                {name}
              </DialogTitle>
              <DialogDescription>Perfil na Comunidade Passei Fácil</DialogDescription>
              <span className="mt-1 flex flex-wrap gap-1.5">
                <EditorSeal role={editorRole} />
                {helpStreak > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-orange-100 px-2 py-0.5 text-[11px] font-extrabold text-orange-800 ring-1 ring-orange-300">
                    <Flame className="h-3 w-3" /> {helpStreak} {helpStreak === 1 ? "dia" : "dias"} ajudando
                  </span>
                )}
              </span>
            </div>
          </div>
        </DialogHeader>

        {specialistSubjects.length > 0 && (
          <div className="rounded-2xl bg-gradient-to-r from-amber-50 to-amber-100 px-4 py-3 ring-1 ring-amber-300">
            <p className="flex items-center gap-2 font-display text-base font-extrabold text-[#0B1F3A]">
              <Crown className="h-5 w-5 text-amber-600" /> Especialista da Comunidade
            </p>
            <p className="mt-0.5 text-xs font-semibold text-amber-800">
              Reconhecido pelo conhecimento e pela ajuda aos colegas nestas matérias:
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {specialistSubjects.map((subject) => (
                <SpecialistSeal key={subject} subject={subject} />
              ))}
            </div>
          </div>
        )}

        {user && userId === user.id && <PointsCard compact />}

        <div className="grid grid-cols-2 gap-2 text-center">
          {[
            { label: "Perguntas", value: stats.questions },
            { label: "Respostas", value: stats.answers },
            { label: "Resolveram a dúvida", value: stats.accepted },
            {
              label: "Confiança",
              value: trustPercent === null ? "sem votos" : `${trustPercent}%`,
            },
          ].map((item) => (
            <div key={item.label} className="rounded-2xl bg-slate-50 px-3 py-3">
              <p className="font-display text-xl font-extrabold text-[#0B1F3A]">
                {loading ? "..." : item.value}
              </p>
              <p className="text-xs font-semibold text-slate-500">{item.label}</p>
            </div>
          ))}
        </div>

        <div>
          <p className="mb-2 text-sm font-extrabold text-[#0B1F3A]">Emblemas</p>
          {badges.length === 0 ? (
            <p className="text-sm text-slate-500">
              Ainda sem emblemas. Responder e ajudar a comunidade rende as primeiras conquistas.
            </p>
          ) : (
            <ul className="space-y-2">
              {badges.map((badge) => (
                <li
                  key={badge.id}
                  className="flex items-center gap-3 rounded-2xl bg-green-50 px-3 py-2.5 ring-1 ring-green-100"
                >
                  <span className="text-xl" aria-hidden>
                    {badge.emoji}
                  </span>
                  <span>
                    <span className="block text-sm font-extrabold text-green-900">{badge.label}</span>
                    <span className="block text-xs text-green-800">{badge.description}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
