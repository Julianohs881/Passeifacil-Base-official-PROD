import React from "react";
import { Upload, X } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import EscolherArquivo from "@/components/EscolherArquivo";

interface ImageUploaderProps {
  imagePreview: string | null;
  onImageChange: (imageData: string | null) => void;
  disabled: boolean;
}

const ImageUploader: React.FC<ImageUploaderProps> = ({ 
  imagePreview, 
  onImageChange,
  disabled
}) => {
  const { toast } = useToast();

  const handleFileChange = (arquivo?: File | null) => {
    if (arquivo) {
      const file = arquivo;
      
      // Validate file type
      if (!file.type.startsWith('image/')) {
        toast({
          title: "Formato não suportado",
          description: "Por favor, envie apenas arquivos de imagem.",
          variant: "destructive",
        });
        return;
      }
      
      // Validate file size (limit to 5MB)
      if (file.size > 5 * 1024 * 1024) {
        toast({
          title: "Arquivo muito grande",
          description: "O tamanho máximo permitido é 5MB.",
          variant: "destructive",
        });
        return;
      }
      
      const reader = new FileReader();
      
      reader.onload = (event) => {
        if (event.target && typeof event.target.result === "string") {
          onImageChange(event.target.result);
        }
      };
      
      reader.readAsDataURL(file);
    }
  };

  const clearImage = () => {
    onImageChange(null);
  };

  return imagePreview ? (
    <div className="relative rounded-2xl border-2 border-[#E5E5E5] p-2">
      <button 
        onClick={clearImage}
        className="absolute top-2 right-2 bg-white rounded-full p-1 shadow-sm hover:bg-gray-100"
        disabled={disabled}
      >
        <X size={16} />
      </button>
      <img 
        src={imagePreview} 
        alt="Preview" 
        className="mx-auto max-h-32 rounded-xl object-contain" 
      />
    </div>
  ) : (
    <div>
      <EscolherArquivo accept="image/*" onFile={handleFileChange} disabled={disabled} className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[#E5E5E5] bg-white px-3 py-2 transition-colors hover:bg-gray-50">
          <Upload className="h-4 w-4 text-[#46A302]" />
          <span className="text-sm font-extrabold text-[#46A302]">Enviar print ou imagem</span>
          <span className="text-xs font-semibold text-gray-400">máx. 5MB</span>
      </EscolherArquivo>
    </div>
  );
};

export default ImageUploader;
