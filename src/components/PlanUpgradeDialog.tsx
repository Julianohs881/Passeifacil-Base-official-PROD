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
import { Check, Crown, X, Loader2 } from "lucide-react";
import { useStripeSubscription } from "@/hooks/useStripeSubscription";
import ChoosePaymentModal from "./ChoosePaymentModal";
import { useAuth } from "@/context/AuthContext";

interface PlanUpgradeDialogProps {
  isOpen: boolean;
  onClose: () => void;
}

const PlanUpgradeDialog: React.FC<PlanUpgradeDialogProps> = ({ isOpen, onClose }) => {
  const { createCheckoutSession, isLoading } = useStripeSubscription();
  const { userProfile } = useAuth();
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);

  const handleUpgrade = async () => {
    const result = await createCheckoutSession();
    if (result.success) {
      onClose();
    }
  };
  
  return (
    <>
      <Dialog open={isOpen} onOpenChange={onClose}>
        <DialogContent className="rounded-[2rem] sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-center flex flex-col items-center">
              <div className="mb-3 rounded-full bg-gradient-to-r from-green-500 to-emerald-500 p-3.5 shadow-[0_10px_24px_rgba(34,197,94,0.35)]">
                <Crown className="h-6 w-6 text-white" />
              </div>
              <span>Upgrade para Plano Premium</span>
            </DialogTitle>
            <DialogDescription className="text-center">
              Desfrute de todas as funcionalidades premium do Passei Fácil.
            </DialogDescription>
          </DialogHeader>

          {/* Comparison Table */}
          <div className="overflow-auto">
            <table className="w-full border-collapse">
              <thead className="bg-[#0B1F3A] text-white">
                <tr>
                  <th className="p-3 text-left border-b">Função</th>
                  <th className="p-3 text-center border-b">Gratuito</th>
                  <th className="p-3 text-center border-b">Premium</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-b hover:bg-gray-50">
                  <td className="p-3">Criar quiz manualmente</td>
                  <td className="p-3 text-center">
                    <Check className="h-5 w-5 mx-auto text-green-500" />
                  </td>
                  <td className="p-3 text-center">
                    <Check className="h-5 w-5 mx-auto text-green-500" />
                  </td>
                </tr>
                <tr className="border-b hover:bg-gray-50">
                  <td className="p-3">Criar questões com IA</td>
                  <td className="p-3 text-center">
                    <X className="h-5 w-5 mx-auto text-red-500" />
                  </td>
                  <td className="p-3 text-center flex justify-center items-center">
                    <Check className="h-5 w-5 text-green-500 mr-1" />
                    <span>(50)</span>
                  </td>
                </tr>
                <tr className="border-b hover:bg-gray-50">
                  <td className="p-3">Explorar quizzes públicos</td>
                  <td className="p-3 text-center">
                    <Check className="h-5 w-5 mx-auto text-green-500" />
                    <span className="block text-xs text-gray-500">até 3 questões por quiz</span>
                  </td>
                  <td className="p-3 text-center">
                    <Check className="h-5 w-5 mx-auto text-green-500" />
                  </td>
                </tr>
                <tr className="border-b hover:bg-gray-50">
                  <td className="p-3">Compartilhar/importar/exportar</td>
                  <td className="p-3 text-center">
                    <X className="h-5 w-5 mx-auto text-red-500" />
                  </td>
                  <td className="p-3 text-center">
                    <Check className="h-5 w-5 mx-auto text-green-500" />
                  </td>
                </tr>
                <tr className="border-b hover:bg-gray-50">
                  <td className="p-3">Suporte prioritário</td>
                  <td className="p-3 text-center">
                    <X className="h-5 w-5 mx-auto text-red-500" />
                  </td>
                  <td className="p-3 text-center">
                    <Check className="h-5 w-5 mx-auto text-green-500" />
                  </td>
                </tr>
                <tr className="border-b hover:bg-gray-50">
                  <td className="p-3">Preço</td>
                  <td className="p-3 text-center font-medium">
                    R$ 0,00
                  </td>
                  <td className="p-3 text-center font-medium">
                    R$ 19,90<span className="text-sm text-gray-500">/mês</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <DialogFooter className="sm:justify-center">
            <Button 
              className="h-12 rounded-full bg-green-600 font-bold hover:bg-green-700 sm:w-full"
              onClick={() => setPaymentModalOpen(true)}
            >
              <Crown className="h-4 w-4 mr-2" />
              Assinar o Premium
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ChoosePaymentModal
        open={paymentModalOpen}
        onOpenChange={setPaymentModalOpen}
        userEmail={userProfile?.email || ''}
      />
    </>
  );
};

export default PlanUpgradeDialog;
