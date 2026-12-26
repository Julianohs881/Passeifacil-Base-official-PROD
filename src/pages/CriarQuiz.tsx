
import React, { useState } from 'react';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/use-toast';
import Layout from '@/components/Layout';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { FileImage, FileText, PlusSquare, Crown } from 'lucide-react';
import { Link } from 'react-router-dom';

const CriarQuiz = () => {
  const [topic, setTopic] = useState('');
  const [questionCount, setQuestionCount] = useState(5);
  const [difficulty, setDifficulty] = useState('medio');
  const [isLoading, setIsLoading] = useState(false);
  const { toast } = useToast();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    
    if (!topic.trim()) {
      toast({
        title: "Erro",
        description: "Por favor, insira um tópico para o quiz.",
        variant: "destructive",
      });
      return;
    }
    
    setIsLoading(true);
    
    // Simulate API call delay
    setTimeout(() => {
      setIsLoading(false);
      toast({
        title: "Quiz criado!",
        description: `Seu quiz sobre ${topic} foi criado com sucesso!`,
      });
      setTopic('');
    }, 1500);
  };

  const beneficios = [
    "Criação ilimitada de quizzes com IA",
    "Participação em grupos de estudo privados",
    "Estatísticas avançadas de desempenho",
    "Feedback personalizado para perguntas",
    "Comunidade exclusiva com suporte prioritário"
  ];

  return (
    <Layout>
      <div className="max-w-4xl mx-auto px-4">
        <h1 className="text-3xl font-bold text-passei-blue mb-6 text-center">Crie seu Quiz</h1>
        
        <Tabs defaultValue="manual" className="mb-8">
          <TabsList className="grid grid-cols-3 mb-6">
            <TabsTrigger value="manual" className="flex items-center gap-2">
              <PlusSquare className="h-4 w-4" />
              <span>Manual</span>
            </TabsTrigger>
            <TabsTrigger value="texto" className="flex items-center gap-2">
              <FileText className="h-4 w-4" />
              <span>IA (Texto)</span>
            </TabsTrigger>
            <TabsTrigger value="imagem" className="flex items-center gap-2">
              <FileImage className="h-4 w-4" />
              <span>IA (Imagem)</span>
            </TabsTrigger>
          </TabsList>
          
          <TabsContent value="manual">
            <Card>
              <CardHeader>
                <CardTitle>Criação Manual</CardTitle>
                <CardDescription>
                  Crie quizzes manualmente adicionando perguntas e respostas de forma gratuita.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleSubmit} className="space-y-6">
                  <div className="space-y-2">
                    <Label htmlFor="topic">Nome do Quiz</Label>
                    <Input 
                      id="topic" 
                      placeholder="Ex: Revolução Industrial" 
                      value={topic}
                      onChange={(e) => setTopic(e.target.value)}
                    />
                  </div>
                  
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="question-count">Número de questões</Label>
                      <select 
                        className="w-full p-2 border rounded-md"
                        value={questionCount}
                        onChange={(e) => setQuestionCount(Number(e.target.value))}
                      >
                        {[5, 10, 15, 20].map(num => (
                          <option key={num} value={num}>{num}</option>
                        ))}
                      </select>
                    </div>
                    
                    <div className="space-y-2">
                      <Label htmlFor="difficulty">Dificuldade</Label>
                      <select 
                        className="w-full p-2 border rounded-md"
                        value={difficulty}
                        onChange={(e) => setDifficulty(e.target.value)}
                      >
                        <option value="facil">Fácil</option>
                        <option value="medio">Médio</option>
                        <option value="dificil">Difícil</option>
                      </select>
                    </div>
                  </div>
                  
                  <Button 
                    type="submit" 
                    className="w-full bg-passei-blue hover:bg-passei-blue/90"
                    disabled={isLoading}
                  >
                    {isLoading ? "Criando quiz..." : "Criar Quiz"}
                  </Button>
                </form>
              </CardContent>
            </Card>
          </TabsContent>
          
          <TabsContent value="texto">
            <Card>
              <CardHeader>
                <div className="flex justify-between items-center">
                  <div>
                    <CardTitle>Criação por Texto com IA</CardTitle>
                    <CardDescription>
                      Transforme textos em perguntas utilizando a API da OpenAI.
                    </CardDescription>
                  </div>
                  <div className="flex items-center gap-1 text-amber-500">
                    <Crown className="h-5 w-5" />
                    <span className="font-medium">Premium</span>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                <div className="space-y-6">
                  <div className="space-y-2">
                    <Label htmlFor="text-content">Cole o texto para gerar perguntas</Label>
                    <Textarea 
                      id="text-content" 
                      placeholder="Cole aqui o conteúdo do seu texto para que a IA possa gerar perguntas..." 
                      className="min-h-[180px]"
                    />
                  </div>
                  
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="ai-question-count">Número de questões</Label>
                      <select 
                        className="w-full p-2 border rounded-md"
                        disabled
                      >
                        {[5, 10, 15, 20].map(num => (
                          <option key={num} value={num}>{num}</option>
                        ))}
                      </select>
                    </div>
                    
                    <div className="space-y-2">
                      <Label htmlFor="ai-difficulty">Dificuldade</Label>
                      <select 
                        className="w-full p-2 border rounded-md"
                        disabled
                      >
                        <option value="facil">Fácil</option>
                        <option value="medio">Médio</option>
                        <option value="dificil">Difícil</option>
                      </select>
                    </div>
                  </div>
                  
                  <Button 
                    className="w-full bg-amber-500 hover:bg-amber-600"
                    asChild
                  >
                    <Link to="/assinatura">
                      Assinar para desbloquear (R$ 19,90/mês)
                    </Link>
                  </Button>
                </div>
              </CardContent>
            </Card>
          </TabsContent>
          
          <TabsContent value="imagem">
            <Card>
              <CardHeader>
                <div className="flex justify-between items-center">
                  <div>
                    <CardTitle>Criação por Imagem com IA</CardTitle>
                    <CardDescription>
                      Transforme imagens em perguntas utilizando a API da OpenAI.
                    </CardDescription>
                  </div>
                  <div className="flex items-center gap-1 text-amber-500">
                    <Crown className="h-5 w-5" />
                    <span className="font-medium">Premium</span>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                <div className="space-y-6">
                  <div className="space-y-2">
                    <Label htmlFor="image-upload">Envie uma imagem para gerar perguntas</Label>
                    <div className="border border-dashed border-gray-300 rounded-lg p-8 text-center">
                      <div className="flex flex-col items-center gap-3">
                        <FileImage className="h-12 w-12 text-gray-400" />
                        <p className="text-sm text-gray-500">Arraste e solte uma imagem ou clique para fazer upload</p>
                        <Button variant="outline" size="sm" disabled>
                          Escolher arquivo
                        </Button>
                      </div>
                    </div>
                  </div>
                  
                  <Button 
                    className="w-full bg-amber-500 hover:bg-amber-600"
                    asChild
                  >
                    <Link to="/assinatura">
                      Assinar para desbloquear (R$ 19,90/mês)
                    </Link>
                  </Button>
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
        
        <Card className="border border-amber-200 bg-amber-50/50 mb-12">
          <CardHeader className="py-4">
            <CardTitle className="text-center flex items-center justify-center gap-2">
              <Crown className="h-5 w-5 text-amber-500" />
              <span>Assinatura Premium</span>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="mb-4 text-center">
              Acesse recursos premium como geração de quizzes a partir de textos e imagens por apenas <strong>R$ 19,90/mês</strong>.
            </p>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <h3 className="font-medium text-lg mb-2">Benefícios</h3>
                <ul className="space-y-2">
                  {beneficios.map((beneficio, index) => (
                    <li key={index} className="flex items-start gap-2">
                      <div className="min-w-[20px] mt-1">
                        <div className="w-4 h-4 rounded-full bg-amber-500 flex items-center justify-center">
                          <div className="w-2 h-2 rounded-full bg-white"></div>
                        </div>
                      </div>
                      {beneficio}
                    </li>
                  ))}
                </ul>
              </div>
              
              <div className="flex flex-col justify-between">
                <div>
                  <h3 className="font-medium text-lg mb-2">Grupos de Estudo</h3>
                  <p className="text-gray-700 mb-3">
                    Crie grupos de estudo e compartilhe seus quizzes com outros membros.
                  </p>
                  <div className="flex gap-2 mb-6">
                    <span className="bg-green-100 text-green-800 text-xs font-medium px-2.5 py-0.5 rounded">Público</span>
                    <span className="bg-blue-100 text-blue-800 text-xs font-medium px-2.5 py-0.5 rounded">Privado</span>
                    <span className="bg-purple-100 text-purple-800 text-xs font-medium px-2.5 py-0.5 rounded">Moderado</span>
                  </div>
                </div>
                
                <Button 
                  className="w-full bg-amber-500 hover:bg-amber-600"
                  asChild
                >
                  <Link to="/assinatura">
                    Assine Agora - R$ 19,90/mês
                  </Link>
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
        
        <div className="mt-8 text-center">
          <h2 className="text-xl font-semibold mb-4">Como funciona?</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="p-4 border rounded-lg">
              <div className="text-2xl font-bold text-passei-blue mb-2">1</div>
              <p>Escolha um tópico específico que você quer estudar</p>
            </div>
            <div className="p-4 border rounded-lg">
              <div className="text-2xl font-bold text-passei-blue mb-2">2</div>
              <p>Nossa IA gera perguntas personalizadas sobre o assunto</p>
            </div>
            <div className="p-4 border rounded-lg">
              <div className="text-2xl font-bold text-passei-blue mb-2">3</div>
              <p>Responda as questões e acompanhe seu desempenho</p>
            </div>
          </div>
        </div>
      </div>
    </Layout>
  );
};

export default CriarQuiz;
