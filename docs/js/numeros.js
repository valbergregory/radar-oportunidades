// numeros.html: números do catálogo a partir de numeros.json (gerado pelo radar.py).
// Cada linha leva à página inicial já filtrada (links do mesmo formato de divulgar.html).
import * as FB from "./firebase.js";
const RC = window.RC, el = RC.el, $ = id => document.getElementById(id);
const fmt = n => Number(n || 0).toLocaleString("pt-BR");
const MESES = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" });

// Lista de barras: rótulo, número e barra proporcional (a barra é só visual).
function barras(destino, linhas) {
  const maior = Math.max(1, ...linhas.map(l => l.n));
  $(destino).replaceChildren(...linhas.map(l => {
    const texto = el("span", { class: "barra-rotulo", texto: l.rotulo });
    const num = el("span", { class: "barra-num", texto: fmt(l.n) });
    const faixa = el("span", { class: "barra-faixa", "aria-hidden": "true" });
    faixa.style.setProperty("--p", Math.round(100 * l.n / maior) + "%");
    const dentro = l.link && l.n
      ? el("a", { href: l.link, "aria-label": `${l.rotulo}: ${fmt(l.n)}. Ver a lista` }, texto, num, faixa)
      : el("div", {}, texto, num, faixa);
    return el("li", {}, dentro);
  }));
  if (!linhas.length) $(destino).replaceChildren(el("li", { class: "areas", texto: "Nada por enquanto." }));
}
const pares = (obj, rotulos, link) => Object.entries(obj || {})
  .map(([k, n]) => ({ rotulo: (rotulos && rotulos[k]) || k, n, link: link ? link(k) : null }))
  .sort((a, b) => b.n - a.n || a.rotulo.localeCompare(b.rotulo, "pt-BR"));

(async () => {
  try {
    const r = await fetch("numeros.json", { cache: "no-cache" });
    if (!r.ok) throw new Error("HTTP " + r.status);
    const d = await r.json();
    const destaque = (n, texto, link) => el("li", {}, el(link ? "a" : "div", link ? { href: link } : {},
      el("strong", { texto: fmt(n) }), el("span", { texto: texto })));
    $("destaques").replaceChildren(
      destaque(d.abertas, "oportunidades abertas", "./"),
      destaque(d.com_prazo, "com prazo de inscrição", "./"),
      destaque(d.todas_as_areas, "abertas a todas as áreas"),
      destaque(d.fontes && d.fontes.ativas, "fontes oficiais lidas todo dia", "fontes.html"),
      destaque(d.registradas, "registradas desde o início"));
    const g = d.gerado_em ? new Date(d.gerado_em) : null;
    $("gerado-em").textContent = g && !isNaN(g)
      ? "Números da coleta de " + g.toLocaleString("pt-BR", { dateStyle: "long", timeStyle: "short", timeZone: "America/Sao_Paulo" }) + " (horário de Brasília)."
      : "";
    barras("por-grande", pares(d.por_grande_area, null, k => RC.linkFiltros({ grande: [k] })));
    barras("por-tipo", pares(d.por_tipo, RC.TIPOS, k => RC.TIPOS[k] ? RC.linkFiltros({ tipo: [k] }) : null));
    barras("por-publico", pares(d.por_publico, RC.PUBLICOS, k => RC.PUBLICOS[k] ? RC.linkFiltros({ publico: [k] }) : null));
    barras("por-alcance", pares(d.por_alcance, Object.assign({ local: "Local" }, RC.ALCANCES),
                                k => RC.ALCANCES[k] ? RC.linkFiltros({ alcance: [k] }) : null));
    barras("por-uf", pares(d.por_uf, null, k => RC.regiaoDe(k) ? RC.linkFiltros({ alcance: ["estadual"], uf: k }) : null));
    barras("por-mes", Object.entries(d.registradas_por_mes || {}).sort().reverse().map(([m, n]) => {
      const [a, mes] = m.split("-").map(Number);
      const nome = a && mes ? MESES.format(new Date(Date.UTC(a, mes - 1, 15))) : m;
      return { rotulo: nome.charAt(0).toUpperCase() + nome.slice(1), n };
    }));
  } catch (e) {
    $("aviso-numeros").textContent = "Não foi possível carregar os números agora. Tente de novo mais tarde.";
    $("aviso-numeros").hidden = false;
  }
  await FB.montarTopo().catch(() => null);
})();
