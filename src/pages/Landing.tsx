import { Link } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import { Check, CreditCard, ShieldCheck, XCircle } from "lucide-react";
import { useState } from "react";
import PlanUpgradeDialog from "@/components/PlanUpgradeDialog";
import PasseiCharacter from "@/components/PasseiCharacters";
import { PASSEI_AVATARS, PasseiAvatarDrawing } from "@/components/PasseiAvatar";

const PRICING_CONFIG = {
  monthlyPriceDisplay: "R$ 19,90",
  monthlyPriceAmount: 1990,
  currency: "brl",
};

type SceneKind = "mission" | "quiz" | "duel" | "community" | "upload";

const testimonials = [
  {
    name: "Elisangela",
    text: "Sobre o passei fácil é a segunda vez que compro e sem sombra de dúvidas, foi a melhor escolha que fiz! Ele ajuda agente aprimorar os estudos tudo fica mais fácil e claro! Perfeito para agente poder estudar e bem nas provas 🤩🥰 Com ele agente aprende melhor do que com os professores 🙈🫠",
  },
  {
    name: "Gisele",
    text: "O Passei Fácil é incrível! Se não tivéssemos essa ferramenta para auxiliar os estudos seria bem difícil pra mim que trabalho o dia todo, ter conseguido as notas q precisava!",
  },
  {
    name: "Vivian",
    text: "Os quizzes do Passei Fácil foram fundamentais na minha preparação para prova. Me ajudaram a fixar o conteúdo com facilidade, o que me fez me sentir mais segura para a prova que fui muito bem. Obrigada equipe.",
  },
  {
    name: "Karolina",
    text: "Juliano, seu método do Passei fácil foi incrível!! Me ajudou demais e acredito que tenha ajudado a todos que estavam! Foi a salvação, eu amei! Obrigadaa 👏🫶",
  },
  {
    name: "Mara",
    text: "Olá Juliano, passando pra deixar meu agradecimento pelo suporte que tive através do passei fácil, desde que passei a usar o Quis só tive notas boas nas provas, foi de suma importância, muito obrigada mesmo e parabéns por ter criado esse suporte!!",
  },
  {
    name: "Elisa",
    text: "O passei fácil me ajudou muito nas provas pq tem bastante exercícios que ajudam a praticar e a entender melhor o conteúdo.",
  },
];

const faqs = [
  {
    q: "Como funciona a assinatura?",
    a: "A assinatura mensal de R$ 19,90 dá acesso aos recursos Premium do Passei Fácil, incluindo criação de quizzes, geração de questões por IA (50 gerações por mês), acesso completo aos quizzes da comunidade e compartilhamento. A cobrança é feita mensalmente e você pode cancelar a qualquer momento.",
  },
  {
    q: "Posso cancelar quando quiser?",
    a: "Sim! Você pode cancelar sua assinatura a qualquer momento através da sua conta. Após o cancelamento, você ainda terá acesso aos recursos até o final do período já pago. Não há taxas de cancelamento ou contratos de longo prazo.",
  },
  {
    q: "Quais métodos de pagamento são aceitos?",
    a: "Aceitamos pagamentos via Pix e cartão de crédito, com confirmação rápida para você começar a usar os recursos Premium sem esperar.",
  },
];

