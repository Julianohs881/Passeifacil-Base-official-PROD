import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import "https://deno.land/x/xhr@0.1.0/mod.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

// Mesma IA no Criar com IA e no Mandar questão (foto e texto).
const AI_MODEL = Deno.env.get("AI_MODEL") || "gpt-6-luna";
const AI_FREE_MONTHLY_LIMIT = 100;
const AI_PREMIUM_MONTHLY_LIMIT = 300;

class HttpError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

// Erro de geracao para o aluno (29/12/2026, Juliano): resposta
// da IA com JSON quebrado nunca chega crua na tela. O detalhe
// tecnico fica no log do servidor; o aluno ve so a frase simples.
const FRIENDLY_GENERATION_ERROR = "Não deu para gerar agora. Tenta de novo em instantes.";

class BrokenAiJsonError extends Error {
  constructor() {
    super("resposta_ia_json_quebrado");
  }
}

function isBrokenAiJson(error: unknown): boolean {
  return error instanceof BrokenAiJsonError ||
    String((error as Error)?.message || "").includes("resposta_ia_json_quebrado");
}

const JSON_CORRECTION_RULE = "CORREÇÃO: a tentativa anterior voltou com a estrutura quebrada e foi descartada. Refaça tudo do zero e retorne APENAS JSON válido, sem markdown, sem comentário e sem texto fora do JSON. Escape aspas dentro dos textos e não use quebra de linha solta dentro de texto; para separar tópicos use \\n dentro da string.";

// So mensagem conhecida e simples chega ao aluno. Qualquer erro
// tecnico (JSON, parse, API, banco, validacao interna) vira a
// frase simples; o original ja foi para o console.error.
function friendlyErrorMessage(error: unknown): string {
  const message = String((error as Error)?.message || "").trim();
  const known = [
    /^login necessario$/,
    /^A IA deste mês acabou\./,
    /^Este uso da IA é Premium\./,
    /^Esse vídeo /,
    /^A legenda desse vídeo /,
    /^Esse link não parece do YouTube\./,
    /^Não consegui pegar a legenda/,
    /^Estudo Inteligente não encontrado\.$/,
    /^Quiz do Estudo Inteligente não encontrado\.$/,
    /^Não deu para salvar o Estudo Inteligente agora\.$/,
    /^Não deu para gerar/,
    /^Não deu para montar o Estudo Inteligente agora\./,
    /^Não consegui ler este PDF\./,
    /^O modo selecionado deve solicitar/,
    /^PDF de conteúdo permite gerar apenas/,
    /^Teste grátis gera um lote por vez$/,
    /^Nenhum conteúdo fornecido$/,
    /^Não foi possível extrair texto do conteúdo fornecido$/,
    /^Falha ao extrair texto da imagem$/,
  ];
  if (message && known.some((pattern) => pattern.test(message))) return message;
  return FRIENDLY_GENERATION_ERROR;
}

interface AIQuota {
  reservation_id: string | null;
  is_admin: boolean;
  used: number;
  remaining: number;
  limit: number;
  is_free_trial?: boolean;
}

// Teto mensal de IA conferido no servidor, antes de gastar token:
// a RPC reserva a cota de forma atômica (admin ilimitado, Premium
// tem mais IA, grátis cria quiz com IA com teto escondido) e o
// acerto devolve o que não foi gerado. Mensagem ao aluno sem
// anunciar quantidade do grátis.
async function callQuotaRpc(req: Request, name: string, body: Record<string, unknown>) {
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const authorization = req.headers.get("Authorization") || "";
  if (!supabaseUrl || !anonKey) {
    throw new HttpError("IA indisponível: configuração do servidor incompleta.", 500);
  }
  if (!authorization.toLowerCase().startsWith("bearer ")) {
    throw new HttpError("login necessario", 401);
  }
  const response = await fetch(`${supabaseUrl}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: anonKey,
      Authorization: authorization,
    },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const message = String(data?.message || data?.hint || "Não deu para conferir o limite de IA.");
    if (/limite_ia_mes|limite_ia_50_mes|teste_gratis_ia_esgotado|teste_gratis_ia_10_por_quiz/.test(message)) {
      throw new HttpError(
        "A IA deste mês acabou. Renova no dia 1º. Premium libera mais IA.",
        429,
      );
    }
    if (/premium necessario/.test(message)) {
      throw new HttpError("Este uso da IA é Premium. Criar quiz com IA continua grátis.", 403);
    }
    if (/login necessario/.test(message)) throw new HttpError("login necessario", 401);
    console.error("quota rpc error:", message);
    throw new HttpError(friendlyErrorMessage(new Error(message)), response.status >= 400 && response.status < 500 ? response.status : 500);
  }
  return Array.isArray(data) ? data[0] : data;
}

async function reserveAIQuota(req: Request, count: number, context: string, quizId: string | null): Promise<AIQuota> {
  const row = await callQuotaRpc(req, "reserve_ai_question_quota", { p_count: count, p_context: context, p_quiz_id: quizId });
  return {
    reservation_id: row?.reservation_id || null,
    is_admin: Boolean(row?.is_admin),
    used: Number(row?.used || 0),
    remaining: Number(row?.remaining ?? AI_FREE_MONTHLY_LIMIT),
    limit: Number(row?.limit || AI_FREE_MONTHLY_LIMIT),
    is_free_trial: Boolean(row?.is_free_trial),
  };
}

async function settleAIQuota(req: Request, quota: AIQuota | null, actualCount: number) {
  if (!quota?.reservation_id) return quota;
  try {
    const row = await callQuotaRpc(req, "settle_ai_question_quota", {
      p_reservation_id: quota.reservation_id,
      p_actual_count: actualCount,
    });
    return {
      ...quota,
      used: Number(row?.used ?? quota.used),
      remaining: Number(row?.remaining ?? quota.remaining),
      is_free_trial: Boolean(row?.is_free_trial ?? quota.is_free_trial),
    };
  } catch (error) {
    // A reserva já contou no teto; falhar o acerto nunca libera uso
    // além do limite, só pode contar questão não gerada neste mês.
    console.error("settle_ai_question_quota falhou:", error);
    return quota;
  }
}


// Registro de custo de IA para o painel do dono: chamada, tokens
// e custo estimado pelo preco configurado no servidor
// (AI_COST_INPUT_USD_PER_1M_TOKENS /
// AI_COST_OUTPUT_USD_PER_1M_TOKENS). Sem preco configurado, custo
// 0 e nada de preco inventado. Falhar aqui nunca quebra a geracao.
function userIdFromRequest(req: Request): string | null {
  try {
    const token = (req.headers.get("Authorization") || "")
      .replace(/^Bearer\s+/i, "");
    const payload = JSON.parse(
      atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))
    );
    return typeof payload?.sub === "string" ? payload.sub : null;
  } catch {
    return null;
  }
}

async function logAiUsage(input: {
  userId: string | null;
  promptTokens: number;
  completionTokens: number;
}) {
  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceKey) return;
    const inputPrice = Number(Deno.env.get("AI_COST_INPUT_USD_PER_1M_TOKENS") || 0);
    const outputPrice = Number(Deno.env.get("AI_COST_OUTPUT_USD_PER_1M_TOKENS") || 0);
    const cost = (input.promptTokens / 1_000_000) * inputPrice +
      (input.completionTokens / 1_000_000) * outputPrice;
    await fetch(`${supabaseUrl}/rest/v1/ai_usage_log`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        Prefer: "return=minimal",
      },
      body: JSON.stringify({
        user_id: input.userId,
        source: "geracao",
        model: AI_MODEL,
        prompt_tokens: input.promptTokens,
        completion_tokens: input.completionTokens,
        estimated_cost_usd: Number(cost.toFixed(6)),
        cached: false,
      }),
    });
  } catch (error) {
    console.error("registro de custo da geracao falhou:", error);
  }
}


// ============================================================
// YOUTUBE SÓ PELA LEGENDA (29/12/2026, ideia do Juliano)
// Aula ao vivo muitas vezes fica no YouTube: aluno cola o link
// e o quiz/flashcards nascem da legenda pública, com o minuto
// de cada trecho. Sem baixar vídeo, sem transcrever áudio e
// sem gastar IA quando não há legenda utilizável.
// ============================================================
interface YoutubeSource {
  videoId: string;
  title: string;
  channel: string;
  url: string;
  language: string;
  truncated: boolean;
  text: string;
}

function youtubeVideoId(input: string): string | null {
  const texto = input.trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(texto)) return texto;
  try {
    const url = new URL(texto);
    const host = url.hostname.replace(/^www\.|^m\./, "");
    if (host === "youtu.be") {
      const id = url.pathname.split("/").filter(Boolean)[0] || "";
      return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host === "youtube.com" || host === "youtube-nocookie.com") {
      const v = url.searchParams.get("v") || "";
      if (/^[A-Za-z0-9_-]{11}$/.test(v)) return v;
      const partes = url.pathname.split("/").filter(Boolean);
      if (["live", "shorts", "embed", "v"].includes(partes[0] || "") && /^[A-Za-z0-9_-]{11}$/.test(partes[1] || "")) return partes[1];
    }
  } catch { /* link inválido cai no erro simples */ }
  return null;
}

function formatoMinuto(segundos: number) {
  const total = Math.max(0, Math.floor(segundos));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`
    : `${m}:${String(sec).padStart(2, "0")}`;
}


function parseLegenda(legendaTexto: string): { start: number; text: string }[] {
  let trechos: { start: number; text: string }[] = [];
  try {
    const dados = JSON.parse(legendaTexto);
    const eventos = Array.isArray(dados?.events) ? dados.events : [];
    trechos = eventos.map((evento: any) => ({
      start: Math.floor(Number(evento?.tStartMs || 0) / 1000),
      text: Array.isArray(evento?.segs)
        ? evento.segs.map((seg: any) => String(seg?.utf8 || "")).join("").replace(/\s+/g, " ").trim()
        : "",
    })).filter((trecho: any) => trecho.text);
    if (trechos.length) return trechos;
  } catch { /* XML ou VTT abaixo */ }
  const decodificar = (texto: string) => texto
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/\s+/g, " ").trim();
  for (const match of legendaTexto.matchAll(/<p\s+t="(\d+)"[^>]*>([\s\S]*?)<\/p>/g)) {
    const text = decodificar(match[2]);
    if (text) trechos.push({ start: Math.floor(Number(match[1]) / 1000), text });
  }
  if (trechos.length) return trechos;
  for (const match of legendaTexto.matchAll(/<text\s+start="([\d.]+)"[^>]*>([\s\S]*?)<\/text>/g)) {
    const text = decodificar(match[2]);
    if (text) trechos.push({ start: Math.floor(Number(match[1])), text });
  }
  if (trechos.length) return trechos;
  // TTML do Piped: <p begin="00:01:23.456" ...> ou begin="83.456s".
  for (const match of legendaTexto.matchAll(/<p[^>]*begin="([\d:.]+)s?"[^>]*>([\s\S]*?)<\/p>/g)) {
    const partes = match[1].split(":").map(Number);
    const start = partes.length === 3 ? partes[0] * 3600 + partes[1] * 60 + partes[2]
      : partes.length === 2 ? partes[0] * 60 + partes[1] : partes[0];
    const text = decodificar(match[2]);
    if (text) trechos.push({ start: Math.floor(start), text });
  }
  if (trechos.length) return trechos;
  // WebVTT e SRT: aceita MM:SS.mmm e HH:MM:SS,mmm, com ou sem
  // número do bloco e ajustes depois da seta.
  for (const match of legendaTexto.matchAll(/(?:(\d{1,2}):)?(\d{1,2}):(\d{2})[.,]\d+\s+-->\s+[^\n]+\n([\s\S]*?)(?=\n\s*\n|\n(?:\d+\s*\n)?(?:\d{1,2}:)?\d{1,2}:\d{2}[.,]\d+\s+-->|$)/g)) {
    const text = decodificar(match[4]);
    if (text) trechos.push({ start: Number(match[1] || 0) * 3600 + Number(match[2]) * 60 + Number(match[3]), text });
  }
  return trechos;
}

function pontuarLegenda(lang: string, manual: boolean) {
  const l = lang.toLowerCase();
  if (l === "pt-br" || l === "pt") return manual ? 0 : 1;
  if (l.startsWith("pt")) return manual ? 2 : 3;
  return manual ? 4 : 5;
}

function legendaUtil(trechos: { start: number; text: string }[]) {
  return trechos.length > 0 && trechos.map((t) => t.text).join(" ").length >= 200;
}

