
import { useState, useEffect, createContext, useContext } from 'react';
import { User, Session } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';

type AuthContextType = {
  user: User | null;
  session: Session | null;
  loading: boolean;
  error: string | null;
  signUp: (email: string, password: string, username: string) => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider = ({ children }: { children: React.ReactNode }) => {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { toast } = useToast();

  useEffect(() => {
    // Configurar a escuta de mudanças de estado de autenticação
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (event, currentSession) => {
        console.log('Auth state change event:', event);
        setSession(currentSession);
        setUser(currentSession?.user ?? null);
        setLoading(false);
        
        if (event === 'SIGNED_IN' && currentSession) {
          console.log('Usuário autenticado:', currentSession.user);
        } else if (event === 'SIGNED_OUT') {
          console.log('Usuário desconectado');
        }
      }
    );

    // Verificar se já existe uma sessão ativa
    const fetchSession = async () => {
      try {
        console.log('Verificando sessão existente...');
        const { data: { session: currentSession }, error: sessionError } = await supabase.auth.getSession();
        
        if (sessionError) {
          console.error('Erro ao obter sessão:', sessionError);
          return;
        }
        
        if (currentSession) {
          console.log('Sessão encontrada:', currentSession);
          setSession(currentSession);
          setUser(currentSession.user);
        } else {
          console.log('Nenhuma sessão ativa encontrada');
        }
      } catch (error: any) {
        console.error('Erro ao verificar sessão:', error.message);
      } finally {
        setLoading(false);
      }
    };

    fetchSession();

    // Limpar a inscrição quando o componente for desmontado
    return () => {
      subscription.unsubscribe();
    };
  }, []);

  // Função para cadastro de usuário
  const signUp = async (email: string, password: string, username: string) => {
    try {
      setError(null);
      setLoading(true);
      
      console.log('Tentando cadastrar usuário:', email);
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: {
            username,
          },
        },
      });

      if (error) throw error;

      console.log('Cadastro bem-sucedido:', data);
      
      toast({
        title: "Cadastro realizado!",
        description: "Verifique seu email para confirmar sua conta.",
      });
      
    } catch (error: any) {
      console.error('Erro durante o cadastro:', error.message);
      setError(error.message);
      
      toast({
        title: "Erro no cadastro",
        description: error.message,
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  // Função para login de usuário
  const signIn = async (email: string, password: string) => {
    try {
      setError(null);
      setLoading(true);
      
      console.log('Tentando login com:', email);
      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (error) {
        console.error('Erro de autenticação:', error);
        throw error;
      }

      console.log('Login bem-sucedido:', data);
      
      // Atualizando estado após login bem-sucedido
      setSession(data.session);
      setUser(data.user);
      
      toast({
        title: "Login bem-sucedido!",
        description: "Bem-vindo ao Passei Fácil!",
      });
      
    } catch (error: any) {
      console.error('Erro durante o login:', error);
      
      // Mensagem de erro mais amigável para o usuário
      let errorMessage = error.message;
      if (error.message.includes('Invalid login credentials')) {
        errorMessage = 'Email ou senha incorretos. Por favor, verifique suas credenciais.';
      } else if (error.message.includes('Email not confirmed')) {
        errorMessage = 'Por favor, confirme seu email antes de fazer login.';
      }
      
      setError(errorMessage);
      
      toast({
        title: "Erro no login",
        description: errorMessage,
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  // Função para logout de usuário
  const signOut = async () => {
    try {
      setLoading(true);
      
      console.log('Realizando logout...');
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
      
      // Limpar o estado após logout
      setUser(null);
      setSession(null);
      
      toast({
        title: "Logout realizado",
        description: "Você saiu da sua conta.",
      });
      
    } catch (error: any) {
      console.error('Erro durante o logout:', error.message);
      
      toast({
        title: "Erro ao sair",
        description: error.message,
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        session,
        loading,
        error,
        signUp,
        signIn,
        signOut
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth deve ser usado dentro de um AuthProvider');
  }
  return context;
};
