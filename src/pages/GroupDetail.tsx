import React, { useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useToast } from '@/hooks/use-toast';
import { Plus, Users, MessageSquare, AlertCircle, Info } from 'lucide-react';
import Layout from '@/components/Layout';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Alert, AlertTitle, AlertDescription } from '@/components/ui/alert';
import QuestionCard from '@/components/QuestionCard';
import { useGroupDetail } from '@/hooks/use-group-detail';
import { AddQuestionModal } from '@/components/AddQuestionModal';
import { createGroupQuestion } from '@/lib/groupQuestions';
import { supabase } from '@/integrations/supabase/client';

const GroupDetail = () => {
  const { id = '' } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState('questions');
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);
  const [selectedAnswers, setSelectedAnswers] = useState<number[]>([]);
  const [answeredQuestions, setAnsweredQuestions] = useState<string[]>([]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  
  const groupDetail = useGroupDetail(id);
  const { questions = [], members = [], isLoading, error, name, description, memberCount, isDemoData } = groupDetail;

  const handleAnswerSelect = (answer: number) => {
    if (!questions || questions.length === 0) return;
    const currentQuestion = questions[currentQuestionIndex];
    if (!currentQuestion || !currentQuestion.id) return;
    
    if (answeredQuestions.includes(currentQuestion.id.toString())) return;
    
    const newSelectedAnswers = [...selectedAnswers];
    newSelectedAnswers[currentQuestionIndex] = answer;
    setSelectedAnswers(newSelectedAnswers);
    
    setAnsweredQuestions([...answeredQuestions, currentQuestion.id.toString()]);
  };

  const handleAddComment = (text: string) => {
    toast({
      title: "Comentário adicionado",
      description: "Seu comentário foi adicionado com sucesso."
    });
  };

  const handleNextQuestion = () => {
    if (!questions) return;
    if (currentQuestionIndex < questions.length - 1) {
      setCurrentQuestionIndex(currentQuestionIndex + 1);
    }
  };

  const handlePreviousQuestion = () => {
    if (currentQuestionIndex > 0) {
      setCurrentQuestionIndex(currentQuestionIndex - 1);
    }
  };

  const handleAddQuestion = async (question: string, options: string[], correctAnswerIndex: number | null): Promise<boolean> => {
    try {
      if (isDemoData) {
        throw new Error("Não é possível adicionar questões em um grupo de demonstração");
      }
      
      await createGroupQuestion(supabase, { 
        groupId: id, 
        question: question,
        options: options,
        creatorAnswer: correctAnswerIndex // Agora passamos o índice da resposta correta
      });
      
      toast({
        title: "Questão adicionada",
        description: "A questão foi adicionada com sucesso ao grupo."
      });
      
      // Refresh group details to show the new question
      window.location.reload();
      
      return true; // Return true to indicate success
      
    } catch (error: any) {
      console.error("Error adding question:", error);
      toast({
        title: "Erro ao adicionar questão",
        description: error.message || "Ocorreu um erro ao adicionar a questão.",
        variant: "destructive"
      });
      
      return false; // Return false to indicate failure
    }
  };

  // Se ocorrer um erro de ID inválido, exibir uma mensagem e oferecer botão para voltar
  if (error && error.includes("ID do grupo inválido")) {
    return (
      <Layout>
        <div className="max-w-screen-lg mx-auto px-4">
          <div className="text-center py-10">
            <h2 className="text-xl font-medium mb-4">Erro ao carregar grupo</h2>
            <p className="text-gray-600 mb-6">
              {error} <br />
              O formato do ID na URL não é válido para este tipo de recurso.
            </p>
            <Button 
              onClick={() => navigate('/grupos')} 
              variant="outline"
            >
              Voltar para lista de grupos
            </Button>
          </div>
        </div>
      </Layout>
    );
  }

  // Novo tratamento para erros genéricos
  if (error && !isDemoData) {
    return (
      <Layout>
        <div className="max-w-screen-lg mx-auto px-4">
          <div className="py-10">
            <Alert variant="destructive" className="mb-6">
              <AlertCircle className="h-4 w-4" />
              <AlertTitle>Erro ao carregar grupo</AlertTitle>
              <AlertDescription>
                {error === "Grupo não encontrado" ? 
                  "O grupo solicitado não foi encontrado. Verifique o ID e tente novamente." : 
                  `Ocorreu um erro: ${error}`}
              </AlertDescription>
            </Alert>
            <Button 
              onClick={() => navigate('/grupos')} 
              variant="outline"
            >
              Voltar para lista de grupos
            </Button>
          </div>
        </div>
      </Layout>
    );
  }

  if (isLoading) {
    return (
      <Layout>
        <div className="max-w-screen-lg mx-auto px-4">
          <div className="text-center py-10">Carregando detalhes do grupo...</div>
        </div>
      </Layout>
    );
  }

  return (
    <Layout>
      <div className="max-w-screen-lg mx-auto px-4">
        {isDemoData && (
          <Alert className="mb-6 bg-blue-50 border-blue-200">
            <Info className="h-4 w-4 text-blue-500" />
            <AlertTitle>Dados de demonstração</AlertTitle>
            <AlertDescription className="text-blue-700">
              Você está visualizando dados de demonstração. Estes não são grupos reais do banco de dados.
            </AlertDescription>
          </Alert>
        )}
        
        <header className="mb-8">
          <h1 className="text-3xl font-bold mb-2">{name || 'Grupo'}</h1>
          <p className="text-gray-600 mb-4">{description || 'Sem descrição'}</p>
          <div className="flex items-center text-sm text-gray-500">
            <Users className="h-4 w-4 mr-1" />
            <span>{memberCount || 0} membros</span>
          </div>
        </header>

        <div className="mb-6 flex justify-end">
          <Button 
            onClick={() => setIsModalOpen(true)}
            className="flex items-center gap-2"
          >
            <Plus className="h-4 w-4" />
            Adicionar Questão
          </Button>
        </div>

        <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
          <TabsList className="grid grid-cols-2 mb-8">
            <TabsTrigger value="questions">Questões</TabsTrigger>
            <TabsTrigger value="members">Membros</TabsTrigger>
          </TabsList>
          
          <TabsContent value="questions">
            {questions && questions.length > 0 ? (
              <div>
                {currentQuestionIndex < questions.length && (
                  <QuestionCard 
                    question={{
                      ...questions[currentQuestionIndex],
                      // Ensure all required properties are defined
                      comments: questions[currentQuestionIndex].comments || []
                    }}
                    selectedAnswer={selectedAnswers[currentQuestionIndex] || -1}
                    onAnswerSelect={handleAnswerSelect}
                    isAnswered={questions[currentQuestionIndex]?.id ? 
                      answeredQuestions.includes(questions[currentQuestionIndex].id.toString()) : 
                      false}
                    addComment={handleAddComment}
                    isFirst={currentQuestionIndex === 0}
                    isLast={currentQuestionIndex === questions.length - 1}
                    onPrevious={handlePreviousQuestion}
                    onNext={handleNextQuestion}
                  />
                )}

                <div className="mt-6 bg-gray-100 p-4 rounded-lg">
                  <div className="text-sm text-gray-500 mb-2">Progresso: {currentQuestionIndex + 1} de {questions.length}</div>
                  <div className="h-2 bg-gray-300 rounded overflow-hidden">
                    <div 
                      className="h-full bg-blue-600" 
                      style={{ width: `${((currentQuestionIndex + 1) / questions.length) * 100}%` }}
                    ></div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="text-center py-10">
                <MessageSquare className="mx-auto h-12 w-12 text-gray-400" />
                <h3 className="mt-4 text-lg font-medium">Nenhuma questão</h3>
                <p className="mt-2 text-gray-500">
                  Este grupo ainda não tem questões. Seja o primeiro a adicionar uma!
                </p>
              </div>
            )}
          </TabsContent>
          
          <TabsContent value="members">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {members && members.map((member) => (
                <Card key={member.id}>
                  <CardContent className="p-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="font-medium">{member.name}</p>
                        <p className="text-sm text-gray-500">
                          Entrou em {member.joinedAt.toLocaleDateString('pt-BR')}
                        </p>
                      </div>
                      {member.isAdmin && (
                        <div className="px-2 py-1 text-xs bg-amber-100 text-amber-700 rounded-full">
                          Admin
                        </div>
                      )}
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          </TabsContent>
        </Tabs>
        
        <AddQuestionModal 
          isOpen={isModalOpen}
          onClose={() => setIsModalOpen(false)}
          onSubmit={handleAddQuestion}
        />
      </div>
    </Layout>
  );
};

export default GroupDetail;
