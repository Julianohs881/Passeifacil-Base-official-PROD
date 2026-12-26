import { useCallback, useEffect, useState } from "react";
import {
  fetchDuelTrialState,
  type DuelTrialState,
} from "@/lib/gamification";

/**
 * Estado Premium do duelo da comunidade. Duelo de quiz de usuário
 * é grátis e ilimitado. Atualiza ao abrir, a cada 15s e ao voltar
 * para a aba, para Premium concedido aparecer sem recarregar.
 */
export function useDuelTrial(
  userId?: string | null,
  duelId?: string | null
) {
  const [trial, setTrial] = useState<DuelTrialState | null>(null);

  const refreshTrial = useCallback(async () => {
    if (!userId) {
      setTrial(null);
      return null;
    }
    const state = await fetchDuelTrialState(duelId || null);
    if (state) setTrial(state);
    return state;
  }, [userId, duelId]);

  useEffect(() => {
    void refreshTrial();
    if (!userId) return;
    const timer = window.setInterval(() => void refreshTrial(), 15000);
    const onFocus = () => void refreshTrial();
    const onVisible = () => {
      if (document.visibilityState === "visible") void refreshTrial();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [userId, refreshTrial]);

  return { trial, refreshTrial };
}
