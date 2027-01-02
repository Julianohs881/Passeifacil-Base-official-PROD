import { BookOpen, Brain, HeartPulse, FlaskConical, Stethoscope, Dumbbell, Apple, Calculator, Languages, Globe, Microscope, Pill, ImagePlus } from "lucide-react";
import { Button } from "./ui/button";
import { useToast } from "@/hooks/use-toast";

// Ícones prontos para a imagem do card. A escolha salva em
// quizzes.cover_icon como "icon:<nome>" ou a imagem enviada
// (data URL pequena). Sem escolha, fica o livrinho de sempre.
// Usado tocando no ícone do card e na tela de editar.
export const ICONES_CARD = [
  { nome: "livro", rotulo: "Livro", cor: "#58cc02", sombra: "#46a302", Icone: BookOpen },
  { nome: "cerebro", rotulo: "Cérebro", cor: "#ce82ff", sombra: "#a560e8", Icone: Brain },
  { nome: "coracao", rotulo: "Coração", cor: "#ff4b4b", sombra: "#d33131", Icone: HeartPulse },
  { nome: "frasco", rotulo: "Laboratório", cor: "#1cb0f6", sombra: "#1899d6", Icone: FlaskConical },
  { nome: "estetoscopio", rotulo: "Estetoscópio", cor: "#00c2a8", sombra: "#009e8a", Icone: Stethoscope },
  { nome: "peso", rotulo: "Treino", cor: "#ff9600", sombra: "#e08600", Icone: Dumbbell },
  { nome: "maca", rotulo: "Alimentação", cor: "#ff6b9d", sombra: "#e04e7e", Icone: Apple },
  { nome: "calculadora", rotulo: "Contas", cor: "#2b70c9", sombra: "#1f57a3", Icone: Calculator },
  { nome: "idiomas", rotulo: "Idiomas", cor: "#ff86d0", sombra: "#e05cb2", Icone: Languages },
  { nome: "globo", rotulo: "Mundo", cor: "#14b8d4", sombra: "#0e94ab", Icone: Globe },
  { nome: "microscopio", rotulo: "Microscópio", cor: "#7c5cff", sombra: "#6243e0", Icone: Microscope },
  { nome: "remedio", rotulo: "Remédio", cor: "#ff7a59", sombra: "#e05a3a", Icone: Pill },
] as const;

interface CardIconPickerProps {
  valor: string | null;
  salvando?: boolean;
  onEscolher: (valor: string | null) => void | Promise<void>;
}

const CardIconPicker = ({ valor, salvando = false, onEscolher }: CardIconPickerProps) => {
  const { toast } = useToast();

  const enviarImagem = (arquivo: File | undefined) => {
    if (!arquivo) return;
    const url = URL.createObjectURL(arquivo);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const lado = 256;
      const canvas = document.createElement("canvas");
      canvas.width = lado;
      canvas.height = lado;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const escalaImg = Math.max(lado / img.width, lado / img.height);
      const w = img.width * escalaImg;
      const h = img.height * escalaImg;
      ctx.drawImage(img, (lado - w) / 2, (lado - h) / 2, w, h);
      void onEscolher(canvas.toDataURL("image/jpeg", 0.85));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      toast({ title: "Não consegui ler essa imagem", variant: "destructive" });
    };
    img.src = url;
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-6 gap-2 py-1">
        {ICONES_CARD.map(({ nome, rotulo, cor, sombra, Icone }) => (
          <button
            key={nome}
            type="button"
            disabled={salvando}
            onClick={() => void onEscolher(`icon:${nome}`)}
            title={rotulo}
            aria-label={`Usar ícone ${rotulo}`}
            style={{ backgroundColor: cor, boxShadow: `0 4px 0 ${sombra}` }}
            className={`flex aspect-square items-center justify-center rounded-2xl text-white transition hover:-translate-y-0.5 active:translate-y-[3px] active:shadow-none ${valor === `icon:${nome}` ? "scale-105 ring-4 ring-[#3c3c3c]/60 ring-offset-2" : ""}`}
          >
            <Icone className="h-7 w-7" strokeWidth={2.4} />
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" className="rounded-full font-bold" disabled={salvando} asChild>
          <label className="cursor-pointer">
            <ImagePlus className="mr-2 h-4 w-4" />
            Enviar imagem
            <input type="file" accept="image/*" className="hidden" onChange={(e) => enviarImagem(e.target.files?.[0])} />
          </label>
        </Button>
        {valor && (
          <Button type="button" variant="ghost" className="rounded-full font-bold text-slate-500" disabled={salvando} onClick={() => void onEscolher(null)}>
            Voltar ao padrão
          </Button>
        )}
      </div>
      {salvando && <p className="text-sm font-semibold text-slate-500">Salvando...</p>}
    </div>
  );
};

export default CardIconPicker;
