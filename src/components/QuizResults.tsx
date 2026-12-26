
import React from 'react';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { ChartContainer, ChartLegend, ChartTooltip, ChartTooltipContent } from '@/components/ui/chart';
import { ResponsiveContainer, PieChart, Pie, Cell } from 'recharts';
import { BarChart } from 'lucide-react';

interface ResultsProps {
  score: {
    correct: number;
    total: number;
    percentage: number;
  };
  timeSpent: number;
  questions: any[];
  selectedAnswers: number[];
  onRetakeQuiz: () => void;
  onGoHome: () => void;
}

const QuizResults: React.FC<ResultsProps> = ({ 
  score, 
  timeSpent, 
  questions, 
  selectedAnswers,
  onRetakeQuiz,
  onGoHome
}) => {
  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
  };

  // Calculate incorrect answers
  const incorrect = score.total - score.correct;
  
  // Data for the performance chart
  const chartData = [
    { name: 'Corretas', value: score.correct, color: '#2FBE8D' },
    { name: 'Incorretas', value: incorrect, color: '#F87171' }
  ];
  
  // Calculate average time per question
  const avgTimePerQuestion = questions.length > 0 ? Math.round(timeSpent / questions.length) : 0;
  const avgTimeFormatted = formatTime(avgTimePerQuestion);

  return (
    <Card className="shadow-lg">
      <CardHeader>
        <CardTitle className="text-center text-xl md:text-2xl">Resultado do Quiz</CardTitle>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="text-center">
          <div className="text-4xl md:text-5xl font-bold text-green-700 mb-4">
            {score.correct}/{score.total}
          </div>
          <div className="text-lg md:text-xl">
            Nota: {score.percentage}%
          </div>
          <div className="text-gray-500 mt-2">
            Tempo gasto: {formatTime(timeSpent)}
          </div>
          <div className="text-gray-500">
            Tempo médio por questão: {avgTimeFormatted}
          </div>
        </div>
        
        {/* Performance Chart */}
        <div className="h-[200px] w-full">
          <ChartContainer
            config={{
              correct: { color: '#2FBE8D', label: 'Corretas' },
              incorrect: { color: '#F87171', label: 'Incorretas' }
            }}
            className="w-full"
          >
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={chartData}
                  cx="50%"
                  cy="50%"
                  labelLine={false}
                  label={({ name, percent }) => `${name}: ${(percent * 100).toFixed(0)}%`}
                  outerRadius={80}
                  fill="#8884d8"
                  dataKey="value"
                >
                  {chartData.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={entry.color} />
                  ))}
                </Pie>
                <ChartTooltip content={<ChartTooltipContent />} />
              </PieChart>
            </ResponsiveContainer>
          </ChartContainer>
        </div>
        
        <div className="space-y-3 pt-4">
          <h3 className="font-semibold">Resumo das questões:</h3>
          {questions.map((question, index) => (
            <div key={index} className={`p-3 rounded-md ${selectedAnswers[index] === question.answer ? 'bg-green-100' : 'bg-red-100'}`}>
              <p className="font-medium text-sm md:text-base">{index + 1}. {question.question}</p>
              <p className="text-xs md:text-sm mt-1">
                {selectedAnswers[index] === question.answer ? 
                  'Resposta correta!' : 
                  `Resposta incorreta. A resposta correta era: ${question.options[question.answer]}`
                }
              </p>
            </div>
          ))}
        </div>
      </CardContent>
      <CardFooter className="flex flex-col sm:flex-row gap-2">
        <Button 
          onClick={onRetakeQuiz} 
          className="w-full sm:w-auto"
          variant="outline"
        >
          Refazer Quiz
        </Button>
        <Button 
          onClick={onGoHome} 
          className="w-full sm:w-auto bg-green-600 hover:bg-green-700"
        >
          Voltar para a página inicial
        </Button>
      </CardFooter>
    </Card>
  );
};

export default QuizResults;
