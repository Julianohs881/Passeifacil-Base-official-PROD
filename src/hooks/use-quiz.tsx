import { useState, useEffect } from 'react';
import { useToast } from './use-toast';
import { supabase } from '@/utils/supabase';
import { useAuth } from '@/context/AuthContext';
import { useQuizAccessLimits } from './useQuizAccessLimits';
import { Quiz, Question, QuestionStatus, QuizResult } from '@/types';
import { recordUsageEvent } from '@/lib/usageTracking';
import {
  answerSubjectTraining,
  fetchQuizMoreSession,
  resetQuizMoreSession,
  startQuizBankQuestions,
  QuizMoreSession,
} from '@/lib/subjectTraining';

export const useQuiz = (quizId: string | undefined, sessionId?: string) => {
  // Quiz de "mais 25": sessão sorteada aberta em tela cheia, igual
  // ao quiz normal. Estado isolado por sessão para não misturar
  // respostas/resultado do quiz de origem.
  const isMoreSession = Boolean(sessionId);
  const { toast } = useToast();
  const { user } = useAuth();
  
  // Chave para localStorage baseada no quizId e userId
  const getStorageKey = (key: string) => {
    const userKey = user?.id ?? 'guest';
    return sessionId
      ? `quiz_${quizId}_mais25_${sessionId}_${userKey}_${key}`
      : `quiz_${quizId}_${userKey}_${key}`;
  };
  
  // Função para carregar estado do localStorage
  const loadFromStorage = (key: string, defaultValue: any) => {
    if (typeof window === 'undefined' || !quizId) return defaultValue;
    try {
      const stored = localStorage.getItem(getStorageKey(key));
      return stored ? JSON.parse(stored) : defaultValue;
    } catch (error) {
      console.error('Erro ao carregar do localStorage:', error);
      return defaultValue;
    }
  };

  // Função para salvar estado no localStorage
  const saveToStorage = (key: string, value: any) => {
    if (typeof window === 'undefined' || !quizId) return;
    try {
      localStorage.setItem(getStorageKey(key), JSON.stringify(value));
    } catch (error) {
      console.error('Erro ao salvar no localStorage:', error);
    }
  };

  // Função para limpar o localStorage do quiz
  const clearQuizStorage = () => {
    if (typeof window === 'undefined' || !quizId) return;
    try {
      // Não limpar userAnswers e questionsStatus para manter as respostas persistidas
      const keys = [
        'currentQuestionIndex',
        'showResult',
        'quizResult',
        'previousResult',
        'isRetryMode',
        'retryIncorrectOnly',
        'retryPendingQuestionIds',
        'retryQuestionIds'
      ];
      keys.forEach(key => {
        localStorage.removeItem(getStorageKey(key));
      });
    } catch (error) {
      console.error('Erro ao limpar localStorage:', error);
    }
  };
  
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const [sessionMeta, setSessionMeta] = useState<QuizMoreSession | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(() => 
    loadFromStorage('currentQuestionIndex', 0)
  );
  const [userAnswers, setUserAnswers] = useState<Record<string, number>>(() => 
    loadFromStorage('userAnswers', {})
  );
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [answersLoaded, setAnswersLoaded] = useState(false); // Flag para controlar se as respostas foram carregadas

  // Estado para rastrear o status de cada questão (respondida/não respondida)
  const [questionsStatus, setQuestionsStatus] = useState<Record<string, QuestionStatus>>(() => 
    loadFromStorage('questionsStatus', {})
  );
  
  // Estados para resultado e retry
  // Resultado não fica salvo no aparelho: ao recarregar, ele só
  // abre de novo se o quiz estiver completo de verdade. Quiz
  // parcial reabre na questão, nunca direto no resultado.
  const [showResult, setShowResult] = useState(false);
  const [quizResult, setQuizResult] = useState<QuizResult | null>(null);
  const [previousResult, setPreviousResult] = useState<QuizResult | null>(() => 
    (() => { const saved = loadFromStorage('previousResult', null); return saved && saved.totalQuestions <= 25 ? saved : null; })()
  );
  const [isRetryMode, setIsRetryMode] = useState(() => 
    loadFromStorage('isRetryMode', false)
  );
  const [retryIncorrectOnly, setRetryIncorrectOnly] = useState(() => 
    loadFromStorage('retryIncorrectOnly', false)
  );
  // Questões apagadas para refazer e ainda sem nova resposta.
  // Sem isso, ao recarregar o banco traz a resposta antiga de
  // volta, o quiz parece completo e abre o resultado anterior.
  const [retryPendingQuestionIds, setRetryPendingQuestionIds] = useState<string[]>(() => {
    const stored = loadFromStorage('retryPendingQuestionIds', []);
    return Array.isArray(stored) ? stored : [];
  });
  // Conjunto inteiro da revisão de erros. Sem guardar isso, depois
  // de responder algumas não dá para saber quais acertos vieram da
  // prova original e quais foram corrigidos na revisão.
  const [retryQuestionIds, setRetryQuestionIds] = useState<string[]>(() => {
    const stored = loadFromStorage('retryQuestionIds', []);
    return Array.isArray(stored) ? stored : [];
  });

  // Hook para gerenciar limites de acesso
  const quizAccessLimits = useQuizAccessLimits(questions.length, user && quiz ? user.id === quiz.user_id : false);

  // Carregar dados do quiz quando o componente for montado
  useEffect(() => {
    if (quizId) {
      fetchQuestions();
    }
    // Busca de novo quando a autenticação chega, sem a página
    // disparar outra igual em paralelo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quizId, sessionId, user?.id]);

  // Carregar respostas do usuário quando as questões estiverem carregadas
  useEffect(() => {
    
    if (questions.length > 0) {
      fetchUserAnswers();
    } else {
      setAnswersLoaded(true);
    }
  }, [questions, user]);

  // Recarregar o estado salvo quando o usuário ficar disponível.
  // Se o hook montar antes de a autenticação carregar, os inicializadores
  // leem a chave 'guest' (vazia); aqui relê a chave do usuário real e
  // mescla sem sobrescrever respostas já dadas nesta sessão.
  useEffect(() => {
    if (!quizId || !user?.id) return;

    const storedAnswers = loadFromStorage('userAnswers', {});
    if (storedAnswers && Object.keys(storedAnswers).length > 0) {
      setUserAnswers(prev => ({
        ...storedAnswers,
        ...prev
      }));
    }

    const storedStatus = loadFromStorage('questionsStatus', {});
    if (storedStatus && Object.keys(storedStatus).length > 0) {
      setQuestionsStatus(prev => {
        const mergedStatus = { ...prev };
        Object.entries(storedStatus).forEach(([questionId, status]) => {
          if (mergedStatus[questionId] === undefined || mergedStatus[questionId] === 'unanswered') {
            mergedStatus[questionId] = status as QuestionStatus;
          }
        });
        return mergedStatus;
      });
    }

    const storedIndex = loadFromStorage('currentQuestionIndex', 0);
    if (typeof storedIndex === 'number' && storedIndex > 0) {
      setCurrentQuestionIndex(prev => (prev === 0 ? storedIndex : prev));
    }

    const storedPreviousResult = loadFromStorage('previousResult', null);
    if (storedPreviousResult && storedPreviousResult.totalQuestions <= 25) {
      setPreviousResult(prev => prev ?? storedPreviousResult);
    }
    setIsRetryMode(Boolean(loadFromStorage('isRetryMode', false)));
    setRetryIncorrectOnly(Boolean(loadFromStorage('retryIncorrectOnly', false)));
    const storedPending = loadFromStorage('retryPendingQuestionIds', []);
    if (Array.isArray(storedPending) && storedPending.length > 0) {
      setRetryPendingQuestionIds(storedPending);
    }
    const storedRetryQuestions = loadFromStorage('retryQuestionIds', []);
    if (Array.isArray(storedRetryQuestions) && storedRetryQuestions.length > 0) {
      setRetryQuestionIds(storedRetryQuestions);
    }
  }, [quizId, user?.id]);

  // Persistir estado no localStorage sempre que mudar
  useEffect(() => {
    saveToStorage('currentQuestionIndex', currentQuestionIndex);
  }, [currentQuestionIndex]);

  useEffect(() => {
    saveToStorage('userAnswers', userAnswers);
  }, [userAnswers]);

  useEffect(() => {
    saveToStorage('questionsStatus', questionsStatus);
  }, [questionsStatus]);

  // Limpa resultado salvo por versões anteriores neste aparelho.
  useEffect(() => {
    try {
      localStorage.removeItem(getStorageKey('showResult'));
      localStorage.removeItem(getStorageKey('quizResult'));
    } catch {
      // sem localStorage, segue o jogo
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quizId, sessionId, user?.id]);

  useEffect(() => {
    saveToStorage('previousResult', previousResult);
  }, [previousResult]);

  useEffect(() => {
    saveToStorage('isRetryMode', isRetryMode);
  }, [isRetryMode]);

  useEffect(() => {
    saveToStorage('retryIncorrectOnly', retryIncorrectOnly);
  }, [retryIncorrectOnly]);

  useEffect(() => {
    saveToStorage('retryPendingQuestionIds', retryPendingQuestionIds);
  }, [retryPendingQuestionIds]);

  useEffect(() => {
    saveToStorage('retryQuestionIds', retryQuestionIds);
  }, [retryQuestionIds]);

  // Buscar informações do quiz
  const fetchQuiz = async () => {
    if (!quizId) return;

    try {
      // Quem manda no loading e fetchQuestions: se fetchQuiz
      // desligasse aqui, a tela piscava "quiz sem questoes" com a
      // lista ainda vazia esperando as questoes chegarem.
      const { data, error } = await supabase
        .from('quizzes')
        .select('*')
        .eq('id', quizId)
        .single();

      if (error) throw error;
      
      setQuiz(data as Quiz);
    } catch (error) {
      console.error('Erro ao buscar quiz:', error);
      toast({
        title: 'Erro ao carregar quiz',
        description: 'Não foi possível carregar os dados do quiz.',
        variant: 'destructive',
      });
    }
  };

  // Buscar questões do quiz
  const fetchQuestions = async () => {
    if (!quizId) return;
    let keepLoading = false;

    try {
      setLoading(true);
      setLoadError(null);
      
      // Buscar o quiz primeiro para pegar o user_id do criador
      const quizResponse = await supabase
        .from('quizzes')
        .select('*')
        .eq('id', quizId)
        .single();
      
      if (quizResponse.error) throw quizResponse.error;
      setQuiz(quizResponse.data as Quiz);

      // Quiz de mais 25 em tela cheia: as questões são as 25
      // sorteadas da sessão, na ordem sorteada. Nada embutido no
      // resultado e nada do banco inteiro junto.
      if (sessionId) {
        // Espera a autenticação carregar: a página busca de novo
        // quando o usuário chega, sem erro na tela.
        if (!user) {
          // Autenticacao ainda carregando: mantem o loading (sem
          // piscar quiz vazio); a pagina busca de novo com o user.
          keepLoading = true;
          return;
        }
        const { session, error: sessionError } =
          await fetchQuizMoreSession(sessionId);
        if (!session || (session.sourceQuizId && session.sourceQuizId !== quizId)) {
          setLoadError(sessionError || 'Não deu para abrir esse quiz de mais questões. Gera de novo a partir do resultado.');
          setQuestions([]);
          return;
        }
        setSessionMeta(session);
        const byIds = await supabase
          .from('questions')
          .select('*')
          .in('id', session.questionIds.slice(0, 25));
        if (byIds.error) throw byIds.error;
        const order = new Map(session.questionIds.slice(0, 25).map((qid, i) => [qid, i]));
        const sessionQuestions = (byIds.data || [])
          .sort((a: any, b: any) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))
          .map((question: any) => ({
            ...question,
            user_id: quizResponse.data?.user_id,
          }));
        setQuestions(sessionQuestions.slice(0, 25) as Question[]);
        setCurrentQuestionIndex((prev: number) =>
          sessionQuestions.length === 0
            ? 0
            : Math.min(prev, sessionQuestions.length - 1)
        );
        const savedResult = loadFromStorage('quizResult', null);
        if (savedResult && savedResult.totalQuestions !== sessionQuestions.length) {
          setShowResult(false);
          setQuizResult(null);
        }
        setQuestionsStatus(prev => {
          const nextStatus = { ...prev };
          sessionQuestions.forEach((q: any) => {
            if (nextStatus[q.id] === undefined) nextStatus[q.id] = 'unanswered';
          });
          return nextStatus;
        });
        return;
      }

      // Toda prova abre com no máximo 25 questões. Quiz-coleção e
      // qualquer prova com mais de 25 (ex.: Alimentos Funcionais,
      // 47) sorteia 25 sem repetir o histórico; no resultado,
      // "Gerar mais questões" sorteia as próximas novas.
      const quizTitle = String(quizResponse.data?.title || '');
      const looksLikeBankQuiz =
        /^banco enviado pelos alunos/i.test(quizTitle) ||
        Boolean((quizResponse.data as any)?.from_student_submissions);
      let bankQuestionIds: string[] | null = null;
      let isBankQuiz = looksLikeBankQuiz;

      if (user) {
        const { draw } = await startQuizBankQuestions(quizId);
        if (draw?.isBank) {
          isBankQuiz = true;
          bankQuestionIds = draw.questionIds;
        } else if (draw && !draw.isBank) {
          isBankQuiz = false;
        }
        // Sem a RPC ainda (migration pendente), cai no sorteio
        // local abaixo: mesmo assim nunca mostra as 46 juntas.
      }

      let data: any[] | null = null;
      if (isBankQuiz && bankQuestionIds && bankQuestionIds.length > 0) {
        const byIds = await supabase
          .from('questions')
          .select('*')
          .in('id', bankQuestionIds.slice(0, 25));
        if (byIds.error) throw byIds.error;
        const order = new Map(bankQuestionIds.slice(0, 25).map((qid, i) => [qid, i]));
        data = (byIds.data || []).sort(
          (a: any, b: any) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0)
        ).slice(0, 25);
        if (data.length < 25) {
          // Banco aprovado da matéria menor que a prova: completa
          // com questões da própria prova até 25, sem mostrar o
          // total inteiro. A sessão do servidor continua marcando
          // histórico para o Gerar mais sortear novas.
          const own = await supabase
            .from('questions')
            .select('*')
            .eq('quiz_id', quizId)
            .order('created_at', { ascending: true });
          if (!own.error && (own.data || []).length > data.length) {
            const chosen = new Set(data.map((q: any) => q.id));
            const savedIds: string[] = loadFromStorage('bankQuestionIds', []);
            const ownById = new Map((own.data || []).map((q: any) => [q.id, q]));
            const supplement = [
              ...savedIds.map((qid) => ownById.get(qid)).filter(Boolean),
              ...(own.data || []),
            ].filter((q: any) => {
              if (chosen.has(q.id)) return false;
              chosen.add(q.id);
              return true;
            });
            data = [...data, ...supplement].slice(0, 25);
            saveToStorage('bankQuestionIds', data.map((q: any) => q.id));
          }
        }
      } else {
        const all = await supabase
          .from('questions')
          .select('*')
          .eq('quiz_id', quizId)
          .order('created_at', { ascending: true });
        if (all.error) throw all.error;
        data = all.data || [];

        if (data.length > 25) {
          // Sorteio local de reserva (RPC sem sessão/migration pendente):
          // seleção estável neste aparelho, preferindo questão
          // ainda não respondida aqui.
          const approved = data.filter((q: any) =>
            (!q.review_status || q.review_status === 'aprovada') &&
            (!q.answer_status || q.answer_status === 'conferida') &&
            !q.duplicate_of
          );
          const pool = approved.length > 25 ? approved : data;
          const savedIds: string[] = loadFromStorage('bankQuestionIds', []);
          const byId = new Map(pool.map((q: any) => [q.id, q]));
          let picked = savedIds.slice(0, 25).map((qid) => byId.get(qid)).filter(Boolean).slice(0, 25);
          if (picked.length < Math.min(25, pool.length)) {
            const answered = loadFromStorage('userAnswers', {});
            const rest = pool
              .filter((q: any) => !savedIds.includes(q.id))
              .sort((a: any, b: any) =>
                Number(answered[a.id] !== undefined) -
                  Number(answered[b.id] !== undefined) ||
                Math.random() - 0.5
              );
            picked = [...picked, ...rest].slice(0, 25);
            saveToStorage('bankQuestionIds', picked.map((q: any) => q.id));
          }
          data = picked.slice(0, 25);
          saveToStorage('bankQuestionIds', data.map((q: any) => q.id));
        }
      }

      // Adicionar o user_id do criador do quiz a cada questão
      const enhancedQuestions = (data || []).slice(0, 25).map(question => ({
        ...question,
        user_id: quizResponse.data?.user_id // Adicionar o user_id do criador a cada questão
      }));

      setQuestions(enhancedQuestions as Question[]);
      setCurrentQuestionIndex((prev: number) =>
        enhancedQuestions.length === 0
          ? 0
          : Math.min(Math.max(prev, 0), enhancedQuestions.length - 1)
      );

      if (enhancedQuestions.length <= 25) {
        // Índice salvo da época do total inteiro não pode passar de 25.
        setCurrentQuestionIndex((prev: number) =>
          enhancedQuestions.length === 0
            ? 0
            : Math.min(prev, enhancedQuestions.length - 1)
        );
        // Resultado antigo calculado sobre o banco inteiro sai:
        // o resultado passa a ser das 25 sorteadas.
        const savedResult = loadFromStorage('quizResult', null);
        if (savedResult && savedResult.totalQuestions !== enhancedQuestions.length) {
          setShowResult(false);
          setQuizResult(null);
        }
      }
      
      // Inicializar o status apenas das questões ainda sem status,
      // preservando o status restaurado (localStorage/banco)
      setQuestionsStatus(prev => {
        const nextStatus = { ...prev };
        enhancedQuestions.forEach(q => {
          if (nextStatus[q.id] === undefined) {
            nextStatus[q.id] = 'unanswered';
          }
        });
        return nextStatus;
      });
      
    } catch (error) {
      console.error('Erro ao buscar questões:', error);
      setLoadError('Não foi possível carregar as questões agora. Confere a conexão e tenta de novo.');
      setQuestions([]);
    } finally {
      if (!keepLoading) setLoading(false);
    }
  };

  // Buscar respostas salvas do usuário
  const fetchUserAnswers = async () => {
    if (!quizId || !user) {
      setAnswersLoaded(true); // Marcar como carregado mesmo se não houver usuário
      return;
    }

    // No quiz de mais 25, resposta antiga da prova não entra:
    // começa limpo e só restaura o que foi respondido nesta sessão.
    if (sessionId) {
      try {
        const { data: trainingAnswers } = await supabase
          .from('subject_training_answers')
          .select('question_id, selected_option, is_correct')
          .eq('session_id', sessionId)
          .eq('user_id', user.id);
        if (trainingAnswers && trainingAnswers.length > 0) {
          const answersMap: Record<string, number> = {};
          const statusMap: Record<string, QuestionStatus> = {};
          trainingAnswers.forEach((answer: any) => {
            answersMap[answer.question_id] = answer.selected_option;
            statusMap[answer.question_id] = answer.is_correct ? 'correct' : 'incorrect';
          });
          setUserAnswers(prev => ({ ...prev, ...answersMap }));
          setQuestionsStatus(prev => ({ ...prev, ...statusMap }));
        }
      } catch (error) {
        console.error('fetchUserAnswers: Erro ao carregar respostas da sessão:', error);
      } finally {
        setAnswersLoaded(true);
      }
      return;
    }

    try {

      // Buscar todas as respostas do usuário para este quiz
      const { data: answers, error } = await supabase
        .from('quiz_answers')
        .select('question_id, selected_option, is_correct')
        .eq('user_id', user.id)
        .in('question_id', questions.map(q => q.id));

      if (error) {
        console.error('Erro na query do Supabase:', error);
        throw error;
      }


      if (answers && answers.length > 0) {
        // Refazer parcial recarregado: questão apagada para refazer
        // não pode voltar do banco. Vale a lista salva e, para
        // estado antigo sem lista, o que está 'unanswered' local
        // com modo refazer ligado.
        const storedPending = loadFromStorage('retryPendingQuestionIds', []);
        const pendingIds = new Set<string>(
          Array.isArray(storedPending) ? storedPending : []
        );
        const storedRetry =
          Boolean(loadFromStorage('isRetryMode', false)) ||
          Boolean(loadFromStorage('retryIncorrectOnly', false));
        if (storedRetry) {
          const storedStatus = loadFromStorage('questionsStatus', {});
          const storedAnswers = loadFromStorage('userAnswers', {});
          questions.forEach(q => {
            if (
              storedStatus?.[q.id] === 'unanswered' &&
              storedAnswers?.[q.id] === undefined
            ) {
              pendingIds.add(q.id);
            }
          });
        }
        if (pendingIds.size > 0) {
          setRetryPendingQuestionIds(Array.from(pendingIds));
        }

        // Mapear as respostas para o estado userAnswers
        const answersMap: Record<string, number> = {};
        const statusMap: Record<string, QuestionStatus> = {};

        answers.forEach(answer => {
          if (pendingIds.has(answer.question_id)) return;
          answersMap[answer.question_id] = answer.selected_option;
          statusMap[answer.question_id] = answer.is_correct ? 'correct' : 'incorrect';
        });

        // Mesclar as respostas do banco com as locais, sem apagar
        // respostas que estejam só no navegador (localStorage)
        setUserAnswers(prev => ({
          ...prev,
          ...answersMap
        }));
        setQuestionsStatus(prev => {
          const merged = { ...prev, ...statusMap };
          pendingIds.forEach(questionId => {
            merged[questionId] = 'unanswered';
          });
          return merged;
        });

      } else {
      }
    } catch (error) {
      console.error('fetchUserAnswers: Erro ao carregar respostas do usuário:', error);
    } finally {
      // Sempre marcar como carregado, independente de sucesso ou erro
      setAnswersLoaded(true);
    }
  };

  // Navegar para a questão anterior
  const goToPreviousQuestion = () => {
    if (currentQuestionIndex > 0) {
      if (retryIncorrectOnly) {
        // No modo retry, pular questões corretas
        const previousIncorrectIndex = findPreviousIncorrectQuestion(currentQuestionIndex);
        if (previousIncorrectIndex !== -1) {
          setCurrentQuestionIndex(previousIncorrectIndex);
        }
      } else {
        setCurrentQuestionIndex(currentQuestionIndex - 1);
      }
    }
  };

  // Navegar para a próxima questão
  const goToNextQuestion = () => {
    if (currentQuestionIndex < questions.length - 1) {
      const nextIndex = currentQuestionIndex + 1;
      
      // Verificar se a próxima questão está acessível
      if (!quizAccessLimits.isQuestionAccessible(nextIndex)) {
        // Mostrar toast de limite atingido
        const limitMessage = quizAccessLimits.getLimitMessage(nextIndex);
        if (limitMessage) {
          toast({
            title: limitMessage.title,
            description: limitMessage.description,
            variant: "destructive",
            duration: 5000,
          });
        }
        return;
      }
      
      if (retryIncorrectOnly) {
        // No modo retry, pular questões corretas
        const nextIncorrectIndex = findNextIncorrectQuestion(currentQuestionIndex);
        if (nextIncorrectIndex !== -1) {
          setCurrentQuestionIndex(nextIncorrectIndex);
        }
      } else {
        setCurrentQuestionIndex(nextIndex);
      }
    }
  };

  // Encontrar a próxima questão incorreta
  const findNextIncorrectQuestion = (currentIndex: number): number => {
    if (retryIncorrectOnly) {
      // No modo retry, procurar por questões que foram marcadas como 'unanswered' (que eram incorretas)
      for (let i = currentIndex + 1; i < questions.length; i++) {
        const questionId = questions[i].id;
        if (questionsStatus[questionId] === 'unanswered') {
          return i;
        }
      }
    } else {
      // No modo normal, procurar por questões incorretas
      for (let i = currentIndex + 1; i < questions.length; i++) {
        const questionId = questions[i].id;
        if (questionsStatus[questionId] === 'incorrect') {
          return i;
        }
      }
    }
    return -1; // Não encontrou próxima questão incorreta
  };

  // Encontrar a questão incorreta anterior
  const findPreviousIncorrectQuestion = (currentIndex: number): number => {
    if (retryIncorrectOnly) {
      // No modo retry, procurar por questões que foram marcadas como 'unanswered' (que eram incorretas)
      for (let i = currentIndex - 1; i >= 0; i--) {
        const questionId = questions[i].id;
        if (questionsStatus[questionId] === 'unanswered') {
          return i;
        }
      }
    } else {
      // No modo normal, procurar por questões incorretas
      for (let i = currentIndex - 1; i >= 0; i--) {
        const questionId = questions[i].id;
        if (questionsStatus[questionId] === 'incorrect') {
          return i;
        }
      }
    }
    return -1; // Não encontrou questão incorreta anterior
  };

  // Salvar resposta no banco de dados
  const saveAnswerToDatabase = async (questionId: string, optionIndex: number, isCorrect: boolean) => {
    if (!user) {
      return; // Não salvar se não estiver logado
    }
    
    
    const attemptSave = async (): Promise<boolean> => {
      try {
        const { error } = await supabase
          .from('quiz_answers')
          .upsert({
            question_id: questionId,
            user_id: user.id,
            selected_option: optionIndex,
            is_correct: isCorrect
          }, {
            onConflict: 'question_id,user_id'
          });

        if (error) {
          console.error('saveAnswerToDatabase: Erro ao salvar resposta:', error);
          return false;
        }

        return true;
      } catch (error) {
        console.error('saveAnswerToDatabase: Erro ao salvar resposta:', error);
        return false;
      }
    };

    const saved = await attemptSave();
    if (!saved) {
      // Tentar de novo uma vez após uma breve espera, sem travar a interface
      await new Promise(resolve => setTimeout(resolve, 1500));
      const savedOnRetry = await attemptSave();
      if (!savedOnRetry) {
        toast({
          title: 'Resposta não salva online',
          description: 'Sua resposta ficou salva neste aparelho, mas não foi possível enviar para o servidor. Verifique sua conexão.',
          variant: 'destructive',
        });
      }
    }
  };

  // Manipular resposta do usuário
  const handleAnswer = (optionIndex: number) => {
    if (!questions[currentQuestionIndex]) return;
    
    const questionId = questions[currentQuestionIndex].id;
    
    // Verificar se a questão atual está acessível
    if (!quizAccessLimits.isQuestionAccessible(currentQuestionIndex)) {
      const limitMessage = quizAccessLimits.getLimitMessage(currentQuestionIndex);
      if (limitMessage) {
        toast({
          title: limitMessage.title,
          description: limitMessage.description,
          variant: "destructive",
          duration: 5000,
        });
      }
      return;
    }
    
    // Se já respondeu, não faz nada
    if (userAnswers[questionId] !== undefined) {
      return;
    }
    
    if (user?.id && quizId) {
      void recordUsageEvent(user.id, 'answered_quiz_question', 'provas', {
        quizId,
      });
    }

    setRetryPendingQuestionIds(prev =>
      prev.includes(questionId) ? prev.filter(id => id !== questionId) : prev
    );

    // Atualizar as respostas do usuário
    setUserAnswers(prev => ({
      ...prev,
      [questionId]: optionIndex
    }));
    
    // Atualizar status da questão como respondida (correta ou incorreta)
    const isCorrect = optionIndex === questions[currentQuestionIndex].correct_index;
    
    setQuestionsStatus(prev => {
      const newStatus = {
        ...prev,
        [questionId]: isCorrect ? 'correct' : 'incorrect'
      };
      return newStatus;
    });

    // Salvar resposta no banco de dados
    saveAnswerToDatabase(questionId, optionIndex, isCorrect);

    // Na sessão de mais 25, registra também na sessão sorteada
    // (histórico e conclusão dela ficam certos no servidor).
    if (sessionId) {
      void answerSubjectTraining(sessionId, questionId, optionIndex);
    }

  };

  // Calcular resultado do quiz
  const calculateResult = (): QuizResult => {
    const accessible = questions.filter((_, index) =>
      quizAccessLimits.isQuestionAccessible(index)
    );
    const answered = accessible.filter(q => userAnswers[q.id] !== undefined);
    const totalQuestions = answered.length;
    const correctAnswers = answered.filter(q => questionsStatus[q.id] === 'correct').length;
    const incorrectAnswers = Math.max(totalQuestions - correctAnswers, 0);
    const percentage = totalQuestions > 0 ? Math.round((correctAnswers / totalQuestions) * 100) : 0;

    return {
      correctAnswers,
      totalQuestions,
      percentage,
      incorrectAnswers,
      quizTotalQuestions: questions.length,
      lockedQuestions: Math.max(questions.length - accessible.length, 0),
    };
  };

  // Verificar se todas as questões foram respondidas
  const isQuizComplete = (): boolean => {
    // Só verificar se o quiz está completo se as respostas foram carregadas
    if (!answersLoaded || questions.length === 0) {
      return false;
    }
    
    // Calcular quantas questões o usuário pode realmente responder
    const accessibleQuestionsCount = questions.filter((_, index) => 
      quizAccessLimits.isQuestionAccessible(index)
    ).length;
    
    // O quiz está completo quando todas as questões acessíveis foram respondidas
    const answeredCount = questions.filter((q, index) =>
      quizAccessLimits.isQuestionAccessible(index) &&
      userAnswers[q.id] !== undefined
    ).length;
    const isComplete = accessibleQuestionsCount > 0 &&
      answeredCount === accessibleQuestionsCount;
    
    
    return isComplete && quizAccessLimits.limitsReady;
  };

  // Finalizar quiz e mostrar resultado
  const finishQuiz = () => {
    
    if (!isQuizComplete()) {
      return;
    }
    
    const result = calculateResult();
    
    setQuizResult(result);
    setShowResult(true);
    setRetryPendingQuestionIds([]);
    setRetryQuestionIds([]);
    
    // Limpar o localStorage quando o quiz for finalizado
    clearQuizStorage();
  };

  // Trava de segurança: resultado aberto com quiz incompleto
  // (estado antigo, troca de conta ou limite) volta para a prova.
  useEffect(() => {
    if (!showResult || !answersLoaded || !quizAccessLimits.limitsReady || questions.length === 0) return;
    if (!isQuizComplete()) {
      setShowResult(false);
      setQuizResult(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showResult, answersLoaded, quizAccessLimits.limitsReady, questions.length, userAnswers]);

  // Refazer apenas as questões incorretas
  const retryIncorrectQuestions = () => {
    const incorrectQuestionIds = Object.entries(questionsStatus)
      .filter(([_, status]) => status === 'incorrect')
      .map(([questionId, _]) => questionId);
    
    if (incorrectQuestionIds.length === 0) return;
    
    // Salvar resultado anterior sem apagar um já guardado
    setPreviousResult(prev => quizResult ?? prev);
    
    // Limpar respostas apenas das questões incorretas
    const newUserAnswers = { ...userAnswers };
    const newQuestionsStatus = { ...questionsStatus };
    
    incorrectQuestionIds.forEach(questionId => {
      delete newUserAnswers[questionId];
      newQuestionsStatus[questionId] = 'unanswered';
    });
    
    setUserAnswers(newUserAnswers);
    setQuestionsStatus(newQuestionsStatus);
    setRetryPendingQuestionIds(incorrectQuestionIds);
    setRetryQuestionIds(incorrectQuestionIds);
    setShowResult(false);
    setIsRetryMode(true);
    setRetryIncorrectOnly(true);
    if (sessionId) void resetQuizMoreSession(sessionId, incorrectQuestionIds);
    
    // Ir para a primeira questão incorreta
    const firstIncorrectIndex = questions.findIndex(q => incorrectQuestionIds.includes(q.id));
    if (firstIncorrectIndex !== -1) {
      setCurrentQuestionIndex(firstIncorrectIndex);
    }
  };

  // Recomeçar a revisão de erros atual, sem voltar para a prova
  // inteira e sem apagar acertos da prova original.
  const restartRetryIncorrectQuestions = () => {
    const knownIds = new Set(questions.map(q => q.id));
    const fallbackIds = Array.from(new Set([
      ...retryPendingQuestionIds,
      ...Object.entries(questionsStatus)
        .filter(([_, status]) => status === 'incorrect')
        .map(([questionId]) => questionId),
    ]));
    const reviewQuestionIds = (retryQuestionIds.length > 0 ? retryQuestionIds : fallbackIds)
      .filter(questionId => knownIds.has(questionId));

    if (reviewQuestionIds.length === 0) return;

    const newUserAnswers = { ...userAnswers };
    const newQuestionsStatus = { ...questionsStatus };
    reviewQuestionIds.forEach(questionId => {
      delete newUserAnswers[questionId];
      newQuestionsStatus[questionId] = 'unanswered';
    });

    setUserAnswers(newUserAnswers);
    setQuestionsStatus(newQuestionsStatus);
    setRetryPendingQuestionIds(reviewQuestionIds);
    setRetryQuestionIds(reviewQuestionIds);
    setShowResult(false);
    setIsRetryMode(true);
    setRetryIncorrectOnly(true);
    if (sessionId) void resetQuizMoreSession(sessionId, reviewQuestionIds);

    const firstReviewIndex = questions.findIndex(q => reviewQuestionIds.includes(q.id));
    if (firstReviewIndex !== -1) {
      setCurrentQuestionIndex(firstReviewIndex);
    }
  };

  // Refazer todo o quiz
  const retryAllQuestions = () => {
    // Salvar resultado anterior sem apagar um já guardado
    setPreviousResult(prev => quizResult ?? prev);
    
    // Limpar todas as respostas deste quiz/sessão
    setUserAnswers({});
    setQuestionsStatus(prev => {
      const newStatus: Record<string, QuestionStatus> = { ...prev };
      questions.forEach(q => {
        newStatus[q.id] = 'unanswered';
      });
      return newStatus;
    });
    if (sessionId) void resetQuizMoreSession(sessionId);
    setRetryPendingQuestionIds(questions.map(q => q.id));
    setRetryQuestionIds([]);
    setShowResult(false);
    setIsRetryMode(true);
    setRetryIncorrectOnly(false);
    setCurrentQuestionIndex(0);
  };

  // Resetar para modo normal (não retry)
  const resetToNormalMode = () => {
    setIsRetryMode(false);
    setRetryIncorrectOnly(false);
    setRetryPendingQuestionIds([]);
    setRetryQuestionIds([]);
    setPreviousResult(null);
  };

  // Adicionar nova questão
  const handleAddQuestion = async (
    question: Omit<Question, "id" | "created_at">
  ) => {
    try {
      const { data, error } = await supabase.from("questions").insert([
        {
          ...question,
          quiz_id: quizId,
        },
      ]).select();

      if (error) throw error;

      // Atualizar a lista de questões
      const newQuestion = { ...data[0], user_id: quiz?.user_id };
      setQuestions([...questions, newQuestion as Question]);
      
      // Inicializar o status da nova questão
      setQuestionsStatus(prev => ({
        ...prev,
        [newQuestion.id]: 'unanswered'
      }));

      toast({
        title: "Questão adicionada",
        description: "A questão foi adicionada com sucesso!",
      });
      
      // Navegar para a nova questão
      setCurrentQuestionIndex(questions.length);
      
      return newQuestion as Question;
    } catch (error) {
      console.error("Erro ao adicionar questão:", error);
      toast({
        title: "Erro ao adicionar questão",
        description: "Não foi possível adicionar a questão.",
        variant: "destructive",
      });
      return null;
    }
  };

  // Atualizar questão existente
  const handleUpdateQuestion = async (
    id: string,
    question: Omit<Question, "id" | "created_at">
  ) => {
    try {
      const { data, error } = await supabase
        .from("questions")
        .update({
          ...question,
        })
        .eq("id", id)
        .select();

      if (error) throw error;

      // Atualizar a lista de questões
      const updatedQuestion = { ...data[0], user_id: quiz?.user_id };
      setQuestions(
        questions.map((q) => (q.id === id ? updatedQuestion as Question : q))
      );

      toast({
        title: "Questão atualizada",
        description: "A questão foi atualizada com sucesso!",
      });
      
      return updatedQuestion as Question;
    } catch (error) {
      console.error("Erro ao atualizar questão:", error);
      toast({
        title: "Erro ao atualizar questão",
        description: "Não foi possível atualizar a questão.",
        variant: "destructive",
      });
      return null;
    }
  };

  // Excluir questão
  const handleDeleteQuestion = async (id: string) => {
    try {
      const { error } = await supabase.from("questions").delete().eq("id", id);

      if (error) throw error;

      // Atualizar a lista de questões
      const updatedQuestions = questions.filter((q) => q.id !== id);
      setQuestions(updatedQuestions);
      
      // Remover a questão do status
      const newStatus = { ...questionsStatus };
      delete newStatus[id];
      setQuestionsStatus(newStatus);
      
      // Remover a resposta do usuário para esta questão
      const newAnswers = { ...userAnswers };
      delete newAnswers[id];
      setUserAnswers(newAnswers);

      // Ajustar o índice da questão atual se necessário
      if (currentQuestionIndex >= updatedQuestions.length && updatedQuestions.length > 0) {
        setCurrentQuestionIndex(updatedQuestions.length - 1);
      }

      toast({
        title: "Questão removida",
        description: "A questão foi removida com sucesso!",
      });
    } catch (error) {
      console.error("Erro ao excluir questão:", error);
      toast({
        title: "Erro ao excluir questão",
        description: "Não foi possível excluir a questão.",
        variant: "destructive",
      });
    }
  };

  return {
    quiz,
    sessionMeta,
    isMoreSession,
    questions,
    loading,
    loadError,
    currentQuestionIndex,
    userAnswers,
    questionsStatus,
    showResult,
    quizResult,
    previousResult,
    isRetryMode,
    retryIncorrectOnly,
    answersLoaded,
    fetchQuiz,
    fetchQuestions,
    fetchUserAnswers,
    goToPreviousQuestion,
    goToNextQuestion,
    handleAddQuestion,
    handleUpdateQuestion,
    handleDeleteQuestion,
    handleAnswer,
    setCurrentQuestionIndex,
    calculateResult,
    isQuizComplete,
    finishQuiz,
    retryIncorrectQuestions,
    restartRetryIncorrectQuestions,
    retryAllQuestions,
    resetToNormalMode,
    findNextIncorrectQuestion,
    findPreviousIncorrectQuestion,
    clearQuizStorage,
    // Limites de acesso
    ...quizAccessLimits,
  };

};
