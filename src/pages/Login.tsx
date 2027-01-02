import { useState, useEffect } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { signInWithGoogle, signInWithEmail, supabase } from "@/integrations/supabase/client";
import { Label } from "@/components/ui/label";
import { Eye, EyeOff } from "lucide-react";
import PasseiCharacter from "@/components/PasseiCharacters";

const Login = () => {
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const retornoRaw = searchParams.get("retorno") || (location.state as any)?.from || "";
  const retorno = typeof retornoRaw === "string" && retornoRaw.startsWith("/") && !retornoRaw.startsWith("//") ? retornoRaw : "";
  const motivo = searchParams.get("motivo") || (location.state as any)?.motivo || "";
  const [email, setEmail] = useState(() => searchParams.get("email") || "");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const navigate = useNavigate();   const planoParam = new URLSearchParams(window.location.search).get("plano");   const planoEscolhido = planoParam === "premium-anual" ? "anual" : (planoParam === "premium-mensal" || planoParam === "premium") ? "mensal" : null;   const planoQuery = planoEscolhido === "anual" ? "premium-anual" : "premium-mensal";
  const { toast } = useToast();

  useEffect(() => {
    // Teste de conexão com o Supabase REMOVIDO
  }, [toast]);

  const handleGoogleLogin = async () => {
    try {
      setLoading(true);
      setError("");
      try { if (planoEscolhido) sessionStorage.setItem("pf_assinar_apos_cadastro", planoEscolhido); else sessionStorage.removeItem("pf_assinar_apos_cadastro"); if (retorno) sessionStorage.setItem("pf_retorno_apos_login", retorno); } catch { /* segue */ }       await signInWithGoogle();
    } catch (error: any) {
      console.error("Erro no login com Google:", error);
      const mensagem = "Não foi possível entrar com Google. Tente de novo.";
      setError(mensagem);
      toast({
        title: "Erro ao entrar com Google",
        description: mensagem,
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) { setError("Por favor, insira seu e-mail"); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { setError("Por favor, insira um e-mail válido"); return; }
    if (!password) { setError("Por favor, insira sua senha"); return; }
    try {
      setLoading(true);
      setError("");
      await signInWithEmail(email, password);
      toast({
        title: "Entrada realizada com sucesso!",
        description: "Bem-vindo de volta!",
      });
      navigate(planoEscolhido ? `/subscription?plano=${planoQuery}` : retorno || '/quizzes');
    } catch (error: any) {
      console.error("Erro no login:", error);
      const mensagem = error.message?.includes("Invalid login credentials")
        ? "E-mail ou senha incorretos. Confira e tente de novo."
        : error.message?.includes("Email not confirmed")
          ? "Seu e-mail ainda não foi confirmado. Abre o link que enviamos para a sua caixa de entrada (olha o spam também) e tenta de novo."
          : "Não foi possível entrar. Tente de novo.";
      setError(mensagem);
      toast({
        title: "Erro ao entrar",
        description: mensagem,
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex bg-white lg:min-h-[calc(100dvh-72px)]">
      {/* Lado esquerdo - Logo e frase */}
      <div className="relative hidden overflow-hidden bg-[#f7fff0] lg:flex lg:w-1/2 items-center p-12 xl:p-16">
        <div className="max-w-lg w-full">
          {/* Logo alinhada à esquerda dentro do max-w-lg */}
          <div className="flex justify-start mb-8">
            <img 
              src="/logo-nunito.svg" 
              alt="Passei Fácil Logo"
              className="w-56"
            />
          </div>
          {/* Frase e parágrafo alinhados à esquerda */}
          <div className="text-left">
            <h1 className="pf-type-display text-[44px] leading-[1.02] text-[#58cc02] mb-4">
              Com Passei Fácil você passa fácil
            </h1>
            <p className="text-lg font-semibold leading-relaxed text-[#777777]">
              Crie quiz com IA, desafie um colega e revise seus erros antes da prova.
            </p>
          </div>
        </div>
      </div>

      {/* Lado direito - Formulário de login */}
      <div className="w-full lg:w-1/2 flex items-start justify-center px-4 py-4 sm:p-8 lg:items-center">
        <Card className="w-full max-w-md rounded-[24px] border-2 border-[#e5e5e5] bg-white shadow-[0_4px_0_#e5e5e5]">
          <CardHeader className="space-y-1 px-5 pb-2 pt-5 sm:px-6 sm:pt-6">
            <div className="mb-1 flex justify-center"><PasseiCharacter variant="wave" className="h-14 w-14 sm:h-20 sm:w-20" label="" /></div>
            <CardTitle className="pf-type-display text-center text-[32px] leading-none text-[#58cc02]">bem-vindo de volta</CardTitle>
            <CardDescription className="text-center font-semibold text-[#777777]">
              Entre para continuar seus quizzes
            </CardDescription>
          </CardHeader>
          
          <CardContent className="px-5 sm:px-6">
            {motivo === "estudo-inteligente" && (
              <div className="mb-4 rounded-2xl border-2 border-[#e9d5ff] bg-[#faf5ff] p-3 text-sm font-semibold text-[#6b21a8]" role="status">
                Para abrir o Estudo Inteligente você precisa entrar na sua conta. Depois de entrar, a gente te leva de volta pra ele.
              </div>
            )}
            {planoEscolhido && (<div className="mb-6 rounded-[20px] border-2 border-[#b8f28a] bg-[#f7fff0] p-5 shadow-[0_4px_0_#d7ffb8]"><p className="font-extrabold text-[#4b4b4b]">{planoEscolhido === 'anual' ? 'Plano Premium anual: R$ 9,90/mês · Total: R$ 118,80/ano' : 'Plano Premium mensal: R$ 19,90/mês'}</p><p className="mt-2 text-sm font-semibold text-[#4b4b4b]">{planoEscolhido === 'anual' ? 'Depois de entrar, você confirma a assinatura anual no cartão: R$ 118,80/ano. Cancele quando quiser, sem multa.' : 'Depois de entrar, você confirma a assinatura mensal no Pix ou cartão: R$ 19,90/mês. Cancele quando quiser, sem multa.'}</p></div>)}
            {/* Botão de login com Google */}
            <div className="mb-6">
              <Button
                type="button"
                variant="outline"
                className="pf-type-button w-full h-12 rounded-2xl border-2 border-[#e5e5e5] bg-white text-[#4b4b4b] shadow-[0_4px_0_#e5e5e5] transition-transform hover:bg-[#f7f7f7] hover:text-[#4b4b4b] active:translate-y-1 active:shadow-none disabled:opacity-60"
                onClick={handleGoogleLogin}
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
                Entrar com Google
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

            {/* Formulário de login com email/senha */}
            <form onSubmit={handleEmailLogin} noValidate className="space-y-3">
              <div className="space-y-2">
                <Label htmlFor="login-email" className="font-extrabold text-[#4b4b4b]">E-mail</Label>
                <Input
                  id="login-email"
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
                <Label htmlFor="login-password" className="font-extrabold text-[#4b4b4b]">Senha</Label>
                <div className="relative">
                  <Input
                    id="login-password"
                    type={showPassword ? "text" : "password"}
                    placeholder="Sua senha"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    className="w-full h-12 rounded-2xl border-2 border-[#e5e5e5] bg-white px-4 font-semibold text-[#4b4b4b] placeholder:text-[#afafaf] focus-visible:border-[#58cc02] focus-visible:ring-2 focus-visible:ring-[#58cc02]/25 focus-visible:ring-offset-0 pr-11"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full text-[#afafaf] hover:text-[#58cc02]"
                    aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
                    aria-pressed={showPassword}
                    title={showPassword ? "Ocultar senha" : "Mostrar senha"}
                  >
                    {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                  </button>
                </div>
              </div>
              
              {/* Link para recuperação de senha */}
              <div className="text-right">
                <Link 
                  to="/forgot-password" 
                  className="text-sm font-extrabold text-[#46a302] hover:underline"
                >
                  Esqueceu sua senha?
                </Link>
              </div>
              
              <Button
                type="submit"
                className="pf-type-button w-full h-12 rounded-2xl bg-[#58cc02] text-white shadow-[0_4px_0_#46a302] transition-transform hover:bg-[#61e002] active:translate-y-1 active:shadow-none disabled:opacity-60"
                disabled={loading}
              >
                {loading ? "Entrando..." : "Entrar"}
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
              Não tem uma conta?{" "}
              <Link to={planoEscolhido ? `/register?plano=${planoQuery}` : "/register"} className="font-extrabold text-[#46a302] hover:underline">
                Criar conta
              </Link>
            </div>
          </CardFooter>
        </Card>
      </div>
    </div>
  );
};

export default Login;
