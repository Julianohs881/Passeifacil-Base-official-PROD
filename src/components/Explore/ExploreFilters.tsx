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
  courseYear: string;
  areaOfInterest: string;
  subareaOfInterest: string;
}

interface ExploreFiltersProps {
  filters: FilterValues;
  faculties: string[];
  courseYears: string[];
  courses: string[];
  onFilterChange: (filters: FilterValues) => void;
  onClearFilters: () => void;
}

const chipTrigger =
  "h-11 w-auto min-w-[150px] rounded-full border-slate-200 bg-white px-4 font-semibold text-[#0B1F3A] shadow-[0_2px_8px_rgba(11,31,58,0.05)] hover:border-green-300 focus:ring-green-500";

const ExploreFilters = ({
  filters,
  faculties,
  courseYears,
  courses,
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
    filters.courseYear !== 'all-years' ? filters.courseYear : null,
    filters.areaOfInterest !== 'all-areas' ? filters.areaOfInterest : null,
    filters.subareaOfInterest !== 'all-subareas' ? filters.subareaOfInterest : null
  ].filter(Boolean).length;
  const hasActiveFilters = activeFiltersCount > 0;

  return (
    <div className="space-y-3">
      {/* Busca em destaque, estilo plataforma de estudos */}
      <div className="relative">
        <Search className="absolute left-5 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
        <Input
          id="search"
          placeholder="Buscar quiz por nome, matéria ou tema..."
          value={filters.search}
          onChange={(e) => handleFilterChange('search', e.target.value)}
          className="h-14 rounded-full border-slate-200 bg-white pr-12 text-base shadow-[0_4px_16px_rgba(11,31,58,0.07)] placeholder:text-slate-400 focus-visible:ring-green-500"
          style={{ paddingLeft: "3.25rem" }}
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

      {/* Filtros como chips compactos */}
      <div className="flex flex-wrap items-center gap-2">
        <Select value={filters.faculty} onValueChange={(value) => handleFilterChange('faculty', value)}>
          <SelectTrigger className={chipTrigger} aria-label="Faculdade">
            <SelectValue placeholder="Faculdade" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all-faculties">Todas as faculdades</SelectItem>
            {faculties.map((faculty) => (
              <SelectItem key={faculty} value={faculty}>{faculty}</SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={filters.course} onValueChange={(value) => handleFilterChange('course', value)}>
          <SelectTrigger className={chipTrigger} aria-label="Curso">
            <SelectValue placeholder="Curso" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all-courses">Todos os cursos</SelectItem>
            {courses.map((course) => (
              <SelectItem key={course} value={course}>{course}</SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={filters.courseYear} onValueChange={(value) => handleFilterChange('courseYear', value)}>
          <SelectTrigger className={chipTrigger} aria-label="Ano">
            <SelectValue placeholder="Ano" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all-years">Todos os anos</SelectItem>
            {courseYears.map((year) => (
              <SelectItem key={year} value={year}>{year}</SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Button
          type="button"
          variant="outline"
          onClick={() => setShowMore(!showMore)}
          className="h-11 rounded-full border-slate-200 bg-white px-4 font-semibold text-[#0B1F3A] shadow-[0_2px_8px_rgba(11,31,58,0.05)] hover:border-green-300 hover:bg-green-50"
        >
          <SlidersHorizontal className="h-4 w-4" />
          Mais filtros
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
            className="h-11 rounded-full px-4 font-semibold text-slate-600 hover:bg-red-50 hover:text-red-600"
          >
            <X className="h-4 w-4" />
            Limpar
          </Button>
        )}
      </div>

      {/* Painel recolhível: área de interesse e temática */}
      {showMore && (
        <div className="flex flex-wrap items-center gap-2 rounded-3xl border border-slate-200/70 bg-white p-4 shadow-[0_2px_10px_rgba(11,31,58,0.05)]">
          <Select
            value={filters.areaOfInterest}
            onValueChange={(value) => handleFilterChange('areaOfInterest', value)}
            disabled={interestAreasLoading}
          >
            <SelectTrigger className={chipTrigger} aria-label="Área de interesse">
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
              <SelectTrigger className={chipTrigger} aria-label="Temática">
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
