import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Brain, FileUp, HelpCircle, Layers, Play, Sparkles, X } from "lucide-react";
import { ehLinkYoutube, formatoMinuto, linkTrechoYoutube } from "@/lib/youtube";
import Flashcards from "@/components/Flashcards";
import SmartStudyPlayer from "@/components/SmartStudy/SmartStudyPlayer";
import type { SmartItem, SmartTopic } from "@/lib/smartStudy";
import { supabase } from "@/integrations/supabase/client";
import { trackEvent } from "@/lib/analytics";
import GeracaoEtapas from "@/components/GeracaoEtapas";
import EscolherArquivo from "@/components/EscolherArquivo";

// Teste grátis sem cadastro: poucas gerações por aparelho.
// Depois do limite, pede cadastro e o plano grátis continua.
const LIMITE_TESTES = 2;
const CHAVE_TESTES = "pf-landing-testes-gratis";

type Questao = { statement: string; options: string[]; correct_index: number; explanation?: string; source_start_seconds?: number | null };

export default function EntradaLanding() {
  const [texto, setTexto] = useState("");
  const [arquivo, setArquivo] = useState<{ name: string; type: string; dataUrl: string } | null>(null);
  const [arrastando, setArrastando] = useState(false);
  const [gerando, setGerando] = useState(false);
  const [erro, setErro] = useState("");
  const [erroGeracao, setErroGeracao] = useState(false);
  const [questoes, setQuestoes] = useState<Questao[]>([]);
  const [respostas, setRespostas] = useState<Record<number, number>>({});
  const [modo, setModo] = useState<"quiz" | "simulado" | "flashcards" | "smart_study">("quiz");
  const [smartItems, setSmartItems] = useState<SmartItem[]>([]);
  const [smartTopics, setSmartTopics] = useState<SmartTopic[]>([]);
  const [segundos, setSegundos] = useState(0);
  const [youtubeInfo, setYoutubeInfo] = useState<{ title: string; channel: string; url: string; truncated?: boolean; warning?: string } | null>(null);
  const [youtubeErro, setYoutubeErro] = useState("");
  const [testesUsados, setTestesUsados] = useState(() => Number(localStorage.getItem(CHAVE_TESTES) || 0));

  useEffect(() => {
    if (modo !== "simulado" || questoes.length === 0) return;
    const id = setInterval(() => setSegundos((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [modo, questoes.length]);

  // Link do YouTube: identifica e confere a legenda antes de
  // gerar, sem gastar geração grátis quando não há legenda.
  useEffect(() => {
    if (!ehLinkYoutube(texto) || arquivo) {
      setYoutubeInfo(null);
      setYoutubeErro("");
      return;
    }
    let cancelado = false;
    const timer = setTimeout(async () => {
      try {
        const { data, error } = await supabase.functions.invoke("generate-question", {
          body: { content: texto.trim(), contentType: "youtube", action: "youtube_preview" },
        });
        if (cancelado) return;
        if (error) {
          let mensagem = (data as { error?: string })?.error || "";
          try {
            const ctx = (error as any)?.context;
            const parsed = ctx?.clone ? await ctx.clone().json() : null;
            mensagem = parsed?.error || mensagem;
          } catch { /* mantém */ }
          throw new Error(mensagem || "Não consegui ler a legenda desse vídeo.");
        }
        setYoutubeInfo((data as { youtube?: any })?.youtube || null);
        setYoutubeErro("");
      } catch (e) {
        if (!cancelado) {
          setYoutubeInfo(null);
          setYoutubeErro(e instanceof Error ? e.message : "Não consegui ler a legenda desse vídeo.");
        }
      }
    }, 600);
    return () => { cancelado = true; clearTimeout(timer); };
  }, [texto, arquivo]);

  const pegarArquivo = (file: File | undefined) => {
    if (!file) return;
    const ok = file.type.startsWith("image/") || file.type === "application/pdf";
    if (!ok || file.size > 10 * 1024 * 1024) {
      setErro("Foto ou PDF de até 10 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setArquivo({ name: file.name, type: file.type, dataUrl: String(reader.result) });
    reader.readAsDataURL(file);
  };

  const gerar = async (destino: "quiz" | "simulado" | "flashcards" | "smart_study") => {
    if (!texto.trim() && !arquivo) {
      setErro("Manda uma foto da prova, escreve o tema ou cola o link da aula no YouTube.");
      return;
    }
    if (testesUsados >= LIMITE_TESTES) {
      // Antes jogava direto para /register sem dizer nada (e com a
      // rolagem herdada da landing). Agora explica aqui mesmo e a
      // pessoa escolhe criar a conta.
      setErroGeracao(false);
      setErro("Suas gerações grátis sem cadastro acabaram. Cria a conta grátis pra continuar gerando com o seu material, sem cartão.");
      return;
    }
    if (!arquivo && ehLinkYoutube(texto) && youtubeErro) {
      setErro(youtubeErro);
      return;
    }
    setErro("");
    setErroGeracao(false);
    trackEvent("miniquiz_start", { destino });
    setGerando(true);
    setModo(destino);
    setSegundos(0);
    try {
      const { data, error } = await supabase.functions.invoke("generate-question", {
        body: {
          content: arquivo ? arquivo.dataUrl : texto.trim(),
          contentType: arquivo ? (arquivo.type === "application/pdf" ? "pdf" : "image") : ehLinkYoutube(texto) ? "youtube" : "text",
          count: destino === "smart_study" ? 8 : 5,
          mode: "batch",
          context: "landing_test",
          purpose: destino === "flashcards" ? "flashcards" : destino === "smart_study" ? "smart_study" : undefined,
          smartStudy: destino === "smart_study" ? { action: "create" } : undefined,
        },
      });
      if (error) throw new Error((data as { error?: string })?.error || error.message);
      if (destino === "smart_study") {
        const itens = ((data as { smart_items?: SmartItem[] })?.smart_items || []).map((item, i) => ({
          ...item,
          id: item.id || `landing-smart-${i}`,
        }));
        if (!itens.length) throw new Error("Não consegui gerar agora. Tenta de novo.");
        const usadosSmart = testesUsados + 1;
        localStorage.setItem(CHAVE_TESTES, String(usadosSmart));
        setTestesUsados(usadosSmart);
        trackEvent("miniquiz_complete", { destino, questoes: itens.length });
        setSmartItems(itens);
        setSmartTopics(((data as { topics?: SmartTopic[] })?.topics || []) as SmartTopic[]);
        setQuestoes([]);
        return;
      }
      const lista = (data as { questions?: Questao[] })?.questions || [];
      const yt = (data as { youtube?: any })?.youtube;
      if (yt) setYoutubeInfo(yt);
      if (!lista.length) throw new Error("Não consegui gerar agora. Tenta de novo.");
      const usados = testesUsados + 1;
      localStorage.setItem(CHAVE_TESTES, String(usados));
      setTestesUsados(usados);
      trackEvent("miniquiz_complete", { destino, questoes: lista.length });
      setQuestoes(lista);
      setRespostas({});
    } catch (e) {
      setErroGeracao(true);
      setErro("Não deu para gerar agora. Tenta de novo em instantes.");
    } finally {
      setGerando(false);
    }
  };

  const acertos = questoes.filter((q, i) => respostas[i] === q.correct_index).length;
  const respondeuTudo = questoes.length > 0 && Object.keys(respostas).length === questoes.length;

  return (
    <section className="pf-landing-section" id="testar">
      <div className="pf-landing-section-inner pf-landing-wide">
        <h2 className="pf-landing-title">testa com o seu material</h2>
        <p className="pf-landing-text">
          Manda a foto ou o PDF do seu material, escreve o tema ou cola o link da aula no YouTube. Sem cadastro, algumas gerações grátis pra você ver virar quiz na hora.
        </p>

        <div className="mx-auto mt-6 grid max-w-2xl gap-4 rounded-[2rem] border-2 border-dashed border-green-300 bg-white p-5 text-left">
          {arquivo ? (
            <div
              onDragOver={(e) => { e.preventDefault(); setArrastando(true); }}
              onDragLeave={() => setArrastando(false)}
              onDrop={(e) => { e.preventDefault(); setArrastando(false); pegarArquivo(e.dataTransfer.files?.[0]); }}
              className={`flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-4 py-3.5 text-center transition-colors ${arrastando ? "border-[#58cc02] bg-[#D7FFB8]" : "border-green-300 bg-green-50"}`}
            >
              <FileUp className="h-7 w-7 text-[#58cc02]" />
              <span className="max-w-full truncate text-sm font-extrabold text-green-800">{arquivo.name}</span>
              <span className="text-xs font-semibold text-gray-500">Arquivo pronto. Agora escolhe o que ele vira aqui embaixo.</span>
              <div className="mt-1 flex items-center gap-2">
                <EscolherArquivo accept="image/*,application/pdf" ariaLabel="Trocar foto ou PDF da prova" onFile={pegarArquivo} className="cursor-pointer rounded-full border-2 border-green-300 bg-white px-3.5 py-1.5 text-xs font-extrabold text-[#46a302] hover:bg-[#D7FFB8]">Trocar arquivo</EscolherArquivo>
                <button type="button" aria-label="Tirar arquivo" onClick={() => setArquivo(null)} className="rounded-full border-2 border-green-300 bg-white p-1.5 text-green-700 hover:bg-green-100">
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          ) : (
            <EscolherArquivo accept="image/*,application/pdf" ariaLabel="Escolher foto ou PDF da prova" onFile={pegarArquivo}
              onDragOver={(e) => { e.preventDefault(); setArrastando(true); }}
              onDragLeave={() => setArrastando(false)}
              onDrop={(e) => { e.preventDefault(); setArrastando(false); pegarArquivo(e.dataTransfer.files?.[0]); }}
              className={`flex cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed px-4 py-3.5 text-center transition-colors ${arrastando ? "border-[#58cc02] bg-[#D7FFB8]" : "border-[#e5e5e5] hover:bg-gray-50"}`}
            >
              <FileUp className="h-7 w-7 text-[#58cc02]" />
              <span className="text-sm font-extrabold text-[#46a302]">Arrastar e soltar ou escolher arquivo</span>
              <span className="text-xs font-semibold text-gray-400">Foto ou PDF da prova, até 10 MB</span>
            </EscolherArquivo>
          )}

          <textarea value={texto} onChange={(e) => setTexto(e.target.value)}
            placeholder="Escreve o tema ou cola o link da aula" aria-label="Tema ou dúvida"
            className="h-20 w-full rounded-2xl border-2 border-[#e5e5e5] p-3 font-semibold text-gray-700 outline-none transition-colors placeholder:font-semibold placeholder:text-gray-400 focus:border-[#58cc02]" />

          {!arquivo && ehLinkYoutube(texto) && (youtubeErro || youtubeInfo) && (
            <div className={`rounded-2xl border-2 p-3 text-sm font-semibold ${youtubeErro ? "border-red-200 bg-red-50 text-red-700" : "border-green-200 bg-green-50 text-green-800"}`}>
              {youtubeErro || <>Vídeo identificado: <strong>{youtubeInfo?.title}</strong>{youtubeInfo?.channel ? <> · {youtubeInfo.channel}</> : null}. Legenda pronta.{youtubeInfo?.warning ? ` ${youtubeInfo.warning}` : youtubeInfo?.truncated ? " Aula longa: vamos usar trechos dela inteira." : ""}</>}
            </div>
          )}
          {erro && !erroGeracao && (
            <div>
              <p className="text-sm font-bold text-red-600" role="alert">{erro}</p>
              {testesUsados >= LIMITE_TESTES && (
                <Link to="/register" className="pf-type-button mt-3 inline-flex h-12 items-center rounded-2xl bg-[#58cc02] px-6 text-sm text-white shadow-[0_4px_0_#46a302]">Criar conta grátis</Link>
              )}
            </div>
          )}
          <GeracaoEtapas ativo={gerando} erro={erroGeracao ? erro : ""} onTentarDeNovo={() => gerar(modo)} />

          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
            {([
              { destino: "quiz" as const, rotulo: "Quiz", Icone: Sparkles, principal: true },
              { destino: "flashcards" as const, rotulo: "Flashcards", Icone: Layers, principal: false },
              { destino: "smart_study" as const, rotulo: "Estudo Inteligente", Icone: Brain, principal: false },
            ]).map(({ destino, rotulo, Icone, principal }) => (
              <button
                key={destino}
                type="button"
                disabled={gerando}
                onClick={() => gerar(destino)}
                className={`pf-type-button flex h-12 min-w-0 flex-1 items-center justify-center whitespace-nowrap rounded-2xl px-2 py-2 text-[13px] disabled:opacity-60 sm:px-3 sm:text-sm ${
                  principal
                    ? "bg-[#58cc02] text-white shadow-[0_4px_0_#46a302] hover:bg-[#61e002]"
                    : destino === "smart_study"
                      ? "border-2 border-[#E9D5FF] text-[#9333EA] shadow-[0_4px_0_#E9D5FF] hover:bg-[#FAF5FF]"
                      : "border-2 border-[#e5e5e5] text-[#46a302] shadow-[0_4px_0_#e5e5e5] hover:bg-[#D7FFB8]"
                }`}
              >
                <span className="flex items-center justify-center gap-1.5 text-center font-black leading-tight">
                  <Icone className="h-4 w-4 shrink-0" />
                  {gerando && modo === destino ? "Gerando..." : rotulo}
                </span>
              </button>
            ))}
            <Link to="/register" className="pf-type-button flex h-12 min-w-0 flex-1 items-center justify-center whitespace-nowrap rounded-2xl border-2 border-[#e5e5e5] px-2 py-2 text-[13px] text-[#46a302] shadow-[0_4px_0_#e5e5e5] hover:bg-[#D7FFB8] sm:px-3 sm:text-sm">
              <span className="flex items-center justify-center gap-1.5 text-center font-black leading-tight">
                <HelpCircle className="h-4 w-4 shrink-0" /> Faça uma pergunta
              </span>
            </Link>
          </div>
          {smartItems.length > 0 && modo === "smart_study" && (
            <div className="rounded-[2rem] border-2 border-[#E9D5FF] bg-white p-3 sm:p-4">
              <SmartStudyPlayer
                title="Estudo Inteligente"
                topics={smartTopics}
                items={smartItems}
                sourceUrl={youtubeInfo?.url || null}
                demo
              />
              <div className="mt-4 text-center">
                <Link to="/register" className="pf-type-button inline-flex h-12 items-center rounded-2xl bg-[#58cc02] px-6 text-sm text-white shadow-[0_4px_0_#46a302]">
                  Criar conta grátis e salvar o progresso
                </Link>
              </div>
            </div>
          )}

          {questoes.length > 0 && modo === "flashcards" && (
            <Flashcards cards={questoes.map((q) => ({ ...q, source_url: youtubeInfo?.url || null }))} />
          )}

          {questoes.length > 0 && modo !== "flashcards" && (
            <div className="grid gap-4">
              {modo === "simulado" && (
                <p className="text-center text-sm font-extrabold text-[#46a302]">
                  Simulado · {String(Math.floor(segundos / 60)).padStart(2, "0")}:{String(segundos % 60).padStart(2, "0")}
                </p>
              )}
              {questoes.map((q, i) => (
                <div key={i} className="rounded-2xl border-2 border-[#e5e5e5] p-4">
                  <p className="font-bold text-[#3c3c3c]">{i + 1}. {q.statement}</p>
                  <div className="mt-3 grid gap-2">
                    {q.options.map((op, j) => {
                      const escolhida = respostas[i] === j;
                      const certa = j === q.correct_index;
                      const mostrar = respostas[i] !== undefined;
                      return (
                        <button key={j} type="button" disabled={mostrar}
                          onClick={() => setRespostas((r) => ({ ...r, [i]: j }))}
                          className={`rounded-xl border-2 px-3 py-2 text-left font-semibold ${
                            mostrar && certa ? "border-[#58cc02] bg-[#D7FFB8] text-green-900"
                            : mostrar && escolhida ? "border-red-300 bg-red-50 text-red-800"
                            : "border-[#e5e5e5] text-gray-700 hover:bg-gray-50"}`}>
                          {op}
                        </button>
                      );
                    })}
                  </div>
                  {respostas[i] !== undefined && q.explanation && (
                    <p className="mt-2 text-sm font-semibold text-gray-500">{q.explanation}</p>
                  )}
                  {respostas[i] !== undefined && youtubeInfo?.url && (
                    <a href={linkTrechoYoutube(youtubeInfo.url, q.source_start_seconds)} target="_blank" rel="noreferrer"
                      className="mt-2 inline-flex items-center gap-1.5 rounded-full border-2 border-[#e5e5e5] px-3 py-1 text-xs font-extrabold text-[#46a302] hover:bg-[#D7FFB8]">
                      <Play className="h-3.5 w-3.5" /> Ver no vídeo · {formatoMinuto(q.source_start_seconds)}
                    </a>
                  )}
                </div>
              ))}
              {respondeuTudo && (
                <div className="rounded-2xl bg-[#D7FFB8] p-4 text-center">
                  <p className="font-extrabold text-green-900">Você acertou {acertos} de {questoes.length}</p>
                  <p className="mt-1 text-sm font-semibold text-green-800">
                    {testesUsados >= LIMITE_TESTES
                      ? "Suas gerações grátis acabaram. Cria a conta grátis pra continuar."
                      : "Gostou? Cria a conta grátis pra salvar e continuar."}
                  </p>
                  <Link to="/register" className="pf-type-button mt-3 inline-flex h-12 items-center rounded-2xl bg-[#58cc02] px-6 text-sm text-white shadow-[0_4px_0_#46a302]">
                    Criar conta grátis
                  </Link>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
