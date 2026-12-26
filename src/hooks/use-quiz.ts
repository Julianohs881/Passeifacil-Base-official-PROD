
import { useState, useEffect } from 'react';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';
import { Json } from '@/integrations/supabase/types';

interface Question {
  id: string;
  question: string;
  options: string[];
  answer: number | null;
  comments: {
    id: string;
    text: string;
    user: string;
    timestamp: string;
    selectedAnswer?: number | null;
    isCorrect?: boolean;
  }[];
  source?: string;
  explanation?: string;
  context?: string;
}

interface QuizData {
  title: string;
  questions: Question[];
  subject: string;
}

export const useQuiz = (subject: string | undefined) => {
  const [quiz, setQuiz] = useState<QuizData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { toast } = useToast();

  useEffect(() => {
    const fetchQuiz = async () => {
      if (!subject) {
        setLoading(false);
        return;
      }

      setLoading(true);
      setError(null);

      try {
        // First try to fetch from Supabase
        const { data: groupData, error: groupError } = await supabase
          .from('groups')
          .select('id, name, description')
          .eq('name', subject)
          .maybeSingle();

        if (groupError) {
          throw groupError;
        }

        if (groupData) {
          // Group found, fetch associated questions
          const { data: questionsData, error: questionsError } = await supabase
            .from('group_questions')
            .select(`
              id,
              question,
              options,
              answer,
              creator_answer,
              explanation,
              source,
              context,
              question_comments (
                id,
                text,
                user_id,
                selected_answer,
                created_at
              )
            `)
            .eq('group_id', groupData.id)
            .order('created_at', { ascending: true });

          if (questionsError) {
            throw questionsError;
          }

          if (questionsData && questionsData.length > 0) {
            // Format questions
            const formattedQuestions = questionsData.map((q: any) => ({
              id: q.id,
              question: q.question,
              options: Array.isArray(q.options) 
                ? q.options.map((opt: Json) => opt?.toString() || "") 
                : [],
              answer: q.answer !== undefined ? q.answer : q.creator_answer,
              comments: q.question_comments ? q.question_comments.map((c: any) => ({
                id: c.id,
                text: c.text,
                user: c.user_id,
                timestamp: c.created_at,
                selectedAnswer: c.selected_answer,
                isCorrect: c.selected_answer === q.answer
              })) : [],
              source: q.source || null,
              explanation: q.explanation || null,
              context: q.context || null
            }));

            setQuiz({
              title: `Prova de ${subject.charAt(0).toUpperCase() + subject.slice(1)}`,
              questions: formattedQuestions,
              subject: subject
            });
            setLoading(false);
            return;
          }
        }

        // Fallback to localStorage if no Supabase data
        const storedQuizzes = JSON.parse(localStorage.getItem('quizzes') || '{}');
        const questions = storedQuizzes[subject] || [];

        if (questions.length > 0) {
          // Use questions from localStorage
          const quizData = {
            title: `Prova de ${subject.charAt(0).toUpperCase() + subject.slice(1)}`,
            questions,
            subject
          };
          setQuiz(quizData);
        } else {
          // Fallback to mock data if no questions exist
          const mockQuiz = getMockQuiz(subject);
          setQuiz(mockQuiz);
        }

        setLoading(false);
      } catch (err: any) {
        console.error('Error fetching quiz:', err);
        setError(err.message);
        
        // Fallback to localStorage on error
        const storedQuizzes = JSON.parse(localStorage.getItem('quizzes') || '{}');
        const questions = storedQuizzes[subject] || [];
        
        if (questions.length > 0) {
          const quizData = {
            title: `Prova de ${subject.charAt(0).toUpperCase() + subject.slice(1)}`,
            questions,
            subject
          };
          setQuiz(quizData);
        } else {
          const mockQuiz = getMockQuiz(subject);
          setQuiz(mockQuiz);
        }
        
        setLoading(false);
        
        toast({
          title: 'Erro ao carregar dados',
          description: 'Usando dados offline como fallback.',
          variant: 'destructive'
        });
      }
    };

    fetchQuiz();
  }, [subject, toast]);

  // Mock quiz data - would come from API in a real app
  const getMockQuiz = (subject: string) => {
    const questions = [{
      id: '1',
      question: 'Partindo do pressuposto de que o conceito de alimentos funcionais, nutracêuticos e suplementos dietéticos apresenta diferenças importantes relacionadas ao seu uso e características, assinale a alternativa que indica corretamente a definição de um nutracêutico:',
      options: ['Produto concentrado que contém vitaminas ou minerais para complementar a dieta.', 'Produto alimentício ao qual se adicionam nutrientes para prevenir deficiências nutricionais.', 'Alimento in natura que naturalmente apresenta quantidades significativas de compostos bioativos.', 'Produto obtido exclusivamente por meio de processos de modificação genética para enriquecimento nutricional.', 'Parte ou substância extraída de alimentos que promove benefícios à saúde, podendo ser apresentada em forma farmacêutica.'],
      answer: 4,
      comments: [{
        id: "1",
        text: "Excelente explicação sobre nutracêuticos!",
        user: "Maria Silva",
        timestamp: new Date().toISOString(),
        selectedAnswer: 4,
        isCorrect: true
      }],
      explanation: "Nutracêuticos são partes de um alimento ou derivados que oferecem benefícios medicinais ou para a saúde, incluindo a prevenção e o tratamento de doenças. Eles podem ser apresentados na forma de cápsulas, comprimidos ou em outras formas farmacêuticas.",
      source: "BASSEGIO, A. M. Alimentos funcionais. Indaial: Arquê, 2023."
    }, {
      id: '2',
      question: 'Quais as vantagens do consumo de feijão?',
      options: ['Rico em proteínas', 'Fonte de fibras', 'Alto valor nutricional', 'Todas as alternativas estão corretas'],
      answer: 3,
      comments: [],
      explanation: "O feijão é um alimento muito nutritivo, rico em proteínas, fibras e minerais como ferro e potássio.",
      source: "SOUZA, J. Alimentação saudável. São Paulo: Vida, 2022."
    }, {
      id: '3',
      question: 'O que define um alimento como funcional?',
      options: ['Sua origem exclusivamente orgânica', 'A presença de compostos bioativos que trazem benefícios à saúde além da nutrição básica', 'O processo industrial de enriquecimento com vitaminas', 'Seu valor calórico reduzido'],
      answer: 1,
      comments: [],
      explanation: "Alimentos funcionais são aqueles que contêm compostos bioativos que proporcionam benefícios adicionais à saúde além da nutrição básica.",
      source: "FERREIRA, C. Nutrição aplicada. Rio de Janeiro: Saúde, 2021."
    }];
    return {
      title: `Prova de ${subject.charAt(0).toUpperCase() + subject.slice(1)}`,
      questions,
      subject
    };
  };

  const saveQuestionToSupabase = async (question: any, subject: string) => {
    try {
      // Get current user session
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.user) {
        throw new Error('Usuário não autenticado');
      }

      // First, check if there's already a group for this subject
      let groupId = '';
      const { data: existingGroup, error: groupError } = await supabase
        .from('groups')
        .select('id')
        .eq('name', subject)
        .maybeSingle();

      if (groupError) {
        throw groupError;
      }

      if (existingGroup) {
        groupId = existingGroup.id;
      } else {
        // Create a new group if none exists
        const { data: newGroup, error: newGroupError } = await supabase
          .from('groups')
          .insert({
            name: subject,
            description: `Grupo de ${subject}`,
            created_by: session.user.id,
            settings: { correct_answer_method: 'creator' }
          })
          .select('id')
          .single();

        if (newGroupError) {
          throw newGroupError;
        }

        groupId = newGroup.id;

        // Add creator as a member with admin role
        await supabase
          .from('group_members')
          .insert({
            group_id: groupId,
            user_id: session.user.id,
            role: 'admin'
          });
      }

      // Now save the question to group_questions
      const { data: newQuestion, error: questionError } = await supabase
        .from('group_questions')
        .insert({
          group_id: groupId,
          question: question.question,
          options: question.options,
          creator_answer: question.answer,
          explanation: question.explanation || null,
          source: question.source || null,
          context: question.context || null,
          created_by: session.user.id
        })
        .select('*')
        .single();

      if (questionError) {
        throw questionError;
      }

      return newQuestion;
    } catch (error: any) {
      console.error('Error saving question to Supabase:', error);
      throw new Error(`Falha ao salvar questão: ${error.message || 'Erro desconhecido'}`);
    }
  };

  const addQuestion = async (newQuestion: any) => {
    if (!quiz || !subject) return false;

    try {
      // First try to save to Supabase if user is authenticated
      const { data } = await supabase.auth.getSession();
      
      if (data.session) {
        // User is authenticated, save to Supabase
        const savedQuestion = await saveQuestionToSupabase(newQuestion, subject);
        
        // Update local state
        const formattedQuestion: Question = {
          id: savedQuestion.id,
          question: savedQuestion.question,
          options: Array.isArray(savedQuestion.options) 
            ? savedQuestion.options.map((opt: Json) => opt?.toString() || "") 
            : [],
          answer: savedQuestion.creator_answer,
          comments: [],
          explanation: savedQuestion.explanation || null,
          source: savedQuestion.source || null,
          context: savedQuestion.context || null
        };
        
        setQuiz({
          ...quiz,
          questions: [...quiz.questions, formattedQuestion]
        });
        
        toast({
          title: "Questão adicionada",
          description: "A questão foi adicionada com sucesso ao banco de dados."
        });
      } else {
        // User is not authenticated, fallback to localStorage
        const updatedQuestion = {
          ...newQuestion,
          id: Date.now().toString(),
          comments: []
        };

        const updatedQuiz = {
          ...quiz,
          questions: [...quiz.questions, updatedQuestion]
        };

        // Update state
        setQuiz(updatedQuiz);

        // Save to localStorage
        const storedQuizzes = JSON.parse(localStorage.getItem('quizzes') || '{}');
        storedQuizzes[subject] = updatedQuiz.questions;
        localStorage.setItem('quizzes', JSON.stringify(storedQuizzes));

        toast({
          title: "Questão adicionada localmente",
          description: "Autentique-se para salvar no banco de dados."
        });
      }

      return true;
    } catch (error: any) {
      console.error('Error adding question:', error);
      toast({
        title: 'Erro ao adicionar questão',
        description: error.message || 'Ocorreu um erro ao adicionar a questão.',
        variant: 'destructive'
      });
      return false;
    }
  };

  const deleteQuestion = async (questionId: string) => {
    if (!quiz || !subject) return;
    
    try {
      // First try to delete from Supabase if user is authenticated
      const { data } = await supabase.auth.getSession();
      
      if (data.session) {
        // User is authenticated, delete from Supabase
        const { error } = await supabase
          .from('group_questions')
          .delete()
          .eq('id', questionId);
        
        if (error) throw error;
      }
      
      // Update local state regardless
      const updatedQuestions = quiz.questions.filter(q => q.id !== questionId);
      const updatedQuiz = {
        ...quiz,
        questions: updatedQuestions
      };
      
      // Update state
      setQuiz(updatedQuiz);
      
      // Save to localStorage as fallback
      const storedQuizzes = JSON.parse(localStorage.getItem('quizzes') || '{}');
      storedQuizzes[subject] = updatedQuestions;
      localStorage.setItem('quizzes', JSON.stringify(storedQuizzes));
      
      toast({
        title: "Questão excluída",
        description: "A questão foi excluída com sucesso."
      });
      
      return true;
    } catch (error: any) {
      console.error('Error deleting question:', error);
      toast({
        title: 'Erro ao excluir questão',
        description: error.message || 'Ocorreu um erro ao excluir a questão.',
        variant: 'destructive'
      });
      return false;
    }
  };

  const updateQuestion = async (updatedQuestion: any) => {
    if (!quiz || !subject) return;
    
    try {
      // First try to update in Supabase if user is authenticated
      const { data } = await supabase.auth.getSession();
      
      if (data.session) {
        // User is authenticated, update in Supabase
        const { error } = await supabase
          .from('group_questions')
          .update({
            question: updatedQuestion.question,
            options: updatedQuestion.options,
            creator_answer: updatedQuestion.answer,
            explanation: updatedQuestion.explanation || null,
            source: updatedQuestion.source || null,
            context: updatedQuestion.context || null,
            updated_at: new Date().toISOString()
          })
          .eq('id', updatedQuestion.id);
        
        if (error) throw error;
      }
      
      // Update local state
      const questionIndex = quiz.questions.findIndex(q => q.id === updatedQuestion.id);
      if (questionIndex !== -1) {
        const updatedQuestions = [...quiz.questions];
        updatedQuestions[questionIndex] = updatedQuestion;
        
        const updatedQuiz = {
          ...quiz,
          questions: updatedQuestions
        };
        
        // Update state
        setQuiz(updatedQuiz);
        
        // Save to localStorage as fallback
        const storedQuizzes = JSON.parse(localStorage.getItem('quizzes') || '{}');
        storedQuizzes[subject] = updatedQuestions;
        localStorage.setItem('quizzes', JSON.stringify(storedQuizzes));
      }
      
      toast({
        title: "Questão atualizada",
        description: "A questão foi atualizada com sucesso."
      });
      
      return true;
    } catch (error: any) {
      console.error('Error updating question:', error);
      toast({
        title: 'Erro ao atualizar questão',
        description: error.message || 'Ocorreu um erro ao atualizar a questão.',
        variant: 'destructive'
      });
      return false;
    }
  };

  const addComment = async (questionId: string, text: string, selectedAnswer: number | null) => {
    if (!quiz || !subject) return;
    
    try {
      // First try to save to Supabase if user is authenticated
      const { data } = await supabase.auth.getSession();
      const isCorrect = selectedAnswer !== null ? quiz.questions.find(q => q.id === questionId)?.answer === selectedAnswer : null;
      
      if (data.session) {
        // User is authenticated, save to Supabase
        const { data: comment, error } = await supabase
          .from('question_comments')
          .insert({
            question_id: questionId,
            text: text,
            user_id: data.session.user.id,
            selected_answer: selectedAnswer
          })
          .select('*')
          .single();
        
        if (error) throw error;
        
        // Update local state
        const updatedQuiz = { ...quiz };
        const questionIndex = updatedQuiz.questions.findIndex(q => q.id === questionId);
        
        if (questionIndex !== -1) {
          updatedQuiz.questions[questionIndex].comments.push({
            id: comment.id,
            text: comment.text,
            user: comment.user_id,
            timestamp: comment.created_at,
            selectedAnswer: comment.selected_answer,
            isCorrect: isCorrect
          });
          
          setQuiz(updatedQuiz);
        }
      } else {
        // User is not authenticated, fallback to localStorage
        const newComment = {
          id: Date.now().toString(),
          text: text,
          user: 'Anônimo',
          timestamp: new Date().toISOString(),
          selectedAnswer: selectedAnswer,
          isCorrect: isCorrect
        };
        
        const updatedQuiz = { ...quiz };
        const questionIndex = updatedQuiz.questions.findIndex(q => q.id === questionId);
        
        if (questionIndex !== -1) {
          updatedQuiz.questions[questionIndex].comments.push(newComment);
          setQuiz(updatedQuiz);
          
          // Save to localStorage
          const storedQuizzes = JSON.parse(localStorage.getItem('quizzes') || '{}');
          storedQuizzes[subject] = updatedQuiz.questions;
          localStorage.setItem('quizzes', JSON.stringify(storedQuizzes));
        }
      }
      
      toast({
        title: "Comentário adicionado",
        description: "Seu comentário foi adicionado à questão."
      });
      
      return true;
    } catch (error: any) {
      console.error('Error adding comment:', error);
      toast({
        title: 'Erro ao adicionar comentário',
        description: error.message || 'Ocorreu um erro ao adicionar o comentário.',
        variant: 'destructive'
      });
      return false;
    }
  };

  return {
    quiz,
    loading,
    error,
    addQuestion,
    deleteQuestion,
    updateQuestion,
    addComment
  };
};
