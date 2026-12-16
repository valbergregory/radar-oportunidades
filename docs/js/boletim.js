// boletim.html: boletim semanal montado no navegador a partir de dados.json.
// Novidades = coletadas nos últimos 7 dias; prazos = os que vencem nos próximos 21.
// Área e público ficam no endereço (?area=&publico=), para compartilhar o mesmo recorte.
// Nada é enviado: "Compartilhar" e "WhatsApp" usam o próprio aparelho da pessoa.
import * as FB from "./firebase.js";
const RC = window.RC, el = RC.el, $ = id => document.getElementById(id);
const DIAS_NOVO = 7, DIAS_PRAZO = 21, MAX_TEXTO = 12;  // itens por seção no texto (WhatsApp tem limite)
const ORDEM_TIPOS = Object.keys(RC.TIPOS);

const iso = d => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
const curta = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit" });
const urlDe = i => new URL("oportunidade.html?id=" + encodeURIComponent(i.id), location.href).href;

function recorte(dados, area, publico) {
  const hoje = RC.dataLocal(RC.isoSP(new Date()));  // dia de hoje em Brasília, como os prazos
  const desde = new Date(hoje); desde.setDate(desde.getDate() - DIAS_NOVO);
  const ate = new Date(hoje); ate.setDate(ate.getDate() + DIAS_PRAZO);
  const serve = i => (!i.prazo || i.prazo >= iso(hoje))
    && (!area || (i.areas || []).includes(area) || (i.areas || []).includes("geral"))
    && (!publico || !(i.publico || []).length || i.publico.includes(publico));
  const itens = dados.itens.filter(serve);
  const prazos = itens.filter(i => i.prazo && i.prazo <= iso(ate)).sort((a, b) => a.prazo.localeCompare(b.prazo));
  const novas = itens.filter(i => i.coletado_em && i.coletado_em >= iso(desde))
    .sort((a, b) => ORDEM_TIPOS.indexOf(a.tipo) - ORDEM_TIPOS.indexOf(b.tipo) || (a.prazo || "9").localeCompare(b.prazo || "9"));
  return { prazos, novas, hoje };
}

function descricao(dados, area, publico) {
  return [area ? "Área: " + (dados.areas[area] || area) : "Todas as áreas",
          publico ? "Para: " + (RC.PUBLICOS[publico] || publico).toLowerCase() : "todos os públicos"].join(" · ");
}

function linhaItem(i, novaTambem) {
  const prazo = i.prazo ? "Prazo: " + RC.fmtData.format(RC.dataLocal(i.prazo)) + " (" + RC.contagem(i.prazo) + ")" : "Prazo: confira no edital";
  return el("li", {},
    el("a", { href: urlDe(i), texto: i.titulo }),
    novaTambem ? el("span", {}, " ", el("span", { class: "selo-mudou", texto: "Nova" })) : null,
    el("div", { class: "areas", texto: `${RC.TIPOS[i.tipo] || i.tipo} · ${i.fonte} · ${prazo}` }),
    el("div", { class: "so-imprimir areas", texto: urlDe(i) }));
}

function desenhar(dados, area, publico) {
  const { prazos, novas, hoje } = recorte(dados, area, publico);
  const novasIds = new Set(novas.map(i => i.id));
  const porTipo = ORDEM_TIPOS.map(t => [t, novas.filter(i => i.tipo === t)]).filter(([, l]) => l.length);
  $("boletim").replaceChildren(
    el("h2", { id: "titulo-boletim", texto: "Radar de Oportunidades · boletim de " + RC.fmtData.format(hoje) }),
    el("p", { class: "areas", texto: descricao(dados, area, publico) + " · dados atualizados em " + dados.atualizado }),
    el("h3", { texto: `Prazos nos próximos ${DIAS_PRAZO} dias (${prazos.length})` }),
    prazos.length ? el("ul", { class: "lista-boletim" }, ...prazos.map(i => linhaItem(i, novasIds.has(i.id))))
                  : el("p", { class: "areas", texto: "Nenhum prazo identificado nesse período." }),
    el("h3", { texto: `Novidades da semana (${novas.length})` }),
    porTipo.length ? el("div", {}, ...porTipo.flatMap(([t, lista]) => [
      el("h4", { texto: RC.TIPOS[t] || t }), el("ul", { class: "lista-boletim" }, ...lista.map(i => linhaItem(i, false)))]))
                   : el("p", { class: "areas", texto: "Nada novo nos últimos 7 dias com esse recorte." }),
    el("p", { class: "caixa-info", html: RC.I.info }, el("span", { texto:
      "Os prazos são estimados automaticamente. Confira sempre no edital original antes de se inscrever." })));
  return { prazos, novas };
}

