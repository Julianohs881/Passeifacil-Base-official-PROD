import { useEffect, useState } from "react";
import { Check } from "lucide-react";

// Carregamento por etapas da geracao com IA (29/12/2026),
// no jeito que o Juliano gostou: Preparando seu material...
// com Selecionado, Enviado, Analisado, Preparado, na nossa
// identidade verde. As etapas avancam com o tempo real da
// espera e com a resposta do servidor: etapa final so
// quando o servidor ja respondeu e esta salvando. Se
// demorar, fica em Analisado pulsando, sem fingir que
// terminou.
const ETAPAS = ["Selecionado", "Enviado", "Analisado", "Preparado"];

interface Props {
  ativo: boolean;
  // Texto de andamento vindo do fluxo: quando indica que o
  // servidor ja respondeu (comparando, formatando, salvando),
  // avanca para a ultima etapa.
  andamento?: string | null;
  erro?: string;
  onTentarDeNovo?: () => void;
}

export default function GeracaoEtapas({ ativo, andamento, erro, onTentarDeNovo }: Props) {
  const [segundos, setSegundos] = useState(0);

  useEffect(() => {
    if (!ativo) {
      setSegundos(0);
      return;
    }
    const inicio = Date.now();
    const id = setInterval(() => setSegundos((Date.now() - inicio) / 1000), 250);
    return () => clearInterval(id);
  }, [ativo]);

  if (erro) {
    return (
      <div className="mb-4 rounded-2xl border-2 border-red-200 bg-red-50 p-4 text-center" role="alert">
        <p className="text-sm font-extrabold text-red-700">{erro}</p>
        {onTentarDeNovo && (
          <button
            type="button"
            onClick={onTentarDeNovo}
            className="mt-3 h-11 rounded-2xl bg-[#58CC02] px-6 text-sm font-black text-white shadow-[0_4px_0_#46A302] hover:bg-[#61E002]"
          >
            Tentar de novo
          </button>
        )}
      </div>
    );
  }

  if (!ativo) return null;

  const salvando = /comparando|formatando|salvando/i.test(andamento || "");
  // 0 Selecionado no comeco, 1 Enviado logo depois,
  // 2 Analisado enquanto espera o servidor, 3 Preparado
  // so com a resposta na mao salvando.
  const etapa = salvando ? 3 : segundos < 1 ? 0 : segundos < 4 ? 1 : 2;
  const progresso = etapa === 3 ? 92 : etapa === 2 ? Math.min(78, 58 + segundos) : etapa === 1 ? 38 : 8;

  return (
    <div className="mb-4 overflow-hidden rounded-2xl border-2 border-[#D7FFB8] bg-[#F0FBE6] px-3 pb-4 pt-5 sm:px-4" role="status" aria-live="polite">
      <p className="text-center text-base font-black text-green-900">Preparando seu material...</p>
      <div className="relative mx-2 mt-5">
        <div className="absolute left-0 right-0 top-4 h-1.5 -translate-y-1/2 rounded-full bg-[#E5E5E5]" />
        <div
          className="absolute left-0 top-4 h-1.5 -translate-y-1/2 rounded-full bg-[#58CC02] transition-all duration-700"
          style={{ width: `${progresso}%` }}
        />
        <div className="relative flex justify-between">
          {ETAPAS.map((rotulo, i) => {
            const feita = i < etapa;
            const atual = i === etapa;
            return (
              <div key={rotulo} className="flex min-w-0 flex-1 flex-col items-center gap-1.5">
                <span
                  className={`flex h-8 w-8 items-center justify-center rounded-full border-2 text-sm font-black ${
                    feita
                      ? "border-[#58CC02] bg-[#58CC02] text-white"
                      : atual
                        ? "animate-pulse border-[#58CC02] bg-white text-[#46A302]"
                        : "border-[#E5E5E5] bg-white text-gray-400"
                  }`}
                >
                  {feita ? <Check className="h-4 w-4" strokeWidth={3.5} /> : i + 1}
                </span>
                <span className={`max-w-full truncate text-[10px] font-extrabold sm:text-[11px] ${feita || atual ? "text-[#46A302]" : "text-gray-400"}`}>
                  {rotulo}
                </span>
              </div>
            );
          })}
        </div>
      </div>
      {segundos > 30 && etapa < 3 && (
        <p className="mt-3 text-center text-xs font-bold text-green-800">
          Tá demorando um pouco, mas continua trabalhando. Não fecha a página.
        </p>
      )}
    </div>
  );
}
