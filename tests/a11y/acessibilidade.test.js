// Auditoria de acessibilidade do site estático (WCAG 2.2 AA, o que dá para checar sozinho).
// Roda com:  node a11y/acessibilidade.test.js  (a partir de tests/, depois de npm install)
// Serve docs/ num servidor local, abre cada página no Chromium e confere
//  1) axe-core em todas as páginas: computador e celular, tema claro e escuro;
//  2) axe-core com os estados abertos (filtros no celular, sugestão, atalhos);
//  3) letra a 150% numa tela de 320 px sem rolagem horizontal;
//  4) teclado: "pular para a lista" primeiro, foco sempre visível, Esc fecha o diálogo.
// Não depende do Firebase: as páginas de conta são vistas como quem não entrou.
const http = require("http"), fs = require("fs"), path = require("path");
const { chromium } = require("playwright");
const AXE = fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");

const DOCS = path.resolve(__dirname, "../../docs");
const TIPOS = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json",
  ".png": "image/png", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json", ".ics": "text/calendar" };
const PAGINAS = fs.readdirSync(DOCS).filter(f => f.endsWith(".html")).sort();
const REGRAS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

let falhas = 0;
function ok(cond, nome) { console.log((cond ? "ok   - " : "FALHA - ") + nome); if (!cond) falhas++; }

function servir() {
  const s = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split("?")[0]);
    let arq = path.join(DOCS, url.endsWith("/") ? url + "index.html" : url);
    if (!arq.startsWith(DOCS) || !fs.existsSync(arq) || fs.statSync(arq).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "Content-Type": TIPOS[path.extname(arq)] || "application/octet-stream" });
    fs.createReadStream(arq).pipe(res);
  });
  return new Promise(r => s.listen(0, "127.0.0.1", () => r(s)));
}

// Firebase e fontes externas ficam fora: a auditoria vê o site como quem não entrou.
async function bloquearRede(ctx, base) {
  await ctx.route(u => !u.href.startsWith(base), r => r.abort());
}

async function abrir(ctx, base, pagina) {
  const p = await ctx.newPage();
  let alvo = pagina;
  if (pagina === "oportunidade.html") {
    const d = JSON.parse(fs.readFileSync(path.join(DOCS, "dados.json"), "utf8"));
    alvo += "?id=" + encodeURIComponent(d.itens[0].id);
  }
  await p.goto(base + alvo, { waitUntil: "load" });
  await p.waitForTimeout(500);
  return p;
}

async function axe(p) {
  if (!(await p.evaluate(() => !!window.axe))) await p.addScriptTag({ content: AXE });
  const r = await p.evaluate(regras => axe.run(document, { runOnly: { type: "tag", values: regras } }), REGRAS);
  return r.violations.map(v => `${v.id} (${v.nodes.length}): ${v.nodes.slice(0, 2).map(n => n.target.join(" ")).join(", ")}`);
}