// Texto para WhatsApp e afins (*negrito* do WhatsApp; sem emojis para ler bem em qualquer app).
function texto(dados, area, publico, { prazos, novas }) {
  const item = i => `• ${i.titulo} (${i.fonte}${i.prazo ? ", até " + curta.format(RC.dataLocal(i.prazo)) : ""})\n${urlDe(i)}`;
  const secao = (titulo, lista) => lista.length
    ? [`*${titulo}*`, ...lista.slice(0, MAX_TEXTO).map(item), ...(lista.length > MAX_TEXTO ? [`… e mais ${lista.length - MAX_TEXTO}.`] : []), ""] : [];
  return [`*Radar de Oportunidades · boletim de ${RC.fmtData.format(new Date())}*`, descricao(dados, area, publico), "",
          ...secao(`Prazos nos próximos ${DIAS_PRAZO} dias`, prazos), ...secao("Novidades da semana", novas),
          "Boletim completo: " + location.href, "Prazos estimados: confira sempre no edital.", "",
          "Radar de Oportunidades · projeto de extensão da Universidade Federal de Alagoas (Unidade Educacional Penedo)"].join("\n");
}

function avisar(msg) { const m = $("aviso-boletim"); m.textContent = msg; m.hidden = false; }

(async () => {
  let dados;
  try { dados = await RC.dados(); }
  catch (e) { $("boletim").replaceChildren(el("p", { class: "areas", texto: "Não foi possível carregar o boletim. Verifique a conexão." })); return; }
  const selArea = $("boletim-area"), selPublico = $("boletim-publico");
  selArea.append(...RC.opcoesAreas(dados.areas, dados.grandes_areas));
  selPublico.append(...Object.entries(RC.PUBLICOS).map(([v, r]) => el("option", { value: v, texto: r })));
  const params = new URLSearchParams(location.search);
  if (dados.areas[params.get("area")]) selArea.value = params.get("area");
  if (RC.PUBLICOS[params.get("publico")]) selPublico.value = params.get("publico");

  let atual;
  const montar = () => {
    const q = new URLSearchParams();
    if (selArea.value) q.set("area", selArea.value);
    if (selPublico.value) q.set("publico", selPublico.value);
    history.replaceState(null, "", location.pathname + (q.toString() ? "?" + q : ""));
    atual = desenhar(dados, selArea.value, selPublico.value);
    $("whatsapp").href = "https://wa.me/?text=" + encodeURIComponent(texto(dados, selArea.value, selPublico.value, atual));
    $("aviso-boletim").hidden = true;
  };
  selArea.addEventListener("change", montar);
  selPublico.addEventListener("change", montar);
  montar();

  const copiar = async () => {
    try { await navigator.clipboard.writeText(texto(dados, selArea.value, selPublico.value, atual)); avisar("Texto copiado. Cole no grupo ou na mensagem."); }
    catch (e) { avisar("Não deu para copiar automaticamente. Use “Enviar pelo WhatsApp” ou “Imprimir”."); }
  };
  $("copiar").addEventListener("click", copiar);
  $("imprimir").addEventListener("click", () => window.print());
  const compartilhar = $("compartilhar");
  if (!navigator.share) compartilhar.hidden = true;
  compartilhar.addEventListener("click", async () => {
    try { await navigator.share({ title: "Boletim do Radar de Oportunidades", text: texto(dados, selArea.value, selPublico.value, atual) }); }
    catch (e) { if (e && e.name !== "AbortError") copiar(); }
  });
  await FB.montarTopo().catch(() => null);
})();
