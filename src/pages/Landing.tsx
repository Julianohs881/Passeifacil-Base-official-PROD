import { Link } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import { Check, CreditCard, ShieldCheck, XCircle } from "lucide-react";
import { useState } from "react";
import { trackEvent } from "@/lib/analytics";
import PlanUpgradeDialog from "@/components/PlanUpgradeDialog";
import EntradaLanding from "@/components/EntradaLanding";
import PasseiCharacter from "@/components/PasseiCharacters";
import { PASSEI_AVATARS, PasseiAvatarDrawing } from "@/components/PasseiAvatar";
import { PROMOCAO_30_DIAS_ATIVA } from "@/lib/promotion";

const PRICING_CONFIG = {
  monthlyPriceDisplay: "R$ 19,90",
  monthlyPriceAmount: 1990,
  currency: "brl",
};

type SceneKind = "mission" | "quiz" | "duel" | "community" | "upload" | "exam";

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
    text: "O método do Passei Fácil foi incrível!! Me ajudou demais e acredito que tenha ajudado a todos que estavam! Foi a salvação, eu amei! Obrigadaa 👏🫶",
  },
  {
    name: "Mara",
    text: "Olá Passei Fácil, passando pra deixar meu agradecimento pelo suporte que tive através do passei fácil, desde que passei a usar o Quis só tive notas boas nas provas, foi de suma importância, muito obrigada mesmo e parabéns por ter criado esse suporte!!",
  },
  {
    name: "Elisa",
    text: "O passei fácil me ajudou muito nas provas pq tem bastante exercícios que ajudam a praticar e a entender melhor o conteúdo.",
  },
];

