import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  closeDuelMessages, fetchDuelMessages, fetchDuelMessagesState,
  sendDuelMessage, type DuelMessage,
} from "@/lib/gamification";
import { DuelMascot, duelMascotCss, type MascotMood } from "./DuelMascots";

const firstName = (n?: string | null) => (n || "").trim().split(" ")[0] || "amigo";
const QUICK = ["Boa luta! 🥊", "Quero revanche! 🔥", "Você mandou bem 👏", "Na próxima eu ganho 😤"];

/**
 * Conversinha dos bonequinhos no fim do duelo: vencedor e perdedor
 * escrevem e a mensagem aparece no balão do mascote de cada um,
 * como se ele estivesse falando. Vai até um dos dois encerrar.
 * Polling leve de 3s; sem a migration 27, mostra aviso amigável.
 */
export default function DuelResultChat({
  duelId, myName, otherName, iWon, tied,
}: {
  duelId: string;
  myName: string;
  otherName: string;
  iWon: boolean;
  tied: boolean;
}) {
  const [messages, setMessages] = useState<DuelMessage[]>([]);
  const [closedAt, setClosedAt] = useState<string | null>(null);
  const [closedByMe, setClosedByMe] = useState(false);
  const [ready, setReady] = useState<boolean | null>(null);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [closing, setClosing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const refresh = useCallback(async () => {
    const [list, state] = await Promise.all([
      fetchDuelMessages(duelId),
      fetchDuelMessagesState(duelId),
    ]);
    if (list === null && state === null) {
      setReady(false);
      return;
    }
    setReady(true);
    if (list) setMessages(list);
    if (state) {
      setClosedAt(state.closed_at);
      setClosedByMe(state.closed_by_me);
    } else if (list && list.length > 0) {
      setClosedAt(list[0].closed_at);
      setClosedByMe(list[0].closed_by_me);
    }
  }, [duelId]);

  useEffect(() => {
    void refresh();
    const t = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, 3000);
    return () => window.clearInterval(t);
  }, [refresh]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [messages.length]);

  const send = async (text?: string) => {
    const body = (text ?? draft).trim();
    if (!body || sending || closedAt) return;
    setSending(true);
    setError(null);
    const result = await sendDuelMessage(duelId, body);
    setSending(false);
    if (result.ok) {
      setDraft("");
      await refresh();
    } else {
      setError(result.error || "Não deu para enviar agora.");
    }
  };

  const close = async () => {
    if (closing || closedAt) return;
    setClosing(true);
    const ok = await closeDuelMessages(duelId);
    setClosing(false);
    if (ok) {
      setClosedAt(new Date().toISOString());
      setClosedByMe(true);
      await refresh();
    } else {
      setError("Não deu para encerrar agora.");
    }
  };

  if (ready === false) return null;

  const myLast = [...messages].reverse().find((m) => m.is_mine);
  const otherLast = [...messages].reverse().find((m) => !m.is_mine);
  const myMood: MascotMood = tied ? "tie" : iWon ? "win" : "bruised";
  const otherMood: MascotMood = tied ? "tie" : iWon ? "bruised" : "win";

  const bubble = (msg: DuelMessage | undefined, fallback: string, mine: boolean) => (
    <div
      className={`relative mx-auto min-h-10 w-fit max-w-full rounded-2xl px-3 py-2 text-sm font-bold shadow ${
        mine
          ? "rounded-bl-sm bg-green-600 text-white"
          : "rounded-br-sm bg-orange-500 text-white"
      }`}
    >
      <span className="break-words">{msg ? msg.body : fallback}</span>
    </div>
  );

  return (
    <div className="mx-auto mt-5 max-w-md rounded-3xl border-2 border-green-200 bg-white p-4 text-left shadow">
      <style>{duelMascotCss}</style>
      <p className="text-center text-base font-black text-[#0B1F3A]">
        💬 Conversinha dos bonequinhos
      </p>
      <p className="mt-0.5 text-center text-xs font-semibold text-slate-500">
        Escreve aí: aparece no balão do seu bonequinho, até um encerrar.
      </p>

      <div className="mt-3 grid grid-cols-2 items-end gap-2">
        <div className="min-w-0 text-center">
          {bubble(myLast, tied ? "Empate! 🤝" : iWon ? "Ganhei! 🏆" : "Ai... 🩹", true)}
          <div className="-mb-4 flex justify-center origin-bottom scale-[0.62]" aria-hidden>
            <DuelMascot mood={myMood} variant="green" />
          </div>
          <p className="truncate text-xs font-extrabold text-green-700">
            Você{!tied && (iWon ? " 🏆" : " 🩹")}
          </p>
        </div>
        <div className="min-w-0 text-center">
          {bubble(otherLast, tied ? "Empate! 🤝" : iWon ? "Ai... 🩹" : "Ganhei! 🏆", false)}
          <div className="-mb-4 flex justify-center origin-bottom scale-[0.62]" aria-hidden>
            <DuelMascot mood={otherMood} variant="orange" flip />
          </div>
          <p className="truncate text-xs font-extrabold text-orange-600">
            {firstName(otherName)}{!tied && (iWon ? " 🩹" : " 🏆")}
          </p>
        </div>
      </div>

      {messages.length > 0 && (
        <div
          ref={listRef}
          className="mt-3 max-h-44 space-y-1.5 overflow-y-auto rounded-2xl bg-slate-50 p-3"
          aria-label="Mensagens da conversa"
        >
          {messages.map((m) => (
            <div key={m.id} className={`flex ${m.is_mine ? "justify-end" : "justify-start"}`}>
              <span
                className={`max-w-[85%] break-words rounded-2xl px-3 py-1.5 text-sm font-semibold ${
                  m.is_mine
                    ? "rounded-br-sm bg-green-600 text-white"
                    : "rounded-bl-sm bg-white text-slate-800 shadow-sm"
                }`}
              >
                {!m.is_mine && (
                  <span className="block text-[11px] font-black text-orange-600">
                    {firstName(m.sender_name)}
                  </span>
                )}
                {m.body}
              </span>
            </div>
          ))}
        </div>
      )}

      {error && (
        <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">
          {error}
        </p>
      )}

      {closedAt ? (
        <p className="mt-3 rounded-2xl bg-slate-100 px-3 py-2.5 text-center text-sm font-extrabold text-slate-600">
          {closedByMe ? "Você encerrou a conversinha. 👋" : `${firstName(otherName)} encerrou a conversinha. 👋`}
        </p>
      ) : (
        <>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {QUICK.map((q) => (
              <button
                key={q}
                type="button"
                disabled={sending}
                onClick={() => void send(q)}
                className="rounded-full border-2 border-green-200 bg-green-50 px-3 py-1 text-xs font-extrabold text-green-800 transition hover:bg-green-100 disabled:opacity-50"
              >
                {q}
              </button>
            ))}
          </div>
          <div className="mt-2 flex gap-2">
            <Input
              value={draft}
              maxLength={280}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void send();
                }
              }}
              placeholder={`Fala aí, ${firstName(myName)}...`}
              className="h-11 min-w-0 flex-1"
              aria-label="Mensagem para o bonequinho falar"
            />
            <Button
              onClick={() => void send()}
              disabled={sending || !draft.trim()}
              className="h-11 shrink-0 bg-green-600 font-black shadow-[0_3px_0_#166534] transition hover:bg-green-500 active:translate-y-0.5 active:shadow-none"
            >
              {sending ? "Falando..." : "Falar 💬"}
            </Button>
          </div>
          <Button
            onClick={() => void close()}
            disabled={closing}
            variant="outline"
            className="mt-2 h-10 w-full border-2 font-bold text-slate-600"
          >
            {closing ? "Encerrando..." : "Encerrar conversinha"}
          </Button>
        </>
      )}
    </div>
  );
}
