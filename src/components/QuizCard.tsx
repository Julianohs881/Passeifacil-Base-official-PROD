import { useState } from "react";
import { Edit, Trash2, Eye, EyeOff, Play, Share2, Copy, Check, MessageCircle, Swords, Layers, HelpCircle, Brain, MoreVertical, ChevronRight } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { createOpenDuelChallenge, isOpenDuelDuplicateError } from "@/lib/gamification";
import { duelInviteText, whatsappShareUrl } from "@/lib/shareLink";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog";
import { Input } from "./ui/input";
import { Quiz, VisibilityOption } from "../types";
import { Button } from "./ui/button";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/context/AuthContext";
import QuizDetailModal from "./QuizDetailModal";
import CardIconPicker, { ICONES_CARD } from "./CardIconPicker";
import { shouldShowQuizSubject, subjectColor } from "@/lib/subjectColor";

interface QuizCardProps {
  quiz: Quiz;
  onDelete: (id: string) => void;
  onEdit: (quiz: Quiz) => void;
  onToggleVisibility?: (quiz: Quiz, newVisibility: VisibilityOption) => void;
  onStartQuiz: (quizId: string) => void;
  // Escala contínua da barrinha: 0.8 (menor) a 1.3 (maior), 1 = médio compacto
  escala?: number;
  lista?: boolean;
}

