import { useState, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { signInWithGoogle, signInWithEmail, supabase } from "@/integrations/supabase/client";
import { Label } from "@/components/ui/label";
import { Eye, EyeOff } from "lucide-react";

const Login = () => {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const navigate = useNavigate();
  const { toast } = useToast();

  useEffect(() => {
    // Teste de conexão com o Supabase REMOVIDO
  }, [toast]);

  const handleGoogleLogin = async () => {
    try {
      setLoading(true);
      setError("");
      await signInWithGoogle();
    } catch (error: any) {
      console.error("Erro no login com Google:", error);
      setError(error.message || "Falha no login com Google");
      toast({
        title: "Erro ao entrar com Google",
        description: error.message || "Erro inesperado",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setLoading(true);
      setError("");
      await signInWithEmail(email, password);
      toast({
        title: "Entrada realizada com sucesso!",
        description: "Bem-vindo de volta!",
      });
      navigate('/quizzes');
    } catch (error: any) {
      console.error("Erro no login:", error);
      setError(error.message || "Falha no login");
      toast({
        title: "Erro ao entrar",
        description: error.message || "Erro inesperado",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen bg-[#F6F8FB]">
      {/* Lado esquerdo - Logo e frase */}
      <div className="brand-hero relative hidden overflow-hidden lg:flex lg:w-1/2 items-center p-12 xl:p-16">
        <div className="max-w-lg w-full">
          {/* Logo alinhada à esquerda dentro do max-w-lg */}
          <div className="flex justify-start mb-8">
            <img 
              src="/logo.png" 
              alt="Passei Fácil Logo"
              className="w-64 rounded-3xl bg-white/95 px-4 py-3 shadow-[0_16px_40px_rgba(0,0,0,0.25)]"
            />
          </div>
          {/* Frase e parágrafo alinhados à esquerda */}
          <div className="text-left">
            <h1 className="font-display text-[44px] font-extrabold text-white mb-4 leading-[1.08]">
              O jeito mais fácil de estudar e criar questões!
            </h1>
            <p className="text-slate-200 text-lg leading-relaxed">
              Transforme textos e imagens em quizzes interativos em
              segundos. Prepare-se melhor para provas, concursos e OAB.
            </p>
          </div>
        </div>
      </div>

      {/* Lado direito - Formulário de login */}
      <div className="w-full lg:w-1/2 flex items-center justify-center p-5 sm:p-8">
        <Card className="w-full max-w-md rounded-[2rem] border-slate-200/70 shadow-[0_16px_48px_rgba(11,31,58,0.12)]">
          <CardHeader>
            <CardTitle className="font-display text-[28px] font-extrabold text-center text-[#0B1F3A]">Bem-vindo de volta!</CardTitle>
            <CardDescription className="text-center">
              Entre para acessar seus quizzes
            </CardDescription>
          </CardHeader>
          
          <CardContent>
            {/* Botão de login com Google */}
            <div className="mb-6">
              <Button
                type="button"
                variant="outline"
                className="w-full rounded-full h-12 border-slate-300 bg-white text-[#0B1F3A] font-bold shadow-sm hover:bg-green-50 hover:border-green-300"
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
                <div className="w-full border-t border-gray-300"></div>
              </div>
              <div className="relative flex justify-center text-sm">
                <span className="px-2 bg-white text-gray-500">ou</span>
              </div>
            </div>

            {/* Formulário de login com email/senha */}
            <form onSubmit={handleEmailLogin} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="login-email">E-mail</Label>
                <Input
                  id="login-email"
                  type="email"
                  placeholder="seu@email.com"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  className="w-full rounded-2xl h-12"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="login-password">Senha</Label>
                <div className="relative">
                  <Input
                    id="login-password"
                    type={showPassword ? "text" : "password"}
                    placeholder="Sua senha"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    className="w-full rounded-2xl h-12 pr-11"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-800"
                    aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
                  >
                    {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                  </button>
                </div>
              </div>
              
              {/* Link para recuperação de senha */}
              <div className="text-right">
                <Link 
                  to="/forgot-password" 
                  className="text-sm text-green-700 hover:underline"
                >
                  Esqueceu sua senha?
                </Link>
              </div>
              
              <Button
                type="submit"
                className="w-full rounded-full h-12 bg-green-600 hover:bg-green-700 text-white font-bold shadow-[0_10px_24px_rgba(22,163,74,0.30)]"
                disabled={loading}
              >
                {loading ? "Entrando..." : "Entrar"}
              </Button>
            </form>

            {error && (
              <div className="mt-4 p-3 bg-red-50 text-red-500 rounded-2xl text-sm">
                {error}
              </div>
            )}
          </CardContent>
          
          <CardFooter className="flex justify-center">
            <div className="text-sm text-gray-500">
              Não tem uma conta?{" "}
              <Link to="/register" className="text-green-700 hover:underline font-medium">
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
