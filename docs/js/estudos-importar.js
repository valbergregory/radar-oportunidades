// Meus estudos: importação a partir do ORCID (API pública, sem chave), do
// currículo Lattes exportado em XML (o arquivo .zip ou .xml que a Plataforma
// Lattes gera) e de um arquivo do trabalho (PDF, DOCX ou texto). Tudo é lido
// no navegador da pessoa; só o que ela confirmar é gravado na conta.
// Nomes de orientandos, coautores e membros de banca não são guardados.
"use strict";
window.RADAR_IMPORTAR = (() => {
  const PDFJS = "vendor/pdfjs-6.4.299/";
  const corta = (t, n) => String(t || "").replace(/\s+/g, " ").trim().slice(0, n);
  // Palavras-chave não podem ter vírgula (regras do Firestore).
  const palavra = t => corta(String(t || "").replace(/,/g, " "), 40);
  const idiomaDe = t => {
    const n = String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    return !n ? null : /portug/.test(n) ? "pt" : /ingl|engl/.test(n) ? "en" : /espan|span/.test(n) ? "es" : "outro";
  };
  const anoDe = t => { const a = parseInt(t, 10); return a >= 1950 && a <= 2100 ? a : null; };

  // --------------------------------------------------------------- ORCID
  const TIPOS_ORCID = {
    "journal-article": ["artigo", "publicado"], "book-chapter": ["capitulo", "publicado"], book: ["livro", "publicado"],
    "conference-paper": ["artigo", "apresentado"], "conference-abstract": ["resumo", "apresentado"],
    "conference-poster": ["poster", "apresentado"], "dissertation-thesis": ["dissertacao", "concluido"],
    report: ["relatorio", "concluido"], preprint: ["artigo", "concluido"], "working-paper": ["artigo", "em-desenvolvimento"],
  };
  async function deOrcid(id) {
    let r;
    try {
      r = await fetch("https://pub.orcid.org/v3.0/" + encodeURIComponent(id) + "/works",
                      { headers: { Accept: "application/json" }, credentials: "omit", referrerPolicy: "no-referrer" });
    } catch (e) { throw new Error("Sem conexão com o ORCID. Tente de novo mais tarde."); }
    if (r.status === 404) throw new Error("ORCID não encontrado. Confira o número no seu perfil.");
    if (!r.ok) throw new Error("O ORCID não respondeu (HTTP " + r.status + "). Tente de novo mais tarde.");
    const grupos = (await r.json()).group || [];
    return grupos.map(g => {
      const w = (g["work-summary"] || [])[0] || {};
      const [tipo, situacao] = TIPOS_ORCID[w.type] || ["outro", "publicado"];
      const v = x => (x && x.value) || "";
      return { titulo: corta(v(w.title && w.title.title), 300), tipo, situacao, papel: "autor",
               ano: anoDe(v((w["publication-date"] || {}).year)), idioma: null,
               onde: corta(v(w["journal-title"]), 200) || null, resumo: null, palavras: [], origem: "orcid" };
    }).filter(e => e.titulo.length >= 3);
  }

  // ---------------------------------------------------------- arquivos .zip
  // Leitor mínimo de ZIP (diretório central + inflate do próprio navegador).
  async function abrirZip(buffer) {
    const v = new DataView(buffer), u8 = new Uint8Array(buffer);
    let fim = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (v.getUint32(i, true) === 0x06054b50) { fim = i; break; }
    if (fim < 0) throw new Error("Arquivo .zip inválido.");
    const total = v.getUint16(fim + 10, true);
    let p = v.getUint32(fim + 16, true);
    const entradas = [];
    for (let n = 0; n < total; n++) {
      if (v.getUint32(p, true) !== 0x02014b50) break;
      const metodo = v.getUint16(p + 10, true), tam = v.getUint32(p + 20, true);
      const lNome = v.getUint16(p + 28, true), lExtra = v.getUint16(p + 30, true), lCom = v.getUint16(p + 32, true);
      const local = v.getUint32(p + 42, true);
      const nome = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + lNome));
      entradas.push({ nome, metodo, tam, local });
      p += 46 + lNome + lExtra + lCom;
    }
    async function ler(e) {
      const ini = e.local + 30 + v.getUint16(e.local + 26, true) + v.getUint16(e.local + 28, true);
      const dados = u8.subarray(ini, ini + e.tam);
      if (e.metodo === 0) return dados;
      if (e.metodo !== 8 || typeof DecompressionStream === "undefined") throw new Error("Não foi possível abrir este .zip neste navegador.");
      const s = new Blob([dados]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      return new Uint8Array(await new Response(s).arrayBuffer());
    }
    return { entradas, ler };
  }

  // XML com a codificação declarada no cabeçalho (o Lattes usa ISO-8859-1).
  function decodificarXml(bytes) {
    const cabeca = new TextDecoder("latin1").decode(bytes.subarray(0, 200));
    const m = /encoding=["']([\w-]+)["']/i.exec(cabeca);
    let cod = m ? m[1].toLowerCase() : "utf-8";
    try { return new TextDecoder(cod).decode(bytes); } catch (e) { return new TextDecoder("utf-8").decode(bytes); }
  }

  // --------------------------------------------------------------- Lattes
  // Elementos do XML do Lattes e como viram estudos.
  const LATTES = [
    [/^ARTIGO-PUBLICADO$/, { tipo: "artigo", situacao: "publicado" }],
    [/^ARTIGO-ACEITO-PARA-PUBLICACAO$/, { tipo: "artigo", situacao: "concluido" }],
    [/^TRABALHO-EM-EVENTOS$/, { tipo: "resumo", situacao: "apresentado" }],
    [/^CAPITULO-DE-LIVRO-PUBLICADO$/, { tipo: "capitulo", situacao: "publicado" }],
    [/^LIVRO-PUBLICADO-OU-ORGANIZADO$/, { tipo: "livro", situacao: "publicado" }],
    [/^APRESENTACAO-DE-TRABALHO$/, { tipo: "resumo", situacao: "apresentado" }],
    [/^ORIENTACOES-CONCLUIDAS-PARA-MESTRADO$/, { tipo: "dissertacao", situacao: "concluido", papel: "orientador" }],
    [/^ORIENTACOES-CONCLUIDAS-PARA-DOUTORADO$/, { tipo: "tese", situacao: "concluido", papel: "orientador" }],
    [/^ORIENTACOES-CONCLUIDAS-PARA-POS-DOUTORADO$/, { tipo: "projeto", situacao: "concluido", papel: "orientador" }],
    [/^OUTRAS-ORIENTACOES-CONCLUIDAS$/, { tipo: "tcc", situacao: "concluido", papel: "orientador" }],
    [/^ORIENTACAO-EM-ANDAMENTO-DE-MESTRADO$/, { tipo: "dissertacao", situacao: "em-desenvolvimento", papel: "orientador" }],
    [/^ORIENTACAO-EM-ANDAMENTO-DE-DOUTORADO$/, { tipo: "tese", situacao: "em-desenvolvimento", papel: "orientador" }],
    [/^ORIENTACAO-EM-ANDAMENTO-DE-/, { tipo: "tcc", situacao: "em-desenvolvimento", papel: "orientador" }],
    [/^PARTICIPACAO-EM-BANCA-DE-DOUTORADO$/, { tipo: "tese", situacao: "concluido", papel: "banca" }],
    [/^PARTICIPACAO-EM-BANCA-DE-MESTRADO$/, { tipo: "dissertacao", situacao: "concluido", papel: "banca" }],
    [/^PARTICIPACAO-EM-BANCA-DE-(GRADUACAO|APERFEICOAMENTO-ESPECIALIZACAO)$/, { tipo: "tcc", situacao: "concluido", papel: "banca" }],
    [/^PARTICIPACAO-EM-BANCA-DE-EXAME-QUALIFICACAO$/, { tipo: "dissertacao", situacao: "em-desenvolvimento", papel: "banca" }],
  ];
  const ONDE = ["NOME-DO-EVENTO", "TITULO-DO-PERIODICO-OU-REVISTA", "TITULO-DO-LIVRO", "NOME-DA-INSTITUICAO", "NOME-DO-CURSO"];

  const atributo = (el, teste) => { for (const a of el ? el.attributes : []) if (teste(a.name)) return a.value; return ""; };
  const filho = (el, prefixo) => [...el.children].find(c => c.tagName.startsWith(prefixo));

  function palavrasDe(el) {
    const pc = [...el.getElementsByTagName("PALAVRAS-CHAVE")][0];
    return pc ? [...pc.attributes].map(a => palavra(a.value)).filter(Boolean).slice(0, 15) : [];
  }

  function lerLattes(texto) {
    const doc = new DOMParser().parseFromString(texto, "application/xml");
    if (doc.getElementsByTagName("parsererror").length || doc.documentElement.tagName !== "CURRICULO-VITAE") {
      throw new Error("Este não parece ser o XML do currículo Lattes.");
    }
    const lista = [];
    for (const el of doc.getElementsByTagName("*")) {
      const regra = LATTES.find(([rx]) => rx.test(el.tagName));
      if (!regra) continue;
      const base = filho(el, "DADOS-BASICOS"), det = filho(el, "DETALHAMENTO");
      if (!base) continue;
      const titulo = corta(atributo(base, n => n.startsWith("TITULO") && !n.endsWith("INGLES")), 300);
      if (titulo.length < 3) continue;
      const e = { ...regra[1], papel: regra[1].papel || "autor", titulo, origem: "lattes",
                  ano: anoDe(atributo(base, n => n.startsWith("ANO"))), idioma: idiomaDe(atributo(base, n => n === "IDIOMA")),
                  onde: corta(ONDE.map(n => det ? det.getAttribute(n) : "").find(Boolean), 200) || null,
                  resumo: null, palavras: palavrasDe(el) };
      const natureza = atributo(base, n => n === "NATUREZA");
      if (e.tipo === "resumo" && natureza === "COMPLETO") e.tipo = "artigo";
      if (det && /CO_?ORIENTADOR/.test(det.getAttribute("TIPO-DE-ORIENTACAO") || "")) e.papel = "coorientador";
      if (/INICIACAO/.test(natureza) || /INICIACAO-CIENTIFICA/.test(el.tagName)) e.tipo = "projeto";
      lista.push(e);
    }
    // Formação (TCC, dissertação e tese da própria pessoa) e projetos de pesquisa.
    for (const n of ["GRADUACAO", "ESPECIALIZACAO", "MESTRADO", "DOUTORADO"]) {
      for (const el of doc.getElementsByTagName(n)) {
        if (!el.parentElement || el.parentElement.tagName !== "FORMACAO-ACADEMICA-TITULACAO") continue;
        const titulo = corta(el.getAttribute("TITULO-DA-DISSERTACAO-TESE") || el.getAttribute("TITULO-DO-TRABALHO-DE-CONCLUSAO-DE-CURSO") || el.getAttribute("TITULO-DA-MONOGRAFIA"), 300);
        if (titulo.length < 3) continue;
        lista.push({ titulo, papel: "autor", origem: "lattes", resumo: null, idioma: null,
                     tipo: n === "DOUTORADO" ? "tese" : n === "MESTRADO" ? "dissertacao" : "tcc",
                     situacao: el.getAttribute("STATUS-DO-CURSO") === "EM_ANDAMENTO" ? "em-desenvolvimento" : "concluido",
                     ano: anoDe(el.getAttribute("ANO-DE-CONCLUSAO")), onde: corta(el.getAttribute("NOME-INSTITUICAO"), 200) || null,
                     palavras: palavrasDe(el) });
      }
    }
    for (const el of doc.getElementsByTagName("PROJETO-DE-PESQUISA")) {
      const titulo = corta(el.getAttribute("NOME-DO-PROJETO"), 300);
      if (titulo.length < 3) continue;
      lista.push({ titulo, papel: "autor", origem: "lattes", tipo: "projeto", idioma: null, onde: null,
                   situacao: el.getAttribute("SITUACAO") === "EM_ANDAMENTO" ? "em-desenvolvimento" : "concluido",
                   ano: anoDe(el.getAttribute("ANO-INICIO")), resumo: corta(el.getAttribute("DESCRICAO-DO-PROJETO"), 3000) || null,
                   palavras: palavrasDe(el) });
    }
    // O mesmo trabalho pode aparecer em mais de um lugar (ex.: projeto e orientação).
    const vistos = new Set();
    return lista.filter(e => { const k = e.papel + "|" + e.titulo.toLowerCase(); if (vistos.has(k)) return false; vistos.add(k); return true; });
  }

  async function deLattes(arquivo) {
    if (arquivo.size > 30e6) throw new Error("Arquivo grande demais (máximo 30 MB).");
    let bytes = new Uint8Array(await arquivo.arrayBuffer());
    if (bytes[0] === 0x50 && bytes[1] === 0x4b) {  // "PK": é um .zip
      const zip = await abrirZip(bytes.buffer);
      const xml = zip.entradas.find(e => /\.xml$/i.test(e.nome));
      if (!xml) throw new Error("O .zip não tem o XML do currículo.");
      bytes = await zip.ler(xml);
    }
    return lerLattes(decodificarXml(bytes));
  }

  // -------------------------------------------------------- arquivo do trabalho
  async function textoDoPdf(arquivo) {
    const pdfjs = await import("../" + PDFJS + "pdf.min.mjs");
    // import() resolve a partir deste script (js/); o worker, a partir da página.
    pdfjs.GlobalWorkerOptions.workerSrc = new URL(PDFJS + "pdf.worker.min.mjs", document.baseURI).href;
    const doc = await pdfjs.getDocument({ data: new Uint8Array(await arquivo.arrayBuffer()), isEvalSupported: false }).promise;
    const linhas = [];
    for (let n = 1; n <= Math.min(doc.numPages, 4); n++) {  // título, resumo e palavras-chave ficam no começo
      const c = await (await doc.getPage(n)).getTextContent();
      let linha = "";
      for (const it of c.items) { linha += it.str; if (it.hasEOL) { linhas.push(linha); linha = ""; } else linha += " "; }
      if (linha.trim()) linhas.push(linha);
    }
    return linhas.join("\n");
  }
  async function textoDoDocx(arquivo) {
    const zip = await abrirZip(await arquivo.arrayBuffer());
    const e = zip.entradas.find(x => x.nome === "word/document.xml");
    if (!e) throw new Error("Não foi possível ler este .docx.");
    const xml = new TextDecoder().decode(await zip.ler(e));
    const doc = new DOMParser().parseFromString(xml, "application/xml");
    return [...doc.getElementsByTagName("w:p")].map(p => [...p.getElementsByTagName("w:t")].map(t => t.textContent).join("")).join("\n");
  }

  // Título, resumo e palavras-chave de um texto de artigo, TCC, dissertação etc.
  function analisarTexto(texto) {
    const t = String(texto || "").replace(/\r/g, "").replace(/[ \t]+/g, " ");
    const linhas = t.split("\n").map(l => l.trim()).filter(Boolean);
    const ruim = /^(universidade|instituto|faculdade|centro|programa|curso|departamento|ministerio|resumo|abstract|sumario|\d+$)/i;
    const titulo = corta(linhas.find(l => l.length >= 12 && l.length <= 250 && !ruim.test(l.normalize("NFD").replace(/[̀-ͯ]/g, ""))) || "", 300);
    const mResumo = /(?:^|\n)\s*(resumo|abstract|resumen)\s*[:.\-]?\s*\n?([\s\S]{40,2500}?)(?=\n\s*(palavras[- ]chave|keywords|palabras clave|abstract|introdu|1\s)|$)/i.exec(t);
    const mPal = /(palavras[- ]chave|keywords|palabras clave)\s*[:.\-]\s*([^\n]{3,400})/i.exec(t);
    const palavras = mPal ? mPal[2].split(/[;,.·]/).map(palavra).filter(p => p.length >= 3).slice(0, 15) : [];
    const resumo = mResumo ? corta(mResumo[2], 3000) : corta(linhas.slice(1).join(" "), 1500);
    return { titulo, resumo: resumo || null, palavras, idioma: /\b(the|and|of)\b/i.test(resumo || "") && !/\b(de|que|e)\b/.test(resumo || "") ? "en" : "pt" };
  }

  async function deArquivo(arquivo) {
    if (arquivo.size > 40e6) throw new Error("Arquivo grande demais (máximo 40 MB).");
    const nome = (arquivo.name || "").toLowerCase();
    let texto;
    if (arquivo.type === "application/pdf" || nome.endsWith(".pdf")) {
      try { texto = await textoDoPdf(arquivo); } catch (e) { throw new Error("Não foi possível ler este PDF. Se ele for digitalizado (imagem), cole o resumo no campo abaixo."); }
    } else if (nome.endsWith(".docx")) texto = await textoDoDocx(arquivo);
    else if (/\.(txt|md|tex)$/.test(nome) || /^text\//.test(arquivo.type)) texto = await arquivo.text();
    else throw new Error("Use um arquivo PDF, DOCX ou TXT.");
    if (!texto || texto.trim().length < 30) throw new Error("O arquivo não tem texto legível. Se for digitalizado, cole o resumo no campo abaixo.");
    return analisarTexto(texto);
  }

  return { deOrcid, deLattes, lerLattes, deArquivo, analisarTexto, abrirZip };
})();
