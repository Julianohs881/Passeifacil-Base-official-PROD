import React, { useState } from 'react';
import { Dialog, DialogContent, DialogTitle, DialogDescription, DialogFooter } from './ui/dialog';
import { Button } from './ui/button';
import { useStripeSubscription } from '@/hooks/useStripeSubscription';
import { PixPaymentModal } from './PixPaymentModal';
import { trackEvent } from '@/lib/analytics';
import { PROMOCAO_30_DIAS_ATIVA } from '@/lib/promotion';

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
    trackEvent("begin_checkout", { plano: plan, metodo: "cartao" });
    if (PROMOCAO_30_DIAS_ATIVA) trackEvent("trial_start", { plano: plan, metodo: "cartao" });
    await createCheckoutSession(plan);
  };

  const handlePix = () => {
    trackEvent("begin_checkout", { plano: plan, metodo: "pix" });
    onOpenChange(false);
    setIsPixModalOpen(true);
  };

  const handlePixModalClose = () => {
    setIsPixModalOpen(false);
  };

  const handlePixSuccess = () => {
    trackEvent("purchase", { plano: plan, metodo: "pix", valor: 19.9 });
    setIsPixModalOpen(false);
    onOpenChange(false);
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="mx-auto w-[calc(100vw-2rem)] max-w-[420px] min-w-0 overflow-x-hidden sm:max-w-[420px]">
          <DialogTitle className="pr-8 leading-snug">Escolha a forma de pagamento</DialogTitle>
          <DialogDescription>
            {PROMOCAO_30_DIAS_ATIVA ? (plan === 'annual' ? 'Volta às aulas: 30 dias grátis no cartão na primeira assinatura. Depois, R$ 118,80/ano (R$ 9,90/mês), cobrado sozinho se não cancelar. Cancele quando quiser.' : 'Volta às aulas: 30 dias grátis no cartão na primeira assinatura. Depois, R$ 19,90/mês cobrado sozinho se não cancelar. No Pix não tem trial: R$ 19,90 por 30 dias.') : (plan === 'annual' ? 'Anual no cartão: R$ 118,80/ano (R$ 9,90/mês), cobrado sozinho se não cancelar. Cancele quando quiser.' : 'Mensal: R$ 19,90/mês no cartão, cobrado sozinho se não cancelar, ou R$ 19,90 por 30 dias no Pix.')}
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
                <span className="max-w-full">{isLoading ? 'Processando...' : PROMOCAO_30_DIAS_ATIVA ? 'Começar 30 dias grátis no cartão' : 'Assinar no cartão'}</span>
                {!isLoading && (
                  <span className="max-w-full text-xs font-bold normal-case text-white/90">{PROMOCAO_30_DIAS_ATIVA ? "Sem cobrança hoje. Cancele antes dos 30 dias e não paga nada." : "Renova sozinho. Cancele quando quiser."}</span>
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
