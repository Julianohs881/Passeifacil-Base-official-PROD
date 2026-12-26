
import React, { useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useToast } from '@/components/ui/use-toast';
import { Sparkles, Upload, Loader2, ImageIcon, FileText, Check } from 'lucide-react';
import { TooltipProvider, Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip';
import { Label } from '@/components/ui/label';
import { useSubscription } from '@/hooks/use-subscription';

type GeneratedQuestion = {
  question: string;
  options: string[];
  answer: number;
  explanation: string;
};

interface AIQuestionGeneratorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAddQuestion: (question: GeneratedQuestion) => void;
  isPremiumUser?: boolean;
}

const AIQuestionGeneratorDialog: React.FC<AIQuestionGeneratorDialogProps> = ({
  open,
  onOpenChange,
  onAddQuestion,
  isPremiumUser: propIsPremium
}) => {
  const { isPremium: hookIsPremium } = useSubscription();
  // Use the prop if provided, otherwise use the hook value
  const isPremium = propIsPremium !== undefined ? propIsPremium : hookIsPremium;
  
  const [activeTab, setActiveTab] = useState<string>("text");
  const [inputText, setInputText] = useState<string>("");
  const [selectedImage, setSelectedImage] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [generatedQuestion, setGeneratedQuestion] = useState<GeneratedQuestion | null>(null);
  const { toast } = useToast();

  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      setSelectedImage(file);
      const reader = new FileReader();
      reader.onloadend = () => {
        setImagePreview(reader.result as string);
      };
      reader.readAsDataURL(file);
    }
  };

  const handleGenerate = async () => {
    if (!isPremium) {
      toast({
        title: "Recurso Premium",
        description: "Esta funcionalidade está disponível apenas para usuários com assinatura premium.",
        variant: "destructive"
      });
      return;
    }

    if ((activeTab === "text" && !inputText.trim()) || 
        (activeTab === "image" && !selectedImage)) {
      toast({
        title: "Entrada necessária",
        description: activeTab === "text" 
          ? "Por favor, digite algum texto para gerar uma questão." 
          : "Por favor, selecione uma imagem para gerar uma questão.",
        variant: "destructive"
      });
      return;
    }

    setIsLoading(true);

    try {
      // Simulação de chamada à API de IA
      await new Promise(resolve => setTimeout(resolve, 2000));
      
      // Exemplo de questão gerada (em produção, isso viria da API de IA)
      const mockGeneratedQuestion: GeneratedQuestion = {
        question: activeTab === "text"
          ? `Com base no texto fornecido, qual é a principal característica de uma alimentação saudável?`
          : "O que pode ser identificado na imagem como um exemplo de nutriente essencial?",
        options: [
          "Consumo elevado de carboidratos refinados",
          "Equilíbrio entre os diferentes grupos alimentares",
          "Exclusão total de gorduras da dieta",
          "Consumo exclusivo de alimentos orgânicos"
        ],
        answer: 1,
        explanation: "Uma alimentação saudável é caracterizada pelo equilíbrio entre diferentes grupos alimentares, incluindo proteínas, carboidratos, gorduras saudáveis, vitaminas e minerais em proporções adequadas."
      };
      
      setGeneratedQuestion(mockGeneratedQuestion);
      toast({
        title: "Questão gerada com sucesso",
        description: "Revise a questão gerada antes de adicioná-la ao quiz."
      });
    } catch (error) {
      toast({
        title: "Erro ao gerar questão",
        description: "Ocorreu um problema ao processar sua solicitação. Por favor, tente novamente.",
        variant: "destructive"
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleAddQuestion = () => {
    if (generatedQuestion) {
      onAddQuestion(generatedQuestion);
      setGeneratedQuestion(null);
      setInputText("");
      setSelectedImage(null);
      setImagePreview(null);
      onOpenChange(false);
      
      toast({
        title: "Questão adicionada",
        description: "A questão foi adicionada com sucesso ao quiz.",
      });
    }
  };

  const handleReset = () => {
    setGeneratedQuestion(null);
  };
  
  // Renderiza uma mensagem para usuários não premium
  if (!isPremium) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-[500px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-yellow-500" />
              Recurso Premium
            </DialogTitle>
          </DialogHeader>
          
          <div className="py-6 text-center space-y-4">
            <div className="bg-yellow-100 p-4 rounded-lg">
              <Sparkles className="h-12 w-12 text-yellow-500 mx-auto mb-2" />
              <h3 className="text-lg font-medium">Geração de Questões com IA</h3>
              <p className="text-sm text-gray-600 mt-2">
                Transforme textos e imagens em questões automaticamente com a ajuda da IA.
              </p>
            </div>
            
            <p>Este recurso está disponível apenas para assinantes premium.</p>
            
            <Button className="w-full" onClick={() => onOpenChange(false)}>
              Saiba mais sobre assinatura premium
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[700px] max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-yellow-500" />
            Criar Questão com IA
          </DialogTitle>
        </DialogHeader>

        {!generatedQuestion ? (
          <div className="py-4 space-y-4">
            <Tabs defaultValue="text" value={activeTab} onValueChange={setActiveTab}>
              <TabsList className="grid w-full grid-cols-2">
                <TabsTrigger value="text" className="flex items-center gap-2">
                  <FileText className="h-4 w-4" />
                  Texto
                </TabsTrigger>
                <TabsTrigger value="image" className="flex items-center gap-2">
                  <ImageIcon className="h-4 w-4" />
                  Imagem
                </TabsTrigger>
              </TabsList>
              
              <TabsContent value="text" className="space-y-4 pt-4">
                <div className="space-y-2">
                  <Label htmlFor="input-text">Digite ou cole o texto para gerar uma questão</Label>
                  <Textarea 
                    id="input-text"
                    placeholder="Cole um trecho de texto acadêmico, artigo ou conteúdo didático aqui..."
                    value={inputText}
                    onChange={(e) => setInputText(e.target.value)}
                    rows={8}
                    className="resize-none"
                  />
                </div>
                <p className="text-sm text-gray-500">
                  Para melhores resultados, forneça um texto com conteúdo educativo relevante ao tema do quiz.
                </p>
              </TabsContent>
              
              <TabsContent value="image" className="space-y-4 pt-4">
                <div className="space-y-2">
                  <Label htmlFor="input-image">Selecione uma imagem para gerar uma questão</Label>
                  <div className="border-2 border-dashed border-gray-300 rounded-lg p-6 text-center">
                    <Input
                      id="input-image"
                      type="file"
                      accept="image/*"
                      onChange={handleImageChange}
                      className="hidden"
                    />
                    
                    {imagePreview ? (
                      <div className="space-y-4">
                        <div className="relative mx-auto max-w-xs">
                          <img 
                            src={imagePreview} 
                            alt="Preview" 
                            className="max-h-48 mx-auto object-contain rounded-md" 
                          />
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            className="absolute top-2 right-2"
                            onClick={() => {
                              setSelectedImage(null);
                              setImagePreview(null);
                            }}
                          >
                            Remover
                          </Button>
                        </div>
                        <p className="text-sm">{selectedImage?.name}</p>
                      </div>
                    ) : (
                      <label htmlFor="input-image" className="cursor-pointer block">
                        <Upload className="h-10 w-10 text-gray-400 mx-auto mb-2" />
                        <p className="text-sm font-medium">Clique para selecionar ou arraste uma imagem</p>
                        <p className="text-xs text-gray-500 mt-1">PNG, JPG ou JPEG (max. 5MB)</p>
                      </label>
                    )}
                  </div>
                </div>
                <p className="text-sm text-gray-500">
                  Para melhores resultados, use imagens claras relacionadas ao conteúdo educacional do quiz.
                </p>
              </TabsContent>
            </Tabs>
            
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cancelar
              </Button>
              <Button 
                onClick={handleGenerate}
                disabled={isLoading}
                className="gap-2"
              >
                {isLoading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Gerando...
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" />
                    Gerar Questão
                  </>
                )}
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <div className="py-4 space-y-6">
            <div className="space-y-4">
              <div className="space-y-2">
                <Label>Pergunta</Label>
                <div className="p-3 bg-gray-50 rounded border">
                  {generatedQuestion.question}
                </div>
              </div>
              
              <div className="space-y-2">
                <Label>Opções de Resposta</Label>
                <div className="space-y-2">
                  {generatedQuestion.options.map((option, index) => (
                    <div 
                      key={index} 
                      className={`p-3 rounded border flex items-start gap-3 ${
                        index === generatedQuestion.answer ? 'bg-green-50 border-green-300' : 'bg-white'
                      }`}
                    >
                      {index === generatedQuestion.answer && (
                        <Check className="h-5 w-5 text-green-500 flex-shrink-0 mt-0.5" />
                      )}
                      <div className="flex-1">
                        {option}
                        {index === generatedQuestion.answer && (
                          <div className="text-sm text-green-600 mt-1">
                            Resposta correta
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              
              <div className="space-y-2">
                <Label>Explicação</Label>
                <div className="p-3 bg-gray-50 rounded border">
                  {generatedQuestion.explanation}
                </div>
              </div>
            </div>
            
            <DialogFooter className="flex flex-col sm:flex-row gap-2">
              <Button type="button" variant="outline" onClick={handleReset}>
                Voltar e Editar
              </Button>
              <Button onClick={handleAddQuestion} className="gap-2">
                <Check className="h-4 w-4" />
                Adicionar ao Quiz
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default AIQuestionGeneratorDialog;