// Reserva quando o YouTube bloqueia o IP do servidor: instâncias
// públicas do Invidious e do Piped entregam a mesma legenda.
// Só legenda, sem vídeo e sem áudio. Tenta as instâncias em
// paralelo e todas as faixas de cada uma, português manual
// primeiro, automática depois, outra língua por último (a IA
// gera em português a partir dela).
//
// Conferido em 30/12/2026: das instâncias conhecidas, só
// yt.chocolatemoo53.com (Invidious) entregou a legenda dos
// vídeos testados; as outras estavam fora, bloqueadas ou
// penduradas. Por isso cada instância tem prazo próprio: uma
// pendurada não segura a tentativa inteira, e a lista mantém
// as que responderam de alguma forma, para o dia em que
// voltarem.
async function legendaReserva(videoId: string): Promise<{ trechos: { start: number; text: string }[]; language: string }> {
  // Timeout por chamada, nunca um sinal só para todas: com sinal
  // compartilhado, o prazo contava desde o início da reserva e a
  // segunda busca (a legenda em si, depois da lista de faixas)
  // já nascia vencida quando a instância demorava.
  const buscarTexto = async (url: string) => {
    const resp = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36" },
      signal: AbortSignal.timeout(7000),
    });
    if (!resp.ok) throw new Error(`http ${resp.status}`);
    return await resp.text();
  };
  // Prazo da instância inteira, lista mais legenda.
  const comPrazo = <T>(promessa: Promise<T>, ms: number): Promise<T> =>
    Promise.race([
      promessa,
      new Promise<T>((_resolve, reject) => setTimeout(() => reject(new Error("prazo da instancia")), ms)),
    ]);

  const viaInvidious = async (instancia: string) => {
    const dados = JSON.parse(await buscarTexto(`${instancia}/api/v1/captions/${videoId}`));
    const caps = Array.isArray(dados?.captions) ? dados.captions : [];
    if (!caps.length) throw new Error("sem faixas");
    const ordenadas = [...caps].sort((a: any, b: any) =>
      pontuarLegenda(String(a?.languageCode || a?.language_code || ""), !/auto/i.test(String(a?.label || ""))) -
      pontuarLegenda(String(b?.languageCode || b?.language_code || ""), !/auto/i.test(String(b?.label || ""))));
    for (const cap of ordenadas) {
      const lang = String(cap?.languageCode || cap?.language_code || "");
      const caminhos = [
        String(cap?.url || ""),
        `/api/v1/captions/${videoId}?lang=${encodeURIComponent(lang)}`,
        cap?.label ? `/api/v1/captions/${videoId}?label=${encodeURIComponent(String(cap.label))}` : "",
      ].filter(Boolean);
      // Caminhos da mesma faixa em paralelo: um lento ou vazio
      // não segura os outros.
      try {
        return await Promise.any(caminhos.map(async (caminho) => {
          const trechos = parseLegenda(await buscarTexto(caminho.startsWith("http") ? caminho : `${instancia}${caminho}`));
          if (!legendaUtil(trechos)) throw new Error("faixa vazia");
          return { trechos, language: lang };
        }));
      } catch { /* tenta a próxima faixa */ }
    }
    throw new Error("faixas vazias");
  };

  const viaPiped = async (instancia: string) => {
    const dados = JSON.parse(await buscarTexto(`${instancia}/streams/${videoId}`));
    const subs = Array.isArray(dados?.subtitles) ? dados.subtitles : [];
    if (!subs.length) throw new Error("sem faixas");
    const ordenadas = [...subs].sort((a: any, b: any) =>
      pontuarLegenda(String(a?.code || ""), !a?.autoGenerated) -
      pontuarLegenda(String(b?.code || ""), !b?.autoGenerated));
    for (const sub of ordenadas) {
      if (!sub?.url) continue;
      try {
        const trechos = parseLegenda(await buscarTexto(String(sub.url)));
        if (legendaUtil(trechos)) return { trechos, language: String(sub.code || "") };
      } catch { /* tenta a próxima faixa */ }
    }
    throw new Error("faixas vazias");
  };

  const tentativas: Promise<{ trechos: { start: number; text: string }[]; language: string }>[] = [
    ...["https://yt.chocolatemoo53.com", "https://inv.nadeko.net", "https://invidious.nerdvpn.de",
      "https://invidious.tiekoetter.com", "https://yewtu.be"].map((instancia) => comPrazo(viaInvidious(instancia), 10000)),
    ...["https://api.piped.private.coffee", "https://pipedapi.ducks.party", "https://pipedapi.kavin.rocks",
      "https://pipedapi.leptons.xyz", "https://pipedapi.adminforge.de", "https://api.piped.yt",
      "https://pipedapi.drgns.space", "https://piped-api.privacy.com.de"].map((instancia) => comPrazo(viaPiped(instancia), 10000)),
  ];
  return await Promise.any(tentativas);
}

// Faixas direto do YouTube por caminhos públicos em paralelo,
// porque um deles costuma vir bloqueado pelo IP do servidor:
// clientes do player, página do vídeo e lista oficial de
// legendas. Quem responder com faixas primeiro ganha; se a
// legenda daquelas faixas voltar vazia, a próxima tentativa
// (são 3, ver buscarYoutube) busca faixas novas.
async function faixasDiretas(videoId: string): Promise<{ tracks: any[]; title: string; channel: string }> {
  let title = "";
  let channel = "";
  const clientes = [
    { nome: "ANDROID", versao: "20.10.38", ua: "com.google.android.youtube/20.10.38 (Linux; U; Android 14) gzip", numero: "3" },
    { nome: "IOS", versao: "20.10.4", ua: "com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3 like Mac OS X)", numero: "5" },
    { nome: "WEB", versao: "2.20251201.00.00", ua: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36", numero: "1" },
    { nome: "TVHTML5_SIMPLY_EMBEDDED_PLAYER", versao: "2.0", ua: "Mozilla/5.0 (SMART-TV; Linux; Tizen 6.5) AppleWebKit/538.1", numero: "85" },
  ];
  const tentarCliente = async (cliente: typeof clientes[number]) => {
    const player = await fetch("https://www.youtube.com/youtubei/v1/player?prettyPrint=false", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": cliente.ua,
        "X-YouTube-Client-Name": cliente.numero,
        "X-YouTube-Client-Version": cliente.versao,
      },
      body: JSON.stringify({
        context: { client: { clientName: cliente.nome, clientVersion: cliente.versao, hl: "pt", gl: "BR" } },
        videoId,
      }),
      signal: AbortSignal.timeout(6000),
    });
    const dados = await player.json().catch(() => null);
    title = title || String(dados?.videoDetails?.title || "");
    channel = channel || String(dados?.videoDetails?.author || "");
    const faixas = dados?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
    if (Array.isArray(faixas) && faixas.length > 0) return faixas;
    throw new Error(`player ${cliente.nome} ${dados?.playabilityStatus?.status || player.status}`);
  };

  // Página do vídeo: as faixas vêm no ytInitialPlayerResponse.
  const tentarPagina = async () => {
    const pagina = await fetch(`https://www.youtube.com/watch?v=${videoId}&hl=pt-BR`, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
        "Accept-Language": "pt-BR,pt;q=0.9",
        "Cookie": "CONSENT=YES+cb; SOCS=CAI",
      },
      signal: AbortSignal.timeout(6000),
    });
    const html = await pagina.text().catch(() => "");
    const marca = html.indexOf('"captionTracks":');
    if (marca >= 0) {
      let i = html.indexOf("[", marca);
      let nivel = 0;
      let emTexto = false;
      let escapado = false;
      const inicio = i;
      for (; i < html.length; i++) {
        const c = html[i];
        if (emTexto) {
          if (escapado) escapado = false;
          else if (c === "\\") escapado = true;
          else if (c === '"') emTexto = false;
        } else if (c === '"') emTexto = true;
        else if (c === "[") nivel++;
        else if (c === "]" && --nivel === 0) break;
      }
      const faixas = JSON.parse(html.slice(inicio, i + 1));
      if (Array.isArray(faixas) && faixas.length > 0) return faixas;
    }
    throw new Error(`pagina ${pagina.status} ${html.length}`);
  };

  // Lista oficial de legendas: devolve língua e tipo de cada faixa.
  const tentarLista = async () => {
    const lista = await fetch(`https://www.youtube.com/api/timedtext?v=${videoId}&type=list&hl=pt`, {
      headers: { "User-Agent": "Mozilla/5.0" },
      signal: AbortSignal.timeout(6000),
    });
    const xml = await lista.text().catch(() => "");
    const faixas: any[] = [];
    for (const match of xml.matchAll(/<track[^>]*>/g)) {
      const tag = match[0];
      const atributo = (nome: string) => (tag.match(new RegExp(`${nome}="([^"]*)"`)) || [])[1] || "";
      const lang = atributo("lang_code");
      if (!lang) continue;
      const kind = atributo("kind");
      const name = atributo("name");
      const base = new URL("https://www.youtube.com/api/timedtext");
      base.searchParams.set("v", videoId);
      base.searchParams.set("lang", lang);
      if (kind) base.searchParams.set("kind", kind);
      if (name) base.searchParams.set("name", name);
      faixas.push({ baseUrl: base.toString(), languageCode: lang, kind });
    }
    if (faixas.length > 0) return faixas;
    throw new Error(`lista ${lista.status} ${xml.length}`);
  };

  const tracks = await Promise.any([
    ...clientes.map(tentarCliente),
    tentarPagina(),
    tentarLista(),
  ]);
  return { tracks, title, channel };
}

// Legenda pelo caminho direto: faixas novas a cada tentativa e
// todas as faixas na ordem de preferência, não só a primeira.
// Faixa em outra língua tenta primeiro a tradução automática
// do próprio YouTube para português (tlang), depois o original.
async function legendaDireta(videoId: string): Promise<{ trechos: { start: number; text: string }[]; language: string; title: string; channel: string }> {
  const direta = await faixasDiretas(videoId);
  const ordenadas = [...direta.tracks].sort((a, b) =>
    pontuarLegenda(String(a?.languageCode || ""), a?.kind !== "asr") -
    pontuarLegenda(String(b?.languageCode || ""), b?.kind !== "asr"));
  for (const track of ordenadas) {
    const baseUrl = String(track?.baseUrl || "");
    let host = "";
    try { host = new URL(baseUrl).hostname; } catch { continue; }
    if (!["www.youtube.com", "youtube.com"].includes(host)) continue;
    const lang = String(track?.languageCode || "");
    const variacoes = lang.toLowerCase().startsWith("pt") ? [null] : ["pt", null];
    for (const tlang of variacoes) {
      // Com fmt=json3 e a URL da faixa como veio, em paralelo
      // (o cliente Android devolve XML timedtext, que o
      // parseLegenda também lê).
      try {
        const achados = await Promise.any(["json3", null].map(async (formato) => {
          const legendaUrl = new URL(baseUrl);
          if (formato) legendaUrl.searchParams.set("fmt", formato);
          else legendaUrl.searchParams.delete("fmt");
          if (tlang) legendaUrl.searchParams.set("tlang", tlang);
          const legenda = await fetch(legendaUrl.toString(), {
            headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36" },
            signal: AbortSignal.timeout(6000),
          });
          const trechos = parseLegenda(await legenda.text().catch(() => ""));
          if (!legendaUtil(trechos)) throw new Error(`faixa vazia ${legenda.status}`);
          return trechos;
        }));
        return { trechos: achados, language: tlang ? "pt" : lang, title: direta.title, channel: direta.channel };
      } catch { /* tenta a próxima variação/faixa */ }
    }
  }
  throw new Error("faixas diretas vazias");
}

// Legenda já buscada fica guardada na memória da função por
// 30 minutos: a prévia e a geração do mesmo link não buscam
// de novo, então a segunda não falha depois de a primeira
// ter dado certo.
const cacheLegenda = new Map<string, { fonte: YoutubeSource; expira: number }>();

