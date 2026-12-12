import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Mail, CheckCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { usePasswordRecovery } from '@/hooks/usePasswordRecovery';

const ForgotPassword = () => {
  const [email, setEmail] = useState('');
  const { loading, success, sendResetEmail } = usePasswordRecovery();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) {
      return;
    }
    
    await sendResetEmail(email.trim());
  };

  if (success) {
    return (
      <div className="brand-hero min-h-screen flex items-center justify-center px-4 py-10">
        <Card className="w-full max-w-md rounded-[2rem] border-0 shadow-[0_24px_64px_rgba(0,0,0,0.35)]">
          <CardHeader className="text-center">
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-green-100">
              <CheckCircle className="h-6 w-6 text-green-600" />
            </div>
            <CardTitle className="font-display text-[28px] font-extrabold text-[#0B1F3A]">E-mail enviado!</CardTitle>
            <CardDescription>
              Verifique sua caixa de entrada e clique no link para redefinir sua senha.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="text-center text-sm text-gray-600">
              <p>Não recebeu o e-mail? Verifique sua pasta de spam.</p>
            </div>
            <Button asChild className="w-full" variant="outline">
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
    <div className="brand-hero min-h-screen flex items-center justify-center px-4 py-10">
      <Card className="w-full max-w-md rounded-[2rem] border-0 shadow-[0_24px_64px_rgba(0,0,0,0.35)]">
        <CardHeader className="text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-green-100">
            <Mail className="h-6 w-6 text-green-700" />
          </div>
          <CardTitle className="font-display text-[28px] font-extrabold text-[#0B1F3A]">Esqueceu sua senha?</CardTitle>
          <CardDescription>
            Digite seu e-mail e enviaremos um link para redefinir sua senha.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="email">E-mail</Label>
              <Input
                id="email"
                type="email"
                placeholder="seu@email.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                disabled={loading}
              />
            </div>
            
            <Button 
              type="submit" 
              className="w-full h-12 rounded-full bg-green-600 hover:bg-green-700 text-white font-bold shadow-[0_10px_24px_rgba(22,163,74,0.30)]" 
              disabled={loading || !email.trim()}
            >
              {loading ? 'Enviando...' : 'Enviar link de recuperação'}
            </Button>
            
            <div className="text-center">
              <Button asChild variant="ghost" size="sm">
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






