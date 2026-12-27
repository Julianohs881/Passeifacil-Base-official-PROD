import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Label } from "@/components/ui/label";
import { Eye, EyeOff, Crown, Check } from "lucide-react";
import PasseiCharacter from "@/components/PasseiCharacters";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { signInWithGoogle, supabase } from "@/integrations/supabase/client";

const Register = () => {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const planoParam = searchParams.get("plano");   const planoEscolhido = planoParam === "premium-anual" ? "anual" : (planoParam === "premium-mensal" || planoParam === "premium") ? "mensal" : null;   const veioDoPremium = planoEscolhido !== null;   const planoQuery = planoEscolhido === "anual" ? "premium-anual" : "premium-mensal";
  const [showPassword, setShowPassword] = useState(false);
  const [aceitouTermos, setAceitouTermos] = useState(false);
  const { toast } = useToast();

  const handleGoogleSignUp = async () => {
    try {
      setLoading(true);
      setError("");
      if (veioDoPremium) {
        try { sessionStorage.setItem("pf_assinar_apos_cadastro", planoEscolhido ?? "mensal"); } catch { /* segue */ }
      }
      if (!veioDoPremium) { try { sessionStorage.removeItem("pf_assinar_apos_cadastro"); } catch { /* segue */ } }       await signInWithGoogle();
    } catch (error: any) {
      console.error("Erro no cadastro com Google:", error);
      const mensagem = "Não foi possível cadastrar com Google. Tente de novo.";
      setError(mensagem);
      toast({
        title: "Erro no cadastro com Google",
        description: mensagem,
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const createAccount = async (userData: { name: string; email: string; password: string }) => {
    
    try {
      setLoading(true);
      setError("");
      
      console.log("Iniciando cadastro para:", userData.email, "com nome:", userData.name);
      
      // Criar conta com email e senha
      const { data, error: signUpError } = await supabase.auth.signUp({
        email: userData.email,
        password: userData.password,
        options: {
          emailRedirectTo: `${window.location.origin}/auth/callback`
        }
      });
      
      if (signUpError) throw signUpError;
      
      if (data.user) {
        console.log("Usuário criado com sucesso:", data.user.id);
        
        // Aguardar um pouco para garantir que o usuário foi criado
        await new Promise(resolve => setTimeout(resolve, 1000));
        
        // Verificar se o perfil já existe
        const { data: existingProfile } = await supabase
          .from('profiles')
          .select('id, name')
          .eq('id', data.user.id)
          .single();
          
        console.log("Perfil existente:", existingProfile);
        
        if (!existingProfile) {
          // Criar perfil do usuário com o nome e áreas de interesse
          console.log("Criando perfil para usuário:", data.user.id);
          const { error: profileError } = await supabase
            .from('profiles')
            .insert([
              {
                id: data.user.id,
                name: userData.name.trim(),
                email: userData.email,
                plan: 'gratuito',
                interest_areas: [],
                interest_subareas: []
              }
            ]);
            
          if (profileError) {
            console.error("Erro ao criar perfil:", profileError);
            
            // Se der erro ao criar perfil, tentar novamente
            const { error: retryError } = await supabase
              .from('profiles')
              .upsert([
                {
                  id: data.user.id,
                  name: userData.name.trim(),
                  email: userData.email,
                  plan: 'gratuito',
                  interest_areas: [],
                  interest_subareas: []
                }
              ]);
              
            if (retryError) {
              console.error("Erro na segunda tentativa de criar perfil:", retryError);
            } else {
              console.log("Perfil criado com upsert");
            }
          } else {
            console.log("Perfil criado com sucesso");
          }
          
          // Verificar se o perfil foi criado
          const { data: verifyProfile } = await supabase
            .from('profiles')
            .select('id, name, email')
            .eq('id', data.user.id)
            .single();
            
          console.log("Perfil verificado após criação:", verifyProfile);
        } else {
          console.log("Perfil já existe, atualizando nome e áreas de interesse");
          
          // Atualizar o nome e áreas de interesse se o perfil já existir
          const { error: updateError } = await supabase
            .from('profiles')
            .update({ 
              name: userData.name.trim(),
              interest_areas: [],
              interest_subareas: []
            })
            .eq('id', data.user.id);
            
          if (updateError) {
            console.error("Erro ao atualizar perfil:", updateError);
          } else {
            console.log("Perfil atualizado com sucesso");
          }
        }
        
        toast({
          title: "Conta criada com sucesso!",
          description: planoEscolhido === "anual" ? "Agora confirme o Premium anual no cartão: R$ 118,80/ano." : planoEscolhido === "mensal" ? "Agora escolha Pix ou cartão para assinar o Premium mensal: R$ 19,90/mês." : "Bem-vindo ao Passei Fácil!",
        });
        navigate(veioDoPremium ? `/subscription?plano=${planoQuery}` : '/quizzes');
      }
    } catch (error: any) {
      console.error("Erro no cadastro:", error);
      
      let errorMessage = "Falha no cadastro";
      
      // Tratar erros específicos
      if (error.message?.includes("User already registered")) {
        errorMessage = "Este e-mail já está cadastrado. Entre na sua conta ou use outro e-mail.";
      } else if (error.message?.includes("Password should be at least")) {
        errorMessage = "A senha deve ter pelo menos 8 caracteres.";
      } else if (error.message?.includes("Invalid email")) {
        errorMessage = "Por favor, insira um e-mail válido.";
      } else {
        errorMessage = "Não foi possível criar sua conta. Tente de novo.";
      }
      
      setError(errorMessage);
      toast({
        title: "Erro no cadastro",
        description: errorMessage,
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };


  const handleEmailSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    
    if (!name.trim()) {
      setError("Por favor, insira seu nome");
      return;
    }
    
    if (!email.trim()) {
      setError("Por favor, insira seu e-mail");
      return;
    }
    
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setError("Por favor, insira um e-mail válido");
      return;
    }
    
    if (password.length < 8) {
      setError("A senha deve ter pelo menos 8 caracteres");
      return;
    }
    
    if (password !== confirmPassword) {
      setError("As senhas não coincidem");
      return;
    }
    
    if (!aceitouTermos) {
      setError("Para continuar, aceite os Termos de Uso e a Política de Privacidade");
      return;
    }
    
    await createAccount({ name, email, password });
  };

  return (
    <div className="flex min-h-screen bg-white">
      {/* Lado esquerdo - Logo e frase */}
      <div className="relative hidden overflow-hidden bg-[#f7fff0] lg:flex lg:w-1/2 items-center p-12 xl:p-16">
        <div className="max-w-lg w-full">
          {/* Logo alinhada à esquerda dentro do max-w-lg */}
          <div className="flex justify-start mb-4">
             <img 
              src="/logo-nunito.svg" 
              alt="Passei Fácil Logo"
              className="w-56"
            />
          </div>
          {/* Frase e parágrafo centralizados dentro do max-w-lg */}
          <div className="text-center font-semibold text-[#777777]">
            <h1 className="pf-type-display text-[44px] leading-[1.02] text-[#58cc02] mb-4">
              estude sem estudar sozinho
            </h1>
            <p className="text-lg font-semibold leading-relaxed text-[#777777]">
              Crie quiz com IA, desafie um colega e revise seus erros antes da prova.
            </p>
          </div>
        </div>
      </div>

      {/* Lado direito - Formulário de cadastro */}
      <div className="w-full lg:w-1/2 flex items-center justify-center p-5 sm:p-8">
        <Card className="w-full max-w-md rounded-[24px] border-2 border-[#e5e5e5] bg-white shadow-[0_4px_0_#e5e5e5]">
          <CardHeader>
            <div className="mb-2 flex justify-center"><PasseiCharacter variant="wave" className="h-20 w-20" label="" /></div>
            <CardTitle className="pf-type-display text-center text-[32px] leading-none text-[#58cc02]">criar conta</CardTitle>
            <CardDescription className="text-center font-semibold text-[#777777]">
              {veioDoPremium ? 'Crie sua conta para continuar com o plano escolhido. Leva menos de 1 minuto.' : 'Comece grátis. Leva menos de 1 minuto.'}
            </CardDescription>
          </CardHeader>
          
          <CardContent>
            {veioDoPremium && (
              <div className="mb-6 rounded-[20px] border-2 border-[#b8f28a] bg-[#f7fff0] p-5 shadow-[0_4px_0_#d7ffb8]">
                <div className="flex items-center gap-2 mb-1">
                  <Crown className="h-5 w-5 text-[#46a302]" />
                  <p className="font-extrabold text-[#4b4b4b]">{planoEscolhido === 'anual' ? 'Plano Premium anual: R$ 9,90/mês · Total: R$ 118,80/ano' : 'Plano Premium mensal: R$ 19,90/mês'}</p>
                </div>
                <ul className="mt-2 space-y-1 text-sm font-semibold text-[#4b4b4b]">
                  <li className="flex items-start gap-2"><Check className="h-4 w-4 mt-0.5 flex-shrink-0" /> 1. Crie sua conta aqui, sem pagar nada agora</li>
                  <li className="flex items-start gap-2"><Check className="h-4 w-4 mt-0.5 flex-shrink-0" /> {planoEscolhido === 'anual' ? '2. Depois do cadastro, você confirma a assinatura anual no cartão: R$ 118,80/ano' : '2. Depois do cadastro, você confirma a assinatura mensal no Pix ou cartão: R$ 19,90/mês'}</li>
                  <li className="flex items-start gap-2"><Check className="h-4 w-4 mt-0.5 flex-shrink-0" /> Cancele quando quiser, sem multa</li>
                </ul>
              </div>
            )}
            {/* Botão de cadastro com Google */}
            <div className="mb-6">
              <Button
                type="button"
                variant="outline"
                className="pf-type-button w-full h-12 rounded-2xl border-2 border-[#e5e5e5] bg-white text-[#4b4b4b] shadow-[0_4px_0_#e5e5e5] transition-transform hover:bg-[#f7f7f7] hover:text-[#4b4b4b] active:translate-y-1 active:shadow-none disabled:opacity-60"
                onClick={handleGoogleSignUp}
                disabled={loading}
              >
                <svg className="mr-2 h-4 w-4" viewBox="0 0 24 24">
                  <path
                    fill="currentColor"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="currentColor"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="currentColor"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                  />
                  <path
                    fill="currentColor"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                  />
                </svg>
                Cadastrar com Google
              </Button>
            </div>

            <div className="relative mb-6">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-[#e5e5e5]"></div>
              </div>
              <div className="relative flex justify-center text-sm">
                <span className="bg-white px-2 font-semibold text-[#afafaf]">ou</span>
              </div>
            </div>

            {/* Formulário de cadastro com email/senha */}
            <form onSubmit={handleEmailSignUp} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="register-name" className="font-extrabold text-[#4b4b4b]">Nome completo</Label>
                <Input
                  id="register-name"
                  type="text"
                  placeholder="Seu nome"
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  className="w-full h-12 rounded-2xl border-2 border-[#e5e5e5] bg-white px-4 font-semibold text-[#4b4b4b] placeholder:text-[#afafaf] focus-visible:border-[#58cc02] focus-visible:ring-2 focus-visible:ring-[#58cc02]/25 focus-visible:ring-offset-0"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="register-email" className="font-extrabold text-[#4b4b4b]">E-mail</Label>
                <Input
                  id="register-email"
                  type="email"
                  placeholder="seu@email.com"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  className="w-full h-12 rounded-2xl border-2 border-[#e5e5e5] bg-white px-4 font-semibold text-[#4b4b4b] placeholder:text-[#afafaf] focus-visible:border-[#58cc02] focus-visible:ring-2 focus-visible:ring-[#58cc02]/25 focus-visible:ring-offset-0"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="register-password" className="font-extrabold text-[#4b4b4b]">Senha</Label>
                <div className="relative">
                  <Input
                    id="register-password"
                    type={showPassword ? "text" : "password"}
                    placeholder="Crie uma senha"
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    className="w-full h-12 rounded-2xl border-2 border-[#e5e5e5] bg-white px-4 font-semibold text-[#4b4b4b] placeholder:text-[#afafaf] focus-visible:border-[#58cc02] focus-visible:ring-2 focus-visible:ring-[#58cc02]/25 focus-visible:ring-offset-0 pr-11"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#afafaf] hover:text-[#58cc02]"
                    aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
                  >
                    {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                  </button>
                </div>
                <p className="text-xs font-semibold text-[#777777]">Use pelo menos 8 caracteres.</p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="register-confirm" className="font-extrabold text-[#4b4b4b]">Confirmar senha</Label>
                <Input
                  id="register-confirm"
                  type={showPassword ? "text" : "password"}
                  placeholder="Repita a senha"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                  className="w-full h-12 rounded-2xl border-2 border-[#e5e5e5] bg-white px-4 font-semibold text-[#4b4b4b] placeholder:text-[#afafaf] focus-visible:border-[#58cc02] focus-visible:ring-2 focus-visible:ring-[#58cc02]/25 focus-visible:ring-offset-0"
                />
              </div>
              <label className="flex items-start gap-2 text-sm font-semibold text-[#777777] cursor-pointer">
                <input
                  type="checkbox"
                  checked={aceitouTermos}
                  onChange={(e) => setAceitouTermos(e.target.checked)}
                  className="mt-1 h-4 w-4 accent-[#58cc02]"
                />
                <span>
                  Li e aceito os{" "}
                  <Link to="/termos" target="_blank" className="font-extrabold text-[#46a302] hover:underline">Termos de Uso</Link>{" "}
                  e a{" "}
                  <Link to="/privacidade" target="_blank" className="font-extrabold text-[#46a302] hover:underline">Política de Privacidade</Link>
                </span>
              </label>
              <Button
                type="submit"
                className="pf-type-button w-full h-12 rounded-2xl bg-[#58cc02] text-white shadow-[0_4px_0_#46a302] transition-transform hover:bg-[#61e002] active:translate-y-1 active:shadow-none disabled:opacity-60"
                disabled={loading}
              >
                {loading ? "Criando conta..." : "Criar conta"}
              </Button>
            </form>

            {error && (
              <div className="mt-4 rounded-2xl border-2 border-[#ffc1c1] bg-[#fff1f1] p-3 text-sm font-semibold text-[#d33131]">
                {error}
              </div>
            )}
          </CardContent>
          
          <CardFooter className="flex justify-center">
            <div className="text-sm font-semibold text-[#777777]">
              Já tem uma conta?{" "}
              <Link to={veioDoPremium ? `/login?plano=${planoQuery}` : "/login"} className="font-extrabold text-[#46a302] hover:underline">
                Entrar
              </Link>
            </div>
          </CardFooter>
        </Card>
      </div>
    </div>
  );
};

export default Register;