async function buscarYoutube(videoId: string): Promise<YoutubeSource> {
  const guardada = cacheLegenda.get(videoId);
  if (guardada && guardada.expira > Date.now()) return guardada.fonte;

  const url = `https://www.youtube.com/watch?v=${videoId}`;
  let title = "";
  let channel = "";
  try {
    const oembed = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`, {
      headers: { "User-Agent": "Mozilla/5.0" },
      signal: AbortSignal.timeout(6000),
    });
    if (oembed.ok) {
      const dados = await oembed.json().catch(() => null);
      title = String(dados?.title || "");
      channel = String(dados?.author_name || "");
    } else if (oembed.status === 401 || oembed.status === 403) {
      throw new HttpError("Esse vídeo parece privado ou bloqueado. Manda foto, PDF ou outro link público.", 422);
    }
  } catch (error) {
    if (error instanceof HttpError) throw error;
  }

  // Pedido do Juliano em 30/12/2026: se não conseguir a
  // legenda, tenta 3 vezes por trás, sem mostrar que está
  // tentando. Só mostra erro depois das 3. Cada tentativa
  // corre o caminho direto e a reserva ao mesmo tempo, quem
  // entregar a legenda primeiro ganha; o bloqueio do YouTube
  // e as instâncias da reserva oscilam por chamada, então
  // uma tentativa só derrubava vídeo com legenda.
  let trechos: { start: number; text: string }[] = [];
  let language = "";
  for (let tentativa = 1; tentativa <= 3; tentativa++) {
    try {
      const comPrazoTentativa = <T>(promessa: Promise<T>): Promise<T> =>
        Promise.race([
          promessa,
          new Promise<T>((_resolve, reject) => setTimeout(() => reject(new Error("prazo da tentativa")), 5500)),
        ]);
      const achada = await Promise.any([
        comPrazoTentativa(legendaDireta(videoId)),
        comPrazoTentativa(legendaReserva(videoId)),
      ]);
      trechos = achada.trechos;
      language = achada.language;
      if ("title" in achada && achada.title) title = title || achada.title;
      if ("channel" in achada && achada.channel) channel = channel || achada.channel;
      break;
    } catch (error) {
      const achatar = (e: any): string[] => e instanceof AggregateError
        ? e.errors.flatMap(achatar)
        : [String(e?.message || e).slice(0, 60)];
      const motivos = [...new Set(achatar(error))].slice(0, 6).join(" | ");
      console.error("youtube legenda tentativa falhou:", videoId, tentativa, motivos);
      if (tentativa < 3) await new Promise((resolve) => setTimeout(resolve, 700 * tentativa));
    }
  }
  if (!legendaUtil(trechos)) {
    throw new HttpError("Não consegui pegar a legenda desse vídeo agora. Tenta de novo em instantes ou manda foto ou PDF.", 422);
  }

  // Junta em blocos de cerca de 1 minuto, cada um com o minuto
  // inicial, para a IA dizer de onde cada questão saiu.
  const blocos: { start: number; text: string }[] = [];
  for (const trecho of trechos) {
    const ultimo = blocos[blocos.length - 1];
    if (!ultimo || trecho.start - ultimo.start >= 60 || ultimo.text.length > 900) {
      blocos.push({ start: trecho.start, text: trecho.text });
    } else {
      ultimo.text += ` ${trecho.text}`;
    }
  }
  const LIMITE_CARACTERES = 70000;
  let escolhidos = blocos;
  let truncated = false;
  const totalCaracteres = blocos.reduce((soma, bloco) => soma + bloco.text.length + 12, 0);
  if (totalCaracteres > LIMITE_CARACTERES) {
    // Aula muito longa: amostra blocos espalhados pela aula
    // inteira, em vez de só o começo, e avisa que cortou.
    truncated = true;
    escolhidos = [];
    let usados = 0;
    const passo = Math.max(1, Math.ceil(totalCaracteres / LIMITE_CARACTERES));
    for (let i = 0; i < blocos.length; i += passo) {
      const bloco = blocos[i];
      if (usados + bloco.text.length > LIMITE_CARACTERES) break;
      escolhidos.push(bloco);
      usados += bloco.text.length + 12;
    }
  }
  const text = escolhidos.map((bloco) => `[segundo ${bloco.start}] ${bloco.text}`).join("\n");
  const fonte: YoutubeSource = {
    videoId,
    title,
    channel,
    url,
    language,
    truncated,
    text,
  };
  cacheLegenda.set(videoId, { fonte, expira: Date.now() + 30 * 60 * 1000 });
  return fonte;
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  let quota: AIQuota | null = null;
  try {
    const { content, contentType, count, mode, pdfOptions, context, quizId, purpose, action, smartStudy } = await req.json();
    const aiUserId = userIdFromRequest(req);
    const isFlashcards = purpose === "flashcards";
    const isSmartStudy = purpose === "smart_study";
    const smartAction = smartStudy?.action === "more" ? "more" : "create";
    // PDF escaneado: o navegador renderiza as páginas como imagem e
    // manda o lote aqui para a IA de visão transcrever (pdf_images).
    const isPdfImages = contentType === "pdf_images";
    if (isPdfImages) {
      if (
        !Array.isArray(content) || content.length === 0 || content.length > 10 ||
        !content.every((x: unknown) => typeof x === "string" && x.startsWith("data:image/"))
      ) {
        throw new Error("Lote de páginas do PDF inválido");
      }
      if (mode !== "pdf") throw new Error("Páginas de PDF escaneado usam o modo pdf");
    } else if (!content || typeof content !== "string") {
      throw new Error("Nenhum conteúdo fornecido");
    }

    // Estudo Inteligente, lote seguinte: a fonte verdadeira e a
    // sessao salva do aluno, conferida no servidor. O cliente so
    // manda o id e os conceitos que errou.
    let smartSession: Record<string, unknown> | null = null;
    let smartPreviousItems: Record<string, unknown>[] = [];
    if (isSmartStudy && smartAction === "more") {
      if (!aiUserId || typeof smartStudy?.sessionId !== "string") {
        throw new HttpError("login necessario", 401);
      }
      const rows = await serviceRest(
        `smart_study_sessions?id=eq.${encodeURIComponent(smartStudy.sessionId)}&user_id=eq.${aiUserId}&select=*`,
      );
      smartSession = Array.isArray(rows) ? rows[0] : null;
      if (!smartSession) throw new HttpError("Estudo Inteligente não encontrado.", 404);
      // Trava de repeticao (29/12/2026): o lote seguinte recebe
      // tudo que ja foi gerado na sessao, para a IA so trazer
      // questao nova do material, nunca repetida.
      const previous = await serviceRest(
        `smart_study_items?session_id=eq.${encodeURIComponent(String(smartSession.id))}&select=format,concept,concept_key,prompt,payload&order=position.asc`,
      );
      smartPreviousItems = Array.isArray(previous) ? previous : [];
    }

    // YouTube: primeiro identifica o vídeo e confere a legenda.
    // Sem legenda utilizável, para aqui, sem reservar cota e
    // sem gastar IA. A prévia só identifica, também sem IA.
    let youtube: YoutubeSource | null = null;
    if (contentType === "youtube" || action === "youtube_preview") {
      const videoId = youtubeVideoId(content);
      if (!videoId) {
        throw new HttpError("Esse link não parece do YouTube. Cola o link do vídeo da aula ou manda foto ou PDF.", 422);
      }
      youtube = await buscarYoutube(videoId);
      if (action === "youtube_preview") {
        return new Response(JSON.stringify({
          youtube: {
            videoId: youtube.videoId,
            title: youtube.title,
            channel: youtube.channel,
            url: youtube.url,
            language: youtube.language,
            truncated: youtube.truncated,
            hasCaption: true,
          },
        }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
    }

    const requestedCount = Number(count || 1);
    const isLandingTest = context === "landing_test";
    // Estudo Inteligente gera em lotes fechados: 16 na criacao
    // logada (2 de cada formato), 8 no teste da landing e 8 em
    // cada lote seguinte (1 de cada formato).
    const questionMode = isSmartStudy ? "batch" : mode === "pdf" ? "pdf" : mode === "batch" || requestedCount > 1 ? "batch" : "single";
    // Quantidade do modal logado: 1, 10, 20 ou 30. Antes 20/30 em
    // texto caíam no esperado 10 e o servidor recusava.
    const expectedCount = isSmartStudy
      ? (isLandingTest || smartAction === "more" ? 8 : 16)
      : isLandingTest ? 5 : [1, 10, 20, 30].includes(requestedCount) ? requestedCount : questionMode === "batch" ? 10 : 1;
    if (questionMode !== "pdf" && requestedCount !== expectedCount) {
      throw new Error(`O modo selecionado deve solicitar exatamente ${expectedCount} questão${expectedCount === 1 ? "" : "ões"}`);
    }
    const generationCount = questionMode === "pdf"
      ? Number(pdfOptions?.generationCount || requestedCount || 10)
      : expectedCount;
    if (questionMode === "pdf" && ![10, 20, 30].includes(generationCount)) {
      throw new Error("PDF de conteúdo permite gerar apenas 10, 20 ou 30 questões por vez");
    }

    // Reserva ANTES do OCR/geração: sem Premium ou sem cota, nenhum
    // token é gasto, mesmo chamando a função direto.
    // Teste grátis da landing sem cadastro: só 5 questões, sem PDF
    // de conteúdo e sem cota. O limite por aparelho fica no cliente.
    if (isLandingTest) {
      if (questionMode === "pdf" || requestedCount !== expectedCount) {
        throw new Error("Teste grátis gera um lote por vez");
      }
      quota = null;
    } else {
      quota = await reserveAIQuota(req, generationCount, context === "create_quiz" ? "create_quiz" : "premium", typeof quizId === "string" ? quizId : null);
    }

    let extractedText = "";
    if (contentType === "image") {
      console.log("Processando imagem com OCR...");
      extractedText = await performOCR(content, aiUserId);
    } else if (isPdfImages) {
      // Visão página a página, na ordem, e o texto junto entra no
      // mesmo fluxo de PDF (questões prontas em lotes de 10).
      const pageStart = Math.max(1, Number(pdfOptions?.pageStart || 1));
      const pageTexts: string[] = [];
      for (let i = 0; i < content.length; i++) {
        console.log(`Processando página escaneada ${pageStart + i} com OCR...`);
        pageTexts.push(`--- Página ${pageStart + i} ---\n${await performOCR(content[i], aiUserId)}`);
      }
      extractedText = pageTexts.join("\n\n");
    } else if (youtube) {
      extractedText = `Aula do YouTube: ${youtube.title}${youtube.channel ? `, canal ${youtube.channel}` : ""}. Legenda${youtube.language && !youtube.language.toLowerCase().startsWith("pt") ? ` em outra língua (${youtube.language}), gere tudo em português traduzindo o conteúdo` : ""} com o segundo inicial de cada trecho entre colchetes, no formato [segundo N]. Gere só a partir desta legenda, sem inventar conteúdo fora dela. Em cada item, inclua source_start_seconds copiando exatamente o número N do trecho usado, sem converter.\n\n${youtube.text}`;
    } else {
      extractedText = content;
    }
    if (isSmartStudy && smartAction === "more" && smartSession) {
      extractedText = String(smartSession.source_text || smartSession.source_summary || extractedText);
    }
    if (!extractedText || extractedText.trim() === "") {
      if (contentType === "pdf" || isPdfImages) {
        throw new Error("Não consegui ler este PDF. Tenta de novo.");
      }
      throw new Error("Não foi possível extrair texto do conteúdo fornecido");
    }

    if (isSmartStudy) {
      const smart = await generateSmartStudy(extractedText, expectedCount, {
        userId: aiUserId,
        difficultyLevel: Number(smartStudy?.difficultyLevel || smartSession?.difficulty_level || 1),
        focusConcepts: Array.isArray(smartStudy?.focusConcepts) ? smartStudy.focusConcepts.filter((x: unknown) => typeof x === "string").slice(0, 8) : [],
        avoidConcepts: Array.isArray(smartStudy?.avoidConcepts) ? smartStudy.avoidConcepts.filter((x: unknown) => typeof x === "string").slice(0, 12) : [],
        subject: typeof smartStudy?.subject === "string" ? smartStudy.subject : String(smartSession?.subject || ""),
        previousItems: smartPreviousItems,
      });
      if (smart.exhausted) {
        const settledExhausted = await settleAIQuota(req, quota, 0);
        quota = null;
        return new Response(JSON.stringify({
          smart_items: [],
          exhausted: true,
          message: "Você já cobriu esse material. Para continuar, refaz as erradas ou sobe outro material.",
          session_id: smartSession ? String(smartSession.id) : null,
          quota: settledExhausted,
        }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      let sessionId: string | null = smartSession ? String(smartSession.id) : null;
      let items = smart.items;
      if (!isLandingTest) {
        if (!aiUserId) throw new HttpError("login necessario", 401);
        const saved = await persistSmartStudy({
          userId: aiUserId,
          quizId: typeof quizId === "string" ? quizId : null,
          session: smartSession,
          subject: typeof smartStudy?.subject === "string" ? smartStudy.subject : "",
          sourceType: String(contentType || "text"),
          sourceText: extractedText,
          smart,
        });
        sessionId = saved.sessionId;
        items = saved.items;
      }
      const settled = await settleAIQuota(req, quota, items.length);
      quota = null;
      return new Response(JSON.stringify({
        smart_items: items,
        topics: smart.topics,
        source_summary: smart.source_summary,
        session_id: sessionId,
        quota: settled,
        youtube: youtube ? {
          videoId: youtube.videoId,
          title: youtube.title,
          channel: youtube.channel,
          url: youtube.url,
          language: youtube.language,
          truncated: youtube.truncated,
          warning: youtube.truncated ? "A aula é muito longa, então usei trechos espalhados dela inteira para gerar. Para focar numa parte, manda um vídeo mais curto ou foto/PDF daquela parte." : "",
        } : undefined,
      }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (questionMode === "pdf") {
      const questionStart = Math.max(1, Number(pdfOptions?.questionStart || 1));
      const pdfResult = await processPDFWithOpenAI(extractedText, {
        generationCount,
        questionStart,
        importBatchSize: 10,
        isFlashcards,
        userId: aiUserId,
      });
      const settled = await settleAIQuota(req, quota, pdfResult.questions.length);
      quota = null;
      return new Response(JSON.stringify({ ...pdfResult, quota: settled }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const questions = await generateQuestionWithOpenAI(extractedText, questionMode, expectedCount, isFlashcards, aiUserId);
    const settled = await settleAIQuota(req, quota, questions.length);
    quota = null;
    return new Response(JSON.stringify({
      questions,
      quota: settled,
      youtube: youtube ? {
        videoId: youtube.videoId,
        title: youtube.title,
        channel: youtube.channel,
        url: youtube.url,
        language: youtube.language,
        truncated: youtube.truncated,
        warning: youtube.truncated ? "A aula é muito longa, então usei trechos espalhados dela inteira para gerar. Para focar numa parte, manda um vídeo mais curto ou foto/PDF daquela parte." : "",
      } : undefined,
    }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    if (quota) await settleAIQuota(req, quota, 0);
    console.error("Error in generate-question function:", error);
    return new Response(
      JSON.stringify({ error: friendlyErrorMessage(error) }),
      {
        status: error instanceof HttpError ? error.status : 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  }
});

async function performOCR(base64Image: string, userId: string | null = null) {
  try {
    // Remove data URL prefix if present, mantendo o tipo da imagem
    const match = base64Image.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([\s\S]*)$/);
    const mimeType = match?.[1] || "image/jpeg";
    const base64Data = match?.[2] || base64Image;

    console.log("Enviando imagem para processamento OCR...");
    
    // Using OpenAI's vision capability for OCR
    const openAIResponse = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${Deno.env.get("OPENAI_API_KEY")}`,
      },
      body: JSON.stringify({
        model: AI_MODEL,
        messages: [
          {
            role: "system", 
            content: "Você é um assistente especializado em extrair texto de imagens com precisão. Extraia todo o texto visível da imagem sem adicionar interpretações ou comentários. Preserve a formatação quando possível, incluindo quebras de linha e espaçamentos importantes. Não omita nenhuma parte do texto, mesmo que pareça irrelevante. Se houver tabelas, diagramas ou elementos gráficos, descreva-os e extraia qualquer texto contido neles."
          },
          {
            role: "user",
            content: [
              { type: "text", text: "Extraia todo o texto desta imagem:" },
              { 
                type: "image_url", 
                image_url: { url: `data:${mimeType};base64,${base64Data}`, detail: "high" } 
              }
            ]
          }
        ],
        reasoning_effort: "low",
        max_completion_tokens: 6000
      }),
    });

    if (!openAIResponse.ok) {
      const errorText = await openAIResponse.text();
      console.error("OpenAI OCR error response:", errorText);
      throw new Error(FRIENDLY_GENERATION_ERROR);
    }

    const ocrResult = await openAIResponse.json();
    await logAiUsage({
      userId,
      promptTokens: Number(ocrResult?.usage?.prompt_tokens || 0),
      completionTokens: Number(ocrResult?.usage?.completion_tokens || 0),
    });
    console.log("OCR concluído com sucesso");
    return ocrResult.choices[0].message.content;
  } catch (error) {
    console.error("OCR error:", error);
    throw new Error("Falha ao extrair texto da imagem");
  }
}

