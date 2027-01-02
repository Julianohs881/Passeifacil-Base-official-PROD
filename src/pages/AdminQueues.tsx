import { ShieldCheck } from "lucide-react";
import { DisputeQueuePanel, SupportQueuePanel } from "@/components/AdminQueues";

// Filas do Admin: suporte do aluno e questões discordadas na
// Duda. Quem pode ver é decidido no banco (Admin vê tudo,
// especialista vê a fila da matéria dele); sem permissão, as
// consultas voltam com erro e o aviso aparece nos painéis.
export default function AdminQueues() {
  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <div className="flex items-center gap-2 text-sm font-extrabold uppercase tracking-wide text-green-700">
        <ShieldCheck className="h-4 w-4" />
        Admin
      </div>
      <h1 className="mt-2 text-3xl font-extrabold text-[#0B1F3A]">
        Suporte e revisão
      </h1>
      <p className="mt-2 max-w-3xl text-slate-600">
        Pedidos de ajuda dos alunos e questões que eles discordaram na
        Duda, para conferir e marcar resolvido.
      </p>
      <SupportQueuePanel />
      <DisputeQueuePanel />
    </div>
  );
}
