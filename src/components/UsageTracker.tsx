import { useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import {
  areaFromLocation,
  recordUsageEvent,
  recordUsageHeartbeat,
} from "@/lib/usageTracking";

/**
 * Presença leve do aluno logado para o painel de uso do dono.
 * Batimento a cada 30 segundos somente com a aba visível e um evento quando
 * troca de área. Visitante sem login não é registrado.
 */
export default function UsageTracker() {
  const { user } = useAuth();
  const location = useLocation();
  const lastAreaKey = useRef<string>("");

  useEffect(() => {
    if (!user?.id) {
      lastAreaKey.current = "";
      return;
    }

    const { area, quizId } = areaFromLocation(
      location.pathname,
      location.search
    );
    const areaKey = `${user.id}:${area}:${quizId || ""}`;

    const heartbeat = () => {
      void recordUsageHeartbeat(user.id, area);
    };

    heartbeat();
    if (lastAreaKey.current !== areaKey) {
      lastAreaKey.current = areaKey;
      void recordUsageEvent(user.id, "opened_area", area, { quizId });
    }

    const interval = window.setInterval(heartbeat, 30000);
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") heartbeat();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [user?.id, location.pathname, location.search]);

  return null;
}
