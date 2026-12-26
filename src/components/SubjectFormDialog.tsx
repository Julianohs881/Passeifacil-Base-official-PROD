
import React from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useState, useEffect } from 'react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Check, X } from 'lucide-react';

export interface SubjectFormData {
  id?: string;
  name: string;
  color: string;
  slug: string;
}

interface SubjectFormDialogProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (data: SubjectFormData) => void;
  initialData?: SubjectFormData;
  isEditing?: boolean;
}

// Default form data to use when initialData is not provided or is incomplete
const defaultFormData: SubjectFormData = {
  name: '',
  color: '#8B5CF6',
  slug: ''
};

const PREDEFINED_COLORS = [
  "#8B5CF6", "#D946EF", "#F97316", "#0EA5E9", "#10B981", "#EF4444",
  "#F59E0B", "#6366F1", "#EC4899", "#84CC16", "#14B8A6", "#8B5CF6"
];

const SubjectFormDialog: React.FC<SubjectFormDialogProps> = ({
  open,
  onClose,
  onSubmit,
  initialData,
  isEditing = false
}) => {
  // Initialize with defaultFormData merged with any provided initialData
  const [formData, setFormData] = useState<SubjectFormData>({ 
    ...defaultFormData, 
    ...(initialData || {})
  });
  const [colorPickerOpen, setColorPickerOpen] = useState(false);
  const [errors, setErrors] = useState<{name?: string, slug?: string}>({});

  // Update formData when initialData changes
  useEffect(() => {
    if (initialData) {
      setFormData({ 
        ...defaultFormData, 
        ...initialData 
      });
    } else {
      setFormData(defaultFormData);
    }
  }, [initialData, open]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
    
    // Auto-generate slug from name if not editing
    if (name === 'name' && !isEditing) {
      const slug = value.toLowerCase().replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '');
      setFormData(prev => ({ ...prev, slug }));
    }
    
    // Clear error when field is modified
    if (errors[name as keyof typeof errors]) {
      setErrors(prev => ({ ...prev, [name]: undefined }));
    }
  };

  const handleColorSelect = (color: string) => {
    setFormData(prev => ({ ...prev, color }));
    setColorPickerOpen(false);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    
    // Validation
    const newErrors: {name?: string, slug?: string} = {};
    if (!formData.name.trim()) {
      newErrors.name = "Nome é obrigatório";
    }
    if (!formData.slug.trim() && !isEditing) {
      newErrors.slug = "Slug é obrigatório";
    }
    
    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }
    
    onSubmit(formData);
  };

  return (
    <Dialog open={open} onOpenChange={open => !open && onClose()}>
      <DialogContent className="sm:max-w-[425px]">
        <DialogHeader>
          <DialogTitle>{isEditing ? 'Editar Quiz' : 'Criar Novo Quiz'}</DialogTitle>
        </DialogHeader>
        
        <form onSubmit={handleSubmit} className="space-y-4 py-4">
          <div className="space-y-2">
            <Label htmlFor="name">Nome do Quiz</Label>
            <Input 
              id="name" 
              name="name" 
              value={formData.name} 
              onChange={handleChange} 
              placeholder="Ex: Matemática"
            />
            {errors.name && <p className="text-sm text-red-500">{errors.name}</p>}
          </div>
          
          {!isEditing && (
            <div className="space-y-2">
              <Label htmlFor="slug">Slug (identificador na URL)</Label>
              <Input 
                id="slug" 
                name="slug" 
                value={formData.slug} 
                onChange={handleChange}
                placeholder="Ex: matematica"
              />
              {errors.slug && <p className="text-sm text-red-500">{errors.slug}</p>}
            </div>
          )}
          
          <div className="space-y-2">
            <Label>Cor do Quiz</Label>
            <Popover open={colorPickerOpen} onOpenChange={setColorPickerOpen}>
              <PopoverTrigger asChild>
                <Button 
                  variant="outline" 
                  className="w-full justify-between border-2"
                  style={{ borderColor: formData.color }}
                >
                  <div className="flex items-center gap-2">
                    <div 
                      className="w-5 h-5 rounded-full" 
                      style={{ backgroundColor: formData.color }}
                    />
                    <span>{formData.color}</span>
                  </div>
                  <div className="size-4 rounded-full" style={{ backgroundColor: formData.color }} />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-64">
                <div className="grid grid-cols-4 gap-2">
                  {PREDEFINED_COLORS.map((color) => (
                    <Button
                      key={color}
                      variant="outline"
                      className="size-8 p-0 flex items-center justify-center border-2"
                      style={{ 
                        backgroundColor: color,
                        borderColor: formData.color === color ? 'white' : color
                      }}
                      onClick={() => handleColorSelect(color)}
                    >
                      {formData.color === color && <Check className="h-4 w-4 text-white" />}
                    </Button>
                  ))}
                </div>
                <div className="flex items-center gap-2 mt-4">
                  <Input 
                    type="text" 
                    name="color" 
                    value={formData.color} 
                    onChange={handleChange} 
                    placeholder="#RRGGBB"
                  />
                  <div className="size-8 rounded border" style={{ backgroundColor: formData.color }} />
                </div>
              </PopoverContent>
            </Popover>
          </div>
          
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              <X className="mr-2 h-4 w-4" />
              Cancelar
            </Button>
            <Button type="submit">
              <Check className="mr-2 h-4 w-4" />
              {isEditing ? 'Salvar' : 'Criar'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export default SubjectFormDialog;
