import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import PasseiCharacter from '@/components/PasseiCharacters';
import { usePasswordRecovery } from '@/hooks/usePasswordRecovery';

const ForgotPassword = () => {
  const [email, setEmail] = useState('');
  const [erroLocal, setErroLocal] = useState('');
  const { loading, success, sendResetEmail } = usePasswordRecovery();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) { setErroLocal('Por favor, insira seu e-mail'); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { setErroLocal('Por favor, insira um e-mail válido'); return; }
    setErroLocal('');
    
    await sendResetEmail(email.trim());
  };

  if (success) {
    return (
      <div className="min-h-screen bg-white flex items-center justify-center px-4 py-10">
        <Card className="w-full max-w-md rounded-[24px] border-2 border-[#e5e5e5] bg-white shadow-[0_4px_0_#e5e5e5]">
          <CardHeader className="text-center">
            <div className="mb-1 flex justify-center"><PasseiCharacter variant="wave" className="h-20 w-20" label="" /></div>
            <CardTitle className="pf-type-display text-center text-[32px] leading-none text-[#58cc02]">e-mail enviado</CardTitle>
            <CardDescription className="text-center font-semibold text-[#777777]">
              Verifique sua caixa de entrada e clique no link para redefinir sua senha.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="text-center text-sm font-semibold text-[#777777]">
              <p>Não recebeu o e-mail? Verifique sua pasta de spam.</p>
            </div>
            <Button asChild className="pf-type-button w-full h-12 rounded-2xl border-2 border-[#e5e5e5] bg-white text-[#4b4b4b] shadow-[0_4px_0_#e5e5e5] transition-transform hover:bg-[#f7f7f7] hover:text-[#4b4b4b] active:translate-y-1 active:shadow-none disabled:opacity-60" variant="outline">
              <Link to="/login">
                <ArrowLeft className="mr-2 h-4 w-4" />
                Voltar para entrar
              </Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-white flex items-center justify-center px-4 py-10">
      <Card className="w-full max-w-md rounded-[24px] border-2 border-[#e5e5e5] bg-white shadow-[0_4px_0_#e5e5e5]">
        <CardHeader className="text-center">
          <div className="mb-1 flex justify-center"><PasseiCharacter variant="wave" className="h-20 w-20" label="" /></div>
          <CardTitle className="pf-type-display text-center text-[32px] leading-none text-[#58cc02]">recuperar senha</CardTitle>
          <CardDescription className="text-center font-semibold text-[#777777]">
            Digite seu e-mail e enviaremos um link para redefinir sua senha.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            {erroLocal && <div className="rounded-2xl border-2 border-[#ffc1c1] bg-[#fff1f1] p-3 text-sm font-semibold text-[#d33131]" role="alert">{erroLocal}</div>}
            <div className="space-y-2">
              <Label htmlFor="email" className="font-extrabold text-[#4b4b4b]">E-mail</Label>
              <Input
                id="email"
                type="email"
                placeholder="seu@email.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                disabled={loading}
                className="w-full h-12 rounded-2xl border-2 border-[#e5e5e5] bg-white px-4 font-semibold text-[#4b4b4b] placeholder:text-[#afafaf] focus-visible:border-[#58cc02] focus-visible:ring-2 focus-visible:ring-[#58cc02]/25 focus-visible:ring-offset-0"
              />
            </div>
            
            <Button 
              type="submit" 
              className="pf-type-button w-full h-12 rounded-2xl bg-[#58cc02] text-white shadow-[0_4px_0_#46a302] transition-transform hover:bg-[#61e002] active:translate-y-1 active:shadow-none disabled:opacity-60" 
              disabled={loading}
            >
              {loading ? 'Enviando...' : 'Enviar link de recuperação'}
            </Button>
            
            <div className="text-center font-semibold text-[#777777]">
              <Button asChild variant="ghost" size="sm" className="font-extrabold text-[#46a302] hover:bg-[#f7fff0] hover:text-[#46a302]">
                <Link to="/login">
                  <ArrowLeft className="mr-2 h-4 w-4" />
                  Voltar para entrar
                </Link>
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
};

export default ForgotPassword;






