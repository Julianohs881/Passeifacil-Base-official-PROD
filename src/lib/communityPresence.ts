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

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Anúncio saneado, ou null se forjado/malformado. No sync, o id
 * tem que ser a própria chave de presença. */
function sanitizeSpecialist(raw: any, expectedId?: string): OnlineSpecialist | null {
  const id = typeof raw?.id === "string" ? raw.id : "";
  if (!UUID_RE.test(id)) return null;
  if (expectedId !== undefined && id !== expectedId) return null;
  const subjects = (Array.isArray(raw?.subjects) ? raw.subjects : [])
    .filter((s: any) => typeof s === "string" && s.trim())
    .map((s: string) => s.trim().slice(0, 80))
    .slice(0, 8);
  if (subjects.length === 0) return null;
  const name = String(raw?.name || "Aluno").replace(/[^\p{L}\p{N} ]/gu, "")
    .trim().slice(0, 40) || "Aluno";
  return { id, name, subjects: [...new Set(subjects)] };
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
        const users = Object.entries(state)
          .flatMap(([key, metas]: [string, any]) =>
            (Array.isArray(metas) ? metas : [])
              .map((meta: any) => sanitizeSpecialist(meta, key))
              .filter(Boolean) as OnlineSpecialist[]);
        const byId = new Map<string, OnlineSpecialist>();
        users.forEach((u: OnlineSpecialist) => {
          const existing = byId.get(u.id);
          if (existing) existing.subjects = [...new Set([...existing.subjects, ...u.subjects])];
          else byId.set(u.id, u);
        });
        merge([...byId.values()]);
      })
      .on("broadcast", { event: "specialist-ping" }, ({ payload }: any) => {
        const ping = sanitizeSpecialist(payload);
        if (ping) merge([ping]);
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
