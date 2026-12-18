// Cartão de uma oportunidade (PNG 1080x1350, formato de post) gerado no navegador.
// Mostra título, fonte, prazo, data da atualização, QR code para a página no Radar
// e o vínculo institucional. Nada sai do aparelho: o QR é feito por
// vendor/qrcode-generator-1.4.4/qrcode.js e o desenho num <canvas>.
const L = 1080, A = 1350, M = 72;
const AZUL = "#0b4a8b", AZUL_ESCURO = "#083a6e", TEXTO = "#14213d", SUAVE = "#3f4b5f";
const FONTE = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

function carregarScript(src) {
  return new Promise((ok, erro) => {
    if (window.qrcode) return ok();
    const s = document.createElement("script");
    s.src = src; s.onload = ok; s.onerror = () => erro(new Error("sem QR"));
    document.head.append(s);
  });
}
function carregarImagem(src) {
  return new Promise((ok, erro) => { const i = new Image(); i.onload = () => ok(i); i.onerror = erro; i.src = src; });
}
// Quebra o texto em linhas que cabem na largura; corta com "…" depois de maxLinhas.
function linhas(ctx, texto, largura, maxLinhas) {
  const palavras = String(texto || "").split(/\s+/).filter(Boolean), saida = [];
  let atual = "";
  for (const p of palavras) {
    const teste = atual ? atual + " " + p : p;
    if (ctx.measureText(teste).width <= largura || !atual) atual = teste;
    else { saida.push(atual); atual = p; }
  }
  if (atual) saida.push(atual);
  if (saida.length > maxLinhas) {
    const cortadas = saida.slice(0, maxLinhas);
    let ultima = cortadas[maxLinhas - 1];
    while (ultima && ctx.measureText(ultima + "…").width > largura) ultima = ultima.replace(/\s*\S+$/, "");
    cortadas[maxLinhas - 1] = ultima + "…";
    return cortadas;
  }
  return saida;
}
function retangulo(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

// dados: { titulo, tipo, fonte, prazo (texto), atualizado (texto), endereco }
export async function gerarCartao(dados) {
  await carregarScript(new URL("../vendor/qrcode-generator-1.4.4/qrcode.js", import.meta.url).href);
  const brasao = await carregarImagem(new URL("../marca/ufal-extenso-branca.png", import.meta.url).href).catch(() => null);
  const c = document.createElement("canvas");
  c.width = L; c.height = A;
  const ctx = c.getContext("2d");
  ctx.textBaseline = "top";

  // Fundo e faixa superior
  ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, L, A);
  const g = ctx.createLinearGradient(0, 0, L, 0); g.addColorStop(0, AZUL); g.addColorStop(1, AZUL_ESCURO);
  ctx.fillStyle = g; ctx.fillRect(0, 0, L, 150);
  ctx.fillStyle = "#ffffff"; ctx.font = `700 46px ${FONTE}`;
  ctx.fillText("Radar de Oportunidades", M, 50);

  let y = 200;
  ctx.fillStyle = AZUL; ctx.font = `700 34px ${FONTE}`;
  ctx.fillText(String(dados.tipo || "Oportunidade").toUpperCase(), M, y);
  y += 62;
  ctx.fillStyle = TEXTO; ctx.font = `800 60px ${FONTE}`;
  for (const l of linhas(ctx, dados.titulo, L - 2 * M, 4)) { ctx.fillText(l, M, y); y += 72; }
  y += 14;
  ctx.fillStyle = SUAVE; ctx.font = `400 36px ${FONTE}`;
  for (const l of linhas(ctx, "Divulgado por " + dados.fonte, L - 2 * M, 2)) { ctx.fillText(l, M, y); y += 46; }

  // Prazo
  y += 24;
  ctx.fillStyle = "#fff1e6"; retangulo(ctx, M, y, L - 2 * M, 130, 24); ctx.fill();
  ctx.fillStyle = "#9a3412"; ctx.font = `600 32px ${FONTE}`; ctx.fillText(dados.prazoRotulo || "Prazo", M + 36, y + 20);
  ctx.font = `800 52px ${FONTE}`; ctx.fillText(dados.prazo, M + 36, y + 60);
  y += 166;

  // QR e endereço
  // O QR fica logo acima do rodapé (A - 200), nunca por baixo dele.
  const lado = 260, qx = M, qy = Math.min(Math.max(y, A - 230 - lado - 30), A - 200 - lado - 24);
  const qr = window.qrcode(0, "M"); qr.addData(dados.endereco); qr.make();
  const n = qr.getModuleCount(), cel = Math.floor((lado - 24) / n), desl = (lado - cel * n) / 2;
  ctx.fillStyle = "#ffffff"; ctx.strokeStyle = "#c9d3e0"; ctx.lineWidth = 2;
  retangulo(ctx, qx, qy, lado, lado, 16); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#000000";
  for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (qr.isDark(r, k)) ctx.fillRect(qx + desl + k * cel, qy + desl + r * cel, cel, cel);
  const tx = qx + lado + 40, tl = L - M - tx;
  let ty = qy + 30;
  ctx.fillStyle = TEXTO; ctx.font = `700 36px ${FONTE}`;
  for (const l of linhas(ctx, "Veja os detalhes e o edital oficial", tl, 2)) { ctx.fillText(l, tx, ty); ty += 46; }
  ty += 10; ctx.fillStyle = SUAVE; ctx.font = `400 30px ${FONTE}`;
  for (const l of linhas(ctx, "Aponte a câmera para o código. Confira sempre o edital antes de se inscrever.", tl, 4)) { ctx.fillText(l, tx, ty); ty += 40; }
  ty += 10; ctx.font = `400 26px ${FONTE}`;
  ctx.fillText("Atualizado em " + dados.atualizado, tx, Math.min(ty, qy + lado - 30));

  // Rodapé institucional (versão negativa do brasão, acima de 70 px)
  ctx.fillStyle = g; ctx.fillRect(0, A - 200, L, 200);
  let rx = M;
  if (brasao) { const h = 150, w = h * brasao.width / brasao.height; ctx.drawImage(brasao, M, A - 175, w, h); rx = M + w + 32; }
  ctx.fillStyle = "#ffffff"; ctx.font = `400 30px ${FONTE}`;
  let ry = A - 140;
  for (const l of linhas(ctx, "Projeto de extensão da Universidade Federal de Alagoas · Unidade Educacional Penedo", L - M - rx, 3)) {
    ctx.fillText(l, rx, ry); ry += 40;
  }
  return new Promise(ok => c.toBlob(ok, "image/png"));
}