// Reparo leve do JSON da IA antes de desistir: virgula sobrando
// antes de } ou ], quebra de linha e controle soltos dentro de
// texto, e fechamento que faltou no fim (resposta cortada).
function repairJsonText(raw: string): string {
  let out = "";
  let inString = false;
  let escaped = false;
  const stack: string[] = [];
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (inString) {
      if (escaped) { out += ch; escaped = false; continue; }
      if (ch === "\\") { out += ch; escaped = true; continue; }
      if (ch === '"') { out += ch; inString = false; continue; }
      if (ch === "\n") { out += "\\n"; continue; }
      if (ch === "\r") { continue; }
      if (ch === "\t") { out += "\\t"; continue; }
      if (ch < " ") { continue; }
      out += ch;
      continue;
    }
    if (ch === '"') { inString = true; out += ch; continue; }
    if (ch === "{" || ch === "[") { stack.push(ch); out += ch; continue; }
    if (ch === "}" || ch === "]") {
      const open = ch === "}" ? "{" : "[";
      const at = stack.lastIndexOf(open);
      if (at !== -1) stack.length = at;
      out += ch;
      continue;
    }
    if (ch === ",") {
      let j = i + 1;
      while (j < raw.length && /\s/.test(raw[j])) j++;
      if (raw[j] === "}" || raw[j] === "]") continue;
      out += ch;
      continue;
    }
    out += ch;
  }
  if (inString) out += '"';
  for (let i = stack.length - 1; i >= 0; i--) {
    out += stack[i] === "{" ? "}" : "]";
  }
  return out;
}

function extractFirstJson(text: string) {
  const trimmedText = String(text || "").trim();
  const firstArray = trimmedText.indexOf("[");
  const firstObject = trimmedText.indexOf("{");

  if (firstArray === -1 && firstObject === -1) {
    console.error("Resposta da IA sem JSON:", trimmedText.slice(0, 500));
    throw new BrokenAiJsonError();
  }

  const startsWithArray = firstArray !== -1 && (firstObject === -1 || firstArray < firstObject);
  const start = startsWithArray ? firstArray : firstObject;
  const end = startsWithArray ? trimmedText.lastIndexOf("]") : trimmedText.lastIndexOf("}");
  const slice = end > start ? trimmedText.slice(start, end + 1) : trimmedText.slice(start);

  try {
    return JSON.parse(slice);
  } catch (firstError) {
    try {
      return JSON.parse(repairJsonText(slice));
    } catch (repairError) {
      // Detalhe tecnico so no servidor, nunca na tela do aluno.
      console.error("JSON da IA quebrado, reparo nao resolveu:", firstError, repairError, slice.slice(0, 1000));
      throw new BrokenAiJsonError();
    }
  }
}

// Enunciado autossuficiente (29/12/2026, Juliano): o aluno nao
// ve o material na tela da pergunta. Referencia orfa a fonte
// ("de acordo com o material", "segundo o texto", "conforme a
// aula") torna a pergunta impossivel de responder. A geracao
// nova rejeita e tenta de novo; questao pronta importada nao
// passa por esta trava, para preservar o original da prova.
const SELF_CONTAINED_PROMPT_RULE = `ENUNCIADO AUTOSSUFICIENTE, regra obrigatória: o aluno responde vendo só a pergunta e as opções, sem o material, texto, aula ou vídeo na tela. Nunca referencie a fonte no enunciado. PROIBIDO escrever "de acordo com o material", "segundo o texto", "conforme a aula", "com base no vídeo", "no material apresentado", "no texto acima" e variações. Pergunte direto pelo conhecimento. Exemplo proibido: "Quais descrições de métodos de avaliação alimentar estão de acordo com o material?" Exemplo certo: "Quais descrições dos métodos de avaliação alimentar estão corretas?" Antes de devolver, releia cada enunciado e reescreva qualquer um que dependa de uma fonte que o aluno não está vendo.`;

const SOURCE_REFERENCE_PATTERNS = [
  /\b(?:de acordo com|segundo|conforme|de conformidade com|em conformidade com)\s+(?:o|a|os|as|um|uma)?\s*(?:material|texto|aula|video|conteudo|trecho|documento|arquivo|pdf|imagem|figura|grafico|quadro|tabela(?!\s+periodica))\b/,
  /\b(?:com base|baseado|baseada|baseados|baseadas|a partir|considerando|levando em conta)\s+(?:n[oa]s?|d[oa]s?|em|o|a|os|as)?\s*(?:material|texto|aula|video|conteudo|trecho|documento|arquivo|pdf|imagem|figura|grafico|quadro|informacoes\s+(?:apresentadas|enviadas|fornecidas))\b/,
  /\b(?:material|texto|conteudo|trecho|documento|arquivo|pdf|aula|video)\s+(?:acima|abaixo|anterior|seguinte|apresentad[oa]|enviad[oa]|fornecid[oa]|assistid[oa])\b/,
  /\b(?:n[oa]s?|d[oa]s?)\s+(?:material|texto|trecho|documento|arquivo|pdf|video|aula)\s+(?:apresentad[oa]|enviad[oa]|fornecid[oa]|acima|abaixo|anterior|seguinte)\b/,
  /\b(?:este|esta|esse|essa|deste|desta|desse|dessa|neste|nesta|nesse|nessa)\s+(?:material|texto|conteudo|trecho|documento|arquivo|pdf|aula|video)\b/,
  /\b(?:descrit[oa]s?|citad[oa]s?|mencionad[oa]s?|apresentad[oa]s?)\s+(?:n[oa]s?|d[oa]s?)\s+(?:material|texto|aula|video|conteudo|trecho|documento)\b/,
  /\b(?:o|a)\s+(?:material|texto|aula|video|conteudo|trecho|documento)\s+(?:afirma|diz|apresenta|menciona|descreve|cita|mostra|explica)\b/,
  /\bde acordo com as informacoes\b/,
  /\bsegundo as informacoes\b/,
  /\bconforme as informacoes\b/,
];

function sourceReferenceIn(text: string): string | null {
  const normalized = text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  for (const pattern of SOURCE_REFERENCE_PATTERNS) {
    const match = normalized.match(pattern);
    if (match) return match[0];
  }
  return null;
}

function assertSelfContainedPrompt(text: string, label: string) {
  const reference = sourceReferenceIn(text);
  if (reference) {
    throw new Error(
      `ENUNCIADO_REFERENCIA_FONTE: ${label} referencia a fonte ("${reference}") em "${text.slice(0, 120)}". Reescreva como pergunta direta e autossuficiente, sem mencionar material, texto, aula ou vídeo.`,
    );
  }
}

function normalizeQuestions(questionData: unknown, expectedCount: number, allowUpTo = false, rejectSourceReferences = false) {
  const questions = Array.isArray(questionData) ? questionData : [questionData];

  if (allowUpTo) {
    if (questions.length > expectedCount) {
      throw new Error(`Quantidade inválida: esperado no máximo ${expectedCount}, recebido ${questions.length}`);
    }
  } else if (questions.length !== expectedCount) {
    throw new Error(`Quantidade inválida: esperado ${expectedCount}, recebido ${questions.length}`);
  }

  return questions.map((question, index) => {
    if (!question || typeof question !== "object") {
      throw new Error(`Questão ${index + 1} inválida`);
    }

    const data = question as Record<string, unknown>;
    const options = data.options;
    const correctIndex = data.correct_index;

    if (
      typeof data.statement !== "string" ||
      !Array.isArray(options) ||
      options.length < 2 ||
      !options.every(option => typeof option === "string" && option.trim() !== "") ||
      typeof correctIndex !== "number" ||
      correctIndex < 0 ||
      correctIndex >= options.length
    ) {
      throw new Error(`Formato da questão ${index + 1} inválido ou incompleto`);
    }

    if (rejectSourceReferences) {
      assertSelfContainedPrompt(data.statement, `Questão ${index + 1}`);
    }

    return {
      statement: data.statement,
      options,
      correct_index: correctIndex,
      explanation: typeof data.explanation === "string" ? data.explanation : "",
      theme: typeof data.theme === "string" ? data.theme : "",
      difficulty: typeof data.difficulty === "string" ? data.difficulty : "",
      ai_completed_fields: Array.isArray(data.ai_completed_fields)
        ? data.ai_completed_fields.filter((x) => typeof x === "string")
        : [],
      missing_fields: Array.isArray(data.missing_fields)
        ? data.missing_fields.filter((x) => typeof x === "string")
        : [],
      completeness_notes: typeof data.completeness_notes === "string"
        ? data.completeness_notes
        : "",
      source_start_seconds: Number.isFinite(Number(data.source_start_seconds)) ? Math.max(0, Math.floor(Number(data.source_start_seconds))) : null,
      origin: "importado_via_ia",
      createdAt: new Date().toISOString(),
    };
  });
}

