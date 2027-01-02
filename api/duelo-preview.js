// Preview (OG) so da rota de duelo. Antes o index.html inteiro
// era o cartao "Voce foi desafiado", entao QUALQUER link do site
// (landing, planos, cadastro) aparecia no WhatsApp como duelo.
// Agora o index.html e generico e so robo de preview em
// /duelo/:id cai aqui (rewrite com has user-agent no vercel.json);
// pessoa de verdade continua recebendo o app normalmente.
export default function handler(req, res) {
  const id = String(req.query?.id || "").replace(/[^a-zA-Z0-9-]/g, "");
  const host = req.headers["x-forwarded-host"] || req.headers.host || "passeifacil.com.br";
  const url = `https://${host}/duelo/${id}`;
  const titulo = "\u{1F94A} Você foi desafiado no Passei Fácil";
  const descricao =
    "Aceite o duelo de 10 ou 25 questões: os dois respondem as mesmas questões ao mesmo tempo, 30 segundos por questão. Quem acertar mais e mais rápido ganha!";
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=3600");
  res.status(200).send(`<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="UTF-8" />
<title>${titulo}</title>
<meta name="description" content="${descricao}" />
<meta property="og:site_name" content="Passei Fácil" />
<meta property="og:title" content="${titulo}" />
<meta property="og:description" content="${descricao}" />
<meta property="og:type" content="website" />
<meta property="og:url" content="${url}" />
<meta property="og:image" content="https://${host}/icon.png" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${titulo}" />
<meta name="twitter:description" content="${descricao}" />
<meta name="twitter:image" content="https://${host}/icon.png" />
</head><body><a href="${url}">Abrir o duelo no Passei Fácil</a></body></html>`);
}
