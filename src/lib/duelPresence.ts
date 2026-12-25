// Presença para duelo: quem está online e em qual matéria, para a tela
// Desafios só mostrar "Desafiar" para quem está na mesma matéria.
// Sem IA e sem banco: só o canal de presença do Supabase Realtime.
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

export interface OnlineDuelUser {
  id: string;
  name: string;
  /** Matérias que a pessoa está fazendo/querendo desafiar agora. */
  subjects: string[];
  /** "quiz" = fazendo uma prova; "desafios" = na tela de Desafios. */
  activity: string;
  /** Jogar duelo é Premium; assistir/torcer/palpitar é para todo logado. */
  canPlay?: boolean;
}

/** Tira acento, caixa e espaço sobrando para comparar matéria digitada. */
export function normalizeSubject(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ");
}

/**
 * A matéria digitada casa com alguma matéria da pessoa online?
 * Mesmo critério da criação do duelo no banco (ILIKE %matéria% em
 * course/area_of_interest), sem diferenciar acento: "anatomia" casa
 * com "Anatomia Humana". Sem matéria digitada, todo mundo aparece.
 */
export function subjectMatches(filter: string, subjects: string[]): boolean {
  const wanted = normalizeSubject(filter);
  if (!wanted) return true;
  return subjects.some((subject) => {
    const current = normalizeSubject(subject);
    if (!current) return false;
    return current.includes(wanted) || (current.length >= 3 && wanted.includes(current));
  });
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Matérias de uma prova: título, curso, área e faculdade. Área/subárea
 * às vezes guardam UUID de cadastro, que não é matéria legível: fora. */
export function quizPresenceSubjects(quiz: any): string[] {
  if (!quiz) return [];
  return [quiz.title, quiz.course, quiz.area_of_interest, quiz.subarea_of_interest, quiz.faculty]
    .map((s) => (typeof s === "string" ? s.trim() : ""))
    .filter((s) => Boolean(s) && !UUID_RE.test(s));
}

/**
 * Entra no canal de presença anunciando usuário, matérias e atividade,
 * e devolve quem mais está online (sem o próprio usuário).
 * Atualiza o anúncio quando a matéria muda (com uma pequena espera
 * para não anunciar a cada tecla digitada).
 */
export function useDuelPresence(options: {
  userId?: string | null;
  name?: string | null;
  subjects: string[];
  activity: "quiz" | "desafios";
  canPlay?: boolean;
}): OnlineDuelUser[] {
  const { userId, name, activity, canPlay } = options;
  const subjectsKey = options.subjects.map((s) => s.trim()).filter(Boolean).join("|");
  const [online, setOnline] = useState<OnlineDuelUser[]>([]);
  const seenRef = useRef<Map<string, {
    user: OnlineDuelUser; at: number;
    sources: Record<string, { subjects: string[]; at: number; subjectAt: number }>;
  }>>(new Map());
  const signatureRef = useRef("");
  const channelRef = useRef<any>(null);
  const subscribedRef = useRef(false);
  const payloadRef = useRef<any>(null);
  payloadRef.current = {
    id: userId,
    name: name || "Aluno",
    subjects: subjectsKey ? subjectsKey.split("|") : [],
    activity,
    canPlay: canPlay !== false,
  };

  useEffect(() => {
    if (!userId) return;
    const mergeSeen = (incoming: OnlineDuelUser[]) => {
      const now = Date.now();
      for (const u of incoming) {
        if (!u.id || u.id === userId) continue;
        const prev = seenRef.current.get(u.id);
        // Matérias por fonte (quiz/desafios): digitar outra matéria
        // troca o anúncio na hora. Ping sem matéria NÃO renova a
        // matéria antiga: ela expira em 15s em vez de grudar.
        const sources = { ...(prev?.sources || {}) };
        const key = u.activity || "desafios";
        const prevSource = sources[key];
        sources[key] = {
          subjects: u.subjects.length ? u.subjects : (prevSource?.subjects || []),
          at: now,
          subjectAt: u.subjects.length ? now : (prevSource?.subjectAt || 0),
        };
        for (const [k, v] of Object.entries(sources)) {
          if (now - v.at > 45000) delete sources[k];
          else if (now - v.subjectAt > 15000) v.subjects = [];
        }
        const subjects = [...new Set(Object.values(sources).flatMap((v) => v.subjects))];
        seenRef.current.set(u.id, {
          at: now,
          sources,
          // Último anúncio manda em nome/Premium (sem AND grudado).
          user: { ...u, subjects, activity: sources.quiz ? "quiz" : u.activity },
        });
      }
      // Graça de 45s: queda curta do Realtime não faz a pessoa
      // piscar online/offline na lista.
      for (const [key, v] of seenRef.current) {
        if (now - v.at > 45000) seenRef.current.delete(key);
      }
      const list = [...seenRef.current.values()].map((v) => v.user)
        .sort((a, b) => a.name.localeCompare(b.name));
      const signature = JSON.stringify(list);
      if (signature !== signatureRef.current) {
        signatureRef.current = signature;
        setOnline(list);
      }
    };
    const channel = (supabase as any).channel("desafios-online", {
      config: { presence: { key: userId } },
    });
    channelRef.current = channel;
    channel
      .on("presence", { event: "sync" }, () => {
        const state = channel.presenceState();
        const users: OnlineDuelUser[] = Object.values(state)
          .flat()
          .map((p: any) => ({
            id: p.id,
            name: p.name || "Aluno",
            subjects: Array.isArray(p.subjects)
              ? p.subjects.filter((s: any) => typeof s === "string" && s.trim())
              : p.subject
                ? [String(p.subject)]
                : [],
            activity: typeof p.activity === "string" ? p.activity : "desafios",
            canPlay: p.canPlay !== false,
          }))
          .filter((u: OnlineDuelUser) => u.id && u.id !== userId);
        const byId = new Map<string, OnlineDuelUser>();
        for (const u of users) {
          const existing = byId.get(u.id);
          if (!existing) {
            byId.set(u.id, u);
          } else {
            existing.subjects = [...new Set([...existing.subjects, ...u.subjects])];
            if (u.activity === "quiz") existing.activity = "quiz";
            existing.canPlay = u.canPlay; existing.name = u.name;
          }
        }
        mergeSeen([...byId.values()]);
      })
      .on("broadcast", { event: "duel-presence-ping" }, ({ payload }: any) => {
        // Reserva do presence sync: ping direto a cada 5s. No teste
        // Juliano x luan, quem estava em Desafios na mesma matéria
        // não apareceu para o outro só pelo presence.
        if (payload?.id) mergeSeen([{
          id: payload.id, name: payload.name || "Aluno",
          subjects: Array.isArray(payload.subjects) ? payload.subjects : [],
          activity: payload.activity || "desafios",
          canPlay: payload.canPlay !== false,
        }]);
      })
      .subscribe((status: string) => {
        subscribedRef.current = status === "SUBSCRIBED";
        // Anuncia assim que o canal conecta, com o payload mais novo.
        // Antes só tentava 2 vezes em ~1,2s: se o Realtime demorava
        // mais que isso, quem estava no quiz nunca aparecia online.
        if (status === "SUBSCRIBED") {
          void channel.track(payloadRef.current);
          void channel.send({ type: "broadcast", event: "duel-presence-ping", payload: payloadRef.current });
        }
      });
    // Reserva: reanuncia a cada 5s enquanto a tela estiver aberta.
    // Cobre conexão lenta, queda e retorno do Realtime sem depender
    // de a pessoa digitar ou trocar de tela.
    let beats = 0;
    const heartbeat = setInterval(() => {
      if (subscribedRef.current && channelRef.current === channel) {
        beats += 1;
        // Ping leve a cada 4s; presence track (mais pesado) a cada 12s.
        if (beats % 3 === 0) void channel.track(payloadRef.current);
        void channel.send({ type: "broadcast", event: "duel-presence-ping", payload: payloadRef.current });
        mergeSeen([]);
      }
    }, 4000);
    const onOnline = () => {
      if (subscribedRef.current) {
        void channel.track(payloadRef.current);
        void channel.send({ type: "broadcast", event: "duel-presence-ping", payload: payloadRef.current });
      }
    };
    window.addEventListener("online", onOnline);
    const onVisible = () => {
      if (document.visibilityState === "visible" && subscribedRef.current) {
        void channel.track(payloadRef.current);
        void channel.send({ type: "broadcast", event: "duel-presence-ping", payload: payloadRef.current });
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisible);
      clearInterval(heartbeat);
      subscribedRef.current = false;
      channelRef.current = null;
      (supabase as any).removeChannel(channel);
    };
  }, [userId]);

  // Reanuncia quando matéria/nome/atividade mudam (se já conectado;
  // se ainda não, o SUBSCRIBED acima anuncia o payload novo).
  useEffect(() => {
    if (!userId) return;
    const timer = setTimeout(() => {
      const channel = channelRef.current;
      if (channel && subscribedRef.current) {
        void channel.track(payloadRef.current);
        void channel.send({ type: "broadcast", event: "duel-presence-ping", payload: payloadRef.current });
      }
    }, 120);
    return () => clearTimeout(timer);
  }, [userId, name, subjectsKey, activity, canPlay]);

  return online;
}
