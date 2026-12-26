
import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Pencil, Trash2, Palette } from 'lucide-react';

interface GroupCardProps {
  id: string;
  name: string;
  color: string;
  memberCount: number;
  questionCount: number;
  isOwner: boolean;
  onDelete?: (id: string) => void;
  onEdit?: (id: string) => void;
  onColorChange?: (id: string) => void;
}

const GroupCard = ({ 
  id, 
  name, 
  color, 
  memberCount, 
  questionCount, 
  isOwner,
  onDelete,
  onEdit,
  onColorChange
}: GroupCardProps) => {
  const [showControls, setShowControls] = useState(false);
  
  const handleEditClick = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (onEdit) onEdit(id);
  };
  
  const handleDeleteClick = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (onDelete) onDelete(id);
  };
  
  const handleColorChangeClick = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (onColorChange) onColorChange(id);
  };

  return (
    <Link to={`/grupos/${id}`} className="block w-full">
      <div 
        className="quiz-card h-32 flex flex-col items-center justify-center p-6 rounded-xl text-white shadow-md transition-all duration-300 relative"
        style={{ backgroundColor: color }}
        onMouseEnter={() => setShowControls(true)}
        onMouseLeave={() => setShowControls(false)}
      >
        <h3 className="text-xl md:text-2xl font-bold mb-1">{name}</h3>
        <div className="flex gap-4 text-sm mt-2">
          <span>{memberCount} membros</span>
          <span>{questionCount} questões</span>
        </div>
        
        {isOwner && showControls && (
          <div className="absolute top-2 right-2 flex gap-1">
            {onEdit && (
              <button 
                onClick={handleEditClick}
                className="p-1.5 bg-white bg-opacity-20 rounded-full hover:bg-opacity-30 transition-all"
                title="Editar grupo"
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
                title="Excluir grupo"
              >
                <Trash2 className="h-3.5 w-3.5 text-white" />
              </button>
            )}
          </div>
        )}
        
        {isOwner && (
          <div className="absolute top-2 right-2 px-2 py-1 text-xs bg-white bg-opacity-20 rounded-full">
            Criador
          </div>
        )}
      </div>
    </Link>
  );
};

export default GroupCard;
