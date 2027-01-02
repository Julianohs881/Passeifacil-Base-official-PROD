import { useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, LifeBuoy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/context/AuthContext";
import {
  SUPPORT_EMAIL,
  SUPPORT_WHATSAPP_URL,
  createSupportRequest,
  type SupportCategory,
} from "@/lib/suporteRevisao";

// Ajuda/suporte do aluno dentro do site: conta, pagamento ou
// outro. O pedido fica registrado para o Admin ver. Canal externo
// só aparece se estiver configurado nas variáveis do site.
const CATEGORIES: { value: SupportCategory; label: string }[] = [
  { value: "conta", label: "Minha conta" },
  { value: "pagamento", label: "Pagamento e assinatura" },
  { value: "outro", label: "Outro assunto" },
];

const SupportForm = () => {
  const { user } = useAuth();
  const [category, setCategory] = useState<SupportCategory>("conta");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (sending) return;
    setSending(true);
    setError(null);
    try {
      await createSupportRequest({
        category,
        message: message.trim(),
        email: user ? undefined : email,
      });
      setSent(true);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Não deu para enviar agora. Tenta de novo."
      );
    } finally {
      setSending(false);
    }
  };

  if (sent) {
    return (
      <div className="rounded-3xl border-2 border-[#B8F28A] border-b-4 border-b-[#58CC02] bg-[#F7FFF0] p-5 text-center">
        <CheckCircle2 className="mx-auto h-10 w-10 text-[#46A302]" />
        <p className="mt-2 text-lg font-black text-[#3C3C3C]">
          Pedido enviado!
        </p>
        <p className="mt-1 text-sm font-semibold text-[#777777]">
          A gente confere e responde no seu e-mail
          {user?.email ? ` (${user.email})` : ""}. Obrigado por avisar.
        </p>
        <Button
          type="button"
          variant="outline"
          className="mt-4 rounded-full border-2 border-[#E5E5E5] border-b-4 border-b-[#D9D9D9] bg-white font-extrabold text-[#777777] shadow-none hover:bg-[#F7F7F7]"
          onClick={() => {
            setSent(false);
            setMessage("");
          }}
        >
          Mandar outro pedido
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div>
        <p className="flex items-center gap-2 font-black text-[#3C3C3C]">
          <LifeBuoy className="h-5 w-5 text-[#1CB0F6]" />
          Precisa de ajuda?
        </p>
        <p className="mt-0.5 text-sm font-semibold text-[#777777]">
          Conta, pagamento ou assinatura: manda aqui que a gente responde
          no seu e-mail.
        </p>
      </div>

      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Assunto">
        {CATEGORIES.map((item) => (
          <button
            key={item.value}
            type="button"
            role="radio"
            aria-checked={category === item.value}
            onClick={() => setCategory(item.value)}
            className={
              category === item.value
                ? "rounded-full border-2 border-[#58CC02] border-b-4 border-b-[#46A302] bg-[#F7FFF0] px-4 py-2 text-sm font-extrabold text-[#46A302]"
                : "rounded-full border-2 border-[#E5E5E5] border-b-4 border-b-[#D9D9D9] bg-white px-4 py-2 text-sm font-extrabold text-[#777777] hover:bg-[#F7F7F7]"
            }
          >
            {item.label}
          </button>
        ))}
      </div>

      {!user && (
        <input
          type="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="Seu e-mail para a resposta"
          autoComplete="email"
          className="h-12 w-full rounded-2xl border-2 border-[#E5E5E5] bg-white px-4 font-semibold text-[#3C3C3C] outline-none placeholder:text-[#AFAFAF] focus:border-[#58CC02]"
        />
      )}

      <textarea
        required
        value={message}
        onChange={(event) => setMessage(event.target.value.slice(0, 2000))}
        rows={4}
        placeholder="Conta o que aconteceu. Ex.: paguei no Pix e o Premium não liberou."
        className="w-full resize-none rounded-2xl border-2 border-[#E5E5E5] bg-white px-4 py-3 font-semibold text-[#3C3C3C] outline-none placeholder:text-[#AFAFAF] focus:border-[#58CC02]"
      />

      {error && (
        <p className="rounded-2xl border-2 border-[#FFB2B2] bg-white px-4 py-3 text-sm font-extrabold text-[#EA2B2B]">
          {error}
        </p>
      )}

      <Button
        type="submit"
        disabled={sending || message.trim().length < 5}
        className="h-12 w-full rounded-2xl border-b-4 border-b-[#46A302] bg-[#58CC02] text-base font-black uppercase tracking-wide text-white shadow-none transition hover:bg-[#61E002] active:translate-y-[2px] active:border-b-2 disabled:opacity-60"
      >
        {sending ? "Enviando..." : "Enviar pedido de ajuda"}
      </Button>

      {(SUPPORT_EMAIL || SUPPORT_WHATSAPP_URL) && (
        <p className="text-center text-sm font-semibold text-[#777777]">
          Prefere outro canal?{" "}
          {SUPPORT_EMAIL && (
            <a
              href={`mailto:${SUPPORT_EMAIL}`}
              className="font-extrabold text-[#46A302] hover:underline"
            >
              {SUPPORT_EMAIL}
            </a>
          )}
          {SUPPORT_EMAIL && SUPPORT_WHATSAPP_URL ? " · " : ""}
          {SUPPORT_WHATSAPP_URL && (
            <a
              href={SUPPORT_WHATSAPP_URL}
              target="_blank"
              rel="noreferrer"
              className="font-extrabold text-[#46A302] hover:underline"
            >
              WhatsApp do suporte
            </a>
          )}
        </p>
      )}

      <p className="text-center text-sm font-semibold text-[#777777]">
        Dúvida de uma questão da prova? Manda em{" "}
        <Link
          to="/explore?aba=perguntas"
          className="font-extrabold text-[#46A302] hover:underline"
        >
          Perguntas
        </Link>{" "}
        que a turma ajuda.
      </p>
    </form>
  );
};

export default SupportForm;