const faqs = [
  {
    q: "Como funciona a assinatura?",
    a: PROMOCAO_30_DIAS_ATIVA ? "No mensal, o Premium custa R$ 19,90 por mês. No anual, custa R$ 118,80 por ano no cartão, o equivalente a R$ 9,90 por mês. Na primeira assinatura no cartão, mensal ou anual, você tem 30 dias grátis. No Pix, o mensal é pago a cada 30 dias, sem trial e sem renovação automática." : "No mensal, o Premium custa R$ 19,90 por mês, no Pix ou no cartão. No anual, custa R$ 118,80 por ano no cartão, o equivalente a R$ 9,90 por mês. O cartão renova sozinho e você cancela quando quiser. No Pix, o mensal é pago a cada 30 dias, sem renovação automática.",
  },
  {
    q: "O plano grátis pede cartão?",
    a: "Não. Você cria a conta grátis sem cartão e já pode criar com o seu material, fazer perguntas grátis e duelar com um colega. Cartão só entra se você escolher assinar o Premium.",
  },
  ...(PROMOCAO_30_DIAS_ATIVA ? [{
    q: "Se eu esquecer de cancelar os 30 dias grátis, cobra quanto?",
    a: "Se não cancelar antes do fim dos 30 dias, cobra o plano que você escolheu: R$ 19,90 no mensal ou R$ 118,80 no anual. Cancelando dentro do período grátis, não cobra nada. Depois de cancelar, o acesso Premium continua até o fim do período já liberado ou pago.",
  }] : []),
  {
    q: "A foto da minha prova fica pública para a turma?",
    a: "Não. O material que você manda para criar seu quiz, flashcards ou Estudo Inteligente fica no seu estudo. Ele só vai para a Comunidade se você enviar uma prova por lá e ela for conferida e aprovada.",
  },
  {
    q: "A IA pode errar a resposta?",
    a: "Pode. Por isso cada questão tem explicação e, quando você erra, a Duda ajuda a entender aquela questão. Se continuar discordando do gabarito, você pode enviar a dúvida para os colegas em Perguntas, com a questão anexada e sem mostrar o gabarito.",
  },
  {
    q: "Posso cancelar quando quiser?",
    a: "Sim. Você cancela pela sua conta, sem taxa de cancelamento. O acesso Premium continua até o fim do período já pago ou liberado, e a assinatura não renova depois disso.",
  },
  {
    q: "Quais métodos de pagamento são aceitos?",
    a: PROMOCAO_30_DIAS_ATIVA ? "Pix e cartão de crédito. O cartão renova sozinho e tem 30 dias grátis na primeira assinatura. O Pix é pago a cada 30 dias, sem trial e sem renovação automática." : "Pix e cartão de crédito. O cartão renova sozinho, mensal ou anual, e você cancela quando quiser. O Pix é pago a cada 30 dias, sem renovação automática.",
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
        {kind === "exam" && (
          <>
            <div className="pf-landing-phone-top"><span>⏰ faltam 3 dias</span><span>🔥 4</span></div>
            <p className="pf-landing-phone-kicker">prova chegando</p>
            <div className="pf-landing-progress"><span style={{ width: "72%" }} /></div>
            <div className="pf-landing-question">revisão de hoje: o que mais cai na prova</div>
            <div className="pf-landing-option is-selected">revisar meus erros ✓</div>
            <div className="pf-landing-option">simulado rápido</div>
            <PasseiCharacter variant="celebrate" bodyColor="#58cc02" className="pf-landing-character pf-landing-character-main" label="" />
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
  const [mostrarTodosDepoimentos, setMostrarTodosDepoimentos] = useState(false);
  const startTo = user ? "/quizzes" : "/register";
  const annualTo = user ? "/subscription?plano=premium-anual" : "/register?plano=premium-anual";   const monthlyTo = user ? "/subscription?plano=premium-mensal" : "/register?plano=premium-mensal";

  return (
    <div className="pf-landing">
      
      <section className="pf-landing-section pf-landing-hero">
        <div className="pf-landing-section-inner">
          <h1 className="pf-landing-title">a prova está chegando?</h1>
          <p className="pf-landing-text">Foto ou PDF da prova, tema ou link da aula no YouTube viram quiz, flashcards e Estudo Inteligente pra você treinar, revisar os erros e fixar de verdade.</p>
          <PhoneScene kind="exam" />
        </div>
      </section>

      <EntradaLanding />

      <section className="pf-landing-section pf-landing-compact">
        <div className="pf-landing-section-inner pf-landing-wide">
          <h2 className="pf-landing-title">estude com a turma, sem estudar sozinho</h2>
          <div className="pf-landing-compact-grid">
            <article className="pf-landing-compact-card">
              <h3>Treine um pouquinho por dia</h3>
              <p>Com a sua turma junto, sem aquela tela chata de banco gigante.</p>
            </article>
            <article className="pf-landing-compact-card">
              <h3>a prova da turma vira treino</h3>
              <p>Questões da matéria viram quiz rápido, com explicação na hora e revisão do que você errou. Foto ou PDF da prova entra para conferência e vira treino para você e para a turma.</p>
            </article>
            <article className="pf-landing-compact-card">
              <h3>Desafie um colega da sua turma</h3>
              <p>Vocês respondem as mesmas questões ao mesmo tempo, quem acertar mais e mais rápido ganha. Perdeu? Pede revanche. Travou numa questão? Pergunta pra turma, de graça.</p>
            </article>
          </div>
          <a href="#testar" className="pf-landing-start-button">Testar com meu material</a>
        </div>
      </section>

      <section className="pf-landing-section" id="planos">
        <span id="como-funciona" aria-hidden="true" />
        <div className="pf-landing-section-inner pf-landing-wide">
          <h2 className="pf-landing-title">comece agora</h2>
          <p className="pf-landing-text">{PROMOCAO_30_DIAS_ATIVA ? "Volta às aulas: 30 dias grátis no cartão na primeira assinatura. Pix continua no mensal, sem trial." : "Comece grátis e assine quando quiser. No cartão renova sozinho; no Pix você paga a cada 30 dias."}</p>
          <div className="pf-landing-plans">
            <article className="pf-landing-plan pf-landing-plan-free">
              <h3>grátis</h3>
              <p className="pf-landing-plan-sub">Para criar e desafiar</p>
              <p className="pf-landing-price">R$ 0<span>/mês</span></p>
              <ul className="pf-landing-benefits">
                <li><Check /> Criar quiz, flashcards e Estudo Inteligente com seu material</li>
                <li><Check /> Perguntas grátis pra turma</li>
                <li><Check /> Duelo com um colega</li>
                <li><Check /> Duda pra tirar dúvida da questão que você errou</li>
                <li><Check /> Mandar prova da sua turma</li>
              </ul>
              <Link to={startTo} onClick={() => trackEvent("cta_start_click", { plano: "gratis" })} className="pf-landing-start-button pf-landing-plan-button-outline">COMEÇAR GRÁTIS</Link>
            </article>
            <article className="pf-landing-plan pf-landing-plan-featured">
              <span className="pf-landing-plan-badge">metade do preço</span>
              <h3>premium anual</h3>
              <p className="pf-landing-plan-sub">{PROMOCAO_30_DIAS_ATIVA ? "30 dias grátis no cartão · cancele quando quiser" : "No cartão · cancele quando quiser"}</p>
              <p className="pf-landing-price">R$ 9,90<span>/mês</span></p>
              <p className="pf-landing-plan-note"><span>Total: R$ 118,80/ano</span><span>Economia de R$ 120,00</span></p>
              <p className="pf-landing-plan-fine">{PROMOCAO_30_DIAS_ATIVA ? "Sem cobrança hoje. Depois dos 30 dias, R$ 118,80/ano se não cancelar." : "R$ 118,80/ano no cartão, renova sozinho se não cancelar."}</p>
              <ul className="pf-landing-benefits">
                <li><Check /> Tudo do grátis</li>
                <li><Check /> Provas da turma na Comunidade</li>
                <li><Check /> Duelo nas provas da Comunidade</li>
                <li><Check /> Mais IA pra criar com seu material</li>
                <li><Check /> Revisão dos seus erros</li>
                <li><Check /> Sem pagar Pix todo mês</li>
              </ul>
              <Link to={annualTo} onClick={() => trackEvent("cta_start_click", { plano: "anual" })} className="pf-landing-start-button">ASSINAR ANUAL</Link>
            </article>
            <article className="pf-landing-plan pf-landing-plan-monthly">
              <h3>premium mensal</h3>
              <p className="pf-landing-plan-sub">{PROMOCAO_30_DIAS_ATIVA ? "30 dias grátis no cartão · Pix sem trial" : "Pix ou cartão · cancele quando quiser"}</p>
              <p className="pf-landing-price">R$ 19,90<span>/mês</span></p>
              <p className="pf-landing-plan-fine">R$ 238,80 em 12 meses</p>
              <ul className="pf-landing-benefits">
                <li><Check /> Tudo do grátis</li>
                <li><Check /> Provas da turma na Comunidade</li>
                <li><Check /> Duelo nas provas da Comunidade</li>
                <li><Check /> Mais IA pra criar com seu material</li>
                <li><Check /> Revisão dos seus erros</li>
              </ul>
              <Link to={monthlyTo} onClick={() => trackEvent("cta_start_click", { plano: "mensal" })} className="pf-landing-start-button">ASSINAR MENSAL</Link>
            </article>
          </div>
          <div className="pf-landing-trust pf-landing-plans-trust">
            <span><CreditCard /> Pix e cartão</span>
            <span><ShieldCheck /> Pagamento seguro</span>
            <span><XCircle /> Cancele quando quiser</span>
          </div>
        </div>
      </section>

      

      <section className="pf-landing-section">
        <div className="pf-landing-section-inner pf-landing-wide pf-landing-testimonials-wide">
          <h2 className="pf-landing-title">depoimentos</h2>
          <p className="pf-landing-text">Quem estuda com o Passei Fácil conta como foi.</p>
          <div className="pf-landing-testimonials">
            {(mostrarTodosDepoimentos ? testimonials : testimonials.slice(0, 3)).map((item, index) => (
              <article key={item.name} className="pf-landing-testimonial">
                <div className="pf-landing-testimonial-head">
                  <PasseiAvatarDrawing option={PASSEI_AVATARS[index % PASSEI_AVATARS.length]} className="h-14 w-14 shrink-0 rounded-full" label={item.name} />
                  <div>
                    <span aria-hidden="true">“</span>
                    <strong>{item.name}</strong>
                  </div>
                </div>
                <p>{item.text}</p>
              </article>
            ))}
          </div>
          <button type="button" className="pf-landing-secondary-button pf-landing-ver-mais" onClick={() => setMostrarTodosDepoimentos((v) => !v)}>
            {mostrarTodosDepoimentos ? "Ver menos depoimentos" : "Ver mais depoimentos"}
          </button>
        </div>
      </section>

      <section className="pf-landing-section" id="faq">
        <div className="pf-landing-section-inner">
          <h2 className="pf-landing-title">perguntas frequentes</h2>
          <div className="pf-landing-faqs">
            {faqs.map((item) => (
              <details key={item.q} className="pf-landing-faq">
                <summary>{item.q}</summary>
                <p>{item.a}</p>
              </details>
            ))}
          </div>
                  </div>
      </section>

      <footer className="pf-landing-footer">
        <div>
          <span className="pf-landing-footer-logo"><img src="/logo-nunito.svg" alt="Passei Fácil" /></span>
          <p>Com Passei Fácil você passa fácil.</p>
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
