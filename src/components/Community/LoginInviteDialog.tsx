import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { LogIn, UserPlus } from "lucide-react";

// Guarda a página atual para voltar para ela depois do login ou do cadastro.
// O App lê essa chave quando percebe o usuário logado.
export function saveReturnPath() {
  try {
    const existing = sessionStorage.getItem("pf_retorno_apos_login");
    if (existing && existing.startsWith("/explore") && existing.includes("perguntar=1")) return;
    sessionStorage.setItem(
      "pf_retorno_apos_login",
      window.location.pathname + window.location.search
    );
  } catch {
    // Sem sessionStorage, o login segue o caminho normal.
  }
}

interface LoginInviteDialogProps {
  /** ação que a pessoa tentou fazer, ex.: "responder", "reagir", "votar" */
  action: string | null;
  onClose: () => void;
}

// Convite para entrar ou criar conta quando um visitante tenta participar.
// Ler pergunta e resposta é livre; participar pede conta gratuita.
const LoginInviteDialog = ({ action, onClose }: LoginInviteDialogProps) => {
  const navigate = useNavigate();

  const go = (path: string) => {
    saveReturnPath();
    onClose();
    navigate(path);
  };

  return (
    <Dialog open={!!action} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="rounded-3xl sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-display text-xl font-extrabold text-[#0B1F3A]">
            Entre para {action || "participar"}
          </DialogTitle>
          <DialogDescription>
            Você pode ler as perguntas e respostas sem conta. Para {action || "participar"}, entre
            na sua conta ou crie uma gratuita. Depois do login você volta direto para esta
            pergunta.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="flex-col gap-2 sm:flex-col sm:space-x-0">
          <Button
            onClick={() => go("/login")}
            className="w-full rounded-full bg-green-600 font-bold text-white hover:bg-green-700"
          >
            <LogIn className="mr-2 h-4 w-4" /> Entrar na minha conta
          </Button>
          <Button
            variant="outline"
            onClick={() => go("/register")}
            className="w-full rounded-full font-bold text-[#0B1F3A]"
          >
            <UserPlus className="mr-2 h-4 w-4" /> Criar conta grátis
          </Button>
          <Button variant="ghost" onClick={onClose} className="w-full rounded-full text-slate-500">
            Continuar só lendo
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default LoginInviteDialog;