const QuizCard = ({ quiz, onDelete, onEdit, onToggleVisibility, onStartQuiz, escala = 1, lista = false }: QuizCardProps) => {
  const [isDeleting, setIsDeleting] = useState(false);
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [isShareOpen, setIsShareOpen] = useState(false);
  const [linkCopiado, setLinkCopiado] = useState(false);
  const [criandoDesafio, setCriandoDesafio] = useState(false);
  const [desafioUrl, setDesafioUrl] = useState<string | null>(null);
  const [desafioCopiado, setDesafioCopiado] = useState(false);
  const [desafioErro, setDesafioErro] = useState<string | null>(null);
  const [isImagemOpen, setIsImagemOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [salvandoImagem, setSalvandoImagem] = useState(false);
  const [imagemLocal, setImagemLocal] = useState<string | null | undefined>(undefined);
  const { toast } = useToast();
  const { user, isPro } = useAuth();

  // Verifica se o usuário atual é o criador do quiz
  const isCreator = user && user.id === quiz.user_id;

  const handleCardClick = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDetailModalOpen(true);
  };

  const handleDelete = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    
    if (isDeleting) return;
    
    try {
      setIsDeleting(true);
      onDelete(quiz.id);
    } catch (error) {
      toast({
        title: "Erro ao excluir quiz",
        description: "Não foi possível excluir este quiz.",
        variant: "destructive",
      });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleEdit = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    onEdit(quiz);
  };

  const handleToggleVisibility = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (onToggleVisibility) {
      const newVisibility: VisibilityOption = quiz.visibility === "public" ? "private" : "public";
      onToggleVisibility(quiz, newVisibility);
    }
  };

  // Compartilhar pelo link é aqui no card, nas três bolinhas.
  // Abre a caixa de compartilhar com o link direto, no lugar da
  // caixa antiga de código. Não muda a visibilidade: privado
  // continua privado, o link só abre para quem já tem acesso.
  // Flashcard fala de flashcard e o link abre os cartões.
  const ehFlashcards = quiz.kind === "flashcards" || /^flashcards\b/i.test(String(quiz.title || ""));
  const ehSmart = quiz.kind === "smart_study" || /^estudo inteligente\b/i.test(String(quiz.title || ""));
  const shareUrl = `${window.location.origin}/${ehSmart ? "estudo-inteligente" : ehFlashcards ? "flashcards" : "quiz"}/${quiz.id}`;
  const avisoPrivado =
    quiz.visibility === "public"
      ? undefined
      : ehSmart
        ? "Estudo Inteligente privado continua privado: o link só abre para quem já tem acesso."
        : ehFlashcards
        ? "Flashcards privados continuam privados: o link só abre para quem já tem acesso."
        : "Quiz privado continua privado: o link só abre para quem já tem acesso.";

  const coverIcon = imagemLocal !== undefined ? imagemLocal : (quiz.cover_icon ?? null);
  const iconeEscolhido = coverIcon?.startsWith("icon:") ? ICONES_CARD.find((i) => i.nome === coverIcon.slice(5)) : undefined;
  const imagemEnviada = coverIcon?.startsWith("data:image/") ? coverIcon : null;

  const salvarImagemCard = async (valor: string | null) => {
    if (salvandoImagem) return;
    setSalvandoImagem(true);
    const { error } = await supabase.from("quizzes").update({ cover_icon: valor }).eq("id", quiz.id);
    setSalvandoImagem(false);
    if (error) {
      toast({ title: "Não deu para salvar a imagem", description: "Tenta de novo em instantes.", variant: "destructive" });
      return;
    }
    setImagemLocal(valor);
    setIsImagemOpen(false);
    toast({ title: valor ? "Imagem do card trocada" : "Imagem do card voltou ao padrão" });
  };

  const handleShare = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setLinkCopiado(false);
    setDesafioUrl(null);
    setDesafioErro(null);
    setDesafioCopiado(false);
    setIsShareOpen(true);
  };

  const copiarLink = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
      } else {
        const campo = document.createElement("textarea");
        campo.value = shareUrl;
        campo.style.position = "fixed";
        campo.style.opacity = "0";
        document.body.appendChild(campo);
        campo.select();
        document.execCommand("copy");
        document.body.removeChild(campo);
      }
      setLinkCopiado(true);
      toast({ title: "Link copiado", description: avisoPrivado });
      setTimeout(() => setLinkCopiado(false), 2000);
    } catch {
      toast({
        title: "Não consegui copiar o link",
        description: shareUrl,
        variant: "destructive",
      });
    }
  };

  const compartilharNativo = async () => {
    if (!navigator.share) {
      await copiarLink();
      return;
    }
    try {
      await navigator.share({ title: quiz.title, text: quiz.title, url: shareUrl });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      await copiarLink();
    }
  };

  // Enviar desafio desse quiz (ou desse flash card): cria o convite
  // de duelo e mostra o link do desafio aqui mesmo, para mandar no
  // WhatsApp ou copiar. No flashcard o assunto vai com o título
  // "Flashcards - ...", que é como o duelo reconhece os cartões.
  const enviarDesafio = async () => {
    if (criandoDesafio) return;
    setCriandoDesafio(true);
    setDesafioErro(null);
    const { id, error } = await createOpenDuelChallenge(ehFlashcards ? quiz.title : (quiz.course || quiz.title), 10, quiz.id);
    setCriandoDesafio(false);
    if (id) {
      setDesafioUrl(`${window.location.origin}/duelo/${id}`);
      toast({ title: "Desafio criado", description: "Manda o link para um colega aceitar." });
    } else if (error?.includes("quiz_publico_duelo_comunidade")) {
      setDesafioErro("Esse quiz está público: o duelo dele é da comunidade e pede Premium. Duelo grátis é no quiz privado de usuário.");
    } else if (error?.includes("quiz_provas_enviadas_duelo_comunidade")) {
      setDesafioErro("Quiz de provas enviadas entra no duelo da comunidade e pede Premium. Duelo grátis é no quiz privado de usuário.");
    } else if (isOpenDuelDuplicateError(error)) {
      setDesafioErro("Você já tem um convite aberto. Ele está em Desafios, aguardando alguém aceitar.");
    } else if (error && error.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().includes("questoes insuficientes")) {
      setDesafioErro(ehFlashcards ? "Esse flash card ainda não tem 10 cartões para o desafio." : "Esse quiz ainda não tem 10 questões para o duelo.");
    } else {
      setDesafioErro(`Não deu para criar o desafio agora: ${error || "tente de novo"}`);
    }
  };

  const copiarDesafio = async () => {
    if (!desafioUrl) return;
    try {
      await navigator.clipboard.writeText(desafioUrl);
      setDesafioCopiado(true);
      toast({ title: "Link do desafio copiado" });
      setTimeout(() => setDesafioCopiado(false), 2000);
    } catch {
      toast({ title: "Não consegui copiar o link", description: desafioUrl, variant: "destructive" });
    }
  };

  const linkWhatsApp = `https://wa.me/?text=${encodeURIComponent(`${quiz.title}\n${shareUrl}`)}`;

  const isPROUser = isPro();

  const materia = quiz.course || quiz.area_of_interest || quiz.faculty;
  const tituloLimpo = String(quiz.title || "")
    .replace(/^flashcards\s*[-–:]\s*/i, "")
    .replace(/^estudo inteligente\s*[-–:]\s*/i, "")
    .replace(/^quiz\s*[-–:]\s*/i, "") || quiz.title;
  const dataCard = quiz.created_at ? new Date(quiz.created_at).toLocaleDateString("pt-BR") : null;
  const metaCard = [
    typeof quiz.questions_count === "number" ? `${quiz.questions_count} ${ehFlashcards ? (quiz.questions_count === 1 ? "cartão" : "cartões") : (quiz.questions_count === 1 ? "questão" : "questões")}` : null,
    dataCard,
    quiz.last_result ? `Último: ${quiz.last_result}` : null,
  ].filter(Boolean).join(" · ");
  const color = subjectColor(materia || quiz.title);
  const showSubject = shouldShowQuizSubject(quiz.title, materia);
  // Tamanho contínuo: tudo cresce e diminui junto com a barrinha,
  // sem travar em pequeno, médio ou grande.
  const e = Math.min(1.3, Math.max(0.8, escala));
  const px = (base: number) => `${Math.round(base * e)}px`;
  const rem = (base: number) => `${(base * e).toFixed(3)}rem`;

  return (
    <>
      {lista ? (
      <article
        onClick={handleCardClick}
        className="group relative flex cursor-pointer items-center gap-3 rounded-2xl border-2 border-[#e5e5e5] bg-white px-3 py-2.5 shadow-[0_3px_0_#e5e5e5] transition-all duration-200 hover:border-[#b8e986] hover:bg-[#f7fff0]"
      >
        <button
          type="button"
          disabled={!isCreator}
          onClick={(e) => { e.preventDefault(); e.stopPropagation(); if (isCreator) setIsImagemOpen(true); }}
          style={iconeEscolhido ? { backgroundColor: iconeEscolhido.cor } : undefined}
          className={`flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full ${iconeEscolhido ? "" : color.badge} ${isCreator ? "cursor-pointer" : "cursor-default"}`}
          title={isCreator ? "Alterar ícone" : undefined}
          aria-label={isCreator ? "Alterar ícone" : undefined}
        >
          {imagemEnviada ? <img src={imagemEnviada} alt="" className="h-full w-full object-cover" /> : iconeEscolhido ? <iconeEscolhido.Icone className="h-5 w-5 text-white" strokeWidth={2.4} /> : (
            <svg viewBox="0 0 48 48" className="h-5 w-5" fill="none" aria-hidden="true"><path d="M24 14c-3.2-3-7.5-4.2-13-3.6v24.8c5.5-.6 9.8.6 13 3.6 3.2-3 7.5-4.2 13-3.6V10.4c-5.5-.6-9.8.6-13 3.6Z" fill="#fff"/><path d="M24 14v24.8" stroke="rgba(0,0,0,.14)" strokeWidth="2.4" strokeLinecap="round"/></svg>
          )}
        </button>
        <div className="min-w-0 flex-1">
          <h3 title={quiz.title} className="pf-type-card-title line-clamp-2 text-[0.98rem] leading-tight text-[#3c3c3c]">{tituloLimpo || "Sem título"}</h3>
          <p className="truncate text-xs font-semibold leading-tight text-[#777]">
            {[showSubject ? materia : null, quiz.course_year || null, metaCard || null].filter(Boolean).join(" · ")}
          </p>
        </div>
        <span className={`hidden shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-1 text-[0.68rem] font-extrabold leading-none min-[420px]:inline-flex ${ehSmart ? "bg-[#f3e8ff] text-[#9333ea]" : ehFlashcards ? "bg-[#e8f9df] text-[#46a302]" : "bg-[#e8f9df] text-[#46a302]"}`}>
          {ehSmart ? <Brain className="h-3 w-3" /> : ehFlashcards ? <Layers className="h-3 w-3" /> : <HelpCircle className="h-3 w-3" />}
          {ehSmart ? "Estudo Inteligente" : ehFlashcards ? "Flashcards" : "Quiz"}
        </span>
        <span className={`hidden shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-1 text-[0.68rem] font-extrabold leading-none sm:inline-flex ${quiz.visibility === "public" ? "bg-[#e8f9df] text-[#46a302]" : "bg-slate-100 text-slate-600"}`}>
          {quiz.visibility === "public" ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
          {quiz.visibility === "public" ? "Público" : "Privado"}
        </span>
        {(isPROUser || isCreator) ? (
          <div className="relative shrink-0" onClick={(e) => e.stopPropagation()}>
            <button type="button" onClick={(e) => { e.preventDefault(); e.stopPropagation(); setMenuOpen((v) => !v); }} className="flex h-9 w-9 items-center justify-center rounded-full text-slate-500 hover:bg-green-50 hover:text-green-700" title="Mais opções" aria-label="Mais opções" aria-expanded={menuOpen}>
              <MoreVertical className="h-5 w-5" />
            </button>
            {menuOpen && (
              <div className="absolute right-0 top-10 z-30 w-52 overflow-hidden rounded-2xl border-2 border-[#e5e5e5] bg-white py-1 shadow-xl">
                {isPROUser && <button type="button" className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm font-bold text-[#4b4b4b] hover:bg-green-50" onClick={(e) => { setMenuOpen(false); handleShare(e); }}><Share2 className="h-4 w-4" /> Compartilhar e desafiar</button>}
                {isCreator && <button type="button" className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm font-bold text-[#4b4b4b] hover:bg-green-50" onClick={(e) => { setMenuOpen(false); handleEdit(e); }}><Edit className="h-4 w-4" /> Editar</button>}
                {isCreator && onToggleVisibility && isPROUser && <button type="button" className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm font-bold text-[#4b4b4b] hover:bg-green-50" onClick={(e) => { setMenuOpen(false); handleToggleVisibility(e); }}>{quiz.visibility === "public" ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />} {quiz.visibility === "public" ? "Tornar privado" : "Tornar público"}</button>}
                {isCreator && <button type="button" disabled={isDeleting} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm font-bold text-rose-600 hover:bg-rose-50" onClick={(e) => { setMenuOpen(false); handleDelete(e); }}><Trash2 className="h-4 w-4" /> Excluir</button>}
              </div>
            )}
          </div>
        ) : <ChevronRight className="h-5 w-5 shrink-0 text-slate-300" />}
      </article>
      ) : (
      <article
        onClick={handleCardClick}
        style={{ boxShadow: `0 5px 0 ${color.base}`, padding: px(16), borderRadius: px(20) }}
        className="group flex h-full cursor-pointer flex-col border-2 border-[#e5e5e5] bg-white transition-transform duration-150 hover:-translate-y-0.5"
      >
        <div className="flex items-start gap-2.5">
          <button
            type="button"
            disabled={!isCreator}
            onClick={(e) => { e.preventDefault(); e.stopPropagation(); if (isCreator) setIsImagemOpen(true); }}
            style={{ width: px(40), height: px(40), ...(iconeEscolhido ? { backgroundColor: iconeEscolhido.cor, boxShadow: `0 3px 0 ${iconeEscolhido.sombra}` } : {}) }}
            className={`flex shrink-0 items-center justify-center overflow-hidden rounded-full ${iconeEscolhido ? "" : color.badge} ${isCreator ? "cursor-pointer ring-offset-2 transition hover:ring-2 hover:ring-[#58cc02]" : "cursor-default"}`}
            title={isCreator ? "Alterar ícone" : undefined}
            aria-label={isCreator ? "Alterar ícone" : undefined}
          >
            {imagemEnviada ? (
              <img src={imagemEnviada} alt="" className="h-full w-full object-cover" />
            ) : iconeEscolhido ? (
              <iconeEscolhido.Icone style={{ width: px(22), height: px(22) }} className="text-white" strokeWidth={2.4} />
            ) : (
              <svg viewBox="0 0 48 48" style={{ width: px(24), height: px(24) }} fill="none" aria-hidden="true">
                <path d="M24 14c-3.2-3-7.5-4.2-13-3.6v24.8c5.5-.6 9.8.6 13 3.6 3.2-3 7.5-4.2 13-3.6V10.4c-5.5-.6-9.8.6-13 3.6Z" fill="#fff"/>
                <path d="M24 14v24.8" stroke="rgba(0,0,0,.14)" strokeWidth="2.4" strokeLinecap="round"/>
              </svg>
            )}
          </button>
          <div className="min-w-0 flex-1 pt-0.5">
            <h3 title={quiz.title} style={{ fontSize: rem(1.08), lineHeight: 1.18 }} className="pf-type-card-title line-clamp-3 break-normal text-[#3c3c3c] [hyphens:none] [overflow-wrap:normal] [word-break:normal]">
              {tituloLimpo || "Sem título"}
            </h3>
            <div className="flex min-w-0 items-center gap-1.5" style={{ marginTop: px(4) }}>
              <span style={{ padding: `${px(2)} ${px(7)}`, fontSize: rem(0.68) }} className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full font-extrabold leading-none ${ehSmart ? "bg-[#f3e8ff] text-[#9333ea]" : ehFlashcards ? "bg-[#e8f9df] text-[#46a302]" : "bg-[#e8f9df] text-[#46a302]"}`}>
                {ehSmart ? <Brain style={{ width: px(11), height: px(11) }} /> : ehFlashcards ? <Layers style={{ width: px(11), height: px(11) }} /> : <HelpCircle style={{ width: px(11), height: px(11) }} />}
                {ehSmart ? "Estudo Inteligente" : ehFlashcards ? "Flashcards" : "Quiz"}
              </span>
              {(showSubject || quiz.course_year) && (
                <p style={{ fontSize: rem(0.88) }} className="pf-type-body line-clamp-1 min-w-0 break-normal [overflow-wrap:normal] [word-break:normal] leading-snug text-[#777]">
                  {showSubject ? materia : null}
                  {showSubject && quiz.course_year ? " · " : null}
                  {quiz.course_year || null}
                </p>
              )}
            </div>
          </div>
          <span style={{ padding: `${px(2)} ${px(8)}`, fontSize: rem(0.7) }} className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full font-extrabold leading-none ${quiz.visibility === "public" ? "bg-[#e8f9df] text-[#46a302]" : "bg-slate-100 text-slate-600"}`}>
            {quiz.visibility === "public" ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            {quiz.visibility === "public" ? "Público" : "Privado"}
          </span>
        </div>

        {metaCard && <p style={{ fontSize: rem(0.78), marginTop: px(8) }} className="font-bold text-[#999]">{metaCard}</p>}
        <div className="mt-auto" style={{ paddingTop: px(12) }}>
          {(isPROUser || isCreator) && (
            <div className="flex items-center justify-end gap-0.5" style={{ marginBottom: px(6) }}>
              {isPROUser && (
                <Button variant="ghost" size="icon" style={{ width: px(28), height: px(28) }} className="rounded-full text-slate-400 hover:bg-green-50 hover:text-green-700" onClick={handleShare} title="Compartilhar pelo link" aria-label={ehSmart ? "Compartilhar Estudo Inteligente pelo link" : ehFlashcards ? "Compartilhar flashcards pelo link" : "Compartilhar quiz pelo link"}>
                  <Share2 style={{ width: px(16), height: px(16) }} />
                </Button>
              )}
              {isCreator && (
                <>
                  <Button variant="ghost" size="icon" style={{ width: px(28), height: px(28) }} className="rounded-full text-slate-400 hover:bg-green-50 hover:text-green-700" onClick={handleEdit} title="Editar" aria-label={`Editar ${tituloLimpo || "quiz"}`}>
                    <Edit style={{ width: px(16), height: px(16) }} />
                  </Button>
                  {onToggleVisibility && isPROUser && (
                    <Button variant="ghost" size="icon" style={{ width: px(28), height: px(28) }} className="rounded-full text-slate-400 hover:bg-green-50 hover:text-green-700" onClick={handleToggleVisibility} title={quiz.visibility === "public" ? "Tornar privado" : "Tornar público"} aria-label={quiz.visibility === "public" ? "Tornar privado" : "Tornar público"}>
                      {quiz.visibility === "public" ? <Eye style={{ width: px(16), height: px(16) }} /> : <EyeOff style={{ width: px(16), height: px(16) }} />}
                    </Button>
                  )}
                  <Button variant="ghost" size="icon" style={{ width: px(28), height: px(28) }} className="rounded-full text-slate-400 hover:bg-red-50 hover:text-red-600" onClick={handleDelete} disabled={isDeleting} title="Excluir" aria-label={`Excluir ${tituloLimpo || "quiz"}`}>
                    {isDeleting ? <div className="h-4 w-4 animate-spin rounded-full border-2 border-slate-300 border-t-slate-600" /> : <Trash2 style={{ width: px(16), height: px(16) }} />}
                  </Button>
                </>
              )}
            </div>
          )}
          <button type="button" onClick={handleCardClick} aria-label={`Começar ${tituloLimpo || "quiz"}`} style={{ height: px(44), borderRadius: px(14), fontSize: rem(0.9) }} className="pf-type-button flex w-full items-center justify-center gap-2 border-2 border-[#58cc02] bg-white text-[#46a302] shadow-[0_3px_0_#b8e986] transition-[background-color,color,box-shadow,transform] duration-150 [@media(hover:hover)]:group-hover:bg-[#58cc02] [@media(hover:hover)]:group-hover:text-white [@media(hover:hover)]:group-hover:shadow-[0_4px_0_#46a302] [@media(hover:hover)]:hover:bg-[#58cc02] [@media(hover:hover)]:hover:text-white focus-visible:bg-[#58cc02] focus-visible:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#58cc02] focus-visible:ring-offset-2 active:translate-y-[3px] active:bg-[#58cc02] active:text-white active:shadow-none group-active:bg-[#58cc02] group-active:text-white motion-reduce:transition-none">
            <Play className="h-4 w-4 fill-current" />
            Começar
          </button>
        </div>
      </article>
      )}

      {/* Compartilhar pelo link, aberto pelas três bolinhas do card */}
      <Dialog open={isShareOpen} onOpenChange={setIsShareOpen}>
        <DialogContent className="sm:max-w-md" onClick={(e) => e.stopPropagation()}>
          <DialogHeader>
            <DialogTitle>{ehSmart ? "Compartilhar Estudo Inteligente pelo link" : ehFlashcards ? "Compartilhar flashcards pelo link" : "Compartilhar quiz pelo link"}</DialogTitle>
            <DialogDescription>
              {ehSmart ? "Manda este link para um colega abrir o Estudo Inteligente." : ehFlashcards ? "Manda este link para um colega abrir os flashcards." : "Manda este link para um colega abrir o quiz."}
              {avisoPrivado ? ` ${avisoPrivado}` : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4 py-2">
            <div className="text-sm text-slate-500">{quiz.title}</div>
            <div className="flex items-center gap-2">
              <Input
                value={shareUrl}
                readOnly
                onFocus={(e) => e.currentTarget.select()}
                className="text-center text-sm"
                aria-label={ehSmart ? "Link direto do Estudo Inteligente" : ehFlashcards ? "Link direto dos flashcards" : "Link direto do quiz"}
              />
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="shrink-0 rounded-full"
                onClick={copiarLink}
                title="Copiar link"
                aria-label={ehFlashcards ? "Copiar link dos flashcards" : "Copiar link do quiz"}
              >
                {linkCopiado ? <Check className="h-4 w-4 text-green-600" /> : <Copy className="h-4 w-4" />}
              </Button>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" className="rounded-full font-bold" onClick={enviarDesafio} disabled={criandoDesafio}>
                <Swords className="mr-2 h-4 w-4" />
                {criandoDesafio ? "Criando desafio..." : ehFlashcards ? "Enviar desafio desse flash card" : "Enviar desafio desse quiz"}
              </Button>
              <Button type="button" variant="outline" className="rounded-full font-bold" asChild>
                <a href={linkWhatsApp} target="_blank" rel="noreferrer">
                  <MessageCircle className="mr-2 h-4 w-4" />
                  WhatsApp
                </a>
              </Button>
              {typeof navigator !== "undefined" && !!navigator.share && (
                <Button type="button" variant="outline" className="rounded-full font-bold" onClick={compartilharNativo}>
                  <Share2 className="mr-2 h-4 w-4" />
                  Compartilhar
                </Button>
              )}
            </div>
            {desafioErro && (
              <p className="rounded-2xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">{desafioErro}</p>
            )}
            {desafioUrl && (
              <div className="flex flex-col gap-2 rounded-2xl border border-green-200 bg-green-50 p-3">
                <p className="text-sm font-extrabold text-green-800">Convite aberto em {quiz.title}. Manda para um colega:</p>
                <div className="flex items-center gap-2">
                  <Input value={desafioUrl} readOnly onFocus={(e) => e.currentTarget.select()} className="bg-white text-center text-sm" aria-label="Link do desafio" />
                  <Button type="button" variant="outline" size="icon" className="shrink-0 rounded-full bg-white" onClick={copiarDesafio} title="Copiar link do desafio" aria-label="Copiar link do desafio">
                    {desafioCopiado ? <Check className="h-4 w-4 text-green-600" /> : <Copy className="h-4 w-4" />}
                  </Button>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" className="rounded-full bg-white font-bold" asChild>
                    <a href={whatsappShareUrl(duelInviteText(ehFlashcards ? quiz.title : (quiz.course || quiz.title), desafioUrl, true))} target="_blank" rel="noreferrer">
                      <MessageCircle className="mr-2 h-4 w-4" />
                      WhatsApp do desafio
                    </a>
                  </Button>
                  <Button type="button" variant="outline" className="rounded-full bg-white font-bold" onClick={copiarDesafio}>
                    {desafioCopiado ? <Check className="mr-2 h-4 w-4 text-green-600" /> : <Copy className="mr-2 h-4 w-4" />}
                    {desafioCopiado ? "Link copiado" : "Copiar link do desafio"}
                  </Button>
                </div>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Trocar imagem/ícone do card, tocando no ícone */}
      <Dialog open={isImagemOpen} onOpenChange={setIsImagemOpen}>
        <DialogContent className="sm:max-w-sm" onClick={(e) => e.stopPropagation()}>
          <DialogHeader>
            <DialogTitle>Alterar ícone</DialogTitle>
            <DialogDescription>Escolhe um ícone ou envia uma imagem. Fica salvo neste card.</DialogDescription>
          </DialogHeader>
          <CardIconPicker valor={coverIcon} salvando={salvandoImagem} onEscolher={salvarImagemCard} />
        </DialogContent>
      </Dialog>

      {/* Quiz Detail Modal */}
      <QuizDetailModal
        isOpen={isDetailModalOpen}
        onClose={() => setIsDetailModalOpen(false)}
        quiz={quiz}
        onStartQuiz={onStartQuiz}
      />
    </>
  );
};

export default QuizCard;
