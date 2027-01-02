import { useAuth } from "@/context/AuthContext";
import PasseiCharacter from "@/components/PasseiCharacters";

interface HomePageHeaderProps {
  onOpenCreateQuiz: () => void;
  onOpenImportDialog: () => void;
}

// Sem botão Novo quiz nem selo de IA no topo: a entrada única logo
// abaixo já faz esse papel, duplicar ação só confunde.
export const HomePageHeader = (_props: HomePageHeaderProps) => {
  const { userProfile } = useAuth();
  const firstName = userProfile?.name?.trim().split(" ")[0];

  return (
    <div className="mb-4 flex items-start justify-between gap-3 sm:items-center sm:gap-5">
      <div className="min-w-0 pt-1">
        <h1 className="pf-type-display text-[2.65rem] leading-[0.98] text-[#58cc02] sm:text-6xl">Estudar</h1>
        <p className="pf-type-body mt-3 max-w-xl text-base leading-snug text-[#777] sm:text-lg">
          {firstName ? `Olá, ${firstName}. ` : ""}Continue de onde parou ou manda sua prova aqui embaixo.
        </p>
      </div>
      <div className="relative shrink-0" aria-hidden="true">
        <PasseiCharacter variant="point" className="h-16 w-16 sm:h-20 sm:w-20" label="" />
        <span className="absolute right-full top-1 mr-1 rounded-2xl sm:-left-3 sm:right-auto sm:top-0 sm:mr-0 rounded-br-sm border-2 border-[#e5e5e5] bg-white px-2.5 py-1 text-xs font-extrabold text-[#4b4b4b] shadow-[0_3px_0_#e5e5e5]">
          Bora?
        </span>
      </div>
    </div>
  );
};
