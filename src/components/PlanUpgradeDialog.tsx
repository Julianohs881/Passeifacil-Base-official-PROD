import React, { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "./ui/button";
import { Check, Crown } from "lucide-react";
import ChoosePaymentModal from "./ChoosePaymentModal";
import { useAuth } from "@/context/AuthContext";
import { useNavigate } from "react-router-dom";

interface PlanUpgradeDialogProps {
  isOpen: boolean;
  onClose: () => void;
}

const PlanUpgradeDialog: React.FC<PlanUpgradeDialogProps> = ({ isOpen, onClose }) => {
  const { user, userProfile } = useAuth();
  const navigate = useNavigate();
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);

  return (
    <>
      <Dialog open={isOpen} onOpenChange={onClose}>
        <DialogContent className="rounded-[2rem] sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex flex-col items-center text-center">
              <span className="mb-3 rounded-full bg-[#ffc800] p-3.5 shadow-[0_4px_0_#e0a800]">
                <Crown className="h-6 w-6 text-[#4b4b4b]" />
              </span>
              Assinar Premium
            </DialogTitle>
            <DialogDescription className="text-center">
              <strong className="text-[#4b4b4b]">R$ 9,90/mês no anual</strong> (R$ 118,80/ano no cartão) ou R$ 19,90/mês no Pix ou cartão.
            </DialogDescription>
          </DialogHeader>

          <ul className="space-y-2.5 text-[15px] font-semibold text-[#4b4b4b]">
            {[
              "Tudo do grátis",
              "Provas da turma na Comunidade",
              "Duelo nas provas da Comunidade",
              "Mais IA pra criar com seu material",
              "Revisão dos seus erros",
                          ].map((item) => (
              <li key={item} className="flex items-center gap-2">
                <Check className="h-5 w-5 shrink-0 text-[#58cc02]" strokeWidth={3} />
                {item}
              </li>
            ))}
          </ul>
          <p className="rounded-2xl bg-[#f7f7f7] px-4 py-3 text-center text-sm font-semibold text-[#777]">
            No grátis: criar com seu material, perguntas pra turma, duelo com um colega e Duda na questão que você errou.
          </p>

          <DialogFooter className="sm:justify-center">
            <Button
              className="h-12 rounded-full bg-[#58cc02] font-extrabold text-white shadow-[0_4px_0_#46a302] hover:bg-[#61e002] sm:w-full"
              onClick={() => {
                if (!user) {
                  onClose();
                  navigate("/register?plano=premium");
                  return;
                }
                setPaymentModalOpen(true);
              }}
            >
              <Crown className="mr-2 h-4 w-4" />
              Assinar Premium · Pix ou cartão
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ChoosePaymentModal
        open={paymentModalOpen}
        onOpenChange={setPaymentModalOpen}
        userEmail={userProfile?.email || user?.email || ""}
      />
    </>
  );
};

export default PlanUpgradeDialog;
