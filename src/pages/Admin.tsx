import React, { useState, useEffect } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/use-toast';
import Layout from '@/components/Layout';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { 
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage
} from '@/components/ui/form';
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { useNavigate } from 'react-router-dom';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";

const Admin = () => {
  const [quizCode, setQuizCode] = useState('');
  const [subject, setSubject] = useState('matematica');
  const [loginStatus, setLoginStatus] = useState<null | boolean>(null);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [editingQuiz, setEditingQuiz] = useState<string | null>(null);
  const [showEditDialog, setShowEditDialog] = useState(false);
  const [quizQuestions, setQuizQuestions] = useState<any[]>([]);
  const [currentQuestion, setCurrentQuestion] = useState<any>(null);
  const { toast } = useToast();
  const navigate = useNavigate();
  
  // Simple hardcoded authentication
  const validCredentials = { username: 'adm', password: 'adm' };
  
  // Load quiz data from localStorage on component mount
  useEffect(() => {
    const storedQuizzes = localStorage.getItem('quizzes');
    if (!storedQuizzes) {
      // Initialize with default empty quizzes for each subject
      const defaultQuizzes = {
        matematica: [],
        historia: [],
        geografia: [],
        biologia: [],
        fisica: [],
        nutricao: [],
      };
      localStorage.setItem('quizzes', JSON.stringify(defaultQuizzes));
    }
  }, []);

  const handleLogin = (e: React.FormEvent) => {
    e.preventDefault();
    if (username === validCredentials.username && password === validCredentials.password) {
      setLoginStatus(true);
      toast({
        title: "Login bem-sucedido",
        description: "Bem-vindo ao painel administrativo.",
      });
    } else {
      setLoginStatus(false);
      toast({
        title: "Falha no login",
        description: "Nome de usuário ou senha incorretos.",
        variant: "destructive",
      });
    }
  };
  
  const handleAddQuestion = () => {
    if (!quizCode.trim()) {
      toast({
        title: "Erro",
        description: "Por favor, insira um código para a questão.",
        variant: "destructive",
      });
      return;
    }
    
    try {
      // Parse the JSON code
      const questionData = JSON.parse(quizCode);
      
      // Validate required fields
      const requiredFields = ['questao', 'alternativas', 'correta'];
      const missingFields = requiredFields.filter(field => !(field in questionData));
      
      if (missingFields.length > 0) {
        toast({
          title: "Erro de validação",
          description: `Campos obrigatórios ausentes: ${missingFields.join(', ')}`,
          variant: "destructive",
        });
        return;
      }
      
      if (!Array.isArray(questionData.alternativas) || questionData.alternativas.length < 2) {
        toast({
          title: "Erro de validação",
          description: "O campo 'alternativas' deve ser um array com pelo menos 2 opções.",
          variant: "destructive",
        });
        return;
      }

      // Format the question data for the quiz
      const formattedQuestion = {
        id: Date.now(),
        question: questionData.questao,
        options: questionData.alternativas,
        answer: questionData.correta,
        comments: [],
        explanation: questionData.comentario || "",
        source: questionData.fonte || "",
        context: questionData.contexto || "",
        instructions: questionData.instrucoes || "",
        statements: questionData.afirmativas || []
      };
      
      // Add question to localStorage
      const storedQuizzes = JSON.parse(localStorage.getItem('quizzes') || '{}');
      if (!storedQuizzes[subject]) {
        storedQuizzes[subject] = [];
      }
      
      storedQuizzes[subject].push(formattedQuestion);
      localStorage.setItem('quizzes', JSON.stringify(storedQuizzes));
      
      toast({
        title: "Questão adicionada!",
        description: `Questão '${questionData.questao.substring(0, 50)}...' adicionada com sucesso na prova de ${subject}.`,
      });
      setQuizCode('');
      
    } catch (error) {
      toast({
        title: "Erro ao processar o código",
        description: "O código JSON inserido é inválido. Verifique a sintaxe.",
        variant: "destructive",
      });
    }
  };

  const handleEditQuiz = (subjectKey: string) => {
    setEditingQuiz(subjectKey);
    
    // Load questions for this quiz
    const storedQuizzes = JSON.parse(localStorage.getItem('quizzes') || '{}');
    const questions = storedQuizzes[subjectKey] || [];
    setQuizQuestions(questions);
    
    setShowEditDialog(true);
  };

  const handleViewQuiz = (subjectKey: string) => {
    navigate(`/quiz/${subjectKey}`);
  };

  const handleSaveQuestion = () => {
    if (currentQuestion) {
      const storedQuizzes = JSON.parse(localStorage.getItem('quizzes') || '{}');
      
      if (editingQuiz && storedQuizzes[editingQuiz]) {
        // Find and update the question
        const updatedQuestions = quizQuestions.map(q => 
          q.id === currentQuestion.id ? currentQuestion : q
        );
        
        storedQuizzes[editingQuiz] = updatedQuestions;
        localStorage.setItem('quizzes', JSON.stringify(storedQuizzes));
        setQuizQuestions(updatedQuestions);
        
        toast({
          title: "Questão atualizada",
          description: "A questão foi atualizada com sucesso.",
        });
      }
    }
    
    setCurrentQuestion(null);
  };

  const handleDeleteQuestion = (questionId: number) => {
    if (editingQuiz) {
      const storedQuizzes = JSON.parse(localStorage.getItem('quizzes') || '{}');
      
      if (storedQuizzes[editingQuiz]) {
        // Filter out the question to delete
        const updatedQuestions = quizQuestions.filter(q => q.id !== questionId);
        
        storedQuizzes[editingQuiz] = updatedQuestions;
        localStorage.setItem('quizzes', JSON.stringify(storedQuizzes));
        setQuizQuestions(updatedQuestions);
        
        toast({
          title: "Questão removida",
          description: "A questão foi removida com sucesso.",
        });
      }
    }
  };

  // New admin form schema
  const adminFormSchema = z.object({
    name: z.string().min(2, "Nome deve ter pelo menos 2 caracteres"),
    email: z.string().email("Email inválido"),
    password: z.string().min(6, "Senha deve ter pelo menos 6 caracteres"),
    confirmPassword: z.string(),
  }).refine((data) => data.password === data.confirmPassword, {
    message: "As senhas não coincidem",
    path: ["confirmPassword"],
  });

  const form = useForm<z.infer<typeof adminFormSchema>>({
    resolver: zodResolver(adminFormSchema),
    defaultValues: {
      name: "",
      email: "",
      password: "",
      confirmPassword: "",
    },
  });

  const onSubmitAdminForm = (values: z.infer<typeof adminFormSchema>) => {
    toast({
      title: "Administrador adicionado",
      description: `${values.name} adicionado como administrador.`,
    });
    form.reset();
  };

  // If not logged in, show the login form
  if (loginStatus !== true) {
    return (
      <Layout>
        <div className="max-w-md mx-auto">
          <Card>
            <CardHeader>
              <CardTitle>Login Administrativo</CardTitle>
              <CardDescription>
                Entre com suas credenciais para acessar o painel administrativo.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleLogin} className="space-y-4">
                <div className="space-y-2">
                  <label className="text-sm font-medium">Nome de usuário</label>
                  <Input
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium">Senha</label>
                  <Input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />
                </div>
                {loginStatus === false && (
                  <p className="text-red-500 text-sm">Nome de usuário ou senha incorretos.</p>
                )}
                <Button type="submit" className="w-full">Entrar</Button>
              </form>
            </CardContent>
          </Card>
        </div>
      </Layout>
    );
  }

  return (
    <Layout>
      <div className="space-y-6">
        <div className="flex justify-between items-center">
          <h1 className="text-3xl font-bold text-blue-600">Painel Administrativo</h1>
          <Button variant="outline" onClick={() => setLoginStatus(null)}>Sair</Button>
        </div>
        
        <Tabs defaultValue="questions" className="w-full">
          <TabsList className="grid grid-cols-4 mb-4">
            <TabsTrigger value="questions">Questões</TabsTrigger>
            <TabsTrigger value="quizzes">Provas</TabsTrigger>
            <TabsTrigger value="users">Usuários</TabsTrigger>
            <TabsTrigger value="admins">Administradores</TabsTrigger>
          </TabsList>
          
          <TabsContent value="questions" className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle>Adicionar Questão</CardTitle>
                <CardDescription>
                  Adicione uma nova questão em uma prova existente usando o formato JSON.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="space-y-2">
                    <label className="text-sm font-medium leading-none">
                      Matéria
                    </label>
                    <select 
                      className="w-full p-2 border rounded-md"
                      value={subject}
                      onChange={(e) => setSubject(e.target.value)}
                    >
                      <option value="matematica">Matemática</option>
                      <option value="historia">História</option>
                      <option value="geografia">Geografia</option>
                      <option value="biologia">Biologia</option>
                      <option value="fisica">Física</option>
                      <option value="nutricao">Nutrição</option>
                    </select>
                  </div>
                  
                  <div className="space-y-2 md:col-span-2">
                    <label className="text-sm font-medium leading-none">
                      Formato do Código
                    </label>
                    <div className="p-3 bg-gray-100 rounded-md text-sm overflow-x-auto">
                      <pre>{`{
  "questao": "Texto da pergunta principal",
  "contexto": "Texto descritivo ou contextualização da questão",
  "fonte": "Autor/fonte. Ano.",
  "instrucoes": "De acordo com o texto, julgue as afirmativas abaixo:",
  "afirmativas": [
    "I. Primeira afirmativa",
    "II. Segunda afirmativa",
    "III. Terceira afirmativa",
    "IV. Quarta afirmativa"
  ],
  "alternativas": [
    "Opção 1",
    "Opção 2",
    "Opção 3",
    "Opção 4"
  ],
  "correta": 2, // índice da alternativa correta (0-3)
  "comentario": "Explicação sobre a resposta correta"
}`}</pre>
                    </div>
                  </div>
                </div>
                
                <div className="space-y-2">
                  <label className="text-sm font-medium leading-none">
                    Código da Questão
                  </label>
                  <Textarea 
                    placeholder="Cole o código JSON da questão aqui" 
                    value={quizCode}
                    onChange={(e) => setQuizCode(e.target.value)}
                    rows={8}
                    className="font-mono"
                  />
                </div>
                
                <Button onClick={handleAddQuestion}>Adicionar Questão</Button>
              </CardContent>
            </Card>
            
            <Card>
              <CardHeader>
                <CardTitle>Editar Questões</CardTitle>
                <CardDescription>
                  Visualize e edite as questões existentes.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {editingQuiz ? (
                  <div className="space-y-4">
                    <div className="flex justify-between items-center">
                      <h3 className="text-lg font-medium">Editando prova de {editingQuiz}</h3>
                      <Button variant="outline" onClick={() => setEditingQuiz(null)}>Voltar</Button>
                    </div>
                    
                    {quizQuestions.length > 0 ? (
                      <div className="space-y-4">
                        {quizQuestions.map((question, index) => (
                          <div key={question.id} className="border p-4 rounded-md">
                            <div className="flex justify-between">
                              <h4 className="font-medium">Questão {index + 1}</h4>
                              <div className="flex gap-2">
                                <Button 
                                  variant="outline" 
                                  size="sm"
                                  onClick={() => setCurrentQuestion(question)}
                                >
                                  Editar
                                </Button>
                                <Button 
                                  variant="destructive" 
                                  size="sm"
                                  onClick={() => handleDeleteQuestion(question.id)}
                                >
                                  Excluir
                                </Button>
                              </div>
                            </div>
                            <p className="mt-2">{question.question}</p>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-gray-500 text-center py-4">
                        Nenhuma questão adicionada nesta prova ainda.
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="text-gray-500 text-center py-4">
                    Selecione uma prova na aba "Provas" para editar suas questões.
                  </p>
                )}
              </CardContent>
            </Card>
          </TabsContent>
          
          <TabsContent value="quizzes" className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle>Gerenciar Provas</CardTitle>
                <CardDescription>
                  Visualize e edite as provas disponíveis.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-2">
                  {[
                    { label: 'Matemática', key: 'matematica' },
                    { label: 'História', key: 'historia' },
                    { label: 'Geografia', key: 'geografia' },
                    { label: 'Biologia', key: 'biologia' },
                    { label: 'Física', key: 'fisica' },
                    { label: 'Nutrição', key: 'nutricao' }
                  ].map((subject, i) => (
                    <div key={i} className="flex justify-between items-center p-2 border rounded">
                      <span>Prova de {subject.label}</span>
                      <div className="flex gap-2">
                        <Button variant="outline" size="sm" onClick={() => handleEditQuiz(subject.key)}>
                          Editar
                        </Button>
                        <Button variant="default" size="sm" onClick={() => handleViewQuiz(subject.key)}>
                          Visualizar
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </TabsContent>
          
          <TabsContent value="users" className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle>Usuários</CardTitle>
                <CardDescription>
                  Gerenciar usuários do sistema.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <p className="text-gray-500 text-center py-4">
                  Nenhum usuário registrado no momento.
                </p>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="admins" className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle>Adicionar Administrador</CardTitle>
                <CardDescription>
                  Cadastre novos administradores para o sistema.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Form {...form}>
                  <form onSubmit={form.handleSubmit(onSubmitAdminForm)} className="space-y-4">
                    <FormField
                      control={form.control}
                      name="name"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Nome</FormLabel>
                          <FormControl>
                            <Input placeholder="Nome do administrador" {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="email"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Email</FormLabel>
                          <FormControl>
                            <Input type="email" placeholder="email@exemplo.com" {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="password"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Senha</FormLabel>
                          <FormControl>
                            <Input type="password" placeholder="******" {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="confirmPassword"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Confirmar senha</FormLabel>
                          <FormControl>
                            <Input type="password" placeholder="******" {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <Button type="submit">Adicionar Administrador</Button>
                  </form>
                </Form>
              </CardContent>
            </Card>
            
            <Card>
              <CardHeader>
                <CardTitle>Administradores Existentes</CardTitle>
                <CardDescription>
                  Lista de administradores com acesso ao sistema.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-2">
                  <div className="flex justify-between items-center p-2 border rounded">
                    <div>
                      <p className="font-medium">Administrador</p>
                      <p className="text-sm text-gray-500">adm@passefacil.com</p>
                    </div>
                    <div className="flex space-x-2">
                      <Button variant="outline" size="sm">Editar</Button>
                      <Button variant="destructive" size="sm">Remover</Button>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </div>

      {/* Edit Question Dialog */}
      <Dialog open={!!currentQuestion} onOpenChange={(open) => {
        if (!open) setCurrentQuestion(null);
      }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Editar Questão</DialogTitle>
            <DialogDescription>
              Faça as alterações necessárias na questão.
            </DialogDescription>
          </DialogHeader>
          {currentQuestion && (
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <label className="text-sm font-medium">Contexto</label>
                <Textarea 
                  value={currentQuestion.context || ''} 
                  onChange={(e) => setCurrentQuestion({
                    ...currentQuestion,
                    context: e.target.value
                  })}
                  placeholder="Texto de contextualização da questão"
                />
              </div>
              
              <div className="space-y-2">
                <label className="text-sm font-medium">Fonte</label>
                <Input 
                  value={currentQuestion.source || ''} 
                  onChange={(e) => setCurrentQuestion({
                    ...currentQuestion,
                    source: e.target.value
                  })}
                  placeholder="Autor/fonte. Ano."
                />
              </div>
              
              <div className="space-y-2">
                <label className="text-sm font-medium">Instruções</label>
                <Input 
                  value={currentQuestion.instructions || ''} 
                  onChange={(e) => setCurrentQuestion({
                    ...currentQuestion,
                    instructions: e.target.value
                  })}
                  placeholder="De acordo com o texto, julgue as afirmativas abaixo:"
                />
              </div>
              
              <div className="space-y-2">
                <label className="text-sm font-medium">Afirmativas</label>
                {(currentQuestion.statements || []).map((statement: string, i: number) => (
                  <div key={i} className="flex items-center gap-2">
                    <Input 
                      value={statement} 
                      onChange={(e) => {
                        const newStatements = [...(currentQuestion.statements || [])];
                        newStatements[i] = e.target.value;
                        setCurrentQuestion({
                          ...currentQuestion,
                          statements: newStatements
                        });
                      }}
                    />
                  </div>
                ))}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const newStatements = [...(currentQuestion.statements || []), ""];
                    setCurrentQuestion({
                      ...currentQuestion,
                      statements: newStatements
                    });
                  }}
                >
                  Adicionar Afirmativa
                </Button>
              </div>
              
              <div className="space-y-2">
                <label className="text-sm font-medium">Pergunta</label>
                <Input 
                  value={currentQuestion.question} 
                  onChange={(e) => setCurrentQuestion({
                    ...currentQuestion,
                    question: e.target.value
                  })}
                />
              </div>
              
              <div className="space-y-2">
                <label className="text-sm font-medium">Opções</label>
                {currentQuestion.options.map((option: string, i: number) => (
                  <div key={i} className="flex items-center gap-2">
                    <Input 
                      value={option} 
                      onChange={(e) => {
                        const newOptions = [...currentQuestion.options];
                        newOptions[i] = e.target.value;
                        setCurrentQuestion({
                          ...currentQuestion,
                          options: newOptions
                        });
                      }}
                    />
                    <div className="flex items-center">
                      <input 
                        type="radio" 
                        checked={currentQuestion.answer === i} 
                        onChange={() => setCurrentQuestion({
                          ...currentQuestion,
                          answer: i
                        })}
                      />
                      <span className="ml-2 text-sm">Correta</span>
                    </div>
                  </div>
                ))}
              </div>
              
              <div className="space-y-2">
                <label className="text-sm font-medium">Comentário/Explicação</label>
                <Textarea 
                  value={currentQuestion.explanation || ''} 
                  onChange={(e) => setCurrentQuestion({
                    ...currentQuestion,
                    explanation: e.target.value
                  })}
                />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setCurrentQuestion(null)}>Cancelar</Button>
            <Button onClick={handleSaveQuestion}>Salvar Alterações</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Quiz Dialog */}
      <Dialog open={showEditDialog} onOpenChange={setShowEditDialog}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Editar Prova</DialogTitle>
            <DialogDescription>
              Gerencie as questões desta prova.
            </DialogDescription>
          </DialogHeader>
          <div className="py-4">
            {editingQuiz && (
              <div className="space-y-4">
                <div className="flex justify-between items-center">
                  <h2 className="text-xl font-semibold">Prova de {editingQuiz.charAt(0).toUpperCase() + editingQuiz.slice(1)}</h2>
                  <Button variant="default" size="sm" onClick={() => handleViewQuiz(editingQuiz)}>
                    Visualizar Quiz
                  </Button>
                </div>
                
                {quizQuestions.length > 0 ? (
                  <div className="space-y-4">
                    {quizQuestions.map((question, index) => (
                      <div key={question.id} className="border p-4 rounded-md">
                        <div className="flex justify-between items-start">
                          <div>
                            <h3 className="font-medium">Questão {index + 1}</h3>
                            <p className="mt-1">{question.question}</p>
                          </div>
                          <div className="flex gap-2">
                            <Button 
                              variant="outline" 
                              size="sm"
                              onClick={() => setCurrentQuestion({...question})}
                            >
                              Editar
                            </Button>
                            <Button 
                              variant="destructive" 
                              size="sm"
                              onClick={() => handleDeleteQuestion(question.id)}
                            >
                              Excluir
                            </Button>
                          </div>
                        </div>
                        <div className="mt-2 space-y-1">
                          {question.options.map((option: string, i: number) => (
                            <div 
                              key={i} 
                              className={`p-2 rounded ${question.answer === i ? 'bg-green-100 border-green-500 border' : ''}`}
                            >
                              {option} {question.answer === i && <span className="text-green-600 font-bold ml-1">(Correta)</span>}
                            </div>
                          ))}
                        </div>
                        {question.explanation && (
                          <div className="mt-3 p-2 bg-blue-50 rounded">
                            <p className="text-sm text-blue-800"><strong>Explicação:</strong> {question.explanation}</p>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="bg-yellow-50 border border-yellow-200 rounded p-4">
                    <p className="text-yellow-700">Esta prova não possui questões ainda. Adicione questões pela aba "Questões".</p>
                  </div>
                )}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => {
              setShowEditDialog(false);
              setEditingQuiz(null);
            }}>Fechar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Layout>
  );
};

export default Admin;