function PhoneScene({ kind }: { kind: SceneKind }) {
  return (
    <div className="pf-landing-scene" aria-hidden="true">
      <div className="pf-landing-card pf-landing-card-a" />
      <div className="pf-landing-card pf-landing-card-b" />
      <div className="pf-landing-phone">
        <div className="pf-landing-notch" />
        {kind === "mission" && (
          <>
            <div className="pf-landing-phone-top"><span>🔥 4</span><span>⭐ 23</span></div>
            <p className="pf-landing-phone-kicker">missão de 5</p>
            <div className="pf-landing-progress"><span style={{ width: "42%" }} /></div>
            <div className="pf-landing-question">5 questões da sua matéria, em 2 minutos.</div>
            <div className="pf-landing-option is-selected">começar agora</div>
            <PasseiCharacter variant="wave" appearance="bun" bodyColor="#ff9600" className="pf-landing-character pf-landing-character-main" label="" />
          </>
        )}
        {kind === "quiz" && (
          <>
            <div className="pf-landing-phone-top"><span>questão 3 de 5</span><span>01:12</span></div>
            <div className="pf-landing-progress"><span style={{ width: "60%" }} /></div>
            <div className="pf-landing-question">qual dieta é indicada após a cirurgia?</div>
            <div className="pf-landing-option">sólida com fritura</div>
            <div className="pf-landing-option is-selected">líquida clara ✓</div>
            <div className="pf-landing-option">jejum por 7 dias</div>
            <PasseiCharacter variant="think" bodyColor="#1cb0f6" className="pf-landing-character pf-landing-character-side" label="" />
          </>
        )}
        {kind === "duel" && (
          <>
            <p className="pf-landing-phone-kicker">duelo da turma</p>
            <div className="pf-landing-score"><span>6</span><b>×</b><span>5</span></div>
            <div className="pf-landing-progress"><span style={{ width: "80%" }} /></div>
            <p className="pf-landing-phone-note">questão 8 de 10</p>
            <div className="pf-landing-duel-characters">
              <PasseiCharacter variant="box" bodyColor="#58cc02" className="pf-landing-character" label="" />
              <PasseiCharacter variant="box" bodyColor="#a570ff" hairColor="#1f2937" skinColor="#8d5524" className="pf-landing-character pf-landing-flip" label="" />
            </div>
          </>
        )}
        {kind === "community" && (
          <>
            <p className="pf-landing-phone-kicker">pergunta da turma</p>
            <div className="pf-landing-question">dieta branda: quando indicar?</div>
            <div className="pf-landing-chat">quem explica, aprende duas vezes</div>
            <div className="pf-landing-option is-selected">responder</div>
            <PasseiCharacter variant="phone" bodyColor="#ff86c8" skinColor="#8d5524" className="pf-landing-character pf-landing-character-main" label="" />
          </>
        )}
        {kind === "upload" && (
          <>
            <p className="pf-landing-phone-kicker">mandar prova</p>
            <div className="pf-landing-upload">＋<span>foto ou PDF</span></div>
            <div className="pf-landing-progress"><span style={{ width: "88%" }} /></div>
            <div className="pf-landing-option is-selected">quiz pronto ✓</div>
            <PasseiCharacter variant="celebrate" bodyColor="#ffc800" className="pf-landing-character pf-landing-character-main" label="" />
          </>
        )}
      </div>
    </div>
  );
}

function LandingSection({
  title,
  text,
  kind,
  first = false,
}: {
  title: string;
  text: string;
  kind: SceneKind;
  first?: boolean;
}) {
  const Heading = first ? "h1" : "h2";
  return (
    <section className="pf-landing-section">
      <div className="pf-landing-section-inner">
        <Heading className="pf-landing-title">{title}</Heading>
        <p className="pf-landing-text">{text}</p>
        <PhoneScene kind={kind} />
      </div>
    </section>
  );
}

