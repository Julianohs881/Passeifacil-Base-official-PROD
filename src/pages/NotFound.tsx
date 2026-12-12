
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { ChevronLeft } from "lucide-react";
import NavBar from "@/components/NavBar";

const NotFound = () => {
  return (
    <div className="min-h-screen bg-[#F6F8FB]">
      <NavBar />
      
      <div className="container mx-auto px-4 py-16">
        <div className="mx-auto max-w-lg rounded-[2rem] border border-slate-200/70 bg-white p-10 text-center shadow-[0_16px_40px_rgba(11,31,58,0.08)]">
          <h1 className="font-display text-7xl font-extrabold text-green-500 mb-4">404</h1>
          <h2 className="font-display text-3xl font-extrabold text-[#0B1F3A] mb-4">Página não encontrada</h2>
          <p className="text-gray-600 mb-8">
            A página que você está procurando não existe ou foi movida.
          </p>
          
          <Link to="/">
            <Button className="h-12 rounded-full px-7 font-bold">
              <ChevronLeft className="h-4 w-4" />
              <span>Voltar à página inicial</span>
            </Button>
          </Link>
        </div>
      </div>
    </div>
  );
};

export default NotFound;
