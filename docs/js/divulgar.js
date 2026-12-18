// divulgar.html: link com filtros prontos, cartaz A4 com QR code e textos curtos.
// O QR é gerado no navegador (js/vendor/qrcode.js); nada sai do aparelho.
import * as FB from "./firebase.js";
const RC = window.RC, el = RC.el, $ = id => document.getElementById(id);
let DADOS = null;

// Área escolhida: "g:Nome da grande área" ou "a:slug-da-area".
function escolha() {
  const v = $("div-area").value, publico = $("div-publico").value;
  const f = { publico: publico ? [publico] : [] };
  if (v.startsWith("g:")) f.grande = [v.slice(2)];
  if (v.startsWith("a:")) f.area = [v.slice(2)];
  return f;
}
function areasDaEscolha(f) {
  if (f.area) return new Set(f.area);
  if (f.grande) return new Set((DADOS.grandes_areas || {})[f.grande[0]] || []);
  return null;
}
function nomeDaEscolha(f) {
  const area = f.area ? DADOS.areas[f.area[0]] : f.grande ? f.grande[0] : "todas as áreas";
  const publico = f.publico.length ? RC.PUBLICOS[f.publico[0]] : "";
  return { area, publico };
}
// Mesma regra da lista: sem prazo vencido; "Geral" entra em qualquer área;
// público não informado entra em qualquer público.
function contar(f) {
  const areas = areasDaEscolha(f), hoje = RC.isoSP(new Date());
  return DADOS.itens.filter(i => {
    if (i.prazo && i.prazo < hoje) return false;
    const ia = i.areas || [];
    if (areas && !ia.includes("geral") && !ia.some(a => areas.has(a))) return false;
    const p = i.publico || [];
    if (f.publico.length && p.length && !p.some(x => f.publico.includes(x))) return false;
    return true;
  }).length;
}
function linkAbsoluto(f) {
  return new URL(RC.linkFiltros(f), location.href).href;
}
function desenharQr(texto) {
  const qr = window.qrcode(0, "M");
  qr.addData(texto);
  qr.make();
  $("cartaz-qr").innerHTML = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
  const svg = $("cartaz-qr").querySelector("svg");
  if (svg) { svg.setAttribute("aria-hidden", "true"); svg.removeAttribute("width"); svg.removeAttribute("height"); }
}

function atualizar() {
  const f = escolha(), link = linkAbsoluto(f), n = contar(f), { area, publico } = nomeDaEscolha(f);
  $("div-link").value = link;
  $("div-abrir").href = RC.linkFiltros(f);
  $("div-conta").textContent = `Hoje são ${n} ${n === 1 ? "oportunidade aberta" : "oportunidades abertas"} nesta seleção.`;
  $("cartaz-titulo").textContent = (f.area || f.grande ? "em " + area : "para todas as áreas") + (publico ? " · " + publico : "");
  const data = new Date().toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: "numeric", timeZone: "America/Sao_Paulo" });
  $("cartaz-numero").textContent = $("div-mostrar-numero").checked ? `${n} abertas em ${data}` : "";
  $("cartaz-url").textContent = link.replace(/^https?:\/\//, "");
  desenharQr(link);
  const sobre = (f.area || f.grande ? area : "todas as áreas") + (publico ? ", para " + publico.toLowerCase() : "");
  $("txt-estudantes").value =
    `Procurando bolsa, edital, evento ou seleção? O Radar de Oportunidades reúne as chamadas das fontes oficiais, com o prazo de cada uma, e atualiza todo dia.\n\n` +
    `Este link já abre filtrado para ${sobre}:\n${link}\n\n` +
    `É gratuito e não precisa de cadastro para consultar. Dá para instalar no celular e assinar o calendário de prazos.\n\n` +
    `Projeto de extensão da Universidade Federal de Alagoas · Unidade Educacional Penedo.`;
  $("txt-coordenacao").value =
    `Prezados(as),\n\n` +
    `O Radar de Oportunidades é um projeto de extensão da Universidade Federal de Alagoas (Unidade Educacional Penedo) que reúne editais, bolsas, eventos, prêmios e seleções publicados nas páginas oficiais de agências e instituições. A lista é atualizada todos os dias e cada item leva ao edital original.\n\n` +
    `Sugerimos divulgar aos estudantes e docentes o link já filtrado para ${sobre}:\n${link}\n\n` +
    `O acesso é gratuito e não exige cadastro. Há um cartaz para impressão com QR code em ${new URL("divulgar.html", location.href).href}.\n\n` +
    `Atenciosamente,`;
}

function preencherSelects() {
  const sel = $("div-area");
  for (const [grande, lista] of Object.entries(DADOS.grandes_areas || {})) {
    const grupo = el("optgroup", { label: grande });
    grupo.append(el("option", { value: "g:" + grande, texto: grande + " (todas)" }));
    for (const a of lista) if (DADOS.areas[a]) grupo.append(el("option", { value: "a:" + a, texto: DADOS.areas[a] }));
    sel.append(grupo);
  }
  for (const [k, v] of Object.entries(RC.PUBLICOS)) $("div-publico").append(el("option", { value: k, texto: v }));
  // Chegando de "Divulgar" com uma área no endereço (ex.: divulgar.html?grande=ciencias-humanas)
  const u = new URLSearchParams(location.search);
  const g = Object.keys(DADOS.grandes_areas || {}).find(n => RC.slugGrande(n) === u.get("grande"));
  if (g) sel.value = "g:" + g;
  else if (DADOS.areas[u.get("area")]) sel.value = "a:" + u.get("area");
  if (RC.PUBLICOS[u.get("publico")]) $("div-publico").value = u.get("publico");
}

async function copiar(texto, msg, ok) {
  try { await navigator.clipboard.writeText(texto); $(msg).textContent = ok; }
  catch (e) { $(msg).textContent = "Não foi possível copiar sozinho. Selecione o texto e copie."; }
  $(msg).hidden = false;
}

(async () => {
  try {
    const r = await fetch("dados.json", { cache: "no-cache" });
    if (!r.ok) throw new Error("HTTP " + r.status);
    DADOS = await r.json();
    preencherSelects();
    for (const id of ["div-area", "div-publico", "div-mostrar-numero"]) $(id).addEventListener("change", atualizar);
    $("div-copiar").addEventListener("click", () => copiar($("div-link").value, "div-copiado", "Link copiado."));
    for (const b of document.querySelectorAll("[data-copiar]"))
      b.addEventListener("click", () => copiar($(b.dataset.copiar).value, "txt-copiado", "Texto copiado."));
    $("div-imprimir").addEventListener("click", () => window.print());
    atualizar();
  } catch (e) {
    $("aviso-divulgar").textContent = "Não foi possível carregar as oportunidades agora. Tente de novo mais tarde.";
    $("aviso-divulgar").hidden = false;
  }
  await FB.montarTopo().catch(() => null);
})();
