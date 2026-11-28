// Radar de Oportunidades: quais oportunidades combinam com cada grupo de
// pesquisa ou de extensão da pessoa. Roda só no navegador dela (os grupos são
// privados e nada é enviado a outro serviço).
//
// Uma oportunidade entra para o grupo quando:
//   1. é de um tipo de alerta que o grupo escolheu (ALERTAS abaixo), e
//   2. é relevante para o grupo: tem uma palavra-chave do grupo no título, ou é
//      de uma das áreas do grupo, ou, para fomento a eventos e chamadas de
//      artigos, vale para todas as áreas ("geral").
//   Grupo sem áreas e sem palavras-chave recebe tudo dos tipos escolhidos.
"use strict";
window.RADAR_GRUPOS = (() => {
  const TIPOS = { pesquisa: "Grupo de pesquisa", extensao: "Projeto ou programa de extensão",
                  ensino: "Grupo de estudos ou de ensino", outro: "Outro" };
  const PAPEIS = { lider: "Líder", "vice-lider": "Vice-líder", coordenador: "Coordenador(a)", pesquisador: "Pesquisador(a)",
                   estudante: "Estudante", tecnico: "Técnico(a)", colaborador: "Colaborador(a)" };
  // A ordem conta: a primeira que servir é o motivo mostrado.
  const ALERTAS = {
    "fomento-evento": { rotulo: "Fomento para eventos", dica: "Editais que financiam organizar ou participar de eventos",
                        serve: i => (i.marcadores || []).includes("fomento-evento"), geral: true },
    "submissao": { rotulo: "Eventos que recebem trabalhos", dica: "Congressos e encontros com submissão (para publicar)",
                   serve: i => (i.marcadores || []).includes("submissao"), geral: false },
    "chamada-artigos": { rotulo: "Chamadas de artigos", dica: "Revistas com dossiê ou número especial (para publicar)",
                         serve: i => i.tipo === "publicacao" || (i.marcadores || []).includes("chamada-artigos"), geral: true },
    "eventos": { rotulo: "Eventos e congressos", dica: "Todos os eventos das áreas do grupo",
                 serve: i => i.tipo === "evento", geral: false },
    "fomento": { rotulo: "Outros editais de fomento e bolsas", dica: "Fomento e bolsas das áreas do grupo",
                 serve: i => i.tipo === "fomento" || i.tipo === "bolsa", geral: false },
  };
  const norm = t => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

  // { alerta, por } se a oportunidade serve ao grupo; null se não.
  function motivo(item, grupo, nomesAreas = {}) {
    const alerta = (grupo.alertas || []).filter(a => ALERTAS[a]).find(a => ALERTAS[a].serve(item));
    if (!alerta) return null;
    const palavras = grupo.palavras || [], areas = grupo.areas || [];
    if (!palavras.length && !areas.length) return { alerta, por: "todos os tipos escolhidos" };
    const titulo = " " + norm(item.titulo).replace(/[^a-z0-9]+/g, " ") + " ";
    const palavra = palavras.find(p => norm(p).trim() && titulo.includes(" " + norm(p).trim().replace(/[^a-z0-9]+/g, " ") + " "));
    if (palavra) return { alerta, por: `palavra-chave “${palavra}”` };
    const area = (item.areas || []).find(a => areas.includes(a));
    if (area) return { alerta, por: "área " + (nomesAreas[area] || area) };
    if (ALERTAS[alerta].geral && (item.areas || []).includes("geral")) return { alerta, por: "aberto a todas as áreas" };
    return null;
  }

  // Oportunidades do grupo, com o motivo; as de prazo mais próximo primeiro.
  function combinar(itens, grupo, nomesAreas) {
    return itens.map(item => ({ item, ...(motivo(item, grupo, nomesAreas) || {}) }))
      .filter(x => x.alerta)
      .sort((a, b) => (a.item.prazo || "9999").localeCompare(b.item.prazo || "9999"));
  }

  // "Nova para o grupo": coletada depois do dia da última visita ao grupo.
  function nova(item, grupo) {
    const visto = grupo.visto_em && grupo.visto_em.toDate ? grupo.visto_em.toDate() : null;
    if (!visto || !item.coletado_em) return false;
    const dia = visto.getFullYear() + "-" + String(visto.getMonth() + 1).padStart(2, "0") + "-" + String(visto.getDate()).padStart(2, "0");
    return item.coletado_em > dia;
  }

  return { TIPOS, PAPEIS, ALERTAS, motivo, combinar, nova };
})();
