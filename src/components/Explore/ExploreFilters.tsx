import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ChevronDown, ChevronUp, Search, SlidersHorizontal, X } from "lucide-react";
import { useInterestAreas } from "@/hooks/useInterestAreas";
import { getIconComponent } from "@/utils/iconMapper";

export interface FilterValues {
  search: string;
  faculty: string;
  course: string;
  subject: string;
  courseYear: string;
  areaOfInterest: string;
  subareaOfInterest: string;
}

interface ExploreFiltersProps {
  filters: FilterValues;
  faculties: string[];
  courseYears: string[];
  courses: string[];
  subjects: string[];
  onFilterChange: (filters: FilterValues) => void;
  onClearFilters: () => void;
}

// Dedupe por caixa/acento tambem na tela (valor do perfil pode
// vir com outra grafia da mesma faculdade/curso).
const semDuplicar = (valores: (string | undefined)[]) => {
  const vistos = new Map<string, string>();
  for (const bruto of valores) {
    const valor = String(bruto || "").trim();
    if (!valor || valor.startsWith("all-")) continue;
    const chave = valor.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const atual = vistos.get(chave);
    if (!atual || (/[A-Z]/.test(valor) && !/[A-Z]/.test(atual))) vistos.set(chave, valor);
  }
  return Array.from(vistos.values());
};

const chipTrigger =
  "h-11 w-full min-w-0 rounded-2xl border-2 border-[#e5e5e5] bg-white px-3 text-sm font-bold text-[#4b4b4b] shadow-[0_3px_0_#e5e5e5] hover:bg-[#f7f7f7] focus:ring-green-500 sm:h-[52px] sm:w-auto sm:min-w-[170px] sm:px-4 sm:text-base sm:shadow-[0_4px_0_#e5e5e5]";

