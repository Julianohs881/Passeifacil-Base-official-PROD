import { useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Crown } from "lucide-react";
import {
  SpecialistInvite,
  checkSpecialistInvites,
  respondSpecialistInvite,
} from "./communityApi";

/** Convite automático para virar Especialista, quando o aluno bate o critério. */
const SpecialistInviteBanner = () => {
  const { user } = useAuth();
  const { toast } = useToast();
  const [invites, setInvites] = useState<SpecialistInvite[]>([]);
  const [responding, setResponding] = useState<string | null>(null);

  useEffect(() => {
    if (!user?.id) return;
    checkSpecialistInvites(user.id).then(setInvites).catch(() => setInvites([]));
  }, [user?.id]);

  if (invites.length === 0) return null;
  const invite = invites[0];

  const respond = async (accept: boolean) => {
    setResponding(invite.subject);
    const ok = await respondSpecialistInvite({ subject: invite.subject, accept });
    setResponding(null);
    if (!ok) {
      toast({
        title: "Não foi possível responder ao convite",
        description: "Tente novamente em instantes.",
        variant: "destructive",
      });
      return;
    }
    setInvites((current) => current.filter((i) => i.subject !== invite.subject));
    toast(
      accept
        ? {
            title: `Você agora é Especialista em ${invite.subject}`,
            description: "O selo dourado já aparece ao lado do seu nome nas conversas da matéria.",
          }
        : { title: "Convite recusado", description: "Sem problema, não vamos insistir." }
    );
  };

  return (
    <section className="rounded-3xl border-2 border-amber-300 bg-amber-50 p-5 shadow-[0_10px_30px_rgba(217,164,65,0.18)] sm:p-6">
      <div className="flex items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-amber-400 text-white">
          <Crown className="h-6 w-6" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="font-display text-lg font-extrabold text-[#0B1F3A]">
            Convite para ser Especialista em {invite.subject}
          </h3>
          <p className="mt-1 text-sm text-slate-600">
            Suas respostas ajudaram muita gente e a comunidade confia em você. Aceitando, você
            ganha o selo dourado de Especialista ao lado do nome nas conversas de {invite.subject}.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button
              onClick={() => respond(true)}
              disabled={responding === invite.subject}
              className="rounded-full bg-amber-500 px-5 font-bold text-white hover:bg-amber-600"
            >
              Aceitar e virar Especialista
            </Button>
            <Button
              variant="outline"
              onClick={() => respond(false)}
              disabled={responding === invite.subject}
              className="rounded-full border-amber-300 bg-white font-bold text-slate-600 hover:bg-amber-100"
            >
              Agora não
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
};

export default SpecialistInviteBanner;
