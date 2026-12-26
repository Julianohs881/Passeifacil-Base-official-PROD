import { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Link } from 'react-router-dom';
import { ArrowLeft, Eye, EyeOff, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import PasseiCharacter from '@/components/PasseiCharacters';
import { usePasswordRecovery } from '@/hooks/usePasswordRecovery';
import { toast } from 'sonner';

const ResetPassword = () => {
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [success, setSuccess] = useState(false);
  const [isValidSession, setIsValidSession] = useState(false);
  const [isChecking, setIsChecking] = useState(true);
  const [hasCheckedAuth, setHasCheckedAuth] = useState(false);
  
  const { loading, resetPassword, checkRecoverySession } = usePasswordRecovery();

  // Verificar se o usuário está autenticado via link de recuperação
  useEffect(() => {
    // Executar apenas uma vez
    if (hasCheckedAuth) return;
    
    const checkAuth = async () => {
      try {
        setIsChecking(true);
        setHasCheckedAuth(true);
        
        console.log('Verificando autenticação...');
        
        // Verificar sessão atual
        const { isValid, error, session } = await checkRecoverySession();
        
        if (!isValid) {
          console.error('Sessão inválida:', error);
          toast.error('Link inválido ou expirado. Solicite um novo link de recuperação.');
          navigate('/forgot-password');
          return;
        }
        
        if (session) {
          console.log('Sessão válida encontrada');
          setIsValidSession(true);
          toast.success('Link válido! Você pode alterar sua senha.');
        } else {
          console.error('Sessão inválida');
          toast.error('Erro na sessão. Solicite um novo link de recuperação.');
          navigate('/forgot-password');
        }
      } catch (error) {
        console.error('Erro ao verificar autenticação:', error);
        toast.error('Erro ao verificar autenticação. Tente novamente.');
        navigate('/forgot-password');
      } finally {
        setIsChecking(false);
      }
    };
    
    checkAuth();
  }, []); // Array vazio para executar apenas uma vez

  const validatePassword = (password: string) => {
    const minLength = password.length >= 8;
    const hasUpperCase = /[A-Z]/.test(password);
    const hasLowerCase = /[a-z]/.test(password);
    const hasNumbers = /\d/.test(password);
    
    return {
      minLength,
      hasUpperCase,
      hasLowerCase,
      hasNumbers,
      isValid: minLength && hasUpperCase && hasLowerCase && hasNumbers
    };
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (password !== confirmPassword) {
      toast.error('As senhas não coincidem.');
      return;
    }

    const validation = validatePassword(password);
    if (!validation.isValid) {
      toast.error('A senha deve ter pelo menos 8 caracteres, incluindo maiúsculas, minúsculas e números.');
      return;
    }

    const result = await resetPassword(password);
    if (result.success) {
      setSuccess(true);
      setTimeout(() => {
        navigate('/login');
      }, 3000);
    }
  };

  // Mostrar loading enquanto verifica autenticação
  if (isChecking) {
    return (
      <div className="min-h-screen bg-white flex items-center justify-center px-4 py-10">
        <Card className="w-full max-w-md rounded-[24px] border-2 border-[#e5e5e5] bg-white shadow-[0_4px_0_#e5e5e5]">
          <CardContent className="flex items-center justify-center py-12">
            <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-[#58cc02]"></div>
            <span className="ml-3 font-semibold text-[#777777]">
              Verificando link...
            </span>
          </CardContent>
        </Card>
      </div>
    );
  }

  // Mostrar erro se não tiver sessão válida
  if (!isValidSession) {
    return (
      <div className="min-h-screen bg-white flex items-center justify-center px-4 py-10">
        <Card className="w-full max-w-md rounded-[24px] border-2 border-[#e5e5e5] bg-white shadow-[0_4px_0_#e5e5e5]">
          <CardHeader className="text-center">
            <div className="mb-1 flex justify-center"><PasseiCharacter variant="think" className="h-20 w-20" label="" /></div>
            <CardTitle className="pf-type-display text-center text-[32px] leading-none text-[#58cc02]">link inválido</CardTitle>
            <CardDescription className="text-center font-semibold text-[#777777]">
              Este link de recuperação é inválido ou expirou. Solicite um novo link.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Button asChild className="pf-type-button w-full h-12 rounded-2xl bg-[#58cc02] text-white shadow-[0_4px_0_#46a302] transition-transform hover:bg-[#61e002] active:translate-y-1 active:shadow-none disabled:opacity-60">
              <Link to="/forgot-password">
                <RefreshCw className="mr-2 h-4 w-4" />
                Solicitar Novo Link
              </Link>
            </Button>
            <Button asChild variant="outline" className="pf-type-button w-full h-12 rounded-2xl border-2 border-[#e5e5e5] bg-white text-[#4b4b4b] shadow-[0_4px_0_#e5e5e5] transition-transform hover:bg-[#f7f7f7] hover:text-[#4b4b4b] active:translate-y-1 active:shadow-none disabled:opacity-60">
              <Link to="/login">
                <ArrowLeft className="mr-2 h-4 w-4" />
                Voltar para o Login
              </Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (success) {
    return (
      <div className="min-h-screen bg-white flex items-center justify-center px-4 py-10">
        <Card className="w-full max-w-md rounded-[24px] border-2 border-[#e5e5e5] bg-white shadow-[0_4px_0_#e5e5e5]">
          <CardHeader className="text-center">
            <div className="mb-1 flex justify-center"><PasseiCharacter variant="wave" className="h-20 w-20" label="" /></div>
            <CardTitle className="pf-type-display text-center text-[32px] leading-none text-[#58cc02]">senha alterada</CardTitle>
            <CardDescription className="text-center font-semibold text-[#777777]">
              Sua senha foi alterada com sucesso. Você será redirecionado para o login em alguns segundos.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Button asChild className="pf-type-button w-full h-12 rounded-2xl bg-[#58cc02] text-white shadow-[0_4px_0_#46a302] transition-transform hover:bg-[#61e002] active:translate-y-1 active:shadow-none disabled:opacity-60">
              <Link to="/login">
                Ir para o Login
              </Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const validation = validatePassword(password);

  return (
    <div className="min-h-screen bg-white flex items-center justify-center px-4 py-10">
      <Card className="w-full max-w-md rounded-[24px] border-2 border-[#e5e5e5] bg-white shadow-[0_4px_0_#e5e5e5]">
        <CardHeader className="text-center">
          <div className="mb-1 flex justify-center"><PasseiCharacter variant="wave" className="h-20 w-20" label="" /></div>
          <CardTitle className="pf-type-display text-center text-[32px] leading-none text-[#58cc02]">nova senha</CardTitle>
          <CardDescription className="text-center font-semibold text-[#777777]">
            Digite sua nova senha abaixo.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="password" className="font-extrabold text-[#4b4b4b]">Nova Senha</Label>
              <div className="relative">
                <Input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  placeholder="Digite sua nova senha"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  disabled={loading}
                  className="w-full h-12 rounded-2xl border-2 border-[#e5e5e5] bg-white px-4 pr-11 font-semibold text-[#4b4b4b] placeholder:text-[#afafaf] focus-visible:border-[#58cc02] focus-visible:ring-2 focus-visible:ring-[#58cc02]/25 focus-visible:ring-offset-0"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="absolute right-1 top-1/2 h-10 -translate-y-1/2 px-3 text-[#afafaf] hover:bg-transparent hover:text-[#58cc02]"
                  onClick={() => setShowPassword(!showPassword)}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </Button>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="confirmPassword" className="font-extrabold text-[#4b4b4b]">Confirmar Nova Senha</Label>
              <div className="relative">
                <Input
                  id="confirmPassword"
                  type={showConfirmPassword ? "text" : "password"}
                  placeholder="Confirme sua nova senha"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                  disabled={loading}
                  className="w-full h-12 rounded-2xl border-2 border-[#e5e5e5] bg-white px-4 pr-11 font-semibold text-[#4b4b4b] placeholder:text-[#afafaf] focus-visible:border-[#58cc02] focus-visible:ring-2 focus-visible:ring-[#58cc02]/25 focus-visible:ring-offset-0"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="absolute right-1 top-1/2 h-10 -translate-y-1/2 px-3 text-[#afafaf] hover:bg-transparent hover:text-[#58cc02]"
                  onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                >
                  {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </Button>
              </div>
            </div>

            {/* Validação de senha */}
            <div className="space-y-2 text-sm font-semibold">
              <p className="font-extrabold text-[#4b4b4b]">Requisitos da senha:</p>
              <div className="space-y-1">
                <div className={`flex items-center ${validation.minLength ? 'text-[#46a302]' : 'text-[#afafaf]'}`}>
                  <div className={`w-2 h-2 rounded-full mr-2 ${validation.minLength ? 'bg-[#58cc02]' : 'bg-[#e5e5e5]'}`} />
                  Mínimo 8 caracteres
                </div>
                <div className={`flex items-center ${validation.hasUpperCase ? 'text-[#46a302]' : 'text-[#afafaf]'}`}>
                  <div className={`w-2 h-2 rounded-full mr-2 ${validation.hasUpperCase ? 'bg-[#58cc02]' : 'bg-[#e5e5e5]'}`} />
                  Pelo menos uma maiúscula
                </div>
                <div className={`flex items-center ${validation.hasLowerCase ? 'text-[#46a302]' : 'text-[#afafaf]'}`}>
                  <div className={`w-2 h-2 rounded-full mr-2 ${validation.hasLowerCase ? 'bg-[#58cc02]' : 'bg-[#e5e5e5]'}`} />
                  Pelo menos uma minúscula
                </div>
                <div className={`flex items-center ${validation.hasNumbers ? 'text-[#46a302]' : 'text-[#afafaf]'}`}>
                  <div className={`w-2 h-2 rounded-full mr-2 ${validation.hasNumbers ? 'bg-[#58cc02]' : 'bg-[#e5e5e5]'}`} />
                  Pelo menos um número
                </div>
              </div>
            </div>
            
            <Button 
              type="submit" 
              className="pf-type-button w-full h-12 rounded-2xl bg-[#58cc02] text-white shadow-[0_4px_0_#46a302] transition-transform hover:bg-[#61e002] active:translate-y-1 active:shadow-none disabled:opacity-60"
              disabled={loading || !password || !confirmPassword || !validation.isValid}
            >
              {loading ? 'Alterando Senha...' : 'Alterar Senha'}
            </Button>
            
            <div className="text-center font-semibold text-[#777777]">
              <Button asChild variant="ghost" size="sm" className="font-extrabold text-[#46a302] hover:bg-[#f7fff0] hover:text-[#46a302]">
                <Link to="/login">
                  <ArrowLeft className="mr-2 h-4 w-4" />
                  Voltar para o Login
                </Link>
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
};

export default ResetPassword;