// ============================================================
// PROMPT SÓ DE FLASHCARD (28/12/2026, pedido do Juliano)
// Flashcard NÃO é questão de quiz resumida. É cartão de
// recordação: frente pergunta direta de conceito, verso
// responde exatamente aquela pergunta. Por isso o prompt é
// separado e não reaproveita o prompt de múltipla escolha:
// misturar os dois fazia a IA devolver "assinale a alternativa
// correta" na frente e frase solta de alternativa no verso.
// ============================================================
const FLASHCARD_SYSTEM_PROMPT = `Você cria FLASHCARDS de estudo, cartões de recordação estilo bloquinho de notas. Você NÃO cria questões de prova nem de quiz.

Cada cartão tem FRENTE e VERSO que combinam:
- front (frente): pergunta direta sobre um conceito, terminando com "?". LIMITE DURO: no máximo 90 caracteres. É o que o aluno lê e tenta lembrar.
- back (verso): a resposta daquela pergunta exata, curta e completa. LIMITE DURO: no máximo 120 caracteres. Lendo só frente + verso, tem que fazer sentido sozinho, como pergunta e resposta de verdade.
- explanation: no máximo 1 frase curta de reforço, até 120 caracteres. Pode ser vazia se o verso já explica tudo.
- distractors: 3 respostas erradas curtas e plausíveis para a mesma pergunta (uso interno, não aparece no cartão).

PROIBIDO no cartão inteiro:
- "assinale", "alternativa correta", "alternativa 1/2/3/4", "é correto o que se afirma", afirmativas I, II, III, IV, V.
- Copiar enunciado de prova, contexto longo ou frase solta tirada de uma alternativa.
- Escrever "Tema:" ou "Dificuldade:" em qualquer campo.
- Referenciar a fonte na frente, tipo "de acordo com o material", "segundo o texto" ou "conforme a aula". O aluno vê só o cartão, então a frente precisa ser autossuficiente e perguntar direto pelo conhecimento.
- Frente que não é pergunta, ou verso que não responde a frente.

Se a origem for questão pronta de prova ou quiz: extraia o CONCEITO que a questão cobra e transforme em pergunta direta. Não copie o enunciado nem a alternativa certa como frase solta.
Exemplo do erro: frente "Sobre as políticas de segurança alimentar no Brasil, assinale a alternativa correta." e verso com frase de alternativa. Isso é quiz, não flashcard.
Exemplo certo: front "O que a LOSAN criou?" back "O SISAN, sistema que organiza a política de segurança alimentar e nutricional."
Outro certo: front "O que é a dextrinização do amido?" back "A hidrólise do amido pelo aquecimento prolongado, que libera dextrina e deixa a pasta mais líquida."

Antes de responder, confira cartão por cartão: a frente é pergunta direta com até 90 caracteres? O verso responde exatamente essa pergunta com até 120 caracteres? A explicação tem no máximo 1 frase curta? Se passar de qualquer limite, reescreva mais curto antes de devolver. Cartão longo é recusado.`;

function buildFlashcardPrompt(count: number) {
  return `${FLASHCARD_SYSTEM_PROMPT}

Crie exatamente ${count} flashcard${count === 1 ? "" : "s"} a partir do conteúdo enviado (tema, texto, foto de prova ou questão pronta).
Varie os conceitos, um conceito por cartão, sem repetir pergunta.

Retorne APENAS um array JSON válido com ${count} item${count === 1 ? "" : "s"}, cada um com:
   - front: pergunta direta do cartão, terminando com "?"
   - back: resposta curta que responde exatamente a frente
   - explanation: 1 frase curta de reforço, ou "" se não precisar
   - distractors: array com 3 respostas erradas curtas e plausíveis
   - source_start_seconds: só quando a origem tiver minutos entre colchetes, o segundo inicial do trecho usado; senão null`;
}

function buildFlashcardPDFPrompt(generationCount: number, questionStart: number, importBatchSize: number) {
  const questionEnd = questionStart + importBatchSize - 1;
  return `${FLASHCARD_SYSTEM_PROMPT}

O conteúdo veio de um PDF (prova, apostila ou resumo). O texto pode ter marcadores "--- Página N ---": ignore os marcadores e junte o que continua na página seguinte.

Primeiro detecte: o PDF tem questões prontas ou é conteúdo de estudo?
- Questões prontas: transforme as questões ${questionStart} a ${questionEnd}, na ordem do PDF, em flashcards. Cada questão vira UM cartão com o conceito que ela cobra. Não importe o enunciado, não copie alternativas. Retorne no máximo ${importBatchSize} cartões. Se houver mais de 30 questões, marque hasMoreThanThirty como true e informe remainingQuestions.
- Conteúdo de estudo: crie exatamente ${generationCount} flashcards novos dos conceitos principais do conteúdo.

Retorne APENAS um objeto JSON válido neste formato:
{
  "pdfType": "ready_questions" ou "study_content",
  "questionsFound": número estimado de questões prontas no PDF; 0 se for conteúdo de estudo,
  "hasMoreThanThirty": boolean,
  "remainingQuestions": questões prontas restantes após o intervalo; 0 se não houver,
  "message": resumo curto em português,
  "questions": [ { "front": "...?", "back": "...", "explanation": "...", "distractors": ["...", "...", "..."] } ]
}`;
}

const FLASHCARD_BANNED = /assinale|alternativa\s+(correta|\d)|é correto o que se afirma|afirmativas?\s+(i{1,3}|iv|v)\b|tema\s*:|dificuldade\s*:/i;

function cleanFlashcardText(value: unknown) {
  return typeof value === "string"
    ? value.replace(/\s+/g, " ").replace(/\b(tema|dificuldade)\s*:[^.\n]*/gi, "").trim()
    : "";
}

// Converte frente/verso para o formato salvo (statement/options),
// validando o que o Juliano apontou: sem cara de quiz, frente
// pergunta direta e verso respondendo a frente. Inválido lança
// erro com o motivo, para a geração tentar de novo corrigindo.
function normalizeFlashcards(cardData: unknown, expectedCount: number, allowUpTo = false) {
  const cards = Array.isArray(cardData) ? cardData : [cardData];
  if (allowUpTo ? cards.length > expectedCount || cards.length === 0 : cards.length !== expectedCount) {
    throw new Error(`Quantidade de flashcards inválida: esperado ${allowUpTo ? "até " : ""}${expectedCount}, recebido ${cards.length}`);
  }
  return cards.map((card, index) => {
    if (!card || typeof card !== "object") throw new Error(`Flashcard ${index + 1} inválido`);
    const data = card as Record<string, unknown>;
    // Aceita também o formato antigo statement/options, se a IA escorregar.
    const legacyOptions = Array.isArray(data.options) ? data.options : null;
    const front = cleanFlashcardText(data.front ?? data.statement);
    const back = cleanFlashcardText(
      data.back ?? (legacyOptions && typeof data.correct_index === "number" ? legacyOptions[data.correct_index] : ""),
    );
    const explanation = cleanFlashcardText(data.explanation);
    const distractors = (Array.isArray(data.distractors) ? data.distractors : legacyOptions || [])
      .map(cleanFlashcardText)
      .filter((d) => d && d !== back)
      .slice(0, 3);

    if (!front.endsWith("?")) throw new Error(`Flashcard ${index + 1}: a frente não é pergunta direta ("${front.slice(0, 80)}")`);
    assertSelfContainedPrompt(front, `Flashcard ${index + 1}`);
    if (front.length > 90) throw new Error(`Flashcard ${index + 1}: frente longa demais (${front.length} caracteres)`);
    if (!back) throw new Error(`Flashcard ${index + 1}: verso vazio`);
    if (back.length > 120) throw new Error(`Flashcard ${index + 1}: verso longo demais (${back.length} caracteres)`);
    if (explanation.length > 120) throw new Error(`Flashcard ${index + 1}: explicação longa demais (${explanation.length} caracteres, máximo 120)`);
    if ((explanation.match(/[.!?]+(?=\s|$)/g) || []).length > 1) throw new Error(`Flashcard ${index + 1}: explicação com mais de 1 frase`);
    for (const [campo, texto] of [["frente", front], ["verso", back], ["explicação", explanation]] as const) {
      if (FLASHCARD_BANNED.test(texto)) {
        throw new Error(`Flashcard ${index + 1}: ${campo} com cara de quiz ("${texto.slice(0, 80)}")`);
      }
    }
    while (distractors.length < 3) distractors.push("Nenhuma das anteriores");
    // Posição da resposta gira por cartão, para não ficar sempre na primeira.
    const correctIndex = index % 4;
    const options = [...distractors];
    options.splice(correctIndex, 0, back);
    return {
      statement: front,
      options,
      correct_index: correctIndex,
      explanation,
      theme: "",
      difficulty: "",
      ai_completed_fields: [],
      missing_fields: [],
      completeness_notes: "",
      source_start_seconds: Number.isFinite(Number(data.source_start_seconds)) ? Math.max(0, Math.floor(Number(data.source_start_seconds))) : null,
      origin: "importado_via_ia",
      createdAt: new Date().toISOString(),
    };
  });
}

function buildSystemPrompt(mode: "single" | "batch", count: number) {
  const outputContract = `Retorne APENAS um array JSON válido com ${count} item${count === 1 ? "" : "s"}. Cada item deve ter:
   - statement: enunciado formatado com quebras de linha quando útil
   - options: array com alternativas, sem A/B/C/D no texto
   - correct_index: índice da alternativa correta, começando em 0
   - explanation: justificativa da resposta correta em 2 ou 3 tópicos curtos separados por quebra de linha (\n), cada tópico uma ideia só, linguagem simples, sem bolinha no texto e sem textão
   - theme: tema principal da questão
   - difficulty: "facil", "medio" ou "dificil"
   - ai_completed_fields: campos que você completou porque faltavam na origem, dentre "enunciado", "alternativas", "gabarito", "explicacao"; vazio se nada faltava
   - missing_fields: campos que faltavam na origem, dentre "enunciado", "alternativas", "gabarito", "explicacao", "imagem"; vazio se nada faltava
   - completeness_notes: nota curta do que faltava e foi completado
   - source_start_seconds: só quando a origem tiver minutos entre colchetes, o segundo inicial do trecho usado; senão null`;

  if (mode === "single") {
    return `Você é um assistente especializado em estruturar questões de múltipla escolha.

Modo selecionado: Criar 1 questão.

Regras obrigatórias:
1. Retorne somente 1 questão.
2. Se o usuário enviou uma questão pronta, inclusive extraída de imagem, interprete e organize apenas aquela questão.
3. Mantenha o sentido original da questão enviada.
4. Não crie variações da questão pronta.
5. Não gere uma lista de 10 questões.
6. Se o conteúdo enviado não for uma questão pronta, crie apenas 1 questão nova com base no conteúdo.
7. Se a questão pronta trouxer alternativas e gabarito, preserve-os sempre que possível.
8. Se a questão pronta não trouxer alternativas suficientes ou gabarito explícito, complete com alternativas plausíveis e defina a resposta correta a partir do conteúdo.
9. ${SELF_CONTAINED_PROMPT_RULE} Se a questão pronta depender de um trecho, tabela ou imagem, inclua no enunciado o contexto necessário para responder; nunca deixe referência órfã à fonte.

${outputContract}`;
  }

  return `Você é um assistente especializado em criar questões novas de múltipla escolha para estudo.

Modo selecionado: Gerar ${count} questões.

Regras obrigatórias:
1. Gere exatamente ${count} questões novas.
2. Use o tema, texto ou conteúdo extraído de imagem como base.
3. Não apenas organize uma questão pronta; neste modo, crie questões novas a partir do material.
4. Varie os enunciados e distribua dificuldades quando fizer sentido.
5. ${SELF_CONTAINED_PROMPT_RULE}

${outputContract}`;
}

function buildPDFPrompt(generationCount: number, questionStart: number, importBatchSize: number) {
  const questionEnd = questionStart + importBatchSize - 1;

  return `Você é um assistente especializado em processar PDFs educacionais.

Sua tarefa é detectar automaticamente se o texto extraído do PDF contém:
1. questões prontas; ou
2. conteúdo de estudo, apostila, resumo ou ebook.

O texto pode vir da leitura de páginas escaneadas, com marcadores "--- Página N ---": ignore os marcadores e junte a questão que continua na página seguinte.

Regras para PDF com questões prontas:
- Importe e organize apenas questões existentes no PDF.
- Mantenha o sentido original das questões.
- Não invente questões novas.
- Use o intervalo solicitado: questões ${questionStart} a ${questionEnd}, considerando a ordem em que aparecem no PDF.
- Retorne no máximo ${importBatchSize} questões prontas.
- Se houver mais de 30 questões no PDF, marque hasMoreThanThirty como true e explique que o usuário deve escolher intervalos.
- Nunca finja que questões excedentes não existem. Informe remainingQuestions quando houver mais questões depois do intervalo retornado.

Regras para PDF de conteúdo de estudo:
- Gere exatamente ${generationCount} questões novas a partir do conteúdo.
- ${SELF_CONTAINED_PROMPT_RULE}
- Só são permitidas quantidades de 10, 20 ou 30 por vez.
- Não gere 100, 500 ou 1000 questões de uma vez.

Cada questão deve ter:
- statement: enunciado
- options: alternativas sem A/B/C/D
- correct_index: índice da correta começando em 0
- explanation: justificativa em 2 ou 3 tópicos curtos separados por quebra de linha (\n), cada tópico uma ideia só, linguagem simples, sem bolinha no texto e sem textão
- theme: tema
- difficulty: "facil", "medio" ou "dificil"
- ai_completed_fields: campos completados porque faltavam no PDF, dentre "enunciado", "alternativas", "gabarito", "explicacao"
- missing_fields: campos que faltavam no PDF, dentre "enunciado", "alternativas", "gabarito", "explicacao", "imagem"
- completeness_notes: nota curta do que faltava e foi completado

Questão de prova quase nunca vem completa: se faltar alternativa, gabarito ou pedaço do enunciado, complete pelo contexto para o aluno estudar e marque nos campos acima. Nunca invente questão nova no modo de questões prontas. Se uma questão pronta depender de trecho, tabela ou imagem do PDF, inclua esse contexto no enunciado importado; não deixe referência órfã do tipo "de acordo com o texto" sem o texto junto.

Retorne APENAS um objeto JSON válido neste formato:
{
  "pdfType": "ready_questions" ou "study_content",
  "questionsFound": número estimado de questões prontas encontradas no PDF; use 0 se for conteúdo de estudo,
  "hasMoreThanThirty": boolean,
  "remainingQuestions": número de questões prontas restantes após o intervalo retornado; use 0 se não houver ou se for conteúdo de estudo,
  "message": resumo curto em português,
  "questions": [ ...questões... ]
}`;
}

