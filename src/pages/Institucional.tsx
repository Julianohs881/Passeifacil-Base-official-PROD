import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";

const Pagina = ({ titulo, children }: { titulo: string; children: React.ReactNode }) => (
  <div className="min-h-screen bg-[#F6F8FB]">
    <div className="container mx-auto max-w-3xl px-6 py-12 sm:py-16"><div className="rounded-[2rem] border border-slate-200/70 bg-white p-7 shadow-[0_2px_10px_rgba(11,31,58,0.06),0_16px_40px_rgba(11,31,58,0.06)] sm:p-10">
      <h1 className="font-display text-3xl md:text-[40px] font-extrabold leading-tight text-[#0B1F3A] mb-8">{titulo}</h1>
      <div className="space-y-5 text-slate-600 leading-relaxed">{children}</div>
      <div className="mt-12">
        <Link to="/">
          <Button variant="outline" className="h-12 rounded-full px-6 font-bold">Voltar para a página inicial</Button>
        </Link>
      </div>
    </div></div>
  </div>
);

export const Sobre = () => (
  <Pagina titulo="Sobre o Passei Fácil">
    <p>
      O Passei Fácil é uma plataforma de estudos que transforma textos, PDFs e imagens
      em quizzes interativos, com geração de questões por inteligência artificial.
    </p>
    <p>
      A ideia é simples: em vez de só reler o material, você pratica respondendo questões
      sobre o que está estudando, o que ajuda a fixar o conteúdo para provas, concursos e OAB.
    </p>
    <p>
      Você pode criar seus próprios quizzes, explorar quizzes públicos da comunidade e
      acompanhar seu desempenho questão a questão.
    </p>
  </Pagina>
);

export const Contato = () => (
  <Pagina titulo="Contato">
    <p>
      Precisa de ajuda com sua conta, assinatura ou com algum quiz? Fale com a gente
      pelos canais abaixo.
    </p>
    <p>
      Se você já tem conta, entre na plataforma e confira também a página de{" "}
      <Link to="/subscription" className="font-semibold text-green-700 hover:underline">assinatura</Link>{" "}
      para gerenciar seu plano.
    </p>
    <p>
      Para dúvidas frequentes sobre assinatura, cancelamento e formas de pagamento,
      veja as perguntas frequentes na{" "}
      <Link to="/" className="font-semibold text-green-700 hover:underline">página inicial</Link>.
    </p>
  </Pagina>
);

export const Termos = () => (
  <Pagina titulo="Termos de Uso">
    <p>
      Ao criar uma conta e usar o Passei Fácil, você concorda com estes termos.
      O serviço permite criar, responder e compartilhar quizzes de estudo, incluindo
      geração de questões por inteligência artificial nos planos que oferecem esse recurso.
    </p>
    <h2 className="font-display text-xl font-bold text-[#0B1F3A] pt-3">Conta e assinatura</h2>
    <p>
      Você é responsável por manter suas credenciais em segurança e pelo conteúdo que
      publicar na plataforma. A assinatura Premium é mensal e pode ser cancelada a
      qualquer momento; após o cancelamento, o acesso continua até o fim do período já pago.
    </p>
    <h2 className="font-display text-xl font-bold text-[#0B1F3A] pt-3">Uso adequado</h2>
    <p>
      Não é permitido usar a plataforma para publicar conteúdo ilegal, ofensivo ou que
      viole direitos de terceiros, nem tentar acessar contas ou dados de outros usuários.
      Conteúdos que descumprirem estas regras podem ser removidos.
    </p>
    <h2 className="font-display text-xl font-bold text-[#0B1F3A] pt-3">Limites dos planos</h2>
    <p>
      Cada plano tem limites próprios, descritos na página de assinatura, como a
      quantidade de gerações de questões com IA por mês e o acesso a quizzes da comunidade.
    </p>
    <h2 className="font-display text-xl font-bold text-[#0B1F3A] pt-3">Alterações</h2>
    <p>
      Estes termos podem ser atualizados para refletir melhorias do serviço. Mudanças
      relevantes serão comunicadas na plataforma.
    </p>
  </Pagina>
);

export const Privacidade = () => (
  <Pagina titulo="Política de Privacidade">
    <p>
      Esta política explica, de forma resumida, quais dados o Passei Fácil coleta e
      como eles são usados para o funcionamento da plataforma.
    </p>
    <h2 className="font-display text-xl font-bold text-[#0B1F3A] pt-3">Dados coletados</h2>
    <p>
      Coletamos os dados da sua conta (nome e e-mail), os quizzes e questões que você
      cria, suas respostas e seu progresso de estudos, além das informações necessárias
      para processar a assinatura. Pagamentos são processados por provedores de
      pagamento; não armazenamos os dados completos do seu cartão.
    </p>
    <h2 className="font-display text-xl font-bold text-[#0B1F3A] pt-3">Como usamos</h2>
    <p>
      Usamos esses dados para manter sua conta, salvar seu progresso, gerar questões
      com IA a partir dos materiais que você envia, exibir quizzes públicos da
      comunidade e melhorar o serviço.
    </p>
    <h2 className="font-display text-xl font-bold text-[#0B1F3A] pt-3">Compartilhamento</h2>
    <p>
      Não vendemos seus dados pessoais. Quizzes que você marcar como públicos ficam
      visíveis para outros usuários na comunidade. Dados podem ser compartilhados com
      provedores essenciais ao funcionamento do serviço, como hospedagem, autenticação
      e pagamentos.
    </p>
    <h2 className="font-display text-xl font-bold text-[#0B1F3A] pt-3">Seus direitos</h2>
    <p>
      Você pode corrigir os dados do seu perfil a qualquer momento na página de perfil
      e pode solicitar a exclusão da sua conta e dos seus dados pelos canais de contato.
    </p>
  </Pagina>
);
