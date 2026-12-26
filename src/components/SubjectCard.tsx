
import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Pencil, Trash2, Palette } from 'lucide-react';

interface SubjectCardProps {
  id?: string;
  name: string;
  color: string;
  slug: string;
  onEdit?: (id: string) => void;
  onDelete?: (id: string) => void;
  onColorChange?: (id: string) => void;
  isCustom?: boolean;
}

const SubjectCard = ({ 
  id, 
  name, 
  color, 
  slug, 
  onEdit, 
  onDelete,
  onColorChange,
  isCustom = false 
}: SubjectCardProps) => {
  const [showControls, setShowControls] = useState(false);
  
  const handleEditClick = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (onEdit && id) onEdit(id);
  };
  
  const handleDeleteClick = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (onDelete && id) onDelete(id);
  };

  const handleColorChangeClick = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (onColorChange && id) onColorChange(id);
  };

  return (
    <Link 
      to={`/quiz/${slug}`} 
      className="block w-full"
      onMouseEnter={() => setShowControls(true)}
      onMouseLeave={() => setShowControls(false)}
    >
      <div 
        className="quiz-card h-24 md:h-28 flex items-center justify-center p-6 rounded-xl text-white text-xl md:text-2xl font-bold shadow-md transition-all duration-300 hover:scale-105 hover:shadow-lg relative"
        style={{ backgroundColor: color }}
      >
        Prova de {name}
        
        {isCustom && showControls && (
          <div className="absolute top-2 right-2 flex space-x-1">
            {onEdit && (
              <button 
                onClick={handleEditClick}
                className="p-1.5 bg-white bg-opacity-20 rounded-full hover:bg-opacity-30 transition-all"
                title="Editar quiz"
              >
                <Pencil className="h-3.5 w-3.5 text-white" />
              </button>
            )}
            
            {onColorChange && (
              <button 
                onClick={handleColorChangeClick}
                className="p-1.5 bg-white bg-opacity-20 rounded-full hover:bg-opacity-30 transition-all"
                title="Trocar cor"
              >
                <Palette className="h-3.5 w-3.5 text-white" />
              </button>
            )}
            
            {onDelete && (
              <button 
                onClick={handleDeleteClick}
                className="p-1.5 bg-white bg-opacity-20 rounded-full hover:bg-opacity-30 transition-all"
                title="Excluir quiz"
              >
                <Trash2 className="h-3.5 w-3.5 text-white" />
              </button>
            )}
          </div>
        )}
      </div>
    </Link>
  );
};

export default SubjectCard;
