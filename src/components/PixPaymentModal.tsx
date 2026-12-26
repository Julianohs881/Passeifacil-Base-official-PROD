import React, { useState, useEffect, useRef } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useMercadoPagoPix } from "@/hooks/useMercadoPagoPix";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { Copy, Download, CheckCircle, XCircle } from "lucide-react";
import QRCode from "qrcode.react";

interface PixPaymentModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

export const PixPaymentModal = ({ isOpen, onClose, onSuccess }: PixPaymentModalProps) => {
  const [paymentData, setPaymentData] = useState<any>(null);
  const [copied, setCopied] = useState(false);
  const [paymentStatus, setPaymentStatus] = useState<'pending' | 'approved' | 'failed'>('pending');
  const [activatingPremium, setActivatingPremium] = useState(false);
  const [premiumPending, setPremiumPending] = useState(false);
  const [premiumConfirmed, setPremiumConfirmed] = useState(false);
  const activationRunRef = useRef(0);
  const checkingRef = useRef(false);
  // Quem já era Premium renovando não pode ser dado como "pagou"
  // só porque o perfil já estava Premium antes deste Pix.
  const wasProAtCreationRef = useRef(false);
  
  const { createPixPayment, loading, error } = useMercadoPagoPix();
  const { user, refreshProfile, isPro } = useAuth();
  const { toast } = useToast();

  useEffect(() => {
    if (isOpen && !paymentData) {
      handleCreatePayment();
    }
  }, [isOpen]);

  const handleCreatePayment = async () => {
    wasProAtCreationRef.current = typeof isPro === 'function' ? isPro() : false;
    const data = await createPixPayment();
    if (data) {
      setPaymentData(data);
    }
  };

  const handleRegeneratePayment = async () => {
    activationRunRef.current++;
    setPaymentData(null);
    setPaymentStatus('pending');
    setActivatingPremium(false);
    setPremiumPending(false);
    setPremiumConfirmed(false);
    await handleCreatePayment();
  };

  const copyToClipboard = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      toast({
        title: "Copiado!",
        description: "Código PIX copiado para a área de transferência.",
      });
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      toast({
        title: "Erro",
        description: "Não foi possível copiar o código.",
        variant: "destructive",
      });
    }
  };

  const downloadQRCode = () => {
    if (!paymentData?.qr_code_base64) return;
    
    const link = document.createElement('a');
    link.download = 'pix-qrcode.png';
    link.href = `data:image/png;base64,${paymentData.qr_code_base64}`;
    link.click();
  };

  const checkPaymentStatus = async () => {
    if (!paymentData?.payment_id || activatingPremium || checkingRef.current) return;
    checkingRef.current = true;

    try {
      // Verificar status no MercadoPago
      const response = await fetch(`https://api.mercadopago.com/v1/payments/${paymentData.payment_id}`, {
        headers: {
          'Authorization': `Bearer ${import.meta.env.VITE_MERCADOPAGO_ACCESS_TOKEN}`
        }
      });
      
      const payment = await response.json();
      
      if (payment.status === 'approved' || payment.date_approved) {
        setPaymentStatus('approved');
        setPremiumPending(false);
        setPremiumConfirmed(false);
        setActivatingPremium(true);

        // O webhook pode demorar mais que a antiga espera fixa de 2s.
        // Busca o perfil fresco, sem cache, em tentativas curtas por
        // até cerca de 35s. Só diz que ativou quando o Premium aparece.
        const run = ++activationRunRef.current;
        let confirmed = false;
        try {
          for (const delay of [0, 1500, 2500, 4000, 6000, 9000, 12000]) {
            if (delay > 0) {
              await new Promise(resolve => setTimeout(resolve, delay));
            }
            if (run !== activationRunRef.current) return;
            confirmed = await refreshProfile().catch(() => false);
            if (run !== activationRunRef.current) return;
            if (confirmed) break;
          }
        } finally {
          if (run === activationRunRef.current) {
            setActivatingPremium(false);
          }
        }

        if (confirmed) {
          setPremiumConfirmed(true);
          toast({
            title: "Pagamento aprovado!",
            description: "Seu plano Premium foi ativado com sucesso!",
          });
          onSuccess?.();
          setTimeout(() => onClose(), 2000);
        } else {
          setPremiumPending(true);
          toast({
            title: "Pagamento aprovado!",
            description: "Seu Premium ainda está liberando. Aguarde um pouco e verifique de novo.",
          });
        }
      } else if (payment.status === 'rejected' || payment.status === 'cancelled') {
        setPaymentStatus('failed');
      } else if (!response.ok && !wasProAtCreationRef.current) {
        // A consulta direta ao Mercado Pago falhou, mas o webhook
        // pode já ter liberado: confirma pelo perfil fresco.
        const confirmed = await refreshProfile().catch(() => false);
        if (confirmed) {
          setPaymentStatus('approved');
          setPremiumPending(false);
          setPremiumConfirmed(true);
          toast({
            title: "Pagamento aprovado!",
            description: "Seu plano Premium foi ativado com sucesso!",
          });
          onSuccess?.();
          setTimeout(() => onClose(), 2000);
        }
      }
    } catch (err) {
      console.error('Erro ao verificar status:', err);
      if (!wasProAtCreationRef.current) {
        const confirmed = await refreshProfile().catch(() => false);
        if (confirmed) {
          setPaymentStatus('approved');
          setPremiumPending(false);
          setPremiumConfirmed(true);
          toast({
            title: "Pagamento aprovado!",
            description: "Seu plano Premium foi ativado com sucesso!",
          });
          onSuccess?.();
          setTimeout(() => onClose(), 2000);
        }
      }
    } finally {
      checkingRef.current = false;
    }
  };

  // Polling da liberação: enquanto o QR Code está na tela e o
  // pagamento segue pendente, verifica sozinho a cada 4s. Antes só
  // verificava se a pessoa tocasse em "Verificar Pagamento", então
  // quem pagava e esperava ficava sem Premium na tela. Para ao
  // aprovar/falhar, ao fechar, ao trocar o QR Code e após 15 min
  // (o botão manual continua valendo depois disso).
  const checkPaymentStatusRef = useRef(checkPaymentStatus);
  checkPaymentStatusRef.current = checkPaymentStatus;
  useEffect(() => {
    if (!isOpen || !paymentData?.payment_id || paymentStatus !== 'pending') return;
    const startedAt = Date.now();
    const firstCheck = setTimeout(() => { void checkPaymentStatusRef.current(); }, 2500);
    const interval = setInterval(() => {
      if (Date.now() - startedAt > 15 * 60 * 1000) {
        clearInterval(interval);
        return;
      }
      void checkPaymentStatusRef.current();
    }, 4000);
    return () => {
      clearTimeout(firstCheck);
      clearInterval(interval);
    };
  }, [isOpen, paymentData?.payment_id, paymentStatus]);

  const handleClose = () => {
    activationRunRef.current++;
    setPaymentData(null);
    setPaymentStatus('pending');
    setActivatingPremium(false);
    setPremiumPending(false);
    setPremiumConfirmed(false);
    setCopied(false);
    onClose();
  };

  return (
    <Dialog open={isOpen} onOpenChange={handleClose}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Pagamento PIX - Plano Premium</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          {loading && (
            <div className="text-center py-8">
              <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-green-500 mx-auto mb-4"></div>
              <p>Criando pagamento PIX...</p>
            </div>
          )}

          {error && (
            <div className="text-center py-8">
              <XCircle className="h-12 w-12 text-red-500 mx-auto mb-4" />
              <p className="text-red-600 mb-4">{error}</p>
              <Button onClick={handleCreatePayment} variant="outline">
                Tentar novamente
              </Button>
            </div>
          )}

          {paymentData && !loading && (
            <>
              <div className="text-center">
                <p className="text-sm text-gray-600 mb-4">
                  Escaneie o QR Code ou copie o código PIX para pagar R$ 19,90
                </p>
                
                <div className="bg-white p-4 rounded-2xl border inline-block mb-4">
                  <QRCode value={paymentData.qr_code} size={200} />
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between bg-gray-50 p-3 rounded">
                    <span className="text-sm font-medium">Código PIX:</span>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => copyToClipboard(paymentData.qr_code)}
                      className="ml-2"
                    >
                      {copied ? <CheckCircle className="h-4 w-4 text-green-500" /> : <Copy className="h-4 w-4" />}
                    </Button>
                  </div>
                  
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleRegeneratePayment}
                    className="w-full"
                    disabled={loading || activatingPremium}
                  >
                    {loading ? "Gerando..." : "Gerar novo QR Code"}
                  </Button>
                  
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={downloadQRCode}
                    className="w-full"
                  >
                    <Download className="h-4 w-4 mr-2" />
                    Baixar QR Code
                  </Button>
                </div>
              </div>

              <div className="flex space-x-2">
                <Button
                  onClick={checkPaymentStatus}
                  className="flex-1"
                  variant="outline"
                  disabled={activatingPremium}
                >
                  {activatingPremium ? "Liberando Premium..." : "Verificar Pagamento"}
                </Button>
                <Button
                  onClick={handleClose}
                  variant="outline"
                >
                  Fechar
                </Button>
              </div>

              {paymentStatus === 'pending' && (
                <p className="text-center text-sm text-gray-500">
                  Assim que o Pix cair, seu Premium libera sozinho aqui. Não precisa fechar esta tela.
                </p>
              )}

              {paymentStatus === 'approved' && (
                <div className="text-center py-4 bg-green-50 rounded-2xl">
                  <CheckCircle className="h-8 w-8 text-green-500 mx-auto mb-2" />
                  <p className="text-green-700 font-medium">
                    {premiumConfirmed
                      ? "Pagamento aprovado! Premium ativado!"
                      : activatingPremium
                        ? "Pagamento aprovado! Liberando seu Premium..."
                        : premiumPending
                          ? "Pagamento aprovado! Premium ainda está liberando. Aguarde um pouco e toque em Verificar Pagamento de novo. Se não aparecer, atualize a página."
                          : "Pagamento aprovado!"}
                  </p>
                </div>
              )}

              {paymentStatus === 'failed' && (
                <div className="text-center py-4 bg-red-50 rounded-2xl">
                  <XCircle className="h-8 w-8 text-red-500 mx-auto mb-2" />
                  <p className="text-red-700 font-medium">Pagamento não aprovado</p>
                </div>
              )}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}; 