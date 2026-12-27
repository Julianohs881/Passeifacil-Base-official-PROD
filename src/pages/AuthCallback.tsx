import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// O retorno do Google (PKCE) chega como /auth/callback?code=...
// e o do e-mail pode chegar com tokens no hash. Erro do provedor
// chega como ?error=...&error_description=... ou no hash.
// Antes aqui so havia um getSession() unico: se a troca do codigo
// ainda nao tinha terminado (ou tinha falhado), a sessao vinha
// nula e a pessoa caia de volta no login sem explicacao.
const readAuthParams = () => {
  const query = new URLSearchParams(window.location.search);
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const get = (key: string) => query.get(key) || hash.get(key);
  return {
    code: get('code'),
    error: get('error_description') || get('error'),
  };
};

const getSessionWithRetry = async (attempts = 5): Promise<Session | null> => {
  for (let attempt = 0; attempt < attempts; attempt++) {
    const { data: { session }, error } = await supabase.auth.getSession();
    if (session) return session;
    if (error) throw error;
    if (attempt < attempts - 1) await wait(400);
  }
  return null;
};

const resolveSession = async (): Promise<Session | null> => {
  const { code, error: urlError } = readAuthParams();
  if (urlError) throw new Error(urlError);

  if (code) {
    // detectSessionInUrl pode ja ter trocado o codigo antes desta
    // tela montar. Nesse caso a sessao ja existe e trocar de novo
    // falharia, porque codigo PKCE so vale uma vez.
    const existing = await getSessionWithRetry(2);
    if (existing) return existing;

    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error && data.session) return data.session;

    // A troca pode ter acontecido em paralelo (detectSessionInUrl
    // ou outra aba). Antes de desistir, procura a sessao de novo.
    const afterExchange = await getSessionWithRetry();
    if (afterExchange) return afterExchange;
    if (error) throw error;
    return null;
  }

  // Sem codigo: retorno por hash (e-mail) ou sessao ja guardada.
  // Espera um pouco porque a leitura do hash e assincrona.
  return getSessionWithRetry();
};

const AuthCallback = () => {
  const navigate = useNavigate();
  const { toast } = useToast();
  // StrictMode monta o efeito duas vezes em desenvolvimento e o
  // codigo PKCE so pode ser trocado uma vez.
  const startedRef = useRef(false);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;

    const handleAuthCallback = async () => {
      try {
        const session = await resolveSession();

        if (!session) {
          toast({
            title: "Erro na autenticação",
            description: "Não foi possível confirmar o login. Tente de novo.",
            variant: "destructive",
          });
          navigate('/login', { replace: true });
          return;
        }

        const user = session.user;

        // maybeSingle: perfil ainda nao criado nao e erro, e o
        // caso normal do primeiro login com Google.
        const { data: existingProfile, error: profileCheckError } = await supabase
          .from('profiles')
          .select('id, name')
          .eq('id', user.id)
          .maybeSingle();

        if (profileCheckError) {
          console.error("Erro ao verificar perfil existente:", profileCheckError);
        }

        if (!existingProfile) {
          const userName = user.user_metadata?.full_name || user.user_metadata?.name || user.email?.split('@')[0] || 'Usuário';
          // upsert ignorando duplicado: se o gatilho do banco ou
          // outra aba ja criou o perfil, nao quebra o login.
          const { error: profileError } = await supabase
            .from('profiles')
            .upsert(
              [{ id: user.id, name: userName, email: user.email, plan: 'gratuito' }],
              { onConflict: 'id', ignoreDuplicates: true }
            );
          if (profileError) {
            console.error('Erro ao criar perfil:', profileError);
          }
        }

        toast({
          title: "Login realizado com sucesso!",
          description: `Bem-vindo, ${user.user_metadata?.full_name || user.user_metadata?.name || user.email}!`,
        });
        // replace: o ?code= nao fica no historico para ser
        // reaproveitado num voltar/atualizar.
        const pfPlano = (() => { try { const p = sessionStorage.getItem('pf_assinar_apos_cadastro'); if (p) sessionStorage.removeItem('pf_assinar_apos_cadastro'); return p; } catch { return null; } })();         navigate(pfPlano === 'anual' ? '/subscription?plano=premium-anual' : pfPlano ? '/subscription?plano=premium-mensal' : '/quizzes', { replace: true });
      } catch (error: any) {
        console.error('Erro ao processar autenticação:', error);
        toast({
          title: "Erro na autenticação",
          description: error.message || "Erro inesperado",
          variant: "destructive",
        });
        navigate('/login', { replace: true });
      }
    };

    handleAuthCallback();
  }, [navigate, toast]);

  return (
    <div className="flex items-center justify-center min-h-screen">
      <div className="text-center">
        <h2 className="text-2xl font-semibold mb-4">Processando login...</h2>
        <p className="text-gray-600">Por favor, aguarde enquanto redirecionamos você.</p>
      </div>
    </div>
  );
};

export default AuthCallback;
