import { useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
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
  // "existente": signUp voltou sem sessao e sem identidade nova
  // (conta ja existia). "confirmar": conta nova aguardando o
  // clique no e-mail. Nos dois casos NAO navegar nem comemorar.
  const [avisoConta, setAvisoConta] = useState<"" | "existente" | "confirmar">("");
  const [reenviando, setReenviando] = useState(false);
  const location = useLocation();
  const motivo = searchParams.get("motivo") || (location.state as any)?.motivo || "";
  const retornoRaw = searchParams.get("retorno") || (location.state as any)?.from || "";
  const retorno = typeof retornoRaw === "string" && retornoRaw.startsWith("/") && !retornoRaw.startsWith("//") ? retornoRaw : "";
  const [aceitouTermos, setAceitouTermos] = useState(false);
  // Cadastro leve, tudo opcional e pulável: ajuda a turma a se
  // encontrar e o CRM a entender o aluno, sem travar o cadastro.
  const [faculdade, setFaculdade] = useState("");
  const [curso, setCurso] = useState("");
  const [turmaAno, setTurmaAno] = useState("");
  const [materiaProva, setMateriaProva] = useState("");
  const { toast } = useToast();

  const handleGoogleSignUp = async () => {
    try {
      setLoading(true);
      setError("");
      if (veioDoPremium) {
        try { sessionStorage.setItem("pf_assinar_apos_cadastro", planoEscolhido ?? "mensal"); } catch { /* segue */ }
      }
      if (!veioDoPremium) { try { sessionStorage.removeItem("pf_assinar_apos_cadastro"); } catch { /* segue */ } }
      try {
        const leve = { university: faculdade.trim(), course: curso.trim(), class_year: turmaAno.trim(), exam_subject: materiaProva.trim() };
        if (leve.university || leve.course || leve.class_year || leve.exam_subject) {
          localStorage.setItem("pf_cadastro_leve", JSON.stringify(leve));
        }
      } catch { /* segue sem o cadastro leve */ }
      if (retorno) { try { sessionStorage.setItem("pf_retorno_apos_login", retorno); } catch { /* segue */ } }
      await signInWithGoogle();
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

      // Supabase nao devolve erro quando o e-mail ja tem conta
      // (anti-enumeracao): volta user com identities=[] e SEM
      // sessao, e a senha digitada aqui NAO vira a senha da conta.
      // Sem sessao e com identidade = conta nova aguardando
      // confirmacao por e-mail. Antes os dois casos caiam no
      // fluxo de sucesso: toast "Conta criada", navigate para
      // /quizzes e a rota protegida devolvia para o login sem
      // explicar nada (e a senha nova era recusada la).
      if (!data.session) {
        const jaExistia = !data.user?.identities?.length;
        setAvisoConta(jaExistia ? "existente" : "confirmar");
        return;
      }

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
        
        // Cadastro leve opcional: salva no perfil sem travar nada.
        // Se a coluna ainda não existir neste ambiente, ignora.
        if (faculdade.trim() || curso.trim() || turmaAno.trim() || materiaProva.trim()) {
          await supabase.from('profiles').update({
            university: faculdade.trim() || null,
            course: curso.trim() || null,
            class_year: turmaAno.trim() || null,
            exam_subject: materiaProva.trim() || null,
          }).eq('id', data.user.id);
        }

        toast({
          title: "Conta criada com sucesso!",
          description: planoEscolhido === "anual" ? "Agora confirme o Premium anual no cartão: R$ 118,80/ano." : planoEscolhido === "mensal" ? "Agora escolha Pix ou cartão para assinar o Premium mensal: R$ 19,90/mês." : "Bem-vindo ao Passei Fácil!",
        });
        navigate(veioDoPremium ? `/subscription?plano=${planoQuery}` : retorno || '/quizzes');
      }
    } catch (error: any) {
      console.error("Erro no cadastro:", error);
      
      let errorMessage = "Falha no cadastro";
      
      // Tratar erros específicos
      if (error.message?.includes("User already registered") || error.code === "user_already_exists" || error.code === "email_exists") {
        setAvisoConta("existente");
        errorMessage = "Este e-mail já tem conta no Passei Fácil. A senha que você digitou aqui não foi salva: entre com a senha antiga ou com o Google.";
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


  const reenviarConfirmacao = async () => {
    try {
      setReenviando(true);
      const { error } = await supabase.auth.resend({
        type: "signup",
        email: email.trim(),
        options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
      });
      if (error) throw error;
      toast({ title: "E-mail reenviado", description: `Confira a caixa de entrada de ${email.trim()} (e o spam).` });
    } catch {
      toast({ title: "Não deu para reenviar agora", description: "Espera um minutinho e tenta de novo.", variant: "destructive" });
    } finally {
      setReenviando(false);
    }
  };

  const handleEmailSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setAvisoConta("");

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
    <div className="flex bg-white lg:min-h-[calc(100dvh-72px)]">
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
              Com Passei Fácil você passa fácil
            </h1>
            <p className="text-lg font-semibold leading-relaxed text-[#777777]">
              Crie quiz com IA, desafie um colega e revise seus erros antes da prova.
            </p>
          </div>
        </div>
      </div>

      {/* Lado direito - Formulário de cadastro */}
      <div className="w-full lg:w-1/2 flex items-start justify-center px-4 py-4 sm:p-8 lg:items-center">
        <Card className="w-full max-w-md rounded-[24px] border-2 border-[#e5e5e5] bg-white shadow-[0_4px_0_#e5e5e5]">
          <CardHeader className="space-y-1 px-5 pb-2 pt-5 sm:px-6 sm:pt-6">
            <div className="mb-1 flex justify-center"><PasseiCharacter variant="wave" className="h-14 w-14 sm:h-20 sm:w-20" label="" /></div>
            <CardTitle className="pf-type-display text-center text-[32px] leading-none text-[#58cc02]">criar conta</CardTitle>
            <CardDescription className="text-center font-semibold text-[#777777]">
              {veioDoPremium ? 'Crie sua conta para continuar com o plano escolhido. Leva menos de 1 minuto.' : 'Comece grátis. Leva menos de 1 minuto.'}
            </CardDescription>
          </CardHeader>
          
          <CardContent className="px-5 sm:px-6">
            {motivo === "estudo-inteligente" && (
              <div className="mb-4 rounded-2xl border-2 border-[#e9d5ff] bg-[#faf5ff] p-3 text-sm font-semibold text-[#6b21a8]" role="status">
                Para abrir o Estudo Inteligente você precisa entrar na sua conta. Crie a conta grátis aqui (ou entre, se já tiver) que a gente te leva de volta pra ele.
              </div>
            )}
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
            <form onSubmit={handleEmailSignUp} noValidate className="space-y-3">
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
                    className="absolute right-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full text-[#afafaf] hover:text-[#58cc02]"
                    aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
                    aria-pressed={showPassword}
                    title={showPassword ? "Ocultar senha" : "Mostrar senha"}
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
              <details className="rounded-2xl border-2 border-dashed border-[#e5e5e5] p-3">
                <summary className="cursor-pointer text-sm font-extrabold text-[#4b4b4b]">Qual é sua faculdade e seu curso? <span className="font-semibold text-[#afafaf]">(opcional, pode pular)</span></summary>
                <div className="mt-3 space-y-2">
                <p className="text-xs font-semibold text-[#777777]">Assim a Comunidade já abre com as provas da sua turma, se tiver.</p>
                <Input
                  id="register-university"
                  type="text"
                  placeholder="Sua faculdade. Ex.: UniCesumar"
                  autoComplete="off"
                  list="faculdades-sugeridas"
                  value={faculdade}
                  onChange={(e) => setFaculdade(e.target.value.slice(0, 120))}
                  className="w-full h-11 rounded-2xl border-2 border-[#e5e5e5] bg-white px-4 font-semibold text-[#4b4b4b] placeholder:text-[#afafaf] focus-visible:border-[#58cc02] focus-visible:ring-2 focus-visible:ring-[#58cc02]/25 focus-visible:ring-offset-0"
                />
                <datalist id="faculdades-sugeridas">
                  {["UniCesumar", "UEM", "Unicesumar EAD", "PUC", "Unipar", "Fatecie", "Unicesumar Maringá", "Outra faculdade"].map((f) => <option key={f} value={f} />)}
                </datalist>
                <Input
                  id="register-course"
                  type="text"
                  placeholder="Seu curso. Ex.: Nutrição"
                  list="cursos-sugeridos"
                  autoComplete="off"
                  value={curso}
                  onChange={(e) => setCurso(e.target.value.slice(0, 120))}
                  className="w-full h-11 rounded-2xl border-2 border-[#e5e5e5] bg-white px-4 font-semibold text-[#4b4b4b] placeholder:text-[#afafaf] focus-visible:border-[#58cc02] focus-visible:ring-2 focus-visible:ring-[#58cc02]/25 focus-visible:ring-offset-0"
                />
                <datalist id="cursos-sugeridos">
                  {["Nutrição", "Direito", "Medicina", "Enfermagem", "Psicologia", "Administração", "Engenharia", "Pedagogia", "Fisioterapia", "Odontologia", "Farmácia", "Educação Física", "Ciências Contábeis", "Arquitetura", "Outro curso"].map((c) => <option key={c} value={c} />)}
                </datalist>
                <div className="grid grid-cols-2 gap-2">
                  <Input
                    id="register-class-year"
                    type="text"
                    placeholder="Turma/ano. Ex.: 3º ano"
                    autoComplete="off"
                    value={turmaAno}
                    onChange={(e) => setTurmaAno(e.target.value.slice(0, 60))}
                    className="w-full h-11 rounded-2xl border-2 border-[#e5e5e5] bg-white px-4 font-semibold text-[#4b4b4b] placeholder:text-[#afafaf] focus-visible:border-[#58cc02] focus-visible:ring-2 focus-visible:ring-[#58cc02]/25 focus-visible:ring-offset-0"
                  />
                  <Input
                    id="register-exam-subject"
                    type="text"
                    placeholder="Matéria da prova"
                    autoComplete="off"
                    value={materiaProva}
                    onChange={(e) => setMateriaProva(e.target.value.slice(0, 120))}
                    className="w-full h-11 rounded-2xl border-2 border-[#e5e5e5] bg-white px-4 font-semibold text-[#4b4b4b] placeholder:text-[#afafaf] focus-visible:border-[#58cc02] focus-visible:ring-2 focus-visible:ring-[#58cc02]/25 focus-visible:ring-offset-0"
                  />
                </div>
                </div>
              </details>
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
            {avisoConta === "existente" && (
              <div className="mt-4 rounded-2xl border-2 border-[#ffe08a] bg-[#fff8e1] p-4 text-sm font-semibold text-[#7a5b00]" role="alert">
                <p className="font-extrabold">Esse e-mail já tem conta aqui.</p>
                <p className="mt-1">A senha que você acabou de digitar <strong>não</strong> foi salva. Entre com a sua senha antiga ou com o Google (se foi assim que você se cadastrou). Esqueceu a senha? Recupere pelo link abaixo.</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Link to={`/login?email=${encodeURIComponent(email.trim())}${retorno ? `&retorno=${encodeURIComponent(retorno)}` : ""}`} className="pf-type-button inline-flex h-11 items-center rounded-2xl bg-[#58cc02] px-4 text-sm text-white shadow-[0_4px_0_#46a302]">Entrar na minha conta</Link>
                  <button type="button" onClick={handleGoogleSignUp} disabled={loading} className="pf-type-button inline-flex h-11 items-center rounded-2xl border-2 border-[#e5e5e5] bg-white px-4 text-sm text-[#4b4b4b] shadow-[0_4px_0_#e5e5e5] disabled:opacity-60">Entrar com Google</button>
                  <Link to="/forgot-password" className="inline-flex h-11 items-center px-2 font-extrabold text-[#46a302] hover:underline">Esqueci minha senha</Link>
                </div>
              </div>
            )}
            {avisoConta === "confirmar" && (
              <div className="mt-4 rounded-2xl border-2 border-[#b8f28a] bg-[#f7fff0] p-4 text-sm font-semibold text-[#2f6b00]" role="status">
                <p className="font-extrabold">Conta criada! Falta confirmar o e-mail.</p>
                <p className="mt-1">Enviamos um link para <strong>{email.trim()}</strong>. Abre o e-mail, clica no link e você já entra. Não chegou? Olha o spam ou reenvia aqui.</p>
                <button type="button" onClick={reenviarConfirmacao} disabled={reenviando} className="pf-type-button mt-3 inline-flex h-11 items-center rounded-2xl border-2 border-[#e5e5e5] bg-white px-4 text-sm text-[#46a302] shadow-[0_4px_0_#e5e5e5] disabled:opacity-60">{reenviando ? "Reenviando..." : "Reenviar e-mail de confirmação"}</button>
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