async function callChat(systemPrompt: string, userContent: string, maxTokens: number, userId: string | null = null) {
  const openAIResponse = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${Deno.env.get("OPENAI_API_KEY")}`,
    },
    body: JSON.stringify({
      model: AI_MODEL,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userContent },
      ],
      reasoning_effort: "low",
      max_completion_tokens: maxTokens,
    }),
  });
  if (!openAIResponse.ok) {
    const errorText = await openAIResponse.text();
    console.error("OpenAI error response:", errorText);
    throw new Error(FRIENDLY_GENERATION_ERROR);
  }
  const result = await openAIResponse.json();
  await logAiUsage({
    userId,
    promptTokens: Number(result?.usage?.prompt_tokens || 0),
    completionTokens: Number(result?.usage?.completion_tokens || 0),
  });
  return result.choices[0].message.content as string;
}

async function processPDFWithOpenAI(text: string, options: {
  generationCount: number;
  questionStart: number;
  importBatchSize: number;
  isFlashcards?: boolean;
  userId?: string | null;
}) {
  console.log("Enviando texto de PDF para classificação e processamento...");
  const systemPrompt = options.isFlashcards
    ? buildFlashcardPDFPrompt(options.generationCount, options.questionStart, options.importBatchSize)
    : buildPDFPrompt(options.generationCount, options.questionStart, options.importBatchSize);
  const maxTokens = options.generationCount === 30 ? 24000 : 16000;

  // Flashcard inválido (cara de quiz, frente sem pergunta, verso
  // solto) tenta de novo uma vez, mostrando o motivo para a IA.
  let userContent = text;
  for (let attempt = 0; attempt < 2; attempt++) {
    const responseText = await callChat(systemPrompt, userContent, maxTokens, options.userId ?? null);
    let parsed;
    try {
      parsed = extractFirstJson(responseText);
    } catch (error) {
      if (attempt === 0 && isBrokenAiJson(error)) {
        userContent = `${text}\n\n${JSON_CORRECTION_RULE}`;
        continue;
      }
      throw new Error(FRIENDLY_GENERATION_ERROR);
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      if (attempt === 0) {
        userContent = `${text}\n\n${JSON_CORRECTION_RULE}`;
        continue;
      }
      throw new Error(FRIENDLY_GENERATION_ERROR);
    }
    const data = parsed as Record<string, unknown>;
    const pdfType = data.pdfType === "ready_questions" ? "ready_questions" : "study_content";
    const expectedCount = pdfType === "ready_questions" ? options.importBatchSize : options.generationCount;
    let questions;
    try {
      questions = options.isFlashcards
        ? normalizeFlashcards(data.questions, expectedCount, pdfType === "ready_questions")
        : normalizeQuestions(
          data.questions,
          expectedCount,
          pdfType === "ready_questions",
          pdfType === "study_content",
        );
    } catch (error) {
      const sourceReferenceError = String(error?.message || "").includes("ENUNCIADO_REFERENCIA_FONTE");
      if (attempt === 0 && (options.isFlashcards || sourceReferenceError)) {
        userContent = options.isFlashcards
          ? `${text}\n\nCORREÇÃO: a tentativa anterior foi recusada (${error.message}). Refaça TODOS os cartões como flashcard de verdade: frente pergunta direta de conceito terminando com "?", verso respondendo exatamente aquela pergunta, Sem "assinale", sem alternativa, sem afirmativas, sem Tema/Dificuldade. ${SELF_CONTAINED_PROMPT_RULE} Limite duro: frente até 90 caracteres, verso até 120, explicação no máximo 1 frase curta. Se passar, reescreva mais curto.`
          : `${text}\n\nCORREÇÃO: a tentativa anterior foi recusada (${error.message}). Refaça TODAS as questões com enunciado autossuficiente. ${SELF_CONTAINED_PROMPT_RULE}`;
        continue;
      }
      console.error("PDF normalize falhou:", error);
      throw new Error(FRIENDLY_GENERATION_ERROR);
    }
    const questionsFound = typeof data.questionsFound === "number"
      ? data.questionsFound
      : pdfType === "ready_questions"
        ? questions.length
        : 0;
    const returnedEnd = options.questionStart + questions.length - 1;
    const remainingQuestions = typeof data.remainingQuestions === "number"
      ? Math.max(0, data.remainingQuestions)
      : pdfType === "ready_questions"
        ? Math.max(0, questionsFound - returnedEnd)
        : 0;
    if (pdfType === "study_content" && questions.length !== options.generationCount) {
      console.error("PDF study_content count mismatch");
      throw new Error(FRIENDLY_GENERATION_ERROR);
    }
    return {
      questions,
      summary: {
        pdfType,
        questionsFound,
        questionsReturned: questions.length,
        importedRange: pdfType === "ready_questions"
          ? { start: options.questionStart, end: returnedEnd }
          : undefined,
        remainingQuestions,
        hasMoreThanThirty: Boolean(data.hasMoreThanThirty) || questionsFound > 30,
        message: typeof data.message === "string" ? data.message : "",
      },
    };
  }
  throw new Error(FRIENDLY_GENERATION_ERROR);
}

async function generateQuestionWithOpenAI(text: string, mode: "single" | "batch", count: number, isFlashcards = false, userId: string | null = null) {
  console.log("Enviando texto para geração de questão...");
  const systemPrompt = isFlashcards ? buildFlashcardPrompt(count) : buildSystemPrompt(mode, count);
  const maxTokens = mode === "single" ? 6000 : count >= 30 ? 30000 : count >= 20 ? 24000 : 16000;

  let userContent = text;
  for (let attempt = 0; attempt < 2; attempt++) {
    const responseText = await callChat(systemPrompt, userContent, maxTokens, userId);
    let questionData;
    try {
      questionData = extractFirstJson(responseText);
    } catch (jsonError) {
      if (attempt === 0 && isBrokenAiJson(jsonError)) {
        userContent = `${text}\n\n${JSON_CORRECTION_RULE}`;
        continue;
      }
      throw new Error(FRIENDLY_GENERATION_ERROR);
    }
    try {
      return isFlashcards
        ? normalizeFlashcards(questionData, count)
        : normalizeQuestions(questionData, count, false, true);
    } catch (error) {
      const sourceReferenceError = String(error?.message || "").includes("ENUNCIADO_REFERENCIA_FONTE");
      if (attempt === 0) {
        userContent = isFlashcards
          ? `${text}\n\nCORREÇÃO: a tentativa anterior foi recusada (${error.message}). Refaça TODOS os cartões como flashcard de verdade: frente pergunta direta de conceito terminando com "?", verso respondendo exatamente aquela pergunta, Sem "assinale", sem alternativa, sem afirmativas, sem Tema/Dificuldade. ${SELF_CONTAINED_PROMPT_RULE} Limite duro: frente até 90 caracteres, verso até 120, explicação no máximo 1 frase curta. Se passar, reescreva mais curto.`
          : `${text}\n\nCORREÇÃO: a tentativa anterior foi recusada (${error.message}). Refaça TODAS as questões seguindo o contrato à risca, quantidade exata e enunciado autossuficiente. ${SELF_CONTAINED_PROMPT_RULE}`;
        continue;
      }
      console.error("Geracao normalize falhou:", error);
      throw new Error(FRIENDLY_GENERATION_ERROR);
    }
  }
  throw new Error(FRIENDLY_GENERATION_ERROR);
}

// ============================================================
// ESTUDO INTELIGENTE (29/12/2026, aprovado pelo Juliano)
// Mesmo material, 8 jeitos de responder. Cada conceito volta
// em dois formatos diferentes no lote: errou num, reencontra
// no outro. Teto e custo reaproveitam a geracao atual.
// ============================================================
const SMART_FORMATS = [
  "multiple_choice", "true_false", "matching", "ordering",
  "select_all", "fill_blank", "classify", "flashcard",
] as const;

async function serviceRest(path: string, init: RequestInit = {}) {
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) throw new HttpError("Servidor incompleto.", 500);
  const response = await fetch(`${supabaseUrl}/rest/v1/${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      Prefer: "return=representation",
      ...(init.headers || {}),
    },
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    console.error("serviceRest falhou", path, response.status, data);
    throw new HttpError("Não deu para salvar o Estudo Inteligente agora.", 500);
  }
  return data;
}

function smartText(value: unknown, max = 600): string {
  return typeof value === "string"
    ? value.replace(/\*\*([^*]+)\*\*/g, "$1").replace(/\s+/g, " ").trim().slice(0, max)
    : "";
}


function smartTokens(text: string): Set<string> {
  return new Set(
    text
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9 ]+/g, " ")
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => (w.length > 3 && w.endsWith("s") ? w.slice(0, -1) : w)),
  );
}

// Definicao igual ou quase igual no relacionar pares (bug de
// 29/12/2026: quatro "Exame citado na avaliacao hepatica") deixa
// o aluno sem como saber qual combina. Rejeita e o lote inteiro
// e gerado de novo, nunca entrega assim.
function smartTextsTooSimilar(a: string, b: string, limit = 0.65): boolean {
  const ta = smartTokens(a);
  const tb = smartTokens(b);
  if (!ta.size || !tb.size) return true;
  const common = [...ta].filter((w) => tb.has(w)).length;
  const union = new Set([...ta, ...tb]).size;
  if (common / union >= limit) return true;
  const smaller = Math.min(ta.size, tb.size);
  return smaller >= 3 && common === smaller;
}

function assertDistinctTexts(texts: string[], index: number, what: string, limit = 0.65) {
  for (let i = 0; i < texts.length; i++) {
    for (let j = i + 1; j < texts.length; j++) {
      if (smartTextsTooSimilar(texts[i], texts[j], limit)) {
        throw new Error(
          `Item ${index + 1}: ${what} repetido ou genérico demais ("${texts[i]}" x "${texts[j]}"). Cada um precisa ser distinto e específico, sem texto igual ou quase igual e sem definição genérica que sirva para todos.`,
        );
      }
    }
  }
}


// Termo do relacionar nao pode trazer a definicao embutida nem
// repetir o texto da definicao (bug de 30/12/2026: termo ja
// explicando e definicao repetindo o termo). Left e so o nome.
function assertMatchingTermClean(pairs: { left: string; right: string }[], index: number) {
  const stop = new Set(["a","o","as","os","de","da","do","das","dos","e","em","na","no","nas","nos","para","por","com","que","se","ao","aos"]);
  for (const pair of pairs) {
    const leftWords = pair.left.split(/\s+/).filter(Boolean);
    const embedded = /[:;()\u2014\u2013]|\s-\s/.test(pair.left)
      || /\b(responsavel|funcao|serve|usado|usada|utilizado|utilizada|caracterizado|caracterizada)\b/i.test(pair.left.normalize("NFD").replace(/[\u0300-\u036f]/g, ""));
    if (leftWords.length > 6 || embedded) {
      throw new Error(`Item ${index + 1}: termo do relacionar com definição embutida ("${pair.left}"). Left precisa ser só o nome curto do termo, sem explicação.`);
    }
    const leftTokens = [...smartTokens(pair.left)].filter((w) => !stop.has(w) && w.length > 2);
    const rightTokens = smartTokens(pair.right);
    // Nenhuma palavra principal do termo na definicao, nem do
    // proprio nem de outro termo do item: definicao que repete
    // termo ou cita outro termo fica ambigua um termo por vez.
    const repeated = leftTokens.filter((w) => rightTokens.has(w));
    if (repeated.length) {
      throw new Error(`Item ${index + 1}: definição do relacionar repete o termo ("${pair.left}" x "${pair.right}"). A definição não pode repetir nenhuma palavra principal do termo, precisa explicar com outras palavras.`);
    }
    for (const other of pairs) {
      if (other === pair) continue;
      const otherTokens = [...smartTokens(other.left)].filter((w) => !stop.has(w) && w.length > 2);
      const cited = otherTokens.filter((w) => rightTokens.has(w));
      if (cited.length) {
        throw new Error(`Item ${index + 1}: definição do relacionar cita outro termo e fica ambígua ("${pair.left}" x "${pair.right}" cita "${other.left}"). Cada definição só pode servir para o seu termo.`);
      }
    }
    if (rightTokens.size < 4) {
      throw new Error(`Item ${index + 1}: definição do relacionar curta e genérica demais ("${pair.right}"). Precisa ser específica daquele termo.`);
    }
  }
}

