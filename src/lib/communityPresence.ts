// Especialista online na Comunidade: presença leve pelo Realtime,
// sem banco e sem IA. Só especialista anuncia; todo mundo na tela
// de perguntas vê quem está online e em qual matéria.
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

export interface OnlineSpecialist {
  id: string;
  name: string;
  subjects: string[];
}

export function useSpecialistPresence(options: {
  userId?: string | null;
  name?: string | null;
  /** Matérias em que o usuário logado é especialista. Vazio = só assiste. */
  mySubjects: string[];
}): OnlineSpecialist[] {
  const { userId, name } = options;
  const subjectsKey = options.mySubjects.map((s) => s.trim()).filter(Boolean).join("|");
  const [online, setOnline] = useState<OnlineSpecialist[]>([]);
  const seenRef = useRef<Map<string, { user: OnlineSpecialist; at: number }>>(new Map());
  const signatureRef = useRef("");
  const payloadRef = useRef<any>(null);
  payloadRef.current = {
    id: userId,
    name: name || "Aluno",
    subjects: subjectsKey ? subjectsKey.split("|") : [],
  };

  useEffect(() => {
    const merge = (incoming: OnlineSpecialist[]) => {
      const now = Date.now();
      for (const u of incoming) {
        if (!u.id || u.subjects.length === 0) continue;
        seenRef.current.set(u.id, { user: u, at: now });
      }
      for (const [key, value] of seenRef.current) {
        if (now - value.at > 45000) seenRef.current.delete(key);
      }
      const list = [...seenRef.current.values()]
        .map((v) => v.user)
        .sort((a, b) => a.name.localeCompare(b.name));
      const signature = JSON.stringify(list);
      if (signature !== signatureRef.current) {
        signatureRef.current = signature;
        setOnline(list);
      }
    };

    const channel = (supabase as any).channel("comunidade-especialistas-online", {
      config: { presence: { key: userId || `visitante-${Math.random()}` } },
    });
    let subscribed = false;
    const announce = () => {
      if (!userId || !payloadRef.current.subjects.length) return;
      void channel.track(payloadRef.current);
      void channel.send({
        type: "broadcast",
        event: "specialist-ping",
        payload: payloadRef.current,
      });
    };
    channel
      .on("presence", { event: "sync" }, () => {
        const state = channel.presenceState();
        const users = Object.values(state)
          .flat()
          .map((p: any) => ({
            id: p.id,
            name: p.name || "Aluno",
            subjects: Array.isArray(p.subjects) ? p.subjects.filter(Boolean) : [],
          }))
          .filter((u: OnlineSpecialist) => u.id && u.subjects.length > 0);
        const byId = new Map<string, OnlineSpecialist>();
        users.forEach((u: OnlineSpecialist) => {
          const existing = byId.get(u.id);
          if (existing) existing.subjects = [...new Set([...existing.subjects, ...u.subjects])];
          else byId.set(u.id, u);
        });
        merge([...byId.values()]);
      })
      .on("broadcast", { event: "specialist-ping" }, ({ payload }: any) => {
        if (payload?.id) {
          merge([{
            id: payload.id,
            name: payload.name || "Aluno",
            subjects: Array.isArray(payload.subjects) ? payload.subjects : [],
          }]);
        }
      })
      .subscribe((status: string) => {
        subscribed = status === "SUBSCRIBED";
        if (subscribed) announce();
      });
    const heartbeat = setInterval(() => {
      if (subscribed) announce();
      merge([]);
    }, 10000);
    const onVisible = () => {
      if (document.visibilityState === "visible" && subscribed) announce();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      clearInterval(heartbeat);
      (supabase as any).removeChannel(channel);
    };
  }, [userId, subjectsKey]);

  return online;
}
