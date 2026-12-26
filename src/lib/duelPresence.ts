// Presença para duelo: quem está online e em qual matéria, para a tela
// Desafios só mostrar "Desafiar" para quem está na mesma matéria.
// Sem IA e sem banco: canal PRIVADO de presença do Supabase Realtime
// (só logado entra, policy no servidor). Anúncio só vale se o id do
// payload for o mesmo da chave de presença e for UUID de verdade;
// nome/matéria são saneados e limitados. Presença é só vitrine:
// quem pode jogar de verdade é o servidor que confere no duelo.
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

export interface OnlineDuelUser {
  id: string;
  name: string;
  /** Matérias que a pessoa está fazendo/querendo desafiar agora. */
  subjects: string[];
  /** "quiz" = fazendo uma prova; "desafios" = na tela de Desafios. */
  activity: string;
  /** Pode jogar agora: Premium ou duelo grátis restante. Assistir/torcer/palpitar é para todo logado. */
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

/** Anúncio de presença saneado, ou null se forjado/malformado.
 * expectedId = chave de presença (no sync) ; no ping broadcast não
 * há chave, então vale o id do payload, mas só UUID e campos
 * limitados entram. */
function sanitizePresence(raw: any, expectedId?: string): OnlineDuelUser | null {
  const id = typeof raw?.id === "string" ? raw.id : "";
  if (!UUID_RE.test(id)) return null;
  if (expectedId !== undefined && id !== expectedId) return null;
  const name = String(raw?.name || "Aluno").replace(/[^\p{L}\p{N} ]/gu, "")
    .trim().slice(0, 40) || "Aluno";
  const subjects = (Array.isArray(raw?.subjects)
    ? raw.subjects
    : raw?.subject ? [String(raw.subject)] : [])
    .filter((s: any) => typeof s === "string" && s.trim())
    .map((s: string) => s.trim().slice(0, 80))
    .slice(0, 8);
  return {
    id,
    name,
    subjects: [...new Set(subjects)],
    activity: raw?.activity === "quiz" ? "quiz" : "desafios",
    canPlay: raw?.canPlay === true,
  };
}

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
  const [retry, setRetry] = useState(0);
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
      config: { private: true, presence: { key: userId } },
    });
    channelRef.current = channel;
    channel
      .on("presence", { event: "sync" }, () => {
        const state = channel.presenceState();
        // Só anúncio cujo id é a própria chave de presença: não dá
        // para anunciar como se fosse outra pessoa trocando o id
        // do payload mantendo a sua chave.
        const users: OnlineDuelUser[] = Object.entries(state)
          .flatMap(([key, metas]: [string, any]) =>
            (Array.isArray(metas) ? metas : [])
              .map((meta: any) => sanitizePresence(meta, key))
              .filter(Boolean) as OnlineDuelUser[])
          .filter((u: OnlineDuelUser) => u.id !== userId);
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
        const ping = sanitizePresence(payload);
        if (ping && ping.id !== userId) mergeSeen([ping]);
      });
    const subscribe = async () => {
      try { await (supabase as any).realtime.setAuth(); } catch { /* segue */ }
      channel.subscribe((status: string) => {
        subscribedRef.current = status === "SUBSCRIBED";
        // Anuncia assim que o canal conecta, com o payload mais novo.
        // Antes só tentava 2 vezes em ~1,2s: se o Realtime demorava
        // mais que isso, quem estava no quiz nunca aparecia online.
        if (status === "SUBSCRIBED") {
          void channel.track(payloadRef.current);
          void channel.send({ type: "broadcast", event: "duel-presence-ping", payload: payloadRef.current });
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          // Canal caiu: recria em 3s em vez de ficar offline calado
          // (era a seção Online sumindo no teste Juliano x Luan).
          subscribedRef.current = false;
          setTimeout(() => setRetry((r) => r + 1), 3000);
        }
      });
    };
    void subscribe();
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
  }, [userId, retry]);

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