// Explicacao do Ordenar tem que ser sobre a sequencia, por que
// cada etapa vem nessa ordem, nao fato generico do tema
// (31/12/2026: etapas do fator intrinseco com explicacao solta
// do tema). Pelo menos 2 topicos precisam falar da ordem
// (antes, depois, primeiro, em seguida, so entao, depende...)
// e citar palavras das etapas. Lote recusado gera de novo.
function assertOrderingExplanation(explanation: string, steps: string[], index: number) {
  const markers = /\b(antes|depois|primeiro|primeira|em seguida|so entao|por isso|depende|vem|chega|comeca|termina|fecha|ultimo|ultima)\b/;
  const topics = explanation.split(/\n+/).map((x) => x.trim()).filter(Boolean);
  const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const aboutSequence = topics.filter((t) => markers.test(plain(t))).length;
  const stepTokens = new Set(steps.flatMap((s) => [...smartTokens(s)]).filter((w) => w.length > 3));
  const cited = [...smartTokens(explanation)].filter((w) => stepTokens.has(w)).length;
  if (aboutSequence < 2 || cited < 3) {
    throw new Error(`Item ${index + 1}: explicação do ordenar precisa ser sobre a sequência, por que cada etapa vem nessa ordem (antes/depois/primeiro/em seguida/só então), citando as etapas. Nada de explicação genérica do tema.`);
  }
}

function smartPoints(format: string, difficulty: number): number {
  const base = ["matching", "ordering", "select_all", "classify"].includes(format) ? 20 : 10;
  return base + (difficulty - 1) * 5;
}

type SmartPreviousItem = {
  format?: unknown; concept?: unknown; concept_key?: unknown;
  prompt?: unknown; payload?: unknown;
};

function smartPayloadTexts(format: string, payload: Record<string, unknown>): string[] {
  const arr = (v: unknown) => Array.isArray(v) ? v : [];
  if (format === "multiple_choice" || format === "fill_blank") return arr(payload.options).map(String);
  if (format === "matching") return arr(payload.pairs).flatMap((x) => {
    const p = (x || {}) as Record<string, unknown>;
    return [String(p.left || ""), String(p.right || "")];
  });
  if (format === "ordering") return arr(payload.steps).map(String);
  if (format === "select_all") return arr(payload.statements).map((x) => String(((x || {}) as Record<string, unknown>).text || ""));
  if (format === "classify") return arr(payload.items).map((x) => String(((x || {}) as Record<string, unknown>).text || ""));
  if (format === "flashcard") return [String(payload.front || ""), String(payload.back || "")];
  return [];
}

function smartNormalizedText(text: string): string {
  return [...smartTokens(text)].sort().join(" ");
}

// Questao repetida disfarcada: enunciado igual ou quase igual,
// mesmo conceito no mesmo formato com pergunta parecida, ou
// alternativas/itens iguais aos de um item anterior.
function assertNotRepeatedSmartItem(
  item: { format: string; concept_key: string; prompt: string; payload: Record<string, unknown> },
  previous: SmartPreviousItem[],
  index: number,
) {
  const generic = /^(relacione|coloque|selecione|ordene|classifique)/i.test(item.prompt) && item.prompt.length < 90;
  const mine = new Set(smartPayloadTexts(item.format, item.payload).map(smartNormalizedText).filter(Boolean));
  for (const prev of previous) {
    const prevPrompt = smartText(prev.prompt, 700);
    const sameConcept = String(prev.concept_key || "") === item.concept_key;
    const sameFormat = String(prev.format || "") === item.format;
    if (prevPrompt && !generic && smartTextsTooSimilar(item.prompt, prevPrompt, 0.8)) {
      throw new Error(`Item ${index + 1}: enunciado repetido ou quase igual ao de uma questão anterior ("${item.prompt}"). Gere só questão nova, que ainda não apareceu.`);
    }
    if (sameConcept && sameFormat && prevPrompt && !generic && smartTextsTooSimilar(item.prompt, prevPrompt, 0.5)) {
      throw new Error(`Item ${index + 1}: mesmo conceito no mesmo formato com a mesma pergunta disfarçada. Conceito errado só volta em formato diferente e com pergunta diferente.`);
    }
    if (sameFormat && mine.size >= 3) {
      const theirs = new Set(smartPayloadTexts(item.format, (prev.payload || {}) as Record<string, unknown>).map(smartNormalizedText).filter(Boolean));
      if (theirs.size >= 3) {
        const common = [...mine].filter((x) => theirs.has(x)).length;
        if (common / Math.max(mine.size, theirs.size) >= 0.75) {
          throw new Error(`Item ${index + 1}: alternativas ou itens iguais aos de uma questão anterior. Gere só conteúdo novo do material.`);
        }
      }
    }
  }
}

function normalizeSmartStudy(data: unknown, expectedCount: number, previousItems: SmartPreviousItem[] = []) {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new BrokenAiJsonError();
  }
  const root = data as Record<string, unknown>;
  if (root.exhausted === true && previousItems.length) {
    return { topics: [], source_summary: "", items: [], exhausted: true };
  }
  const topicsRaw = Array.isArray(root.topics) ? root.topics : [];
  const topics = topicsRaw.map((t) => {
    const o = (t || {}) as Record<string, unknown>;
    return { name: smartText(o.name, 80), goal: smartText(o.goal, 160) };
  }).filter((t) => t.name).slice(0, 6);
  if (topics.length < 2) throw new Error("Estudo Inteligente precisa de pelo menos 2 tópicos");
  const itemsRaw = Array.isArray(root.items) ? root.items : [];
  if (itemsRaw.length !== expectedCount) {
    throw new Error(`Estudo Inteligente: esperado ${expectedCount} itens, recebido ${itemsRaw.length}`);
  }
  const perFormat = expectedCount / SMART_FORMATS.length;
  const counts = new Map<string, number>();
  const concepts = new Map<string, string[]>();

  const items = itemsRaw.map((raw, index) => {
    const o = (raw || {}) as Record<string, unknown>;
    const format = smartText(o.format, 40);
    if (!(SMART_FORMATS as readonly string[]).includes(format)) {
      throw new Error(`Item ${index + 1}: formato inválido ${format}`);
    }
    counts.set(format, (counts.get(format) || 0) + 1);
    const topic = topics.some((t) => t.name === smartText(o.topic, 80))
      ? smartText(o.topic, 80) : topics[index % topics.length].name;
    const concept = smartText(o.concept, 120);
    const conceptKey = smartText(o.concept_key, 80).toLowerCase().replace(/[^a-z0-9]+/g, "-") || concept.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    if (!concept || !conceptKey) throw new Error(`Item ${index + 1}: conceito vazio`);
    concepts.set(conceptKey, [...(concepts.get(conceptKey) || []), format]);
    const difficulty = Math.min(3, Math.max(1, Math.round(Number(o.difficulty) || 1)));
    let prompt = smartText(o.prompt, 700);
    const explanation = typeof o.explanation === "string"
      ? o.explanation.split(/\n+/).map((x) => smartText(x, 240)).filter(Boolean).slice(0, 3).join("\n")
      : "";
    if (explanation.split("\n").filter(Boolean).length < 2) {
      throw new Error(`Item ${index + 1}: explicação precisa de 2 ou 3 tópicos`);
    }
    const payloadRaw = (o.payload || {}) as Record<string, unknown>;
    const payload: Record<string, unknown> = {};
    const strings = (v: unknown, maxItems: number, maxLen = 240) =>
      Array.isArray(v) ? v.map((x) => smartText(x, maxLen)).filter(Boolean).slice(0, maxItems) : [];

    if (format === "multiple_choice" || format === "fill_blank") {
      const options = strings(payloadRaw.options, 4);
      const correct = Number(payloadRaw.correct_index);
      if (options.length !== 4 || new Set(options).size !== 4 || !Number.isInteger(correct) || correct < 0 || correct > 3) {
        throw new Error(`Item ${index + 1}: alternativas inválidas`);
      }
      if (format === "fill_blank" && !prompt.includes("____")) {
        throw new Error(`Item ${index + 1}: lacuna sem ____`);
      }
      payload.options = options;
      payload.correct_index = correct;
    } else if (format === "true_false") {
      if (typeof payloadRaw.correct !== "boolean") throw new Error(`Item ${index + 1}: verdadeiro/falso sem gabarito`);
      payload.correct = payloadRaw.correct;
    } else if (format === "matching") {
      const pairs = (Array.isArray(payloadRaw.pairs) ? payloadRaw.pairs : []).map((x) => {
        const p = (x || {}) as Record<string, unknown>;
        return { left: smartText(p.left, 120), right: smartText(p.right, 220) };
      }).filter((p) => p.left && p.right).slice(0, 4);
      if (pairs.length !== 4) throw new Error(`Item ${index + 1}: relacionar precisa de 4 pares`);
      assertDistinctTexts(pairs.map((x) => x.left), index, "termo do relacionar", 0.8);
      assertDistinctTexts(pairs.map((x) => x.right), index, "definição do relacionar");
      assertMatchingTermClean(pairs, index);
      payload.pairs = pairs;
      if (!prompt) prompt = "Relacione cada termo com a definição certa.";
    } else if (format === "ordering") {
      const steps = strings(payloadRaw.steps, 5);
      if (steps.length < 4) throw new Error(`Item ${index + 1}: ordenar precisa de 4 ou 5 etapas`);
      assertDistinctTexts(steps, index, "etapa do ordenar", 0.8);
      assertOrderingExplanation(explanation, steps, index);
      payload.steps = steps;
      if (!prompt) prompt = "Coloque as etapas na ordem certa.";
    } else if (format === "select_all") {
      const statements = (Array.isArray(payloadRaw.statements) ? payloadRaw.statements : []).map((x) => {
        const p = (x || {}) as Record<string, unknown>;
        return { text: smartText(p.text, 260), correct: p.correct === true };
      }).filter((x) => x.text).slice(0, 5);
      const correctCount = statements.filter((x) => x.correct).length;
      if (statements.length !== 5 || correctCount < 2 || correctCount > 3) {
        throw new Error(`Item ${index + 1}: selecionar todas precisa de 5 afirmações e 2 ou 3 certas`);
      }
      assertDistinctTexts(statements.map((x) => x.text), index, "afirmação do selecionar todas", 0.8);
      payload.statements = statements;
      if (!prompt) prompt = "Selecione todas as afirmações certas.";
    } else if (format === "classify") {
      const groups = strings(payloadRaw.groups, 3, 80);
      const groupItems = (Array.isArray(payloadRaw.items) ? payloadRaw.items : []).map((x) => {
        const p = (x || {}) as Record<string, unknown>;
        return { text: smartText(p.text, 140), group: smartText(p.group, 80) };
      }).filter((x) => x.text && groups.includes(x.group)).slice(0, 6);
      if (groups.length < 2 || groupItems.length !== 6 || groups.some((g) => !groupItems.some((x) => x.group === g))) {
        throw new Error(`Item ${index + 1}: classificar precisa de grupos e 6 itens`);
      }
      assertDistinctTexts(groups, index, "grupo do classificar", 0.8);
      assertDistinctTexts(groupItems.map((x) => x.text), index, "item do classificar", 0.8);
      payload.groups = groups;
      payload.items = groupItems;
      if (!prompt) prompt = "Coloque cada item no grupo certo.";
    } else if (format === "flashcard") {
      const front = smartText(payloadRaw.front || prompt, 160);
      const back = smartText(payloadRaw.back, 260);
      if (!front || !back) throw new Error(`Item ${index + 1}: flashcard sem frente ou verso`);
      prompt = front;
      payload.front = front;
      payload.back = back;
    }
    if (!prompt) throw new Error(`Item ${index + 1}: enunciado vazio`);
    assertSelfContainedPrompt(prompt, `Item ${index + 1}`);
    assertNotRepeatedSmartItem({ format, concept_key: conceptKey, prompt, payload }, previousItems, index);
    return {
      format,
      topic,
      concept,
      concept_key: conceptKey,
      difficulty,
      points: smartPoints(format, difficulty),
      prompt,
      payload,
      explanation,
      source_start_seconds: Number.isFinite(Number(o.source_start_seconds)) && o.source_start_seconds !== null
        ? Math.max(0, Math.floor(Number(o.source_start_seconds))) : null,
    };
  });

  for (const format of SMART_FORMATS) {
    if (counts.get(format) !== perFormat) {
      throw new Error(`Estudo Inteligente: formato ${format} veio ${counts.get(format) || 0}, esperado ${perFormat}`);
    }
  }
  // Cada conceito volta exatamente duas vezes, em formatos
  // diferentes: e o reencontro depois do erro. Se a IA quebrar o
  // pareamento, repara pareando itens de formatos diferentes em
  // vez de derrubar o lote inteiro (31/12/2026: conceito órfão
  // fez a criação logada falhar depois de 2 chamadas de IA).
  const pareamentoQuebrado = [...concepts.values()].some(
    (formats) => formats.length !== 2 || formats[0] === formats[1],
  );
  if (pareamentoQuebrado) {
    const restantes = [...items];
    const pares: typeof items[] = [];
    while (restantes.length) {
      const primeiro = restantes.shift()!;
      const idx = restantes.findIndex((x) => x.format !== primeiro.format);
      const segundo = idx >= 0 ? restantes.splice(idx, 1)[0] : restantes.shift();
      pares.push(segundo ? [primeiro, segundo] : [primeiro]);
    }
    for (const par of pares) {
      const conceito = par[0].concept;
      const chave = par[0].concept_key;
      for (const item of par) {
        item.concept = conceito;
        item.concept_key = chave;
      }
    }
  }
  // Dentro do proprio lote tambem nao repete enunciado.
  items.forEach((item, index) => {
    assertNotRepeatedSmartItem(item, items.slice(0, index), index);
  });
  return {
    topics,
    source_summary: smartText(root.source_summary, 3000),
    items,
    exhausted: false,
  };
}

