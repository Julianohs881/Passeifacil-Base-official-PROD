import { useEffect, useState } from "react";
import { Trophy, Crown } from "lucide-react";
import { fetchTopHelpers, TopHelper } from "@/lib/gamification";

/** Ranking de quem mais ajuda na Comunidade (melhor resposta/pontos da semana). */
export default function TopHelpersCard() {
  const [rows, setRows] = useState<TopHelper[]>([]);
  useEffect(() => { fetchTopHelpers(7).then(setRows); }, []);
  if (rows.length === 0) return null;
  return (
    <div className="rounded-2xl border border-amber-100 bg-white p-4 shadow-sm">
      <div className="mb-1 flex items-center gap-2 font-bold text-[#0B1F3A]">
        <Trophy className="h-5 w-5 text-amber-500" /> Quem mais ajuda esta semana
      </div>
      <p className="mb-2 text-xs text-slate-500">
        Pontos ganhos ajudando nos últimos 7 dias, dúvidas resolvidas e votos Confio recebidos.
        Autorresposta não conta.
      </p>
      <ol className="space-y-1">
        {rows.map((r, i) => (
          <li key={r.user_id} className="flex items-center justify-between rounded-lg px-3 py-1.5 text-sm">
            <span className="flex items-center gap-2">
              <span className="w-6 text-slate-500">{i + 1}º</span>
              {i === 0 && <Crown className="h-4 w-4 text-amber-500" />}
              {r.avatar_url ? (
                <img src={r.avatar_url} alt={r.name} className="h-7 w-7 rounded-full object-cover ring-2 ring-amber-100" />
              ) : (
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#0B1F3A] text-xs font-extrabold text-white">
                  {(r.name || "A").trim().charAt(0).toUpperCase()}
                </span>
              )}
              <span className="font-semibold">{r.name}</span>
            </span>
            <span className="text-slate-600">
              {r.points_earned} pts na semana · {r.accepted} resolvidas · {r.trust_received} Confio
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
