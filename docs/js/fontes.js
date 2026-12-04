// fontes.html: tabela das fontes oficiais a partir de fontes.json (gerado pelo radar.py).
import * as FB from "./firebase.js";
const RC = window.RC, el = RC.el, $ = id => document.getElementById(id);

const SITUACAO = { "ok": "OK", "erro": "Com erro", "desativada": "Desligada", "sem leitura": "Ainda não lida" };
const quando = iso => {
  const d = iso ? new Date(iso) : null;
  return d && !isNaN(d) ? d.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "—";
};
// Só http/https: nada de "javascript:" vindo do arquivo de dados.
const seguro = u => /^https?:\/\//i.test(u || "") ? u : null;

function linha(f) {
  const pagina = seguro(f.pagina);
  const nome = pagina
    ? el("a", { href: pagina, target: "_blank", rel: "noopener noreferrer", texto: f.nome }, el("span", { class: "sr-only", texto: " (abre o site oficial em nova aba)" }))
    : el("span", { texto: f.nome });
  const situacao = el("span", { class: "situacao situacao-" + f.status.replace(" ", "-"), texto: SITUACAO[f.status] || f.status });
  const detalhe = f.erro ? el("small", { class: "erro-fonte", texto: f.erro + (f.falhas_seguidas > 1 ? ` (${f.falhas_seguidas} leituras seguidas)` : "") }) : null;
  return el("tr", {},
    el("th", { scope: "row" }, nome, f.uf ? el("small", { texto: " " + f.uf }) : null),
    el("td", { texto: f.coleta }),
    el("td", { texto: f.status === "desativada" ? "—" : quando(f.lida_em) }),
    el("td", { class: "num", texto: f.analisados ?? "—" }),
    el("td", { class: "num", texto: String(f.abertos ?? 0) }),
    el("td", {}, situacao, detalhe));
}

(async () => {
  try {
    const r = await fetch("fontes.json", { cache: "no-cache" });
    if (!r.ok) throw new Error("HTTP " + r.status);
    const dados = await r.json();
    const fontes = Array.isArray(dados.fontes) ? dados.fontes : [];
    const ordem = { "erro": 0, "ok": 1, "sem leitura": 2, "desativada": 3 };
    fontes.sort((a, b) => (ordem[a.status] ?? 9) - (ordem[b.status] ?? 9) || a.nome.localeCompare(b.nome, "pt-BR"));
    $("linhas-fontes").replaceChildren(...fontes.map(linha));
    const n = s => fontes.filter(f => f.status === s).length;
    $("resumo-fontes").textContent = `${fontes.length} fontes cadastradas, ${n("ok")} lidas sem erro, ${n("erro")} com erro e ${n("desativada")} desligadas. Relatório gerado em ${quando(dados.gerado_em)}.`;
  } catch (e) {
    $("linhas-fontes").replaceChildren(el("tr", {}, el("td", { colspan: "6", texto: "Não foi possível carregar a lista de fontes. Verifique a conexão e recarregue a página." })));
  }
  await FB.montarTopo().catch(() => null);
})();