const Landing = () => {
  const { user } = useAuth();
  const [isUpgradeDialogOpen, setIsUpgradeDialogOpen] = useState(false);
  const startTo = user ? "/quizzes" : "/register";
  const premiumTo = user ? "/subscription" : "/register?plano=premium";

  return (
    <div className="pf-landing">
      <div className="pf-landing-sticky-cta">
        <Link to={startTo} className="pf-landing-start-button">
          COMECE AGORA
        </Link>
      </div>

      <LandingSection
        first
        title="passe sem estudar sozinho"
        text="Treine um pouquinho por dia, com a sua turma junto e sem aquela tela chata de banco gigante."
        kind="mission"
      />
      <LandingSection
        title="a prova da turma vira treino"
        text="Questões da matéria viram quiz rápido, com explicação na hora e revisão do que você errou."
        kind="quiz"
      />
      <LandingSection
        title="desafie um colega"
        text="Duelo ao mesmo tempo, mesmas questões, conversinha dos bonequinhos e revanche quando perder."
        kind="duel"
      />
      <LandingSection
        title="tire dúvida com a turma"
        text="Pergunte sobre a questão, responda um colega e aprenda explicando."
        kind="community"
      />
      <LandingSection
        title="mande a prova, a gente monta o quiz"
        text="Foto ou PDF da prova entra para conferência e vira treino para você e para a turma."
        kind="upload"
      />

      <section className="pf-landing-section" id="como-funciona">
        <div className="pf-landing-section-inner">
          <h2 className="pf-landing-title">comece agora</h2>
          <p className="pf-landing-text">
            Premium mensal por {PRICING_CONFIG.monthlyPriceDisplay}/mês. Pix e cartão, cancele quando quiser.
          </p>
          <div className="pf-landing-price-card">
            <PasseiCharacter variant="trophy" bodyColor="#58cc02" className="h-36 w-36 sm:h-44 sm:w-44" label="" />
            <div>
              <p className="pf-landing-price-label">premium mensal</p>
              <p className="pf-landing-price">{PRICING_CONFIG.monthlyPriceDisplay}<span>/mês</span></p>
              <ul className="pf-landing-benefits">
                <li><Check /> quizzes para otimizar seus estudos</li>
                <li><Check /> questões com IA, 50 por mês no Premium</li>
                <li><Check /> provas e atividades da comunidade no Premium</li>
                <li><Check /> perguntas e respostas gratuitas entre alunos</li>
              </ul>
              <div className="pf-landing-trust">
                <span><CreditCard /> Pix e cartão</span>
                <span><ShieldCheck /> Pagamento seguro</span>
                <span><XCircle /> Cancele quando quiser</span>
              </div>
              <Link to={premiumTo} className="pf-landing-start-button pf-landing-start-button-large">
                COMECE AGORA
              </Link>
            </div>
          </div>
        </div>
      </section>

      <section className="pf-landing-section">
        <div className="pf-landing-section-inner pf-landing-wide">
          <h2 className="pf-landing-title">quem usa, conta</h2>
          <p className="pf-landing-text">Comentários reais de alunos do Passei Fácil.</p>
          <div className="pf-landing-testimonials">
            {testimonials.map((item, index) => (
              <article key={item.name} className="pf-landing-testimonial">
                <div className="pf-landing-testimonial-head">
                  <PasseiAvatarDrawing option={PASSEI_AVATARS[index % PASSEI_AVATARS.length]} className="h-16 w-16 shrink-0 rounded-full ring-4 ring-green-50" label="" />
                  <div>
                    <span aria-hidden="true">“</span>
                    <strong>{item.name}</strong>
                    <small className="block text-sm font-bold text-gray-500">Aluna do Passei Fácil</small>
                  </div>
                </div>
                <p>{item.text}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="pf-landing-section" id="faq">
        <div className="pf-landing-section-inner">
          <h2 className="pf-landing-title">perguntas frequentes</h2>
          <div className="pf-landing-faqs">
            {faqs.map((item) => (
              <article key={item.q} className="pf-landing-faq">
                <h3>{item.q}</h3>
                <p>{item.a}</p>
              </article>
            ))}
          </div>
          <Link to={startTo} className="pf-landing-start-button pf-landing-start-button-large">
            COMECE AGORA
          </Link>
        </div>
      </section>

      <footer className="pf-landing-footer">
        <div>
          <span className="pf-landing-footer-logo"><img src="/logo-nunito.svg" alt="Passei Fácil" /></span>
          <p>A plataforma que transforma a maneira como você estuda.</p>
          <p>Pix e cartão · Cancele quando quiser</p>
        </div>
        <nav aria-label="Links rápidos">
          <Link to="/sobre">Sobre nós</Link>
          <a href="#como-funciona">Recursos</a>
          <Link to="/subscription">Planos</Link>
          <Link to="/contato">Contato</Link>
        </nav>
        <nav aria-label="Suporte">
          <Link to="/privacidade">Política de Privacidade</Link>
          <Link to="/termos">Termos de Uso</Link>
          <a href="#faq">Perguntas frequentes</a>
          <Link to="/contato">Ajuda</Link>
        </nav>
        <p className="pf-landing-copy">© {new Date().getFullYear()} Passei Fácil. Todos os direitos reservados.</p>
      </footer>

      <PlanUpgradeDialog isOpen={isUpgradeDialogOpen} onClose={() => setIsUpgradeDialogOpen(false)} />
    </div>
  );
};

export default Landing;
