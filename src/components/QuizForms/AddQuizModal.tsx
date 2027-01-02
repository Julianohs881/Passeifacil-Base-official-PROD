
import React, { useState, useEffect } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Quiz, VisibilityOption } from "@/types";
import { useToast } from "@/hooks/use-toast";
import { QuizFormFields } from "./QuizFormFields";
import CardIconPicker, { ICONES_CARD } from "@/components/CardIconPicker";
import { supabase } from "@/integrations/supabase/client";
import { ChevronDown } from "lucide-react";

interface AddQuizModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (quiz: Omit<Quiz, "id" | "user_id" | "created_at">) => Promise<void>;
  quiz?: Quiz; // For editing an existing quiz
}

const AddQuizModal: React.FC<AddQuizModalProps> = ({
  isOpen,
  onClose,
  onSave,
  quiz,
}) => {
  const DRAFT_STORAGE_KEY = "quiz_form_draft";
  const [title, setTitle] = useState("");
  const [visibility, setVisibility] = useState<VisibilityOption>("private");
  const [faculty, setFaculty] = useState("");
  const [courseYear, setCourseYear] = useState("");
  const [course, setCourse] = useState("");
  const [description, setDescription] = useState("");
  const [areaOfInterest, setAreaOfInterest] = useState<string | null>(null);
  const [subareaOfInterest, setSubareaOfInterest] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [coverIcon, setCoverIcon] = useState<string | null>(null);
  const [salvandoImagem, setSalvandoImagem] = useState(false);
  const [iconesAbertos, setIconesAbertos] = useState(false);
  const [draftReady, setDraftReady] = useState(false);
  const { toast } = useToast();

  // Reset form when modal opens/closes or quiz changes
  useEffect(() => {
    if (!isOpen) {
      setIconesAbertos(false);
      setDraftReady(false);
      return;
    }

    if (quiz) {
      setTitle(quiz.title || "");
      setVisibility((quiz.visibility || "private") as VisibilityOption);
      setFaculty(quiz.faculty || "");
      setCourseYear(quiz.course_year || "");
      setCourse(quiz.course || "");
      setDescription(quiz.description || "");
      setAreaOfInterest(quiz.area_of_interest || null);
      setSubareaOfInterest(quiz.subarea_of_interest || null);
      setCoverIcon(quiz.cover_icon ?? null);
      setDraftReady(true);
      return;
    }

    if (typeof window !== "undefined") {
      try {
        const storedDraft = window.localStorage.getItem(DRAFT_STORAGE_KEY);
        if (storedDraft) {
          const {
            title: draftTitle,
            visibility: draftVisibility,
            faculty: draftFaculty,
            courseYear: draftCourseYear,
            course: draftCourse,
            description: draftDescription,
            areaOfInterest: draftAreaOfInterest,
            subareaOfInterest: draftSubareaOfInterest,
          } = JSON.parse(storedDraft);

          setTitle(draftTitle ?? "");
          setVisibility((draftVisibility || "private") as VisibilityOption);
          setFaculty(draftFaculty ?? "");
          setCourseYear(draftCourseYear ?? "");
          setCourse(draftCourse ?? "");
          setDescription(draftDescription ?? "");
          setAreaOfInterest(draftAreaOfInterest ?? null);
          setSubareaOfInterest(draftSubareaOfInterest ?? null);
        } else {
          setTitle("");
          setVisibility("private");
          setFaculty("");
          setCourseYear("");
          setCourse("");
          setDescription("");
          setAreaOfInterest(null);
          setSubareaOfInterest(null);
        }
      } catch (error) {
        console.error("Erro ao carregar rascunho do quiz:", error);
      }
    }

    setDraftReady(true);
  }, [isOpen, quiz]);

  useEffect(() => {
    if (quiz || !draftReady || !isOpen || typeof window === "undefined") {
      return;
    }

    const draft = {
      title,
      visibility,
      faculty,
      courseYear,
      course,
      description,
      areaOfInterest,
      subareaOfInterest,
    };

    const isEmptyDraft =
      !draft.title &&
      (!draft.faculty || draft.faculty.trim() === "") &&
      (!draft.courseYear || draft.courseYear.trim() === "") &&
      (!draft.course || draft.course.trim() === "") &&
      (!draft.description || draft.description.trim() === "") &&
      !draft.areaOfInterest &&
      !draft.subareaOfInterest &&
      draft.visibility === "private";

    try {
      if (isEmptyDraft) {
        window.localStorage.removeItem(DRAFT_STORAGE_KEY);
      } else {
        window.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft));
      }
    } catch (error) {
      console.error("Erro ao salvar rascunho do quiz:", error);
    }
  }, [
    title,
    visibility,
    faculty,
    courseYear,
    course,
    description,
    areaOfInterest,
    subareaOfInterest,
    quiz,
    draftReady,
    isOpen,
  ]);

  // Flashcards falam de flashcards também aqui no editar.
  const ehFlashcards = !!quiz && /^flashcards\b/i.test(String(quiz.title || ""));
  const iconeEscolhido = coverIcon?.startsWith("icon:")
    ? ICONES_CARD.find((i) => i.nome === coverIcon.slice(5))
    : undefined;
  const imagemEnviada = coverIcon?.startsWith("data:image/") ? coverIcon : null;

  // Ícone do card salva na hora, igual tocando no ícone do card,
  // separado do resto da edição: se a imagem falhar, o salvar
  // das outras informações não trava junto.
  const salvarImagemCard = async (valor: string | null) => {
    if (!quiz || salvandoImagem) return;
    setSalvandoImagem(true);
    const { error } = await supabase.from("quizzes").update({ cover_icon: valor }).eq("id", quiz.id);
    setSalvandoImagem(false);
    if (error) {
      toast({ title: "Não deu para salvar a imagem", description: "Tenta de novo em instantes.", variant: "destructive" });
      return;
    }
    setCoverIcon(valor);
    quiz.cover_icon = valor;
    setIconesAbertos(false);
    toast({ title: valor ? "Imagem do card trocada" : "Imagem do card voltou ao padrão" });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    console.log("Submetendo formulário com description:", description); // Debug
    
    if (!title.trim()) {
      toast({
        title: "Título necessário",
        description: ehFlashcards ? "Por favor, forneça um título para os flashcards." : "Por favor, forneça um título para o quiz.",
        variant: "destructive",
      });
      return;
    }
    
    setIsSubmitting(true);
    
    try {
      // Process courseYear value to handle the "none-specified" case
      const processedCourseYear = courseYear === "none-specified" ? "" : courseYear;
      
      const quizData = { 
        title, 
        color: "bg-gray-50", // Cor padrão fixa
        visibility,
        faculty: faculty.trim() || undefined,
        course_year: processedCourseYear || undefined,
        course: course.trim() || undefined,
        description: description.trim() || undefined,
        area_of_interest: areaOfInterest || undefined,
        subarea_of_interest: subareaOfInterest || undefined,
        share_code: null, // Added to fix TypeScript error
      };
      
      console.log("Dados do quiz a serem salvos:", quizData); // Debug
      
      await onSave(quizData);
      if (typeof window !== "undefined") {
        window.localStorage.removeItem(DRAFT_STORAGE_KEY);
      }
      onClose();
    } catch (error) {
      console.error("Error saving quiz:", error);
      toast({
        title: "Erro ao salvar",
        description: "Não foi possível salvar o quiz. Tente novamente.",
        variant: "destructive",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-[525px]">
        <DialogHeader>
          <DialogTitle>{quiz ? (ehFlashcards ? "Editar Flashcards" : "Editar Quiz") : "Novo Quiz"}</DialogTitle>
          <DialogDescription>
            {quiz
              ? ehFlashcards
                ? "Modifique os detalhes dos flashcards abaixo."
                : "Modifique os detalhes do quiz abaixo."
              : "Crie um novo quiz preenchendo os detalhes abaixo."}
          </DialogDescription>
        </DialogHeader>
        
        <form onSubmit={handleSubmit}>
          {quiz && (
            <div className="mt-4">
              <div className="grid grid-cols-4 items-center gap-4">
                <span className="text-right text-sm font-medium">Ícone</span>
                <button
                  type="button"
                  onClick={() => setIconesAbertos((aberto) => !aberto)}
                  aria-expanded={iconesAbertos}
                  className="col-span-3 flex h-10 items-center gap-2 rounded-full border-2 border-[#e5e5e5] px-2 text-left transition hover:border-[#58cc02] hover:bg-green-50"
                >
                  <span
                    className="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-full"
                    style={{ backgroundColor: iconeEscolhido?.cor ?? "#f59e0b", boxShadow: `0 2px 0 ${iconeEscolhido?.sombra ?? "#d97706"}` }}
                  >
                    {imagemEnviada ? (
                      <img src={imagemEnviada} alt="" className="h-full w-full object-cover" />
                    ) : iconeEscolhido ? (
                      <iconeEscolhido.Icone className="h-4 w-4 text-white" strokeWidth={2.4} />
                    ) : (
                      <svg viewBox="0 0 48 48" className="h-4 w-4" fill="none" aria-hidden="true">
                        <path d="M24 14c-3.2-3-7.5-4.2-13-3.6v24.8c5.5-.6 9.8.6 13 3.6 3.2-3 7.5-4.2 13-3.6V10.4c-5.5-.6-9.8.6-13 3.6Z" fill="#fff"/>
                        <path d="M24 14v24.8" stroke="rgba(0,0,0,.14)" strokeWidth="2.4" strokeLinecap="round"/>
                      </svg>
                    )}
                  </span>
                  <span className="text-sm font-bold text-[#46a302]">Alterar ícone</span>
                  <ChevronDown className={`ml-auto h-4 w-4 shrink-0 text-[#46a302] transition-transform ${iconesAbertos ? "rotate-180" : ""}`} strokeWidth={2.6} />
                </button>
              </div>
              {iconesAbertos && (
                <div className="mt-2 grid grid-cols-4 gap-4">
                  <div className="col-span-3 col-start-2 rounded-2xl border-2 border-[#e5e5e5] p-3">
                    <CardIconPicker valor={coverIcon} salvando={salvandoImagem} onEscolher={salvarImagemCard} />
                  </div>
                </div>
              )}
            </div>
          )}
          <QuizFormFields
            ehFlashcards={ehFlashcards}
            title={title}
            setTitle={setTitle}
            visibility={visibility}
            setVisibility={setVisibility}
            faculty={faculty}
            setFaculty={setFaculty}
            courseYear={courseYear}
            setCourseYear={setCourseYear}
            course={course}
            setCourse={setCourse}
            description={description}
            setDescription={setDescription}
            areaOfInterest={areaOfInterest}
            setAreaOfInterest={setAreaOfInterest}
            subareaOfInterest={subareaOfInterest}
            setSubareaOfInterest={setSubareaOfInterest}
          />
          
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={isSubmitting}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              className="bg-green-500 hover:bg-green-600"
              disabled={isSubmitting}
            >
              {isSubmitting
                ? "Salvando..."
                : quiz
                ? "Salvar Alterações"
                : "Criar Quiz"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export default AddQuizModal;
