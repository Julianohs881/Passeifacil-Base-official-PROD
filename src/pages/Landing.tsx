import { Link } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import { Check, ArrowRight, ShieldCheck, CreditCard, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useState, useEffect } from "react";
import PlanUpgradeDialog from "@/components/PlanUpgradeDialog";
import { useIsMobile } from "@/hooks/use-mobile";

// Price configuration object for easy editing
const PRICING_CONFIG = {
  monthlyPriceDisplay: "R$ 19,90",
  // Amount in cents for Stripe
  monthlyPriceAmount: 1990,
  currency: "brl"
};

const Landing = () => {
  const { user } = useAuth();
  const [isUpgradeDialogOpen, setIsUpgradeDialogOpen] = useState(false);
  const isMobile = useIsMobile();
  
  // Micro-animations on scroll
  useEffect(() => {
    const fadeInElements = document.querySelectorAll('.fade-in-element');
    
    const observer = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add('animate-fade-in');
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.05, rootMargin: "0px 0px 240px 0px" });
    
    fadeInElements.forEach(element => {
      observer.observe(element);
    });
    
    return () => {
      fadeInElements.forEach(element => {
        observer.unobserve(element);
      });
    };
  }, []);

  const handleOpenUpgradeDialog = () => {
    setIsUpgradeDialogOpen(true);
  };

  return (
    <div className="min-h-screen bg-[#F6F8FB] mx-0 px-0 my-0 py-0">
      {/* Hero Section */}
      <section className="brand-hero relative overflow-hidden pt-28 pb-20 sm:pt-32 sm:pb-24 px-0">
        <div className="mx-auto w-full max-w-[1280px] px-6 md:px-10 lg:px-12 xl:px-14">
          {/* Mobile-only logo at the top */}
          {isMobile && (
            <div className="flex justify-center mb-8 mt-0">
              <img 
                alt="Passei Fácil Logo" 
                src="/lovable-uploads/4ed732db-a250-4cac-ba13-9727435d44dc.png" 
                className="h-[104px] w-auto rounded-3xl bg-white/95 object-contain px-4 py-2 shadow-[0_16px_40px_rgba(0,0,0,0.25)]" 
              />
            </div>
          )}
          
          <div className="grid grid-cols-1 md:grid-cols-2 gap-12 lg:gap-20 items-center">
            <div className="order-2 md:order-1 w-full">
              {/* Logo removed - keeping only the header logo */}
              
              <span className="mb-5 inline-flex items-center gap-2 rounded-full bg-white/10 px-4 py-1.5 text-sm font-bold text-green-300 ring-1 ring-white/15">Estude com questões criadas por IA</span>
              <h1 className="font-display text-4xl md:text-6xl lg:text-[68px] font-extrabold text-white mb-6 leading-[1.05] tracking-tight">
                O jeito mais fácil de estudar e criar questões!
              </h1>
              <p className="text-lg md:text-2xl text-slate-200 mb-8 max-w-2xl leading-relaxed">
                Transforme textos e imagens em quizzes interativos em segundos. 
                Prepare-se melhor para provas, concursos e OAB.
              </p>
              
              {/* Pricing display */}
              <div className="mb-8 inline-flex flex-wrap items-center gap-x-8 gap-y-4 rounded-3xl bg-white/[0.12] px-7 py-6 ring-1 ring-white/15">
                <p className="text-green-300 mb-1 text-sm font-bold uppercase tracking-wide">Premium mensal</p>
                <div className="flex items-baseline gap-4">
                  <span className="font-display text-4xl md:text-5xl font-extrabold text-white">{PRICING_CONFIG.monthlyPriceDisplay}</span>
                  <span className="text-slate-300 text-lg">/mês</span>
                </div>
              </div>
              
              <div className="flex flex-col sm:flex-row gap-4 mb-10">
                <Link to={user ? "/subscription" : "/register?plano=premium"}>
                  <Button className="h-14 bg-green-500 hover:bg-green-600 text-white rounded-full px-10 text-lg font-bold shadow-[0_12px_28px_rgba(34,197,94,0.40)] transition-transform hover:scale-[1.03]">
                    Assine Agora →
                  </Button>
                </Link>
              </div>
              
              <div className="mb-10 flex flex-wrap gap-x-6 gap-y-2 text-sm font-semibold text-slate-200">
                <span className="inline-flex items-center gap-2"><CreditCard className="h-4 w-4 text-green-400" /> Pix e cartão</span>
                <span className="inline-flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-green-400" /> Pagamento seguro</span>
                <span className="inline-flex items-center gap-2"><XCircle className="h-4 w-4 text-green-400" /> Cancele quando quiser</span>
              </div>

              {/* Benefits list */}
              <div className="space-y-4">
                <h3 className="font-display text-xl font-bold text-white">O que você recebe:</h3>
                <ul className="space-y-3">
                  <li className="flex items-start text-slate-100">
                    <span className="mr-3 mt-0.5 flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-green-500/20"><Check className="h-4 w-4 text-green-400" /></span>
                    <span>Crie e responda quizzes para otimizar seus estudos</span>
                  </li>
                  <li className="flex items-start text-slate-100">
                    <span className="mr-3 mt-0.5 flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-green-500/20"><Check className="h-4 w-4 text-green-400" /></span>
                    <span>Geração de questões com IA a partir dos seus materiais (50 por mês no Premium)</span>
                  </li>
                  <li className="flex items-start text-slate-100">
                    <span className="mr-3 mt-0.5 flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-green-500/20"><Check className="h-4 w-4 text-green-400" /></span>
                    <span>Provas e atividades da comunidade no Premium, e perguntas e respostas gratuitas entre alunos</span>
                  </li>
                  <li className="flex items-start text-slate-100">
                    <span className="mr-3 mt-0.5 flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-green-500/20"><Check className="h-4 w-4 text-green-400" /></span>
                    <span>Exportação e importação de conteúdos</span>
                  </li>
                </ul>
              </div>
            </div>
            
            <div className="order-1 md:order-2 flex justify-center md:justify-center">
              {/* Only show the illustration if we're not in mobile, or if in mobile, push it down */}
              <div className={`relative ${isMobile ? 'mt-8 order-3' : ''}`}>
                <img 
                  src="/lovable-uploads/d0b7d885-b5b8-4bab-81b6-9afe1e2720a7.png"
                  loading="lazy"
                  decoding="async" 
                  alt="Estudantes interagindo com quizzes" 
                  className="w-full max-w-2xl rounded-[2rem] bg-white p-3 shadow-[0_24px_64px_rgba(0,0,0,0.35)] md:max-w-[660px] lg:max-w-[760px]"
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Features Section */}
      <section id="como-funciona" className="py-20 sm:py-24 fade-in-element">
        <div className="container mx-auto px-6 md:px-8 lg:px-16">
          <h2 className="font-display text-3xl md:text-[40px] font-extrabold text-[#0B1F3A] text-center mb-14 tracking-tight">
            Como funciona?
          </h2>
          
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            {/* Step 1 */}
            <div className="bg-white rounded-3xl border border-slate-200/70 shadow-[0_2px_10px_rgba(11,31,58,0.06),0_12px_32px_rgba(11,31,58,0.05)] p-8 flex flex-col items-center text-center transition-transform duration-200 hover:-translate-y-1 hover:shadow-[0_16px_40px_rgba(11,31,58,0.10)]">
              <div className="bg-green-100 text-green-600 p-4 rounded-full mb-6">
                <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-10 h-10">
                  <path d="M14 3v4a1 1 0 0 0 1 1h4"></path>
                  <path d="M17 21h-10a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2h7l5 5v11a2 2 0 0 1 -2 2z"></path>
                  <path d="M9 17h6"></path>
                  <path d="M9 13h6"></path>
                </svg>
              </div>
              <h3 className="font-display text-xl font-bold text-[#0B1F3A] mb-3">1. Envie seu material</h3>
              <p className="text-slate-600 leading-relaxed">
                Faça upload de texto, PDF ou imagem da sua apostila ou material de estudo.
              </p>
            </div>
            
            {/* Step 2 */}
            <div className="bg-white rounded-3xl border border-slate-200/70 shadow-[0_2px_10px_rgba(11,31,58,0.06),0_12px_32px_rgba(11,31,58,0.05)] p-8 flex flex-col items-center text-center transition-transform duration-200 hover:-translate-y-1 hover:shadow-[0_16px_40px_rgba(11,31,58,0.10)]">
              <div className="bg-sky-100 text-sky-600 p-4 rounded-full mb-6">
                <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-10 h-10">
                  <path d="M12 2v8l4 4"></path>
                  <circle cx="12" cy="14" r="8"></circle>
                </svg>
              </div>
              <h3 className="font-display text-xl font-bold text-[#0B1F3A] mb-3">2. Crie questões automaticamente</h3>
              <p className="text-slate-600 leading-relaxed">
                Nossa IA gera questões personalizadas instantaneamente para você praticar.
              </p>
            </div>
            
            {/* Step 3 */}
            <div className="bg-white rounded-3xl border border-slate-200/70 shadow-[0_2px_10px_rgba(11,31,58,0.06),0_12px_32px_rgba(11,31,58,0.05)] p-8 flex flex-col items-center text-center transition-transform duration-200 hover:-translate-y-1 hover:shadow-[0_16px_40px_rgba(11,31,58,0.10)]">
              <div className="bg-amber-100 text-amber-600 p-4 rounded-full mb-6">
                <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-10 h-10">
                  <path d="M16 21v-2a4 4 0 0 0 -4 -4h-4a4 4 0 0 0 -4 4v2"></path>
                  <circle cx="9" cy="7" r="4"></circle>
                  <path d="M22 21v-2a4 4 0 0 0 -3 -3.87"></path>
                  <path d="M16 3.13a4 4 0 0 1 0 7.75"></path>
                </svg>
              </div>
              <h3 className="font-display text-xl font-bold text-[#0B1F3A] mb-3">3. Resolva, compartilhe, aprenda</h3>
              <p className="text-slate-600 leading-relaxed">
                Responda, revise e compartilhe quizzes com amigos para aprender de forma colaborativa.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Testimonials Section */}
      <section className="py-20 sm:py-24 bg-white fade-in-element">
        <div className="container mx-auto px-6 md:px-8 lg:px-16">
          <h2 className="font-display text-3xl md:text-[40px] font-extrabold text-[#0B1F3A] text-center mb-14 tracking-tight">
            O que nossos usuários dizem
          </h2>
          
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            {/* Testimonial 1 */}
            <div className="bg-[#F6F8FB] border border-slate-200/70 rounded-3xl p-8 transition-transform duration-200 hover:-translate-y-1 hover:bg-white hover:shadow-[0_16px_40px_rgba(11,31,58,0.10)]">
              <p className="text-slate-600 mb-6 leading-relaxed">
                "O Passei Fácil revolucionou minha forma de estudar para a OAB. Aumentei meu desempenho nos simulados em 30%!"
              </p>
              <div className="flex items-center">
                <div className="bg-green-500 rounded-full p-2.5 mr-3 text-white">
                  <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                    <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"></path>
                    <circle cx="12" cy="7" r="4"></circle>
                  </svg>
                </div>
                <div>
                  <h4 className="font-display font-bold text-[#0B1F3A]">Ana Silva</h4>
                  <p className="text-sm text-gray-500">Estudante de Direito</p>
                </div>
              </div>
            </div>
            
            {/* Testimonial 2 */}
            <div className="bg-[#F6F8FB] border border-slate-200/70 rounded-3xl p-8 transition-transform duration-200 hover:-translate-y-1 hover:bg-white hover:shadow-[0_16px_40px_rgba(11,31,58,0.10)]">
              <p className="text-slate-600 mb-6 leading-relaxed">
                "Gerar questões automaticamente a partir dos meus resumos economizou horas de estudo. A ferramenta é incrível!"
              </p>
              <div className="flex items-center">
                <div className="bg-sky-500 rounded-full p-2.5 mr-3 text-white">
                  <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                    <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"></path>
                    <circle cx="12" cy="7" r="4"></circle>
                  </svg>
                </div>
                <div>
                  <h4 className="font-display font-bold text-[#0B1F3A]">Carlos Mendes</h4>
                  <p className="text-sm text-gray-500">Concurseiro</p>
                </div>
              </div>
            </div>
            
            {/* Testimonial 3 */}
            <div className="bg-[#F6F8FB] border border-slate-200/70 rounded-3xl p-8 transition-transform duration-200 hover:-translate-y-1 hover:bg-white hover:shadow-[0_16px_40px_rgba(11,31,58,0.10)]">
              <p className="text-slate-600 mb-6 leading-relaxed">
                "Uso o Passei Fácil para preparar atividades para meus alunos. Os resultados são excelentes!"
              </p>
              <div className="flex items-center">
                <div className="bg-green-500 rounded-full p-2.5 mr-3 text-white">
                  <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                    <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"></path>
                    <circle cx="12" cy="7" r="4"></circle>
                  </svg>
                </div>
                <div>
                  <h4 className="font-display font-bold text-[#0B1F3A]">Mariana Costa</h4>
                  <p className="text-sm text-gray-500">Professora</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* FAQ Section */}
      <section id="faq" className="py-20 sm:py-24 fade-in-element">
        <div className="container mx-auto px-6 md:px-8 lg:px-16 max-w-4xl">
          <div className="text-center mb-16">
            <h2 className="font-display text-3xl md:text-[40px] font-extrabold text-[#0B1F3A] mb-4 tracking-tight">
              Perguntas Frequentes
            </h2>
          </div>
          
          <div className="space-y-6">
            {/* FAQ Item 1 */}
            <div className="bg-white rounded-3xl p-7 sm:p-8 border border-slate-200/70 shadow-[0_2px_10px_rgba(11,31,58,0.05)]">
              <div className="flex items-start">
                <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-6 w-6 text-green-600 mr-4 mt-0.5 flex-shrink-0">
                  <circle cx="12" cy="12" r="10"></circle>
                  <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"></path>
                  <path d="M12 17h.01"></path>
                </svg>
                <div>
                  <h3 className="font-display font-bold text-lg text-[#0B1F3A] mb-2">Como funciona a assinatura?</h3>
                  <p className="text-slate-600 leading-relaxed">
                    A assinatura mensal de R$ 19,90 dá acesso aos recursos Premium do Passei Fácil, 
                    incluindo criação de quizzes, geração de questões por IA (50 gerações por mês), 
                    acesso completo aos quizzes da comunidade e compartilhamento. A cobrança é feita 
                    mensalmente e você pode cancelar a qualquer momento.
                  </p>
                </div>
              </div>
            </div>
            
            {/* FAQ Item 2 */}
            <div className="bg-white rounded-3xl p-7 sm:p-8 border border-slate-200/70 shadow-[0_2px_10px_rgba(11,31,58,0.05)]">
              <div className="flex items-start">
                <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-6 w-6 text-green-600 mr-4 mt-0.5 flex-shrink-0">
                  <circle cx="12" cy="12" r="10"></circle>
                  <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"></path>
                  <path d="M12 17h.01"></path>
                </svg>
                <div>
                  <h3 className="font-display font-bold text-lg text-[#0B1F3A] mb-2">Posso cancelar quando quiser?</h3>
                  <p className="text-slate-600 leading-relaxed">
                    Sim! Você pode cancelar sua assinatura a qualquer momento através da sua conta. 
                    Após o cancelamento, você ainda terá acesso aos recursos até o final do período 
                    já pago. Não há taxas de cancelamento ou contratos de longo prazo.
                  </p>
                </div>
              </div>
            </div>
            
            {/* FAQ Item 3 */}
            <div className="bg-white rounded-3xl p-7 sm:p-8 border border-slate-200/70 shadow-[0_2px_10px_rgba(11,31,58,0.05)]">
              <div className="flex items-start">
                <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-6 w-6 text-green-600 mr-4 mt-0.5 flex-shrink-0">
                  <circle cx="12" cy="12" r="10"></circle>
                  <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"></path>
                  <path d="M12 17h.01"></path>
                </svg>
                <div>
                  <h3 className="font-display font-bold text-lg text-[#0B1F3A] mb-2">Quais métodos de pagamento são aceitos?</h3>
                  <p className="text-slate-600 leading-relaxed">
                    Aceitamos pagamentos via Pix e cartão de crédito, com confirmação
                    rápida para você começar a usar os recursos Premium sem esperar.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* CTA Section */}
      <section className="brand-hero py-20 sm:py-24 fade-in-element">
        <div className="container mx-auto px-6 md:px-8 lg:px-16 text-center">
          <h2 className="font-display text-3xl md:text-[40px] font-extrabold text-white mb-6 tracking-tight">
            Pronto para melhorar seus estudos?
          </h2>
          <p className="text-xl text-slate-200 mb-8 max-w-3xl mx-auto">
            Crie seu primeiro quiz, pratique com a comunidade e chegue mais preparado para a prova.
          </p>
          <Link to={user ? "/subscription" : "/register?plano=premium"}>
            <Button className="h-14 bg-green-500 text-white hover:bg-green-600 text-lg font-bold px-10 rounded-full shadow-[0_12px_28px_rgba(34,197,94,0.40)] transition-transform hover:scale-[1.03]">
              Assine Agora →
            </Button>
          </Link>
        </div>
      </section>

      {/* Footer */}
      <footer className="bg-[#071528] text-white pt-14 pb-8 fade-in-element">
        <div className="container mx-auto px-6 md:px-8 lg:px-16">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8 mb-8">
            <div>
              <div className="flex items-center mb-4">
                <span className="font-display text-2xl font-extrabold">Passei <span className="text-green-400">Fácil</span></span>
              </div>
              <p className="text-slate-400 mb-4 leading-relaxed">
                A plataforma que transforma a maneira como você estuda.
              </p>
              <p className="text-slate-400 text-sm font-semibold">Pix e cartão · Cancele quando quiser</p>
            </div>
            
            <div>
              <h3 className="font-display font-bold text-lg mb-4 text-white">Links Rápidos</h3>
              <ul className="space-y-2">
                <li><Link to="/sobre" className="text-slate-400 hover:text-green-300 transition-colors">Sobre nós</Link></li>
                <li><a href="#como-funciona" className="text-slate-400 hover:text-green-300 transition-colors">Recursos</a></li>
                <li><Link to="/subscription" className="text-slate-400 hover:text-green-300 transition-colors">Planos</Link></li>
                <li><Link to="/contato" className="text-slate-400 hover:text-green-300 transition-colors">Contato</Link></li>
              </ul>
            </div>
            
            <div>
              <h3 className="font-display font-bold text-lg mb-4 text-white">Suporte</h3>
              <ul className="space-y-2">
                <li><Link to="/privacidade" className="text-slate-400 hover:text-green-300 transition-colors">Política de Privacidade</Link></li>
                <li><Link to="/termos" className="text-slate-400 hover:text-green-300 transition-colors">Termos de Uso</Link></li>
                <li><a href="#faq" className="text-slate-400 hover:text-green-300 transition-colors">Perguntas frequentes</a></li>
                <li><Link to="/contato" className="text-slate-400 hover:text-green-300 transition-colors">Ajuda</Link></li>
              </ul>
            </div>
          </div>
          
          <div className="border-t border-white/10 pt-6 text-center text-slate-500 text-sm">
            <p>&copy; {new Date().getFullYear()} Passei Fácil. Todos os direitos reservados.</p>
          </div>
        </div>
      </footer>

      {/* CSS for animations */}
      <style>
        {`
        .fade-in-element {
          opacity: 0.01;
          transform: translateY(8px);
          transition: opacity 0.35s ease-out, transform 0.35s ease-out;
        }
        @media (hover: none) {
          .fade-in-element { transform: none; transition: opacity 0.25s ease-out; }
        }
        @media (prefers-reduced-motion: reduce) {
          .fade-in-element { opacity: 1; transform: none; transition: none; }
        }
        .animate-fade-in {
          opacity: 1;
          transform: translateY(0);
        }
        `}
      </style>

      {/* Plan Upgrade Dialog */}
      <PlanUpgradeDialog isOpen={isUpgradeDialogOpen} onClose={() => setIsUpgradeDialogOpen(false)} />
    </div>
  );
};

export default Landing;