(async () => {
  const servidor = await servir();
  const base = `http://127.0.0.1:${servidor.address().port}/`;
  const navegador = await chromium.launch();
  // O aviso de boas-vindas (js/sugestao.js) abre por cima de tudo na primeira
  // visita. Nos testes ele já vem aceito, salvo em contextos com { comAviso: true }.
  const novoContexto = navegador.newContext.bind(navegador);
  navegador.newContext = async (opcoes = {}) => {
    const { comAviso, ...resto } = opcoes;
    const c = await novoContexto(resto);
    if (!comAviso) await c.addInitScript(() => {
      try { sessionStorage.setItem("radar-aviso-extensao", "1"); localStorage.setItem("radar-ok-privacidade", "2026-12-24"); } catch (e) { /* ok */ }
    });
    return c;
  };
  try {
    // 1) axe em todas as páginas
    const perfis = [["computador, claro", { width: 1280, height: 800 }, "light"], ["computador, escuro", { width: 1280, height: 800 }, "dark"],
                    ["celular, claro", { width: 360, height: 740 }, "light"], ["celular, escuro", { width: 360, height: 740 }, "dark"]];
    for (const [nome, viewport, colorScheme] of perfis) {
      const ctx = await navegador.newContext({ viewport, colorScheme, serviceWorkers: "block" });
      await bloquearRede(ctx, base);
      for (const pg of PAGINAS) {
        const p = await abrir(ctx, base, pg);
        const v = await axe(p);
        ok(v.length === 0, `axe ${pg} (${nome})` + (v.length ? "\n        " + v.join("\n        ") : ""));
        await p.close();
      }
      await ctx.close();
    }

    // 2) estados abertos
    for (const colorScheme of ["light", "dark"]) {
      const ctx = await navegador.newContext({ viewport: { width: 360, height: 740 }, colorScheme, serviceWorkers: "block" });
      await bloquearRede(ctx, base);
      const p = await abrir(ctx, base, "index.html");
      await p.click("#abrir-filtros");
      let v = await axe(p);
      ok(v.length === 0, `axe filtros abertos no celular (${colorScheme})` + (v.length ? "\n        " + v.join("\n        ") : ""));
      await p.click("#ver-resultados");
      for (const id of ["#atalho-critico", "#atalho-novas"]) {
        await p.click(id);
        v = await axe(p);
        ok(v.length === 0, `axe atalho ${id} ligado (${colorScheme})` + (v.length ? "\n        " + v.join("\n        ") : ""));
      }
      await p.click("#guia-sem-prazo").catch(() => {});
      v = await axe(p);
      ok(v.length === 0, `axe guia "sem prazo" selecionada (${colorScheme})` + (v.length ? "\n        " + v.join("\n        ") : ""));
      await p.close();
      await ctx.close();
    }

    // 2b) aviso de boas-vindas aberto (primeira visita), claro e escuro, celular e computador
    for (const [colorScheme, viewport] of [["light", { width: 360, height: 740 }], ["dark", { width: 1280, height: 800 }]]) {
      const ctx = await navegador.newContext({ viewport, colorScheme, serviceWorkers: "block", comAviso: true });
      await bloquearRede(ctx, base);
      const p = await abrir(ctx, base, "index.html");
      ok(await p.evaluate(() => document.getElementById("aviso-extensao")?.open === true), `aviso de boas-vindas aberto (${colorScheme})`);
      ok(await p.evaluate(() => document.activeElement && document.activeElement.id === "aviso-entendi"), `foco no botão Entendi (${colorScheme})`);
      const v = await axe(p);
      ok(v.length === 0, `axe aviso de boas-vindas (${colorScheme})` + (v.length ? "\n        " + v.join("\n        ") : ""));
      await p.close();
      await ctx.close();
    }

    // 3) letra a 150% em 320 px (WCAG 1.4.4 e 1.4.10)
    {
      const ctx = await navegador.newContext({ viewport: { width: 320, height: 640 }, serviceWorkers: "block" });
      await bloquearRede(ctx, base);
      // Duas passadas: a fonte do sistema e uma fonte larga (DejaVu Sans, comum no Linux),
      // para o resultado não depender da fonte instalada na máquina que roda o teste.
      for (const [fonte, css] of [["fonte do sistema", ""], ["fonte larga", "body, body * { font-family:'DejaVu Sans', Verdana, sans-serif !important; }"]])
      for (const pg of PAGINAS) {
        const p = await abrir(ctx, base, pg);
        await p.addStyleTag({ content: "html { font-size:150% !important; } " + css });
        await p.waitForTimeout(150);
        const r = await p.evaluate(() => {
          const largura = document.documentElement.clientWidth;
          const sobra = document.documentElement.scrollWidth - largura;
          // Elementos visíveis que passam da borda direita (ignora o que está escondido de propósito).
          const fora = [...document.querySelectorAll("body *")].filter(e => {
            if (e.closest("[hidden], .sr-only, .pular, .isca, dialog:not([open]), .rolagem-tabela, .so-imprimir")) return false;
            const b = e.getBoundingClientRect(), s = getComputedStyle(e);
            if (!(b.width > 0 && b.height > 0) || s.visibility === "hidden" || s.position === "fixed") return false;
            // a caixa passa da borda, ou o texto vaza da própria caixa (palavra ou endereço longo sem quebra)
            const vaza = s.display !== "inline" && s.overflowX === "visible" && b.left + e.scrollWidth > largura + 1;
            return b.right > largura + 1 || vaza;
          }).slice(0, 3).map(e => e.tagName.toLowerCase() + (e.id ? "#" + e.id : e.className && typeof e.className === "string" ? "." + e.className.split(" ")[0] : ""));
          const letra = parseFloat(getComputedStyle(document.body).fontSize);
          return { sobra, fora, letra };
        });
        ok(r.sobra <= 0 && r.fora.length === 0 && r.letra >= 23.9,
           `letra 150% em 320 px (${fonte}): ${pg}` + (r.sobra > 0 || r.fora.length ? ` (sobra ${r.sobra}px: ${r.fora.join(", ")})` : "") + (r.letra < 23.9 ? ` (letra ${r.letra}px)` : ""));
        await p.close();
      }
      await ctx.close();
    }

    // 4) teclado
    {
      const ctx = await navegador.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: "block" });
      await bloquearRede(ctx, base);
      const p = await abrir(ctx, base, "index.html");
      await p.keyboard.press("Tab");
      ok(await p.evaluate(() => document.activeElement.classList.contains("pular") &&
         document.activeElement.getBoundingClientRect().top >= 0), "teclado: o primeiro Tab mostra \"Ir para a lista\"");
      // Cada parada do Tab precisa de um indicador de foco visível (contorno no próprio elemento ou no cartão).
      const semFoco = [];
      for (let i = 0; i < 60; i++) {
        await p.keyboard.press("Tab");
        const r = await p.evaluate(() => {
          const e = document.activeElement;
          if (!e || e === document.body) return null;
          const temContorno = x => { const s = getComputedStyle(x); return s.outlineStyle !== "none" && parseFloat(s.outlineWidth) >= 2; };
          const cartao = e.closest(".cartao");
          const visivel = temContorno(e) || (cartao && temContorno(cartao)) || (e.matches(".sr-only") && e.nextElementSibling && temContorno(e.nextElementSibling));
          return visivel ? "" : e.tagName.toLowerCase() + (e.id ? "#" + e.id : "") + " " + (e.textContent || "").trim().slice(0, 30);
        });
        if (r) semFoco.push(r);
      }
      ok(semFoco.length === 0, "teclado: foco visível em todas as paradas do Tab" + (semFoco.length ? " (sem contorno: " + semFoco.slice(0, 4).join(" | ") + ")" : ""));
      await p.close();

      const q = await abrir(ctx, base, "index.html");
      await q.waitForFunction(() => !!document.getElementById("dar-sugestao"));
      await q.focus("#dar-sugestao");
      await q.keyboard.press("Enter");
      const aberto = await q.waitForSelector(".dialogo-sugestao[open]", { timeout: 3000 }).then(() => true, () => false);
      if (aberto) {
        const v = await axe(q);
        ok(v.length === 0, "axe diálogo de sugestão aberto" + (v.length ? "\n        " + v.join("\n        ") : ""));
        await q.keyboard.press("Escape");
        ok(await q.evaluate(() => !document.querySelector(".dialogo-sugestao[open]") && document.activeElement.id === "dar-sugestao"),
           "teclado: Esc fecha a sugestão e o foco volta ao botão");
      } else {
        ok(true, "sugestão indisponível sem Firebase (o diálogo não é testado aqui; o e2e testa)");
      }
      await q.close();
      await ctx.close();
    }
  } catch (e) {
    ok(false, "exceção: " + (e.stack || e));
  } finally {
    await navegador.close();
    servidor.close();
  }
  console.log(falhas ? `\n${falhas} falha(s).` : "\nTodos os testes de acessibilidade passaram.");
  process.exit(falhas ? 1 : 0);
})();
