// oportunidade.html?id=<id>: detalhe, "Antes de continuar", portal original,
// favoritar (com conta) e prazo na agenda (.ics). Funciona sem internet.
import * as FB from "./firebase.js";
(async () => {
  const RC = window.RC, el = RC.el, area = document.getElementById("area");
  const id = new URLSearchParams(location.search).get("id") || "";
  const URGENTE_ATE = 14;
  const ICONES = {
    "fomento": RC.I.documento, "bolsa": `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z"/><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5"/></svg>`,
    "pos-graduacao": `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 9l10-5 10 5-10 5z"/><path d="M6 11v5c0 1.5 3 3 6 3s6-1.5 6-3v-5M22 9v6"/></svg>`,
    "evento": RC.I.megafone, "concurso-vaga": RC.I.maleta, "competicao": RC.I.trofeu, "publicacao": RC.I.livro,
    "estagio": RC.I.estagio, "emprego": RC.I.emprego,
  };

  let dados;
  try { dados = await RC.dados(); } catch (e) { dados = null; }
  const item = dados && dados.itens.find(i => i.id === id);
  if (!item) {
    area.replaceChildren(el("section", { class: "painel" },
      el("h1", { tabindex: "-1", texto: dados ? "Oportunidade não encontrada" : "Não foi possível carregar" }),
      el("p", { texto: dados ? "Ela pode ter encerrado ou saído da lista na última atualização."
                             : "Verifique a conexão e tente de novo." }),
      el("a", { class: "botao botao-primario", href: "./", texto: "Ver oportunidades" })));
    area.querySelector("h1").focus();
    return;
  }
  document.title = item.titulo + " · Radar de Oportunidades";
  const nomeArea = a => dados.areas[a] || (a === "geral" ? "Geral (todas as áreas)" : a);
  const areas = (item.areas || []).map(nomeArea);
  const tipo = RC.TIPOS[item.tipo] || item.tipo;
  const hoje = RC.dataLocal(RC.isoSP(new Date()));  // dia de hoje em Brasília, como os prazos
  const dPrazo = RC.dataLocal(item.prazo), dias = dPrazo ? Math.round((dPrazo - hoje) / 864e5) : null;
  const prazoTexto = dias === null ? "não informado (confira no edital)"
    : "até " + RC.fmtData.format(dPrazo) + " (" + (dias === 0 ? "hoje" : dias === 1 ? "amanhã" : dias < 0 ? "encerrado" : "em " + dias + " dias") + ")";
  const prazoClasse = dias === null ? "prazo-sem" : dias <= URGENTE_ATE ? "prazo-urgente" : "prazo-normal";
  // Histórico do prazo (prorrogações vistas pelo robô) e ficha do edital (taxa, isenção, duração).
  const anteriores = (item.prazos_anteriores || []).filter(x => x.prazo && item.prazo && x.prazo < item.prazo);
  const fmt = iso => RC.fmtData.format(RC.dataLocal(iso));
  const historico = anteriores.length ? "Prazo prorrogado. Antes era " + anteriores.map(x => fmt(x.prazo)).join(", depois ")
    + ", e passou para " + fmt(item.prazo) + " (mudança vista pelo Radar em " + fmt(anteriores[anteriores.length - 1].ate) + ")." : null;
  const ficha = item.ficha || {};
  const taxa = ficha.taxa === "gratuita" ? "Inscrição gratuita" : ficha.taxa ? "Taxa de " + ficha.taxa : null;
  const taxaTexto = taxa ? taxa + (ficha.isencao ? ", com previsão de isenção" : "") : ficha.isencao ? "Prevê isenção da taxa" : null;
  const duracao = ficha.duracao ? "Duração de " + ficha.duracao : null;

  // Data do evento (itens com "evento"), ex.: "18 a 21 de mai. de 2027, Presencial na UFES..."
  const ev = item.evento || {}, evIni = RC.dataLocal(ev.inicio), evFim = RC.dataLocal(ev.fim || ev.inicio);
  const evento = evIni ? (+evFim === +evIni ? RC.fmtData.format(evIni)
    : (evIni.getMonth() === evFim.getMonth() && evIni.getFullYear() === evFim.getFullYear() ? String(evIni.getDate()) : RC.fmtData.format(evIni))
      + " a " + RC.fmtData.format(evFim)) + (ev.local ? ", " + ev.local : "") : null;
  const sanfona = (icone, titulo, aberta, ...miolo) => el("details", { class: "sanfona", open: aberta },
    el("summary", {}, el("span", { class: "ico", html: icone }), el("span", { texto: titulo }), el("span", { html: RC.I.abaixo })),
    el("div", { class: "miolo" }, ...miolo));

  const destaque = el("section", { class: "painel destaque", "aria-labelledby": "op-titulo" },
    el("div", { class: "ico", html: ICONES[item.tipo] || RC.I.documento }),
    el("div", {},
      el("h1", { id: "op-titulo", tabindex: "-1", texto: item.titulo, style: "font-size:1.35rem;margin:0 0 4px" }),
      el("p", { class: "orgao", texto: item.fonte }),
      el("span", { class: "etq", texto: tipo }),
      ...(item.marcadores || []).filter(m => RC.MARCADORES[m]).map(m => el("span", { class: "etq etq-marcador", texto: RC.MARCADORES[m] })),
      ...(item.qualis || []).map(q => el("span", { class: "etq etq-qualis", texto: `Qualis ${q.estrato} · ${q.area}` })),
      ...(item.valor ? [el("span", { class: "etq etq-valor", texto: item.valor })] : []),
      el("p", { class: "linha-icone", html: RC.I.calendario }, el("strong", { texto: "Prazo de inscrição:" }),
         el("span", { class: "selo-texto " + prazoClasse, texto: prazoTexto })),
      historico ? el("p", { class: "historico-prazo areas", id: "historico-prazo", texto: historico }) : null));

  // Mesmo edital em mais de uma fonte: "CNPq e Unicamp Grant Office".
  const nomes = item.divulgadores || [item.fonte];
  const quem = nomes.length > 1 ? nomes.slice(0, -1).join(", ") + " e " + nomes[nomes.length - 1] : nomes[0];
  const resumo = sanfona(RC.I.documento, "Resumo da oportunidade", true,
    el("p", { texto: `${tipo}, divulgado por ${quem}. Prazo de inscrição: ${prazoTexto}.` +
                     (item.coletado_em ? ` Encontrada pelo Radar em ${RC.fmtData.format(RC.dataLocal(item.coletado_em))}.` : "") }),
    el("p", { texto: "Para quem: " + ((item.publico || []).length
      ? item.publico.map(p => RC.PUBLICOS[p] || p).join(", ") + " (estimado pelo Radar)"
      : "todos ou não informado") + "." }),
    ...(evento ? [el("p", {}, el("strong", { texto: "Data do evento " }), el("span", { texto: evento }))] : []),
    ...(item.objeto ? [el("p", {}, el("strong", { texto: "Objeto " }), el("span", { texto: "(resumo do Radar) " + item.objeto }))] : []),
    ...(item.valor ? [el("p", {}, el("strong", { texto: "Valor " }), el("span", { texto: item.valor + ", conforme o edital." }))] : []),
    ...(item.elegibilidade ? [el("p", {}, el("strong", { texto: "Atenção " }), el("span", { texto: item.elegibilidade + "." }))] : []),
    ...(taxaTexto || duracao ? [el("p", { id: "ficha-edital" }, el("strong", { texto: "Ficha " }),
      el("span", { texto: [taxaTexto, duracao].filter(Boolean).join(". ") + ". Lido no edital pelo Radar, confira as condições." }))] : []),
    ...(item.divulgado_por ? [el("p", { texto: `${item.divulgado_por} só repassa esta chamada, isto é, valem as regras do edital publicado no site de origem.` })] : []),
    el("p", { class: "areas", texto: "Estes dados são lidos automaticamente e podem ter erros. Os detalhes completos estão no edital original." }));
  const verificacao = el("p", { class: "verificacao areas", id: "verificacao", hidden: true });
  const areasSec = sanfona(RC.I.camadas, "Áreas relacionadas", false,
    el("div", { class: "chips" }, ...areas.map(a => el("span", { class: "chip", texto: a }))));
  const antes = sanfona(RC.I.escudo, "Antes de continuar: sua lista para a inscrição", true, ...checklist(item));

  const aviso = el("p", { class: "caixa-info", html: RC.I.info },
    el("span", {}, "O Radar de Oportunidades ", el("strong", { texto: "organiza e divulga" }),
       " oportunidades. ", el("strong", { texto: "A inscrição oficial é feita no portal original" + (item.divulgado_por ? "." : " de " + item.fonte + ".") }),
       " Nenhum dado seu é enviado a ele."));
  // Só http/https: um link "javascript:" vindo de uma fonte nunca vira botão.
  const linkSeguro = /^https?:\/\//i.test(item.link || "") ? item.link : "#";
  const portal = el("a", { class: "botao botao-primario", href: linkSeguro, target: "_blank", rel: "noopener noreferrer",
                           html: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>Acessar portal original` },
                   el("span", { class: "sr-only", texto: " (abre em nova aba)" }));
  const favorito = el("div", { id: "lugar-favorito", class: "acoes" });
  const acoes = el("div", { class: "acoes" }, portal);
  const compartilhar = acoesCompartilhar(item, dPrazo && dias >= 0 ? dPrazo : null, { tipo, atualizadoEm: dados.atualizado_em });

  const item2 = (icone, t, v) => el("div", { class: "item" }, el("dt", {}, el("span", { class: "rr-ico", html: icone, "aria-hidden": "true" }), t), el("dd", { texto: v }));
  const lateral = el("aside", { class: "painel resumo-rapido", "aria-labelledby": "rr" }, el("h2", { id: "rr", texto: "Resumo rápido" }),
    el("dl", {}, item2(RC.I.documento, "Organização responsável", item.fonte), item2(RC.I.maleta, "Tipo", tipo),
       item2(RC.I.camadas, "Áreas", areas.join(", ")), item2(RC.I.calendario, "Prazo de inscrição", prazoTexto),
       evento ? item2(RC.I.calendario, "Data do evento", evento) : null,
       taxaTexto ? item2(RC.I.documento, "Taxa", taxaTexto) : null,
       duracao ? item2(RC.I.calendario, "Duração", ficha.duracao) : null,
       item.alcance ? item2(RC.I.aviao, "Alcance", (RC.ALCANCES[item.alcance] || "Local") + (item.uf ? " (" + item.uf + ")" : "")) : null,
       item.idioma ? item2(RC.I.documento, "Idioma", RC.IDIOMAS[item.idioma] || item.idioma) : null,
       item2(RC.I.aviao, "Inscrição", "No portal de " + item.fonte)));

  area.replaceChildren(el("div", { class: "detalhe-grade" },
    el("div", {}, destaque, verificacao, resumo, areasSec, antes, aviso, acoes, compartilhar, favorito,
       el("p", {}, el("a", { href: "./", class: "link-botao", texto: "← Voltar para oportunidades" }))), lateral));
  document.getElementById("op-titulo").focus();
  ultimaLeitura(item, verificacao);

  // ---- Favoritar (só com contas configuradas)
  if (!FB.configurado) return;
  let u;
  try { u = await FB.montarTopo(); } catch (e) { return; }
  if (!u) {
    favorito.append(el("a", { class: "botao botao-secundario", href: "entrar.html?voltar=" + encodeURIComponent("oportunidade.html?id=" + id),
                              html: RC.I.estrela + "Entre para salvar nos favoritos" }));
    return;
  }
  const botao = el("button", { type: "button", class: "botao botao-secundario" });
  const acompanhar = el("input", { type: "checkbox", class: "interruptor", role: "switch", id: "acompanhar" });
  const linhaAcomp = el("label", { class: "linha-interruptor", for: "acompanhar" }, el("span", { html: RC.I.olhoAberto }),
    el("span", {}, el("strong", { texto: "Acompanhar" }),
       el("span", { class: "desc", texto: "Aparece em \u201cAcompanhando\u201d, com contagem do prazo, e avisa quando o prazo mudar ou sair retificação." })),
    acompanhar);
  let fav = null;
  const desenhar = () => {
    botao.setAttribute("aria-pressed", String(!!fav));
    botao.innerHTML = RC.I.estrela + (fav ? "Salvo nos favoritos" : "Salvar nos favoritos");
    acompanhar.checked = !!(fav && fav.acompanhar);
    acompanhar.setAttribute("aria-checked", String(acompanhar.checked));
  };
  try { fav = (await FB.listarFavoritos(u.uid)).find(f => f.item_id === id) || null; } catch (e) { /* sem rede: começa desmarcado */ }
  // Selo antes de registrar a visita; depois a visita vira a nova referência.
  if (fav && RC.mudouDesde(item, fav)) {
    destaque.querySelector(".etq").after(" ", el("span", { class: "selo-mudou", texto: "Mudou desde a sua última visita" }));
  }
  if (fav) FB.marcarVisto(u.uid, id).catch(() => {});
  desenhar();
  botao.addEventListener("click", () => RC.ocupado(botao, async () => {
    try {
      if (fav) { await FB.desfavoritar(u.uid, id); fav = null; }
      else { await FB.favoritar(u.uid, id, { visto: true }); fav = { item_id: id, acompanhar: false }; }
      desenhar();
    } catch (e) { RC.mensagem(area, FB.traduzErro(e)); }
  }));
  acompanhar.addEventListener("change", async () => {
    const quer = acompanhar.checked;
    acompanhar.disabled = true;
    try {
      if (fav) await FB.definirAcompanhar(u.uid, id, quer);
      else await FB.favoritar(u.uid, id, { visto: true, acompanhar: quer });
      fav = { ...(fav || { item_id: id }), acompanhar: quer };
    } catch (e) { RC.mensagem(area, FB.traduzErro(e)); }
    acompanhar.disabled = false;
    desenhar();
  });
  favorito.append(botao, linhaAcomp);
})();

// ---- Lista para a inscrição: passos marcáveis, conforme o tipo, mais os da pessoa.
// Fica só neste navegador (localStorage), sem conta e sem enviar nada ao Radar.
const CHAVE_LISTA = id => "radar-lista:" + id;
const MAX_PROPRIOS = 10;
function passosDoItem(item) {
  const m = new Set(item.marcadores || []), t = item.tipo;
  return [
    ["edital", "Ler o edital completo"],
    ["quem", "Conferir quem pode participar e os critérios de elegibilidade"],
    ["documentos", "Separar os documentos exigidos"],
    ...(["bolsa", "pos-graduacao", "fomento", "estagio", "emprego", "concurso-vaga"].includes(t)
      ? [["curriculo", "Atualizar o currículo (Lattes ou outro pedido no edital)"]] : []),
    ...(m.has("submissao") || m.has("chamada-artigos") || t === "publicacao"
      ? [["normas", "Conferir as normas e o modelo do trabalho"]] : []),
    ...(t === "evento" ? [["taxa", "Ver a taxa de inscrição e se há isenção ou auxílio"]] : []),
    ["prazo", "Confirmar o prazo final no edital, porque o daqui é estimado"],
    ["enviar", "Fazer a inscrição no portal original"],
    ["comprovante", "Guardar o comprovante de envio"],
  ];
}
function lerLista(id) {
  try {
    const d = JSON.parse(localStorage.getItem(CHAVE_LISTA(id)) || "{}");
    return { feitos: Array.isArray(d.feitos) ? d.feitos : [], proprios: Array.isArray(d.proprios) ? d.proprios : [] };
  } catch (e) { return { feitos: [], proprios: [] }; }
}
function gravarLista(id, d) {
  try {
    if (!d.feitos.length && !d.proprios.length) localStorage.removeItem(CHAVE_LISTA(id));
    else localStorage.setItem(CHAVE_LISTA(id), JSON.stringify(d));
    return true;
  } catch (e) { return false; }
}
function checklist(item) {
  const RC = window.RC, el = RC.el;
  const estado = lerLista(item.id);
  const lista = el("ul", { class: "checklist-inscricao", id: "checklist" });
  const progresso = el("p", { class: "areas", id: "checklist-progresso", "aria-live": "polite" });
  const aviso = el("p", { class: "msg", role: "status", hidden: true });
  const salvar = () => {
    if (!gravarLista(item.id, estado)) { aviso.textContent = "Este navegador não deixa guardar a lista. As marcas somem ao sair da página."; aviso.hidden = false; }
  };
  const linha = (chave, texto, proprio) => {
    const caixa = el("input", { type: "checkbox", id: "passo-" + chave });
    caixa.checked = estado.feitos.includes(chave);
    caixa.addEventListener("change", () => {
      estado.feitos = estado.feitos.filter(k => k !== chave);
      if (caixa.checked) estado.feitos.push(chave);
      salvar(); contar();
    });
    const li = el("li", {}, caixa, el("label", { for: "passo-" + chave, texto }));
    if (proprio) {
      const tirar = el("button", { type: "button", class: "link-botao", texto: "Remover", "aria-label": "Remover o passo: " + texto });
      tirar.addEventListener("click", () => {
        estado.proprios = estado.proprios.filter(p => p.k !== chave);
        estado.feitos = estado.feitos.filter(k => k !== chave);
        salvar(); desenhar();
      });
      li.append(tirar);
    }
    return li;
  };
  const contar = () => {
    const total = lista.querySelectorAll("input").length, feitos = lista.querySelectorAll("input:checked").length;
    progresso.textContent = feitos === total ? "Tudo pronto. Boa sorte!" : feitos + " de " + total + " passos feitos.";
  };
  const desenhar = () => {
    lista.replaceChildren(...passosDoItem(item).map(([k, t]) => linha(k, t, false)),
                          ...estado.proprios.map(p => linha(p.k, p.t, true)));
    novo.disabled = adicionar.disabled = estado.proprios.length >= MAX_PROPRIOS;
    contar();
  };
  const novo = el("input", { type: "text", id: "passo-novo", maxlength: "120", autocomplete: "off",
                             placeholder: "Ex.: pedir carta de recomendação" });
  const adicionar = el("button", { type: "submit", class: "botao botao-secundario", texto: "Incluir passo" });
  const form = el("form", { class: "checklist-novo" },
    el("label", { for: "passo-novo", class: "campo" }, "Seu próprio passo", novo), adicionar);
  form.addEventListener("submit", ev => {
    ev.preventDefault();
    const t = novo.value.trim();
    if (!t || estado.proprios.length >= MAX_PROPRIOS) return;
    estado.proprios.push({ k: "p" + Date.now().toString(36), t: t.slice(0, 120) });
    novo.value = "";
    salvar(); desenhar(); novo.focus();
  });
  const limpar = el("button", { type: "button", class: "link-botao", id: "checklist-limpar", texto: "Desmarcar tudo" });
  limpar.addEventListener("click", () => { estado.feitos = []; salvar(); desenhar(); });
  desenhar();
  return [lista, progresso, form, aviso,
    el("p", { class: "areas" }, "A lista fica guardada só neste aparelho e não vai para o Radar. ", limpar)];
}

// ---- Última leitura da fonte (docs/fontes.json, gerado pelo robô a cada coleta).
// Diz quando o robô leu a lista da fonte, sem prometer que o edital não mudou depois.
async function ultimaLeitura(item, onde) {
  let fontes;
  try { fontes = (await (await fetch("fontes.json")).json()).fontes; } catch (e) { return; }
  const f = (fontes || []).find(x => x.nome === item.fonte);
  if (!f) return;
  const quando = f.lida_em ? new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "numeric", month: "short",
    year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(f.lida_em)) : null;
  const texto = f.status === "desativada"
    ? `A fonte ${f.nome} não é mais lida automaticamente. Confira no edital se a oportunidade continua aberta.`
    : !quando ? null
    : f.status === "erro"
      ? `A última leitura da fonte ${f.nome}, em ${quando}, falhou. Estes dados vêm de uma leitura anterior. Confira no edital.`
      : `Última leitura da fonte ${f.nome} em ${quando} (horário de Brasília). Mudanças feitas depois disso ainda não aparecem aqui.`;
  if (!texto) return;
  const RC = window.RC;
  onde.replaceChildren(RC.el("span", { texto: texto + " " }), RC.el("a", { href: "fontes.html", texto: "Situação das fontes" }));
  onde.classList.toggle("verificacao-alerta", f.status !== "ok");
  onde.hidden = false;
}

// ---- Compartilhar, agenda e aviso de erro (sem conta, sem enviar dados ao Radar)
const REPO = "https://github.com/valbergregory/radar-oportunidades";
function acoesCompartilhar(item, dPrazo, extra = {}) {
  const RC = window.RC, el = RC.el;
  const endereco = new URL("oportunidade.html?id=" + encodeURIComponent(item.id), location.href).href;
  const ymd = d => d.getFullYear() + String(d.getMonth() + 1).padStart(2, "0") + String(d.getDate()).padStart(2, "0");
  const prazoBr = dPrazo ? RC.fmtData.format(dPrazo) : null;
  const externo = (texto, href, classe = "botao botao-secundario") =>
    el("a", { class: classe, href, target: "_blank", rel: "noopener noreferrer", texto }, el("span", { class: "sr-only", texto: " (abre em nova aba)" }));

  const msg = [item.titulo, prazoBr ? "Prazo: " + prazoBr + " (confira no edital)" : "Prazo: veja no edital", endereco].join("\n");
  const whatsapp = externo("Enviar no WhatsApp", "https://wa.me/?text=" + encodeURIComponent(msg));

  const aviso = el("p", { class: "msg ok", role: "status", hidden: true });
  const copiar = el("button", { type: "button", class: "botao botao-secundario", texto: "Copiar link" });
  copiar.addEventListener("click", async () => {
    let ok = false;
    try { await navigator.clipboard.writeText(endereco); ok = true; } catch (e) { /* sem permissão */ }
    aviso.textContent = ok ? "Link copiado." : "Não deu para copiar. O endereço é " + endereco;
    aviso.hidden = false;
  });

  // Cartão para divulgar (PNG com QR), gerado no aparelho por js/cartao.js.
  const cartao = el("button", { type: "button", class: "botao botao-secundario", id: "baixar-cartao", texto: "Cartão para divulgar" });
  cartao.addEventListener("click", async () => {
    cartao.disabled = true;
    try {
      const { gerarCartao } = await import("./cartao.js");
      const quando = extra.atualizadoEm ? new Date(extra.atualizadoEm) : null;
      const blob = await gerarCartao({
        titulo: item.titulo, tipo: extra.tipo, fonte: item.fonte, endereco,
        prazoRotulo: dPrazo ? "Inscrições até" : "Prazo",
        prazo: dPrazo ? RC.fmtData.format(dPrazo) : "veja no edital",
        atualizado: quando && !isNaN(quando)
          ? quando.toLocaleDateString("pt-BR", { day: "numeric", month: "short", year: "numeric", timeZone: "America/Sao_Paulo" })
          : RC.fmtData.format(new Date()),
      });
      const nome = "radar-" + item.id + ".png";
      const arquivo = new File([blob], nome, { type: "image/png" });
      if (navigator.canShare && navigator.canShare({ files: [arquivo] })) {
        await navigator.share({ files: [arquivo], text: msg }).catch(() => {});
        aviso.textContent = "Cartão pronto.";
      } else {
        const url = URL.createObjectURL(blob);
        const a = el("a", { href: url, download: nome });
        document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
        aviso.textContent = "Cartão baixado (" + nome + "). Envie a imagem junto com o link.";
      }
    } catch (e) {
      aviso.textContent = "Não foi possível montar o cartão agora (sem internet?). O link continua valendo.";
    }
    aviso.hidden = false;
    cartao.disabled = false;
  });

  const botoes = [whatsapp, copiar, cartao];
  if (dPrazo) {
    const fim = new Date(dPrazo); fim.setDate(fim.getDate() + 1);
    const google = "https://calendar.google.com/calendar/render?action=TEMPLATE" +
      "&text=" + encodeURIComponent("Prazo: " + item.titulo) +
      "&dates=" + ymd(dPrazo) + "/" + ymd(fim) +
      "&details=" + encodeURIComponent("Prazo estimado pelo Radar de Oportunidades. Confira no edital, isto é, em " + item.link + "\n\n" + endereco);
    // Arquivo gerado pelo robô (docs/ics/<id>.ics); sem ele (sem rede ou dados
    // antigos), o navegador monta o mesmo evento.
    const ics = el("a", { class: "botao botao-secundario", href: "ics/" + encodeURIComponent(item.id) + ".ics",
                          download: "prazo-" + item.id + ".ics", texto: "Outlook/Apple" });
    ics.addEventListener("click", async ev => {
      ev.preventDefault();
      try {
        const r = await fetch(ics.href, { cache: "no-cache" });
        const texto = r.ok ? await r.text() : "";
        if (!texto.includes("BEGIN:VEVENT")) throw new Error("sem arquivo");
        const url = URL.createObjectURL(new Blob([texto], { type: "text/calendar" }));
        const a = el("a", { href: url, download: ics.getAttribute("download") });
        document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
      } catch (e) { RC.baixarIcs(item); }
    });
    botoes.push(externo("Google Agenda", google), ics);
  }
  // "Avisar erro": formulário anônimo do Radar (js/sugestao.js), com o id do item.
  // Sem contas configuradas, cai no formulário do GitHub, como antes.
  const github = REPO + "/issues/new?title=" + encodeURIComponent("Erro na oportunidade " + item.id) +
    "&body=" + encodeURIComponent(["Oportunidade " + item.id, item.titulo, "Página no Radar " + endereco, "Edital " + item.link, "",
                                   "O que está errado? (prazo, link, área, público, valor...)", ""].join("\n"));
  const sug = window.radarSugestao;
  const anonimo = !!(sug && sug.disponivel());
  if (anonimo) {
    const avisar = el("button", { type: "button", class: "botao botao-claro", id: "avisar-erro", texto: "Avisar erro" });
    avisar.addEventListener("click", () => sug.abrir({ tipo: "problema", pagina: "oportunidade.html?id=" + item.id,
      titulo: "Avisar erro nesta oportunidade", dica: "O que está errado? Prazo, link, área, público, valor…" }));
    botoes.push(avisar);
  } else botoes.push(externo("Avisar erro", github, "botao botao-claro"));
  const sobreErro = anonimo ? "\u201cAvisar erro\u201d manda uma mensagem anônima à equipe do Radar, sem conta e sem dados seus."
                            : "\u201cAvisar erro\u201d abre um formulário no GitHub, e para enviar é preciso ter conta lá.";
  return el("section", { class: "painel", "aria-labelledby": "titulo-compartilhar" },
    el("h2", { id: "titulo-compartilhar", texto: "Compartilhar e lembrar" }),
    el("div", { class: "acoes-compartilhar" }, ...botoes), aviso,
    el("p", { class: "areas", texto: (dPrazo ? "Os botões de agenda criam um evento no dia do prazo. "
                                             : "Sem prazo identificado, não há evento para a agenda. ") + sobreErro }));
}
