import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import PasseiAvatar, { PASSEI_AVATARS, PasseiAvatarDrawing, encodePasseiAvatar, passeiAvatarFromValue } from "@/components/PasseiAvatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Calendar, Clock } from "lucide-react";
import PlanBadge from "@/components/PlanBadge";
import PasseiCharacter from "@/components/PasseiCharacters";
import ProfileInterestAreas from "@/components/ProfileInterestAreas";
import { UserPlan } from "@/types";
import { useStripeSubscription } from "@/hooks/useStripeSubscription";
import { Dialog, DialogContent, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";

const UserProfile = () => {
  const { user, userProfile, updateProfile, isPro } = useAuth();
  const [name, setName] = useState("");
  const [avatar, setAvatar] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [avatarMode, setAvatarMode] = useState<"foto" | "desenho">("foto");
  const [selectedDrawing, setSelectedDrawing] = useState<string>(PASSEI_AVATARS[0].id);
  const [avatarRemoved, setAvatarRemoved] = useState(false);
  const [loading, setLoading] = useState(false);
  const { toast } = useToast();
  const navigate = useNavigate();
  const { cancelSubscription, isLoading: isLoadingStripe } = useStripeSubscription();
  const [showCancelDialog, setShowCancelDialog] = useState(false);

  useEffect(() => {
    console.log("UserProfile useEffect - userProfile:", userProfile);
    console.log("userProfile?.name:", userProfile?.name);
    console.log("Tipo do userProfile?.name:", typeof userProfile?.name);
    
    if (userProfile?.name) {
      console.log("Setting name from userProfile:", userProfile.name);
      setName(userProfile.name);
    } else {
      console.log("No name in userProfile, setting empty string");
      setName("");
    }
    
    if (userProfile?.avatar_url) {
      const drawing = passeiAvatarFromValue(userProfile.avatar_url);
      if (drawing) {
        setAvatarMode("desenho");
        setSelectedDrawing(drawing.id);
        setAvatarPreview(null);
      } else {
        setAvatarMode("foto");
        setAvatarPreview(userProfile.avatar_url);
      }
      setAvatarRemoved(false);
    }
  }, [userProfile]);

  // Calculate days until subscription expires
  const getSubscriptionDaysLeft = () => {
    if (!userProfile?.subscription_end_date) return null;
    
    const endDate = new Date(userProfile.subscription_end_date);
    const today = new Date();
    const diffTime = endDate.getTime() - today.getTime();
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    
    return diffDays;
  };

  const subscriptionDaysLeft = getSubscriptionDaysLeft();

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      
      // Check file size (max 2MB)
      if (file.size > 2 * 1024 * 1024) {
        toast({
          title: "Arquivo muito grande",
          description: "A imagem deve ter no máximo 2MB",
          variant: "destructive",
        });
        return;
      }
      
      // Check file type
      if (!file.type.startsWith('image/')) {
        toast({
          title: "Formato inválido",
          description: "Por favor, envie apenas arquivos de imagem",
          variant: "destructive",
        });
        return;
      }
      
      setAvatar(file);
      setAvatarMode("foto");
      setAvatarRemoved(false);
      // Create preview URL
      const url = URL.createObjectURL(file);
      setAvatarPreview(url);
    }
  };
  
  const uploadAvatar = async (): Promise<string | null> => {
    if (!avatar || !user) return null;
    
    try {
      const fileExt = avatar.name.split('.').pop();
      const fileName = `${user.id}/avatar.${fileExt}`;
      
      const { error: uploadError } = await supabase
        .storage
        .from('avatars')
        .upload(fileName, avatar, { upsert: true });
        
      if (uploadError) throw uploadError;
      
      const { data } = supabase
        .storage
        .from('avatars')
        .getPublicUrl(fileName);
        
      return data.publicUrl;
    } catch (error) {
      console.error("Error uploading avatar:", error);
      return null;
    }
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    
    if (!user || !updateProfile) return;
    
    console.log("Submitting profile update with name:", name);
    setLoading(true);
    
    try {
      // Foto enviada ou desenho escolhido salvam no mesmo avatar_url,
      // sem migration: desenho vai como passei-avatar:<id>.
      let avatarUrl: string | undefined = undefined;
      if (avatarMode === "desenho") {
        avatarUrl = encodePasseiAvatar(selectedDrawing);
      } else if (avatar) {
        const newAvatarUrl = await uploadAvatar();
        if (!newAvatarUrl) throw new Error("Não deu para enviar a foto. Tente outra imagem.");
        avatarUrl = newAvatarUrl;
      } else if (avatarRemoved) {
        avatarUrl = "";
      }
      
      // Update profile with name and possibly new avatar URL
      const result = await updateProfile({ 
        name: name.trim() || undefined,
        avatarUrl: avatarUrl
      });
      
      console.log("Profile update result:", result);
      if (!result) throw new Error("Não deu para salvar o perfil agora.");
      setAvatar(null);
      setAvatarRemoved(false);
      toast({
        title: "Perfil atualizado",
        description: "Suas informações foram atualizadas com sucesso.",
      });
    } catch (error: any) {
      console.error("Error updating profile:", error);
      toast({
        title: "Erro ao atualizar perfil",
        description: error.message || "Ocorreu um erro ao atualizar seu perfil",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  if (!user) {
    navigate("/login");
    return null;
  }

  // Handle the UserPlan type safely
  const userPlan: UserPlan = (userProfile?.plan as UserPlan) || "gratuito";

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 bg-white px-4 pb-28 pt-4 font-sans sm:px-6 sm:pt-7 md:pb-12">
      {/* Chamada para upgrade no plano gratuito */}
      {!isPro() && (
        <Card className="overflow-hidden rounded-[28px] border-2 border-[#58CC02] bg-[#f7fff0] shadow-[0_4px_0_#46A302]">
          <CardContent className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
            <div className="flex items-center gap-3">
              <PasseiCharacter variant="plan" bodyColor="#58cc02" className="h-20 w-20 shrink-0 sm:h-24 sm:w-24" label="" />
              <div>
                <h2 className="font-display text-[24px] font-black lowercase leading-tight text-[#4b4b4b]">premium anual por R$ 9,90/mês</h2>
                <p className="mt-1 text-sm font-bold text-[#777]">Total R$ 118,80/ano no cartão.</p>
                <p className="mt-1 text-xs font-bold text-[#999]">você está no grátis</p>
              </div>
            </div>
            <Button
              onClick={() => navigate("/subscription")}
              className="h-12 w-full shrink-0 rounded-2xl bg-[#58CC02] px-7 font-black uppercase text-white shadow-[0_4px_0_#46A302] transition hover:bg-[#61E002] active:translate-y-[2px] active:shadow-[0_2px_0_#46A302] sm:w-auto"
            >
              Ver planos
            </Button>
          </CardContent>
        </Card>
      )}

      <Card className="overflow-hidden rounded-[28px] border-2 border-[#e5e5e5] bg-white shadow-[0_4px_0_#1cb0f6]">
        <CardHeader className="px-5 pb-2 pt-5 sm:px-6">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <PasseiCharacter variant="wave" bodyColor="#ff9600" className="h-16 w-16 shrink-0 sm:h-20 sm:w-20" label="" />
              <div>
                <CardTitle className="font-display text-[30px] font-black lowercase leading-none text-[#58CC02]">meu perfil</CardTitle>
                <CardDescription className="mt-1 font-bold text-[#777]">Foto, desenho e seus dados</CardDescription>
              </div>
            </div>
            <PlanBadge plan={userPlan} />
          </div>
        </CardHeader>
        
        <CardContent className="px-5 pb-5 pt-3 sm:px-6 sm:pb-6">
          <form onSubmit={handleSubmit} className="space-y-6">
            <div className="flex flex-col sm:flex-row items-center gap-6">
              <div className="flex w-full flex-col items-center sm:w-auto">
                <span className="rounded-full ring-4 ring-[#d7ffb8]">
                  <PasseiAvatar
                    value={avatarMode === "desenho" ? encodePasseiAvatar(selectedDrawing) : avatarPreview} gesture={avatarMode === "desenho"}
                    name={name || "Aluno"}
                    className="h-24 w-24 text-2xl"
                    fallbackClassName="bg-[#d7ffb8] text-[#46a302]"
                  />
                </span>

                <div className="mt-4 grid w-full max-w-xs grid-cols-2 rounded-full border-2 border-[#e5e5e5] bg-white p-1 shadow-[0_3px_0_#e5e5e5]" role="tablist" aria-label="Foto ou desenho do perfil">
                  <button type="button" role="tab" aria-selected={avatarMode === "foto"} onClick={() => setAvatarMode("foto")} className={`rounded-full px-4 py-2 text-sm font-extrabold ${avatarMode === "foto" ? "bg-[#58CC02] text-white shadow-[0_3px_0_#46a302]" : "text-[#777]"}`}>
                    Foto
                  </button>
                  <button type="button" role="tab" aria-selected={avatarMode === "desenho"} onClick={() => { setAvatarMode("desenho"); setAvatarRemoved(false); }} className={`rounded-full px-4 py-2 text-sm font-extrabold ${avatarMode === "desenho" ? "bg-green-500 text-white shadow-[0_3px_0_#46a302]" : "text-slate-600"}`}>
                    Desenho
                  </button>
                </div>

                {avatarMode === "foto" ? (
                  <div className="mt-3 flex items-center">
                    <label htmlFor="avatar-upload" className="cursor-pointer rounded-full border-2 border-[#e5e5e5] bg-white px-4 py-2 text-sm font-black text-[#46a302] shadow-[0_3px_0_#e5e5e5] transition active:translate-y-[2px] active:shadow-[0_1px_0_#e5e5e5]">
                      {avatarPreview ? "Alterar foto" : "Adicionar foto"}
                      <input type="file" id="avatar-upload" accept="image/*" className="hidden" onChange={handleFileChange} />
                    </label>
                    {avatarPreview && (
                      <button type="button" className="ml-2 text-sm font-black text-[#ff4b4b]" onClick={() => { setAvatarPreview(null); setAvatar(null); setAvatarRemoved(true); }}>
                        Remover
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="mt-4 w-full max-w-sm">
                    <p className="mb-2 text-center text-sm font-black text-[#777]">Escolha seu desenho</p>
                    <div className="grid grid-cols-4 gap-2">
                      {PASSEI_AVATARS.map((option) => (
                        <button
                          key={option.id}
                          type="button"
                          aria-label={option.label}
                          aria-pressed={selectedDrawing === option.id}
                          onClick={() => setSelectedDrawing(option.id)}
                          className={`rounded-full p-0.5 transition ${selectedDrawing === option.id ? "ring-4 ring-[#58CC02]" : "ring-2 ring-[#e5e5e5] hover:ring-[#d7ffb8]"}`}
                        >
                          <PasseiAvatarDrawing option={option} className="h-full w-full rounded-full" label="" gesture />
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
              
              <div className="flex-1 w-full">
                <div className="space-y-4">
                  <div>
                    <label htmlFor="name" className="text-sm font-black text-[#4b4b4b]">
                      Nome completo
                    </label>
                    <Input
                      id="name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Seu nome completo"
                      className="mt-1 h-12 rounded-2xl border-2 border-[#e5e5e5] font-bold text-[#4b4b4b] focus-visible:border-[#58CC02] focus-visible:ring-[#d7ffb8]"
                    />
                  </div>
                  
                  <div>
                    <label htmlFor="email" className="text-sm font-black text-[#4b4b4b]">
                      Email
                    </label>
                    <Input
                      id="email"
                      value={user.email || ""}
                      disabled
                      className="mt-1 h-12 rounded-2xl border-2 border-[#e5e5e5] bg-[#fafafa] font-bold text-[#777]"
                    />
                    <p className="mt-1 text-xs font-bold text-[#999]">
                      O email não pode ser alterado
                    </p>
                  </div>
                </div>
              </div>
            </div>
            
            <div className="flex justify-end">
              <Button 
                type="submit" 
                disabled={loading}
                className="h-12 w-full rounded-2xl bg-[#58CC02] px-7 font-black uppercase text-white shadow-[0_4px_0_#46A302] transition hover:bg-[#61E002] active:translate-y-[2px] active:shadow-[0_2px_0_#46A302] sm:w-auto"
              >
                {loading ? "Salvando..." : "Salvar alterações"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Subscription Status Card */}
      {isPro() && userProfile?.subscription_end_date && (
        <Card className="overflow-hidden rounded-[28px] border-2 border-[#e5e5e5] bg-white shadow-[0_4px_0_#ffc800]">
          <CardHeader className="px-5 pb-2 pt-5 sm:px-6">
            <div className="flex items-center gap-2">
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#d7ffb8]"><Calendar className="h-5 w-5 text-[#46a302]" /></span>
              <CardTitle className="font-display text-[22px] font-black lowercase text-[#58CC02]">status da assinatura</CardTitle>
            </div>
          </CardHeader>
          <CardContent className="px-5 pb-5 pt-3 sm:px-6">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[#d7ffb8]">
                  <Clock className="h-4 w-4 text-[#46a302]" />
                </div>
                <div>
                  <p className="font-black text-[#4b4b4b]">
                    {subscriptionDaysLeft !== null && subscriptionDaysLeft > 0
                      ? `${subscriptionDaysLeft} ${subscriptionDaysLeft === 1 ? 'dia restante' : 'dias restantes'}`
                      : subscriptionDaysLeft === 0
                      ? 'Expira hoje'
                      : 'Assinatura expirada'
                    }
                  </p>
                  <p className="text-sm font-bold text-[#777]">
                    Vence em: {new Date(userProfile.subscription_end_date).toLocaleDateString('pt-BR')}
                  </p>
                </div>
              </div>
              <div className="space-y-2 text-left sm:text-right">
                <div className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${
                  subscriptionDaysLeft !== null && subscriptionDaysLeft > 0
                    ? userProfile?.subscription_status === 'canceled' 
                      ? 'bg-amber-100 text-amber-800'
                      : subscriptionDaysLeft > 30
                      ? 'bg-green-100 text-green-800'
                      : 'bg-yellow-100 text-yellow-800'
                    : 'bg-red-100 text-red-800'
                }`}>
                  {subscriptionDaysLeft !== null && subscriptionDaysLeft > 0
                    ? userProfile?.subscription_status === 'canceled' 
                      ? 'Cancelada (ativa até expiração)'
                      : 'Ativa'
                    : 'Expirada'
                  }
                </div>
                {userProfile?.subscription_status !== 'canceled' ? (
                  <Button
                    variant="destructive"
                    size="sm"
                    className="mt-2 rounded-2xl font-black shadow-[0_3px_0_#c92f2f] active:translate-y-[2px] active:shadow-[0_1px_0_#c92f2f]"
                    onClick={() => setShowCancelDialog(true)}
                    disabled={isLoadingStripe}
                  >
                    {isLoadingStripe ? (
                      <>
                        <Clock className="h-4 w-4 mr-2 animate-spin" />
                        Processando...
                      </>
                    ) : (
                      "Cancelar assinatura"
                    )}
                  </Button>
                ) : (
                  <div className="text-sm text-amber-700 mt-2">
                    Assinatura cancelada<br/>
                    <span className="text-xs text-gray-500">
                      Acesso mantido até {new Date(userProfile.subscription_end_date).toLocaleDateString('pt-BR')}
                    </span>
                  </div>
                )}
              </div>
            </div>
          </CardContent>
        </Card>
      )}
      {/* Modal de confirmação de cancelamento */}
      <Dialog open={showCancelDialog} onOpenChange={setShowCancelDialog}>
        <DialogContent className="rounded-[28px] border-2 border-[#e5e5e5] bg-white font-sans shadow-[0_4px_0_#e5e5e5]">
          <DialogTitle className="font-display text-[24px] font-black lowercase text-[#58CC02]">cancelar assinatura</DialogTitle>
          <DialogDescription>
            Tem certeza que deseja cancelar sua assinatura Premium? Você será redirecionado para o Stripe onde poderá confirmar o cancelamento. Sua conta será automaticamente rebaixada para gratuita após o cancelamento.
          </DialogDescription>
          <DialogFooter>
            <Button variant="outline" className="rounded-2xl border-2 border-[#e5e5e5] font-black text-[#4b4b4b] shadow-[0_3px_0_#e5e5e5]" onClick={() => setShowCancelDialog(false)}>
              Não, manter Premium
            </Button>
            <Button
              variant="destructive"
              className="rounded-2xl font-black shadow-[0_3px_0_#c92f2f]"
              onClick={async () => {
                setShowCancelDialog(false);
                await cancelSubscription();
              }}
              disabled={isLoadingStripe}
            >
              {isLoadingStripe ? "Redirecionando..." : "Sim, cancelar assinatura"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Áreas de Interesse */}
      <ProfileInterestAreas />
    </div>
  );
};

export default UserProfile;
