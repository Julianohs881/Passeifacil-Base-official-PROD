import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useToast } from "@/hooks/use-toast";
import { Link2, MessageCircle, Share2 } from "lucide-react";

interface ShareQuestionButtonProps {
  questionId: string;
  title: string;
  className?: string;
}

// Botão "Compartilhar" da pergunta: copiar o link, mandar para um grupo ou
// contato do WhatsApp, ou usar o compartilhamento do próprio aparelho.
// A URL nasce da origem atual, então funciona igual na homologação e no
// site oficial, sem nenhum endereço fixo no código.
const ShareQuestionButton = ({ questionId, title, className }: ShareQuestionButtonProps) => {
  const { toast } = useToast();
  const [canNativeShare, setCanNativeShare] = useState(false);

  useEffect(() => {
    setCanNativeShare(typeof navigator !== "undefined" && typeof navigator.share === "function");
  }, []);

  const url = `${window.location.origin}/explore/pergunta/${questionId}`;
  const shareText = `Alguém sabe responder essa pergunta no Passei Fácil? ${title}`;

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // Navegadores antigos ou sem permissão de área de transferência.
      const textarea = document.createElement("textarea");
      textarea.value = url;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      const copied = document.execCommand("copy");
      document.body.removeChild(textarea);
      if (!copied) {
        toast({
          title: "Não foi possível copiar",
          description: "Copie o endereço da barra do navegador.",
          variant: "destructive",
        });
        return;
      }
    }
    toast({
      title: "Link copiado",
      description: "Agora é só colar no grupo ou na conversa que você quiser.",
    });
  };

  const shareOnWhatsApp = () => {
    const text = encodeURIComponent(`${shareText} ${url}`);
    window.open(`https://wa.me/?text=${text}`, "_blank", "noopener,noreferrer");
  };

  const nativeShare = async () => {
    try {
      await navigator.share({ title, text: shareText, url });
    } catch {
      // A pessoa fechou a folha de compartilhamento; nada a fazer.
    }
  };

  return (
    // Para o clique não abrir a pergunta quando o botão está dentro do cartão.
    <span onClick={(e) => e.stopPropagation()} className="inline-flex">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="outline"
            className={`rounded-full border-green-200 bg-white font-bold text-green-700 hover:bg-green-50 hover:text-green-800 ${className || ""}`}
          >
            <Share2 className="mr-2 h-4 w-4" /> Compartilhar
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64 rounded-2xl p-2">
          <DropdownMenuItem
            onSelect={copyLink}
            className="cursor-pointer rounded-xl px-3 py-2.5 font-semibold text-[#0B1F3A]"
          >
            <Link2 className="mr-2 h-4 w-4 text-green-600" /> Copiar link
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={shareOnWhatsApp}
            className="cursor-pointer rounded-xl px-3 py-2.5 font-semibold text-[#0B1F3A]"
          >
            <MessageCircle className="mr-2 h-4 w-4 text-green-600" /> Compartilhar no WhatsApp
          </DropdownMenuItem>
          {canNativeShare && (
            <DropdownMenuItem
              onSelect={nativeShare}
              className="cursor-pointer rounded-xl px-3 py-2.5 font-semibold text-[#0B1F3A]"
            >
              <Share2 className="mr-2 h-4 w-4 text-green-600" /> Compartilhar...
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </span>
  );
};

export default ShareQuestionButton;
