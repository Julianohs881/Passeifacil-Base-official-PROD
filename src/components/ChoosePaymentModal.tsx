import React, { useState } from 'react';
import { Dialog, DialogContent, DialogTitle, DialogDescription, DialogFooter } from './ui/dialog';
import { Button } from './ui/button';
import { useStripeSubscription } from '@/hooks/useStripeSubscription';
import { PixPaymentModal } from './PixPaymentModal';

interface ChoosePaymentModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  userEmail: string;
  plan?: 'monthly' | 'annual';
}

const ChoosePaymentModal: React.FC<ChoosePaymentModalProps> = ({ open, onOpenChange, userEmail, plan = 'monthly' }) => {
  const { createCheckoutSession, isLoading } = useStripeSubscription();
  const [isPixModalOpen, setIsPixModalOpen] = useState(false);

  const handleCard = async () => {
    await createCheckoutSession(plan);
  };

  const handlePix = () => {
    onOpenChange(false);
    setIsPixModalOpen(true);
  };

  const handlePixModalClose = () => {
    setIsPixModalOpen(false);
  };

  const handlePixSuccess = () => {
    setIsPixModalOpen(false);
    onOpenChange(false);
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="mx-auto w-[calc(100vw-2rem)] max-w-[420px] min-w-0 overflow-x-hidden sm:max-w-[420px]">
          <DialogTitle className="pr-8 leading-snug">Escolha a forma de pagamento</DialogTitle>
          <DialogDescription>
            {plan === 'annual' ? 'Premium anual no cartão: cobrança de R$ 118,80 hoje, equivalente a R$ 9,90/mês. Renova uma vez por ano. Cancele quando quiser.' : 'Premium mensal: R$ 19,90/mês.'}
          </DialogDescription>
          <div className="mt-4 flex min-w-0 flex-col gap-3">
            <div className="relative min-w-0">
              {plan === 'monthly' && (
                <span className="absolute -top-2.5 right-4 z-10 rounded-full bg-[#FFC800] px-2.5 py-0.5 text-[11px] font-black uppercase tracking-wide text-[#4B4B4B]">
                  Recomendado
                </span>
              )}
              <Button
                onClick={handleCard}
                className="h-auto w-full min-w-0 flex-col gap-0.5 whitespace-normal break-words rounded-2xl border-b-4 border-[#46A302] bg-[#58CC02] px-3 py-3.5 text-center font-black uppercase leading-snug text-white hover:bg-[#61E002] active:translate-y-0.5 active:border-b-2"
                disabled={isLoading}
              >
                <span className="max-w-full">{isLoading ? 'Processando...' : plan === 'annual' ? 'Assinar anual no cartão' : 'Pagar com cartão de crédito'}</span>
                {plan === 'monthly' && !isLoading && (
                  <span className="max-w-full text-xs font-bold normal-case text-white/90">Renova sozinho todo mês. Cancele quando quiser.</span>
                )}
              </Button>
            </div>
            {plan === 'monthly' && (
              <Button
                onClick={handlePix}
                variant="outline"
                className="h-auto w-full min-w-0 flex-col gap-0.5 whitespace-normal break-words rounded-2xl border-2 border-[#E5E5E5] bg-white px-3 py-2.5 text-center font-extrabold uppercase leading-snug text-[#4B4B4B] hover:bg-[#F7F7F7]"
                disabled={isLoading}
              >
                <span className="max-w-full">Pagar com Pix</span>
                <span className="max-w-full text-xs font-semibold normal-case text-[#AFAFAF]">Você paga de novo a cada 30 dias.</span>
              </Button>
            )}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancelar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <PixPaymentModal
        isOpen={isPixModalOpen}
        onClose={handlePixModalClose}
        onSuccess={handlePixSuccess}
      />
    </>
  );
};

export default ChoosePaymentModal;