const ExploreFilters = ({
  filters,
  faculties,
  courseYears,
  courses,
  subjects,
  onFilterChange,
  onClearFilters
}: ExploreFiltersProps) => {
  const [showMore, setShowMore] = useState(false);
  const { interestAreas, loading: interestAreasLoading, getSubareasForArea } = useInterestAreas();
  const [availableSubareas, setAvailableSubareas] = useState<any[]>([]);

  const handleFilterChange = (key: keyof FilterValues, value: string) => {
    const newFilters = { ...filters, [key]: value };
    if (key === 'areaOfInterest') {
      newFilters.subareaOfInterest = 'all-subareas';
    }
    onFilterChange(newFilters);
  };

  useEffect(() => {
    if (filters.areaOfInterest && filters.areaOfInterest !== 'all-areas') {
      setAvailableSubareas(getSubareasForArea(filters.areaOfInterest));
    } else {
      setAvailableSubareas([]);
    }
  }, [filters.areaOfInterest, getSubareasForArea]);

  const activeFiltersCount = [
    filters.search,
    filters.faculty !== 'all-faculties' ? filters.faculty : null,
    filters.course !== 'all-courses' ? filters.course : null,
    filters.subject !== 'all-subjects' ? filters.subject : null,
    filters.courseYear !== 'all-years' ? filters.courseYear : null,
    filters.areaOfInterest !== 'all-areas' ? filters.areaOfInterest : null,
    filters.subareaOfInterest !== 'all-subareas' ? filters.subareaOfInterest : null
  ].filter(Boolean).length;
  const hasActiveFilters = activeFiltersCount > 0;

  return (
    <div className="space-y-2 sm:space-y-3">
      <div className="flex items-center gap-2">
      <div className="relative min-w-0 flex-1">
        <Search className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
        <Input
          id="search"
          placeholder="Buscar prova..."
          value={filters.search}
          onChange={(e) => handleFilterChange('search', e.target.value)}
          className="pf-type-body h-11 rounded-2xl sm:h-14 border-2 border-[#e5e5e5] bg-white pr-12 text-base text-[#4b4b4b] shadow-[0_4px_0_#e5e5e5] placeholder:font-semibold placeholder:text-[#afafaf] focus-visible:ring-green-500"
          style={{ paddingLeft: "2.75rem" }}
        />
        {filters.search && (
          <Button
            variant="ghost"
            size="icon"
            onClick={() => handleFilterChange('search', '')}
            className="absolute right-2 top-1/2 h-9 w-9 -translate-y-1/2 rounded-full hover:bg-green-50"
            aria-label="Limpar busca"
          >
            <X className="h-4 w-4" />
          </Button>
        )}
      </div>

        <Button
          type="button"
          variant="outline"
          onClick={() => setShowMore(!showMore)}
          className="h-11 shrink-0 rounded-2xl border-2 border-[#e5e5e5] bg-white px-3 text-sm font-bold text-[#4b4b4b] shadow-[0_3px_0_#e5e5e5] hover:bg-[#f7f7f7] sm:h-14 sm:px-5 sm:text-base sm:shadow-[0_4px_0_#e5e5e5]"
        >
          <SlidersHorizontal className="h-4 w-4" />
          Filtros
          {activeFiltersCount > 0 && (
            <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-green-600 px-1 text-xs font-bold text-white">
              {activeFiltersCount}
            </span>
          )}
          {showMore ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </Button>

        {hasActiveFilters && (
          <Button
            type="button"
            variant="ghost"
            onClick={onClearFilters}
            className="h-11 shrink-0 rounded-2xl px-2 font-bold text-[#777] hover:bg-red-50 hover:text-red-600 sm:px-4" aria-label="Limpar filtros"
          >
            <X className="h-4 w-4" />
            <span className="hidden sm:inline">Limpar</span>
          </Button>
        )}
      </div>

      {/* Faculdade, curso e matéria sempre visíveis, com Todos para
          ver provas de outros cursos. */}
      <div className="grid grid-cols-3 gap-2">
        {([
          { id: "filtro-faculdade", rotulo: "Faculdade", chave: "faculty" as const, valor: filters.faculty, todos: "all-faculties", rotuloTodos: "Todas as faculdades", opcoes: semDuplicar([filters.faculty, ...faculties]) },
          { id: "filtro-curso", rotulo: "Curso", chave: "course" as const, valor: filters.course, todos: "all-courses", rotuloTodos: "Todos os cursos", opcoes: semDuplicar([filters.course, ...courses]) },
          { id: "filtro-materia", rotulo: "Matéria", chave: "subject" as const, valor: filters.subject, todos: "all-subjects", rotuloTodos: "Todas as matérias", opcoes: semDuplicar([filters.subject, ...subjects]) },
        ]).map(({ id, rotulo, chave, valor, todos, rotuloTodos, opcoes }) => (
          <div key={id} className="min-w-0">
            <label htmlFor={id} className="mb-1 block text-xs font-extrabold text-[#777]">{rotulo}</label>
            <Select value={valor} onValueChange={(value) => handleFilterChange(chave, value)}>
              <SelectTrigger id={id} className={chipTrigger} aria-label={rotulo}><SelectValue placeholder={rotulo} /></SelectTrigger>
              <SelectContent>
                <SelectItem value={todos}>{rotuloTodos}</SelectItem>
                {opcoes.map((opcao) => (
                  <SelectItem key={opcao} value={opcao}>{opcao}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ))}
      </div>

      {/* Painel recolhível: ano e área de interesse */}
      {showMore && (
        <div className="grid grid-cols-2 gap-2 rounded-[24px] border-2 border-[#e5e5e5] bg-white p-3 shadow-[0_4px_0_#e5e5e5] sm:flex sm:flex-wrap sm:items-center sm:gap-3 sm:p-4">
        <Select value={filters.courseYear} onValueChange={(value) => handleFilterChange('courseYear', value)}>
          <SelectTrigger id="filtro-ano" className={chipTrigger} aria-label="Ano do curso">
            <SelectValue placeholder="Ano" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all-years">Todos os anos</SelectItem>
            {courseYears.map((year) => (
              <SelectItem key={year} value={year}>{year}</SelectItem>
            ))}
          </SelectContent>
        </Select>
          <Select
            value={filters.areaOfInterest}
            onValueChange={(value) => handleFilterChange('areaOfInterest', value)}
            disabled={interestAreasLoading}
          >
            <SelectTrigger id="filtro-area" className={chipTrigger} aria-label="Área de interesse">
              <SelectValue placeholder={interestAreasLoading ? "Carregando..." : "Área de interesse"} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all-areas">Todas as áreas</SelectItem>
              {interestAreas.map((area) => (
                <SelectItem key={area.id} value={area.id}>
                  <div className="flex items-center gap-2">
                    {area.icon && (
                      <div
                        className="flex h-5 w-5 items-center justify-center rounded-full text-white"
                        style={{ backgroundColor: area.color || '#16A34A' }}
                      >
                        {getIconComponent(area.icon, "h-3 w-3 text-white", 12)}
                      </div>
                    )}
                    <span>{area.name}</span>
                  </div>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {filters.areaOfInterest && filters.areaOfInterest !== 'all-areas' && availableSubareas.length > 0 && (
            <Select
              value={filters.subareaOfInterest}
              onValueChange={(value) => handleFilterChange('subareaOfInterest', value)}
            >
              <SelectTrigger id="filtro-tematica" className={chipTrigger} aria-label="Temática">
                <SelectValue placeholder="Temática" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all-subareas">Todas as temáticas</SelectItem>
                {availableSubareas.map((subarea) => (
                  <SelectItem key={subarea.id} value={subarea.id}>{subarea.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
      )}
    </div>
  );
};

export default ExploreFilters;
