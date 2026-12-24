// Radar de Oportunidades: "Novidades da semana". O conteúdo vem de novidades.json,
// escrito pela equipe uma vez por semana (o robô diário não mexe nele). No início
// mostra só a semana mais recente, aberta até a pessoa fechar (guardado por semana
// neste aparelho). No Guia mostra todas as semanas.
"use strict";
(() => {
  const CHAVE = "radar-novidades-vista";
  const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho",
                 "agosto", "setembro", "outubro", "novembro", "dezembro"];
  const ARQUIVO = new URL("../novidades.json", document.currentScript.src).href;

  function periodo(s) {
    const [a1, m1, d1] = s.inicio.split("-").map(Number);
    const [a2, m2, d2] = s.fim.split("-").map(Number);
    if (a1 !== a2) return `${d1} de ${MESES[m1 - 1]} de ${a1} a ${d2} de ${MESES[m2 - 1]} de ${a2}`;
    if (m1 !== m2) return `${d1} de ${MESES[m1 - 1]} a ${d2} de ${MESES[m2 - 1]} de ${a2}`;
    return `${d1} a ${d2} de ${MESES[m2 - 1]} de ${a2}`;
  }

  function lista(itens) {
    const ul = document.createElement("ul");
    ul.className = "lista-guia";
    for (const t of itens) { const li = document.createElement("li"); li.textContent = t; ul.append(li); }
    return ul;
  }

  function noInicio(semana) {
    const barra = document.querySelector("main .barra");
    if (!barra) return;
    const d = document.createElement("details");
    d.className = "novidades";
    d.id = "novidades";
    let vista = null;
    try { vista = localStorage.getItem(CHAVE); } catch (e) { /* sem armazenamento */ }
    d.open = vista !== semana.inicio;
    const s = document.createElement("summary");
    s.innerHTML = '<span class="novidades-titulo">Novidades da semana</span> <span class="novidades-periodo"></span>';
    s.querySelector(".novidades-periodo").textContent = periodo(semana);
    const mais = document.createElement("p");
    mais.className = "novidades-mais";
    mais.innerHTML = 'O Radar é um projeto de extensão da Ufal e recebe atualizações toda semana. <a href="guia.html#novidades">Ver semanas anteriores</a>';
    d.append(s, lista(semana.itens), mais);
    d.addEventListener("toggle", () => {
      if (!d.open) try { localStorage.setItem(CHAVE, semana.inicio); } catch (e) { /* vale só nesta visita */ }
    });
    barra.after(d);
  }

  function noGuia(semanas, alvo) {
    alvo.replaceChildren();
    for (const s of semanas) {
      const h = document.createElement("h3");
      h.textContent = "Semana de " + periodo(s);
      alvo.append(h, lista(s.itens));
    }
  }

  fetch(ARQUIVO).then(r => r.ok ? r.json() : Promise.reject(r.status)).then(d => {
    const semanas = (d.semanas || []).filter(s => s.inicio && s.fim && (s.itens || []).length);
    if (!semanas.length) return;
    const alvo = document.getElementById("novidades-lista");
    if (alvo) noGuia(semanas, alvo); else noInicio(semanas[0]);
  }).catch(e => console.warn("Radar: novidades indisponíveis.", e));
})();