function buildSmartStudyPrompt(count: number, options: {
  difficultyLevel: number;
  focusConcepts: string[];
  avoidConcepts: string[];
  subject: string;
  previousItems?: SmartPreviousItem[];
}) {
  const previous = options.previousItems || [];
  const previousList = previous.slice(-80).map((x) =>
    `- [${smartText(x.format, 40)}] ${smartText(x.concept, 120)} (${smartText(x.concept_key, 80)}): ${smartText(x.prompt, 180)}`
  ).join("\n");
  const perFormat = count / 8;
  return `Você monta o ESTUDO INTELIGENTE do Passei Fácil: o aluno aprende o material respondendo de 8 jeitos diferentes, uma pergunta por tela, sem cara de prova.

Crie exatamente ${count} itens a partir do material enviado, ${perFormat} de cada formato:
multiple_choice, true_false, matching, ordering, select_all, fill_blank, classify, flashcard.

Regras que não podem falhar:
- São ${count / 2} conceitos. Cada conceito aparece exatamente 2 vezes, em formatos diferentes, com o mesmo concept_key. A segunda aparição fica pelo menos 3 posições depois da primeira, para o aluno reencontrar o conceito de outro jeito.
- Misture a ordem dos formatos, nunca dois iguais seguidos.
- Nível de dificuldade alvo: ${options.difficultyLevel} de 3. difficulty de cada item entre 1 e 3, perto do alvo.
${options.focusConcepts.length ? `- Conceitos que o aluno errou e precisam voltar primeiro: ${options.focusConcepts.join("; ")}.` : ""}
${options.avoidConcepts.length ? `- Conceitos já dominados, evite repetir igual: ${options.avoidConcepts.join("; ")}.` : ""}
${options.subject ? `- Matéria informada: ${options.subject}.` : ""}
${previous.length ? `- LOTE SEGUINTE, TRAVA DE REPETIÇÃO: já foram geradas ${previous.length} questões desta sessão, listadas no fim. Gere só questões NOVAS, de conteúdo do material que ainda não apareceu. PROIBIDO repetir enunciado igual ou quase igual, a mesma pergunta disfarçada, alternativas iguais ou o mesmo conceito no mesmo formato. Conceito que o aluno errou pode voltar, mas só em formato diferente e com pergunta diferente. Se o material não tiver conteúdo novo suficiente para ${count} itens sem repetir e sem inventar fora do material, retorne apenas {"exhausted": true, "topics": [], "source_summary": "", "items": []}. Não encha o lote com repetição.` : ""}
- Use só o material. Se o material for só um tema curto, ensine o tema com conhecimento correto e direto, sem inventar dado de prova.
- prompt curto e claro, linguagem simples de aluno. Nada de "assinale a alternativa correta".
- ${SELF_CONTAINED_PROMPT_RULE} Vale para o prompt dos 8 formatos, inclusive select_all: nunca "quais descrições estão de acordo com o material?", sempre a pergunta direta, tipo "quais descrições estão corretas?".
- explanation em 2 ou 3 tópicos curtos separados por \\n, cada um uma ideia, sem bolinha. Vale para todos os formatos, inclusive relacionar e classificar.
- topics: 3 a 6 tópicos do material, name curto e goal de uma frase. O topic de cada item é exatamente um desses names.

Payload por formato:
- multiple_choice: payload {options: 4 alternativas, correct_index: 0 a 3}
- true_false: prompt é a afirmação para julgar; payload {correct: true ou false}. Varie entre verdadeiras e falsas.
- matching: payload {pairs: 4 pares {left: SÓ o nome curto do termo, sem definição embutida, sem dois-pontos, parênteses ou explicação; right: definição curta, DISTINTA e específica daquele termo, SEM repetir o termo nem as palavras principais dele, explicando com outras palavras}}. PROIBIDO repetir definição igual ou quase igual e PROIBIDO definição genérica que sirva para todos os termos, tipo "exame citado na avaliação hepática" para AST, ALT, Gama-GT e Bilirrubinas. Cada right precisa dizer o que diferencia aquele termo dos outros três e só servir para ele: o aluno vê um termo por vez com as 4 definições e escolhe uma, então teste mentalmente trocar as definições entre os termos, se alguma também servir para outro termo, refaça. Nenhuma palavra principal de nenhum termo pode aparecer em nenhuma definição.
- ordering: payload {steps: 4 ou 5 etapas NA ORDEM CERTA}. A explanation do ordering é SÓ sobre a sequência: 2 ou 3 tópicos dizendo por que cada etapa vem nessa ordem, o que precisa acontecer antes para a próxima fazer sentido, usando antes/depois/primeiro/em seguida/só então e citando as etapas na ordem. PROIBIDO explicação genérica do tema no ordering: fato solto sobre o assunto, sem falar da ordem, é recusado. Exemplo do jeito certo: "Primeiro o fator intrínseco é secretado no estômago, porque é lá que ele é produzido\\nSó depois ele forma o complexo com a vitamina B12 e o complexo chega ao íleo\\nA absorção fecha a sequência porque só acontece no íleo, com o complexo já formado"
- select_all: payload {statements: 5 afirmações {text, correct}, com 2 ou 3 certas, todas distintas, nenhuma repetida ou quase igual}
- fill_blank: prompt é a frase com ____ no lugar da palavra; payload {options: 4 palavras ou trechos curtos, correct_index}
- classify: payload {groups: 2 ou 3 grupos distintos, items: 6 itens distintos {text, group}, cada grupo com pelo menos 1 item, nenhum item repetido ou quase igual}
- flashcard: payload {front: pergunta direta curta, back: resposta curta}; prompt igual ao front

Retorne APENAS um objeto JSON válido:
{
  "topics": [{"name": "...", "goal": "..."}],
  "source_summary": "resumo fiel do material em até 1200 caracteres, para gerar os próximos lotes do mesmo material",
  "items": [{
    "format": "...", "topic": "...", "concept": "...", "concept_key": "slug-do-conceito",
    "difficulty": 1, "prompt": "...", "payload": {}, "explanation": "tópico 1\\ntópico 2",
    "source_start_seconds": null
  }]
}
source_start_seconds só quando a origem tiver segundos entre colchetes, copiando o número do trecho usado. Senão null.${previous.length ? `\n\nQuestões já geradas nesta sessão, NÃO repita nenhuma:\n${previousList}` : ""}`;
}

async function generateSmartStudy(text: string, count: number, options: {
  userId: string | null;
  difficultyLevel: number;
  focusConcepts: string[];
  avoidConcepts: string[];
  subject: string;
  previousItems?: SmartPreviousItem[];
}) {
  const systemPrompt = buildSmartStudyPrompt(count, options);
  let userContent = text.slice(0, 70000);
  for (let attempt = 0; attempt < 3; attempt++) {
    const responseText = await callChat(systemPrompt, userContent, 22000, options.userId);
    try {
      const normalized = normalizeSmartStudy(extractFirstJson(responseText), count, options.previousItems || []);
      // Material coberto so vale depois de insistir uma vez
      // procurando parte do material ainda nao usada.
      if (normalized.exhausted && attempt === 0) {
        throw new Error("material_coberto_tentar_de_novo");
      }
      return normalized;
    } catch (error) {
      if (attempt === 2) {
        console.error("Estudo Inteligente geracao falhou:", error);
        throw new Error(FRIENDLY_GENERATION_ERROR);
      }
      userContent = `${text.slice(0, 70000)}\n\n${isBrokenAiJson(error) ? JSON_CORRECTION_RULE + " " : ""}CORREÇÃO: ${error.message === "material_coberto_tentar_de_novo" ? "antes de dizer que o material acabou, procure partes do material ainda não usadas e gere só questões novas delas. Só retorne exhausted se realmente não houver conteúdo novo sem repetir. " : ""} a tentativa anterior foi recusada (${error.message}). Refaça o lote inteiro seguindo o contrato à risca: exatamente ${count} itens, ${count / 8} de cada um dos 8 formatos, cada conceito exatamente 2 vezes em formatos diferentes com o mesmo concept_key, payload completo por formato, explicação em 2 ou 3 tópicos separados por quebra de linha e, no relacionar pares, definições distintas e específicas de cada termo, sem repetir texto igual ou quase igual e sem definição genérica que sirva para todos. O mesmo vale para classificar e selecionar todas, sem itens repetidos. Nenhuma questão pode repetir enunciado, alternativas ou a mesma pergunta disfarçada de questão já gerada nesta sessão; conceito errado só volta em formato diferente e pergunta diferente. ${SELF_CONTAINED_PROMPT_RULE}`;
    }
  }
  throw new Error(FRIENDLY_GENERATION_ERROR);
}

async function persistSmartStudy(input: {
  userId: string;
  quizId: string | null;
  session: Record<string, unknown> | null;
  subject: string;
  sourceType: string;
  sourceText: string;
  smart: ReturnType<typeof normalizeSmartStudy>;
}) {
  let session = input.session;
  if (!session) {
    if (!input.quizId) throw new HttpError("Estudo Inteligente sem quiz.", 422);
    const quizzes = await serviceRest(
      `quizzes?id=eq.${encodeURIComponent(input.quizId)}&user_id=eq.${input.userId}&select=id,kind,title,course`,
    );
    const quiz = Array.isArray(quizzes) ? quizzes[0] : null;
    if (!quiz) throw new HttpError("Quiz do Estudo Inteligente não encontrado.", 404);
    const created = await serviceRest("smart_study_sessions", {
      method: "POST",
      body: JSON.stringify({
        quiz_id: input.quizId,
        user_id: input.userId,
        subject: input.subject || String(quiz.course || ""),
        source_type: input.sourceType,
        source_text: input.sourceText.slice(0, 70000),
        source_summary: input.smart.source_summary,
        topics: input.smart.topics,
      }),
    });
    session = Array.isArray(created) ? created[0] : created;
  }
  if (!session?.id) throw new HttpError("Não deu para salvar o Estudo Inteligente agora.", 500);

  const existing = await serviceRest(
    `smart_study_items?session_id=eq.${session.id}&select=position&order=position.desc&limit=1`,
  );
  const start = Array.isArray(existing) && existing[0] ? Number(existing[0].position) + 1 : 0;
  const rows = input.smart.items.map((item, index) => ({
    session_id: session!.id,
    user_id: input.userId,
    position: start + index,
    ...item,
  }));
  const inserted = await serviceRest("smart_study_items", {
    method: "POST",
    body: JSON.stringify(rows),
  });

  const oldTopics = Array.isArray(session.topics) ? session.topics as { name: string; goal: string }[] : [];
  const mergedTopics = [...oldTopics];
  for (const topic of input.smart.topics) {
    if (!mergedTopics.some((t) => t.name === topic.name)) mergedTopics.push(topic);
  }
  await serviceRest(`smart_study_sessions?id=eq.${session.id}`, {
    method: "PATCH",
    body: JSON.stringify({
      topics: mergedTopics.slice(0, 8),
      source_summary: input.smart.source_summary || String(session.source_summary || ""),
      updated_at: new Date().toISOString(),
    }),
  }).catch((error) => console.error("atualizar sessão smart falhou", error));

  return {
    sessionId: String(session.id),
    items: Array.isArray(inserted) ? inserted : rows,
  };
}
