// Radar de Oportunidades: acesso ao Firebase (Authentication + Firestore).
// O SDK (cópia fixada em ../vendor/firebase-13.2.0/) só é baixado quando
// conta-config.js está preenchido. Nada aqui usa recursos pagos nem chaves de
// conta de serviço: só a configuração pública do app da Web.
const VERSAO = "13.2.0";
const BASE = new URL(`../vendor/firebase-${VERSAO}/`, import.meta.url).href;

const cfg = window.RADAR_CONTA || {};
const fb = cfg.firebase || {};
// Contas ligadas só com a configuração do app da Web completa (apiKey vazia = desligadas).
export const configurado = !!(fb.apiKey && fb.projectId && fb.appId && fb.authDomain);
export const VERSAO_TERMOS = cfg.versaoTermos || "1";

let F = null;  // módulos e instâncias, carregados sob demanda
let iniciando = null;  // uma só inicialização, mesmo com chamadas ao mesmo tempo

export function iniciar() {
  if (!configurado) return Promise.resolve(null);
  if (F) return Promise.resolve(F);
  if (!iniciando) {
    iniciando = carregar().catch(e => { iniciando = null; throw e; });  // falhou: a próxima chamada tenta de novo
  }
  return iniciando;
}

async function carregar() {
  const [app, auth, fs] = await Promise.all([
    import(BASE + "firebase-app.js"), import(BASE + "firebase-auth.js"), import(BASE + "firebase-firestore.js")]);
  const aplicativo = app.initializeApp(fb);
  const a = auth.getAuth(aplicativo);
  a.languageCode = "pt-BR";
  const db = fs.getFirestore(aplicativo);
  // Só nos testes (o arquivo de produção não tem "emuladores").
  if (cfg.emuladores) {
    auth.connectAuthEmulator(a, cfg.emuladores.auth, { disableWarnings: true });
    fs.connectFirestoreEmulator(db, cfg.emuladores.firestoreHost, cfg.emuladores.firestorePorta);
  }
  // Marca neste aparelho se há conta conectada (sem nenhum dado da pessoa). O aviso de
  // entrada (sugestao.js) lê a marca na hora, sem esperar o Firebase.
  auth.onAuthStateChanged(a, u => {
    try { if (u) localStorage.setItem("radar-com-conta", "1"); else localStorage.removeItem("radar-com-conta"); } catch (e) { /* ok */ }
  });
  F = { auth: a, db, A: auth, S: fs };
  return F;
}

// Usuário atual, depois de o SDK restaurar a sessão guardada.
export async function usuario() {
  const f = await iniciar();
  if (!f) return null;
  await f.auth.authStateReady();
  return f.auth.currentUser;
}

// --------------------------------------------------------------- sugestões
// Anônima: sem uid, e-mail ou qualquer identificador (ver firestore.rules).
// Anônima por padrão. Com { identificada: true } e login, grava o uid e o nome de
// exibição do perfil, para que quem administra possa responder (e só a pessoa leia).
export async function enviarSugestao(campos, { identificada = false } = {}) {
  const f = await iniciar();
  if (!f) throw new Error("contas desligadas");
  const ok = ["tipo", "texto", "nota", "pagina", "dispositivo", "instalado"];
  const doc = Object.fromEntries(ok.filter(k => k in campos).map(k => [k, campos[k]]));
  doc.versao = "web";
  doc.criado_em = f.S.serverTimestamp();
  if (identificada) {
    const u = await usuario();
    if (!u) throw Object.assign(new Error("precisa entrar"), { code: "radar/sem-login" });
    doc.uid = u.uid;
    let nome = "";
    try { const p = await lerPerfil(u.uid); nome = (p && p.nome_exibicao) || ""; } catch (e) { /* sem perfil */ }
    nome = String(nome || u.displayName || "").trim().slice(0, 80);
    if (nome) doc.nome = nome;
  }
  await f.S.addDoc(f.S.collection(f.db, "sugestoes"), doc);
}
const refSugestoes = f => f.S.collection(f.db, "sugestoes");
const comData = (d) => {
  const x = d.data(), data = v => v && v.toDate ? v.toDate() : null;
  return { id: d.id, ...x, criado_em: data(x.criado_em), respondido_em: data(x.respondido_em) };
};
// Sugestões identificadas da própria pessoa (as anônimas não têm dono e ninguém as lê pelo site).
export async function minhasSugestoes(uid) {
  const f = await iniciar();
  const q = f.S.query(refSugestoes(f), f.S.where("uid", "==", uid));
  return (await f.S.getDocs(q)).docs.map(comData).sort((a, b) => (b.criado_em || 0) - (a.criado_em || 0));
}
export async function apagarSugestao(id) {
  const f = await iniciar();
  await f.S.deleteDoc(f.S.doc(refSugestoes(f), id));
}
// Só quem administra; só nas identificadas (as regras conferem).
export async function responderSugestao(id, resposta) {
  const f = await iniciar();
  await f.S.updateDoc(f.S.doc(refSugestoes(f), id), { resposta: String(resposta).trim().slice(0, 2000), respondido_em: f.S.serverTimestamp() });
}

// ---------------------------------------------------------- mural de ideias
// Autoria e apoios ficam em registros privados do perfil (perfis/{uid}/minhas_ideias
// e meus_apoios): no mural, ninguém vê quem escreveu nem quem apoiou.
const refIdeias = f => f.S.collection(f.db, "ideias");
const refMinhas = (f, uid) => f.S.collection(f.db, "perfis", uid, "minhas_ideias");
const refMeusApoios = (f, uid) => f.S.collection(f.db, "perfis", uid, "meus_apoios");
const CAMPOS_IDEIA = ["titulo", "problema", "como_deveria", "para_quem", "categoria", "resumo"];

export async function souAdmin(uid) {
  const f = await iniciar();
  try { return (await f.S.getDoc(f.S.doc(f.db, "admins", uid))).exists(); } catch (e) { return false; }
}
export async function listarIdeias() {
  const f = await iniciar();
  return (await f.S.getDocs(refIdeias(f))).docs.map(d => ({ id: d.id, ...d.data() }));
}
const ids = async consulta => new Set((await consulta).docs.map(d => d.id));
export async function minhasIdeias(uid) { const f = await iniciar(); return ids(f.S.getDocs(refMinhas(f, uid))); }
export async function meusApoios(uid) { const f = await iniciar(); return ids(f.S.getDocs(refMeusApoios(f, uid))); }

export async function criarIdeia(uid, campos) {
  const f = await iniciar(), agora = f.S.serverTimestamp();
  const ref = f.S.doc(refIdeias(f));
  const dados = Object.fromEntries(CAMPOS_IDEIA.filter(k => campos[k] != null && campos[k] !== "").map(k => [k, campos[k]]));
  const lote = f.S.writeBatch(f.db);
  lote.set(ref, { ...dados, status: "recebida", apoios: 0, criado_em: agora, atualizado_em: agora });
  lote.set(f.S.doc(refMinhas(f, uid), ref.id), { criado_em: agora });
  await lote.commit();
  return ref.id;
}
export async function editarIdeia(id, campos) {
  const f = await iniciar();
  const dados = Object.fromEntries(CAMPOS_IDEIA.filter(k => k in campos).map(k => [k, campos[k] === "" ? null : campos[k]]));
  await f.S.updateDoc(f.S.doc(refIdeias(f), id), { ...dados, atualizado_em: f.S.serverTimestamp() });
}
export async function apagarIdeia(uid, id) {
  const f = await iniciar(), lote = f.S.writeBatch(f.db);
  lote.delete(f.S.doc(refIdeias(f), id));
  lote.delete(f.S.doc(refMinhas(f, uid), id));
  await lote.commit();
}
// Apoio: o apoio, o registro privado e o contador vão na mesma gravação (ver firestore.rules).
export async function apoiar(uid, id, sim = true) {
  const f = await iniciar(), lote = f.S.writeBatch(f.db), agora = f.S.serverTimestamp();
  const apoio = f.S.doc(f.db, "ideias", id, "apoios", uid), meu = f.S.doc(refMeusApoios(f, uid), id);
  if (sim) { lote.set(apoio, { criado_em: agora }); lote.set(meu, { criado_em: agora }); }
  else { lote.delete(apoio); lote.delete(meu); }
  lote.update(f.S.doc(refIdeias(f), id), { apoios: f.S.increment(sim ? 1 : -1) });
  await lote.commit();
}
// Administração: status, resposta, duplicada de e categoria.
export async function moderarIdeia(id, campos) {
  const f = await iniciar(), ok = ["status", "resposta", "duplicada_de", "categoria"];
  const dados = Object.fromEntries(ok.filter(k => k in campos).map(k => [k, campos[k] === "" ? null : campos[k]]));
  await f.S.updateDoc(f.S.doc(refIdeias(f), id), { ...dados, atualizado_em: f.S.serverTimestamp() });
}
export async function moderarApagar(id) {
  const f = await iniciar();
  await f.S.deleteDoc(f.S.doc(refIdeias(f), id));
}
// Exclusão da conta: retira os apoios (o contador desce) e apaga as ideias da pessoa.
async function apagarIdeiasEApoios(f, uid) {
  for (const id of await meusApoios(uid)) {
    const existe = (await f.S.getDoc(f.S.doc(refIdeias(f), id))).exists();
    if (existe) { await apoiar(uid, id, false); continue; }
    const lote = f.S.writeBatch(f.db);
    lote.delete(f.S.doc(f.db, "ideias", id, "apoios", uid));
    lote.delete(f.S.doc(refMeusApoios(f, uid), id));
    await lote.commit();
  }
  for (const id of await minhasIdeias(uid)) {
    const existe = (await f.S.getDoc(f.S.doc(refIdeias(f), id))).exists();
    const lote = f.S.writeBatch(f.db);
    if (existe) lote.delete(f.S.doc(refIdeias(f), id));
    lote.delete(f.S.doc(refMinhas(f, uid), id));
    await lote.commit();
  }
}

// --------------------------------------------------- grupos de pesquisa/extensão
// Privados (perfis/{uid}/grupos): a correspondência com as oportunidades e os
// alertas acontecem no navegador da pessoa (js/grupos-regras.js).
const refGrupos = (f, uid) => f.S.collection(f.db, "perfis", uid, "grupos");
const CAMPOS_GRUPO = ["nome", "tipo", "papel", "instituicao", "link", "areas", "palavras", "alertas"];
export async function listarGrupos(uid) {
  const f = await iniciar();
  return (await f.S.getDocs(refGrupos(f, uid))).docs.map(d => ({ id: d.id, ...d.data() }));
}
function camposGrupo(c) {
  return Object.fromEntries(CAMPOS_GRUPO.filter(k => k in c).map(k => [k, typeof c[k] === "string" ? (c[k].trim() || null) : c[k]]));
}
export async function salvarGrupo(uid, id, campos) {
  const f = await iniciar(), agora = f.S.serverTimestamp();
  if (id) return f.S.updateDoc(f.S.doc(refGrupos(f, uid), id), { ...camposGrupo(campos), atualizado_em: agora });
  const ref = f.S.doc(refGrupos(f, uid));
  await f.S.setDoc(ref, { ...camposGrupo(campos), visto_em: agora, criado_em: agora, atualizado_em: agora });
  return ref.id;
}
export async function marcarGrupoVisto(uid, id) {
  const f = await iniciar(), agora = f.S.serverTimestamp();
  await f.S.updateDoc(f.S.doc(refGrupos(f, uid), id), { visto_em: agora, atualizado_em: agora });
}
export async function apagarGrupo(uid, id) {
  const f = await iniciar();
  await f.S.deleteDoc(f.S.doc(refGrupos(f, uid), id));
}

// ------------------------------------------------------------- meus estudos
// Privados (perfis/{uid}/estudos): trabalhos da pessoa, importados do ORCID, do
// Lattes (XML) ou de um arquivo, ou escritos à mão. A correspondência com os
// eventos acontece no navegador (js/estudos-regras.js).
const refEstudos = (f, uid) => f.S.collection(f.db, "perfis", uid, "estudos");
const CAMPOS_ESTUDO = ["titulo", "situacao", "papel", "tipo", "ano", "idioma", "onde", "resumo", "palavras",
                       "areas", "grupo", "origem", "alertas"];
export async function listarEstudos(uid) {
  const f = await iniciar();
  return (await f.S.getDocs(refEstudos(f, uid))).docs.map(d => ({ id: d.id, ...d.data() }));
}
function camposEstudo(c) {
  return Object.fromEntries(CAMPOS_ESTUDO.filter(k => k in c).map(k => [k, typeof c[k] === "string" ? (c[k].trim() || null) : c[k]]));
}
export async function salvarEstudo(uid, id, campos) {
  const f = await iniciar(), agora = f.S.serverTimestamp();
  if (id) return f.S.updateDoc(f.S.doc(refEstudos(f, uid), id), { ...camposEstudo(campos), atualizado_em: agora });
  const ref = f.S.doc(refEstudos(f, uid));
  await f.S.setDoc(ref, { ...camposEstudo(campos), visto_em: agora, criado_em: agora, atualizado_em: agora });
  return ref.id;
}
// Importação: grava vários de uma vez (lotes de até 400 escritas).
export async function salvarEstudosEmLote(uid, lista) {
  const f = await iniciar(), agora = f.S.serverTimestamp();
  for (let i = 0; i < lista.length; i += 400) {
    const lote = f.S.writeBatch(f.db);
    for (const c of lista.slice(i, i + 400)) {
      lote.set(f.S.doc(refEstudos(f, uid)), { ...camposEstudo(c), visto_em: agora, criado_em: agora, atualizado_em: agora });
    }
    await lote.commit();
  }
}
export async function marcarEstudosVistos(uid, ids) {
  const f = await iniciar(), agora = f.S.serverTimestamp();
  for (let i = 0; i < ids.length; i += 400) {
    const lote = f.S.writeBatch(f.db);
    for (const id of ids.slice(i, i + 400)) lote.update(f.S.doc(refEstudos(f, uid), id), { visto_em: agora, atualizado_em: agora });
    await lote.commit();
  }
}
export async function apagarEstudo(uid, id) {
  const f = await iniciar();
  await f.S.deleteDoc(f.S.doc(refEstudos(f, uid), id));
}

// ------------------------------------------------------------------ perfil
const refPerfil = (f, uid) => f.S.doc(f.db, "perfis", uid);
const refFavoritos = (f, uid) => f.S.collection(f.db, "perfis", uid, "favoritos");

export async function lerPerfil(uid) {
  const f = await iniciar();
  const s = await f.S.getDoc(refPerfil(f, uid));
  return s.exists() ? s.data() : null;
}

// Cria o perfil com o aceite dos termos (datas do servidor; ver firestore.rules).
export async function criarPerfil(uid, campos) {
  const f = await iniciar(), agora = f.S.serverTimestamp();
  const perfil = {
    areas: [], tipos: [], frequencia: "semanal", canais: [], ...limpar(campos),
    quer_newsletter: !!campos.quer_newsletter,
    newsletter_em: campos.quer_newsletter ? agora : null,
    termos_versao: VERSAO_TERMOS, consentimento_em: agora, atualizado_em: agora,
  };
  await comContador(f, l => l.set(refPerfil(f, uid), perfil), mudanca(f, vinculoDe(perfil), 1));
}

// ------------------------------------------- contadores do painel (anônimos)
// estatisticas/contas guarda só números: total de perfis e perfis por vínculo.
// Cada pessoa soma ou subtrai 1 na MESMA gravação em que cria, apaga ou troca o
// vínculo do próprio perfil (as regras conferem). Se as regras do contador ainda
// não estiverem publicadas, o perfil é gravado do mesmo jeito, só sem contar.
const refContas = f => f.S.doc(f.db, "estatisticas", "contas");
const vinculoDe = p => (p && p.vinculo) || "nao-informado";
const mudanca = (f, vinculo, n) => ({ perfis: f.S.increment(n), por_vinculo: { [vinculo]: f.S.increment(n) } });

async function comContador(f, gravar, delta) {
  if (delta) {
    try {
      const lote = f.S.writeBatch(f.db);
      gravar(lote);
      lote.set(refContas(f), delta, { merge: true });
      await lote.commit();
      return;
    } catch (e) {
      if (e.code !== "permission-denied") throw e;
    }
  }
  const lote = f.S.writeBatch(f.db);
  gravar(lote);
  await lote.commit();
}

// Altera o perfil. Mudanças de newsletter e de termos levam a data do servidor.
export async function alterarPerfil(uid, campos, antes) {
  const f = await iniciar(), agora = f.S.serverTimestamp();
  const dados = { ...limpar(campos), atualizado_em: agora };
  if ("quer_newsletter" in campos && antes && campos.quer_newsletter !== antes.quer_newsletter) {
    dados.newsletter_em = campos.quer_newsletter ? agora : null;
  }
  if (campos.termos_versao && antes && campos.termos_versao !== antes.termos_versao) dados.consentimento_em = agora;
  const de = vinculoDe(antes), para = vinculoDe("vinculo" in dados ? dados : antes);
  const delta = antes && de !== para
    ? { por_vinculo: { [de]: f.S.increment(-1), [para]: f.S.increment(1) } } : null;
  await comContador(f, l => l.update(refPerfil(f, uid), dados), delta);
}

// Só os campos que o perfil aceita; textos vazios viram null.
function limpar(c) {
  const ok = ["nome_exibicao", "vinculo", "curso_area", "areas", "tipos", "frequencia", "canais",
              "quer_newsletter", "termos_versao", "uf", "alcances", "idiomas", "sugestao_aplicada",
              "vinculos", "titulacao", "instituicao", "orcid", "lattes", "linkedin", "pagina", "foto", "linhas"];
  const r = {};
  for (const k of ok) {
    if (!(k in c)) continue;
    if (k === "foto") { r.foto = c.foto || null; continue; }  // data URL: não corta em 120
    if (k === "pagina") { r.pagina = (c.pagina || "").trim().slice(0, 200) || null; continue; }
    r[k] = typeof c[k] === "string" ? (c[k].trim().slice(0, 120) || null) : c[k];
  }
  return r;
}

// --------------------------------------------------------------- favoritos
export async function listarFavoritos(uid) {
  const f = await iniciar();
  const s = await f.S.getDocs(refFavoritos(f, uid));
  return s.docs.map(d => ({ item_id: d.id, ...d.data() }));  // criado_em, acompanhar?, visto_em?
}
// visto: a pessoa está vendo o item agora (página da oportunidade) — grava visto_em.
// acompanhar: já salva acompanhando (mostra em "Acompanhando" e avisa mudanças).
export async function favoritar(uid, itemId, { visto = false, acompanhar = false } = {}) {
  const f = await iniciar(), agora = f.S.serverTimestamp();
  const doc = { criado_em: agora };
  if (visto) doc.visto_em = agora;
  if (acompanhar) doc.acompanhar = true;
  await f.S.setDoc(f.S.doc(refFavoritos(f, uid), itemId), doc);
}
export async function definirAcompanhar(uid, itemId, acompanhar) {
  const f = await iniciar();
  await f.S.updateDoc(f.S.doc(refFavoritos(f, uid), itemId), { acompanhar: !!acompanhar });
}
export async function marcarVisto(uid, itemId) {
  const f = await iniciar();
  await f.S.updateDoc(f.S.doc(refFavoritos(f, uid), itemId), { visto_em: f.S.serverTimestamp() });
}
export async function desfavoritar(uid, itemId) {
  const f = await iniciar();
  await f.S.deleteDoc(f.S.doc(refFavoritos(f, uid), itemId));
}

// ------------------------------------------------------------------- conta
export const urlPagina = pagina => new URL(pagina, location.href).href;
const CHAVE_EMAIL_LINK = "radar-email-link";

export async function entrarComSenha(email, senha) {
  const f = await iniciar();
  return (await f.A.signInWithEmailAndPassword(f.auth, email, senha)).user;
}

export async function criarConta(email, senha) {
  const f = await iniciar();
  return (await f.A.createUserWithEmailAndPassword(f.auth, email, senha)).user;
}

export async function enviarVerificacao(user) {
  const f = await iniciar();
  await f.A.sendEmailVerification(user, { url: urlPagina("personalizar.html") });
}

// Link de entrada: volta para entrar.html (que conclui o login).
export async function enviarLink(email, voltar) {
  const f = await iniciar();
  const destino = urlPagina("entrar.html" + (voltar && voltar !== "./" ? "?voltar=" + encodeURIComponent(voltar) : ""));
  await f.A.sendSignInLinkToEmail(f.auth, email, { url: destino, handleCodeInApp: true });
  try { localStorage.setItem(CHAVE_EMAIL_LINK, email); } catch (e) { /* sem armazenamento: o e-mail será pedido */ }
}
export async function ehLinkDeEntrada() {
  const f = await iniciar();
  return !!f && f.A.isSignInWithEmailLink(f.auth, location.href);
}
export function emailDoLink() {
  try { return localStorage.getItem(CHAVE_EMAIL_LINK); } catch (e) { return null; }
}
export async function concluirLink(email) {
  const f = await iniciar();
  const r = await f.A.signInWithEmailLink(f.auth, email, location.href);
  try { localStorage.removeItem(CHAVE_EMAIL_LINK); } catch (e) { /* ok */ }
  return r.user;
}

export async function recuperarSenha(email) {
  const f = await iniciar();
  await f.A.sendPasswordResetEmail(f.auth, email, { url: urlPagina("entrar.html") });
}

let reautenticadoEm = 0;
export async function reautenticar(senha) {
  const f = await iniciar(), u = f.auth.currentUser;
  await f.A.reauthenticateWithCredential(u, f.A.EmailAuthProvider.credential(u.email, senha));
  reautenticadoEm = Date.now();
}

export async function trocarSenha(nova) {
  const f = await iniciar();
  await f.A.updatePassword(f.auth.currentUser, nova);
}

export async function sair() {
  const f = await iniciar();
  if (f) await f.A.signOut(f.auth);
}

// Exclusão (LGPD): favoritos, depois o perfil, depois o usuário. Pede login
// recente antes de apagar qualquer coisa, para não deixar a conta pela metade.
export async function excluirConta(senha) {
  const f = await iniciar(), u = f.auth.currentUser;
  if (senha) await reautenticar(senha);
  // O Firebase só apaga o usuário com login recente (cerca de 5 minutos).
  // Confere antes, para não apagar os dados e falhar em apagar a conta.
  const desde = Date.now() - Math.max(reautenticadoEm, Date.parse(u.metadata.lastSignInTime || 0) || 0);
  if (!senha && !(desde < 4 * 60 * 1000)) {
    throw Object.assign(new Error("login recente necessário"), { code: "auth/requires-recent-login" });
  }
  await apagarIdeiasEApoios(f, u.uid);
  for (const x of await minhasSugestoes(u.uid)) await apagarSugestao(x.id);
  for (const g of await listarGrupos(u.uid)) await apagarGrupo(u.uid, g.id);
  const estudos = await f.S.getDocs(refEstudos(f, u.uid));
  for (let i = 0; i < estudos.docs.length; i += 400) {
    const lote = f.S.writeBatch(f.db);
    for (const d of estudos.docs.slice(i, i + 400)) lote.delete(d.ref);
    await lote.commit();
  }
  const favs = await f.S.getDocs(refFavoritos(f, u.uid));
  for (let i = 0; i < favs.docs.length; i += 400) {
    const lote = f.S.writeBatch(f.db);
    for (const d of favs.docs.slice(i, i + 400)) lote.delete(d.ref);
    await lote.commit();
  }
  const perfil = await lerPerfil(u.uid);
  await comContador(f, l => l.delete(refPerfil(f, u.uid)), perfil ? mudanca(f, vinculoDe(perfil), -1) : null);
  await f.A.deleteUser(u);
}

// Exportação (LGPD): tudo o que existe sobre a pessoa, em JSON.
export async function exportar() {
  const f = await iniciar(), u = f.auth.currentUser;
  const iso = v => v && typeof v.toDate === "function" ? v.toDate().toISOString() : v;
  const perfil = await lerPerfil(u.uid);
  const favoritos = (await listarFavoritos(u.uid)).map(x => ({ item_id: x.item_id, criado_em: iso(x.criado_em),
    acompanhar: !!x.acompanhar, visto_em: iso(x.visto_em) || null }));
  // Ideias que a pessoa escreveu (texto completo) e as que apoiou (só os ids).
  const minhas = await minhasIdeias(u.uid);
  const ideias = [];
  for (const id of minhas) {
    const d = await f.S.getDoc(f.S.doc(refIdeias(f), id));
    ideias.push(d.exists() ? { id, ...Object.fromEntries(Object.entries(d.data()).map(([k, v]) => [k, iso(v)])) }
                           : { id, removida: true });
  }
  const apoios = [...await meusApoios(u.uid)];
  const sugestoes = (await minhasSugestoes(u.uid)).map(x => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, v instanceof Date ? v.toISOString() : v])));
  const grupos = (await listarGrupos(u.uid)).map(g => Object.fromEntries(Object.entries(g).map(([k, v]) => [k, iso(v)])));
  const estudos = (await listarEstudos(u.uid)).map(g => Object.fromEntries(Object.entries(g).map(([k, v]) => [k, iso(v)])));
  let filtros = null, uf = null;
  try { filtros = JSON.parse(localStorage.getItem("radar-filtros")); } catch (e) { /* ok */ }
  try { uf = JSON.parse(localStorage.getItem("radar-uf")); } catch (e) { /* ok */ }
  return {
    gerado_em: new Date().toISOString(),
    conta: { uid: u.uid, email: u.email, email_verificado: u.emailVerified,
             criada_em: u.metadata.creationTime, ultimo_acesso: u.metadata.lastSignInTime },
    perfil: perfil && Object.fromEntries(Object.entries(perfil).map(([k, v]) => [k, iso(v)])),
    favoritos,
    ideias_escritas: ideias,
    ideias_apoiadas: apoios,
    sugestoes_identificadas: sugestoes,
    grupos,
    estudos,
    neste_aparelho: { filtros, meu_estado: uf },
  };
}

// --------------------------------------------------------------- mensagens
export function traduzErro(e) {
  const c = (e && e.code) || "";
  const m = {
    "auth/invalid-credential": "E-mail ou senha incorretos.",
    "auth/wrong-password": "E-mail ou senha incorretos.",
    "auth/user-not-found": "E-mail ou senha incorretos.",
    "auth/invalid-email": "Confira o e-mail digitado.",
    "auth/email-already-in-use": "Já existe uma conta com este e-mail. Entre ou use “Esqueci minha senha”.",
    "auth/weak-password": "Senha fraca. Use pelo menos 8 caracteres, com letras e números.",
    "auth/password-does-not-meet-requirements": "A senha não atende às regras: pelo menos 8 caracteres, com letras e números.",
    "auth/too-many-requests": "Muitas tentativas. Aguarde alguns minutos e tente de novo.",
    "auth/network-request-failed": "Sem conexão. Tente de novo quando estiver on-line.",
    "auth/requires-recent-login": "Por segurança, confirme sua senha para continuar.",
    "auth/invalid-action-code": "Este link já foi usado ou expirou. Peça um novo.",
    "auth/expired-action-code": "Este link expirou. Peça um novo.",
    "auth/user-disabled": "Esta conta está desativada.",
    "auth/operation-not-allowed": "Este modo de entrada não está ativado.",
    // Sessão vencida ou regras do banco diferentes das do site (publicação fora de ordem).
    "permission-denied": "O banco de dados não permitiu esta operação. Saia e entre de novo. Se continuar, " +
      "avise quem cuida do Radar, porque as regras do banco podem estar desatualizadas.",
    "unavailable": "Sem conexão com o banco de dados. Tente de novo em instantes.",
    "radar/sem-login": "Entre na sua conta para enviar com o seu nome.",
  };
  return m[c] || "Não foi possível concluir agora. Tente de novo em instantes.";
}

// Cabeçalho e abas: "Entrar" ou "Minha conta"; Salvos e Perfil só com contas.
export async function montarTopo() {
  if (!configurado) return null;
  const u = await usuario();
  const pagina = location.pathname.split("/").pop() + location.search;
  const botao = document.getElementById("acao-conta");
  if (botao) {
    botao.href = u ? "conta.html" : "entrar.html?voltar=" + encodeURIComponent(pagina || "./");
    const r = document.getElementById("acao-conta-rotulo");
    if (r) r.textContent = u ? "Minha conta" : "Entrar";
    if (u) await menuDaConta(botao, u).catch(() => {});  // sem o menu, fica o link para conta.html
    botao.hidden = false;  // só aparece pronto (sem trocar "Minha conta" pelo nome na frente da pessoa)
  }
  const salvos = document.getElementById("aba-salvos"), perfil = document.getElementById("aba-perfil");
  if (salvos) { salvos.hidden = false; salvos.href = u ? "./?favoritos=1" : "entrar.html?voltar=" + encodeURIComponent("./?favoritos=1"); }
  if (perfil) { perfil.hidden = false; perfil.href = u ? "conta.html" : "entrar.html"; }
  return u;
}

// Itens do menu da conta no cabeçalho (as mesmas abas de conta.html).
export const MENU_CONTA = [
  ["Perfil", "conta.html?aba=perfil"], ["Interesses", "conta.html?aba=interesses"],
  ["Acompanhando", "conta.html?aba=acompanhando"], ["Meus favoritos", "./?favoritos=1"],
  ["Meus estudos", "estudos.html"], ["Meus grupos", "grupos.html"], ["Alertas", "conta.html?aba=notificacoes"],
  ["Privacidade e dados", "conta.html?aba=privacidade"], ["Segurança", "conta.html?aba=seguranca"],
];

// Nome curto para o cabeçalho: o primeiro nome do perfil ou o começo do e-mail.
export function nomeCurto(perfil, u) {
  const nome = ((perfil && perfil.nome_exibicao) || (u && u.displayName) || "").trim();
  if (nome) return nome.split(/\s+/)[0].slice(0, 20);
  return ((u && u.email) || "Conta").split("@")[0].slice(0, 20);
}

// Iniciais para o círculo do avatar ("Maria Souza" -> "MS").
export function iniciais(perfil, u) {
  const nome = ((perfil && perfil.nome_exibicao) || (u && u.displayName) || "").trim();
  const partes = nome ? nome.split(/\s+/) : [((u && u.email) || "?")[0]];
  return (partes[0][0] + (partes.length > 1 ? partes[partes.length - 1][0] : "")).toUpperCase();
}

// Foto do perfil (data URL guardada no próprio perfil) ou, sem ela, as iniciais.
function preencherAvatar(alvo, perfil, u) {
  const foto = perfil && perfil.foto;
  if (foto && /^data:image\/(jpeg|webp);base64,/.test(foto)) {
    const img = document.createElement("img");
    img.src = foto; img.alt = ""; img.width = 160; img.height = 160;
    alvo.replaceChildren(img); alvo.classList.add("com-foto");
  } else {
    alvo.replaceChildren(iniciais(perfil, u)); alvo.classList.remove("com-foto");
  }
}

// Depois de trocar a foto ou o nome em conta.html: atualiza o cabeçalho sem recarregar.
export function atualizarAvatar(perfil, u) {
  for (const a of document.querySelectorAll(".caixa-conta .avatar")) preencherAvatar(a, perfil, u);
  const r = document.getElementById("acao-conta-rotulo");
  if (r && u) r.textContent = nomeCurto(perfil, u);
  const forte = document.querySelector(".menu-conta-cab strong");
  if (forte && u) forte.textContent = (perfil && perfil.nome_exibicao) || nomeCurto(perfil, u);
}

// Com a pessoa logada, o botão "Minha conta" mostra o avatar e o nome dela e,
// ao clicar, abre a lista das abas da conta (com "Sair"). Sem JavaScript, o
// link continua levando a conta.html.
async function menuDaConta(botao, u) {
  let perfil = null;
  try { perfil = await lerPerfil(u.uid); } catch (e) { /* sem rede: fica o e-mail */ }
  const criar = (tag, attrs = {}, texto) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    if (texto != null) n.textContent = texto;
    return n;
  };
  const nome = nomeCurto(perfil, u);
  const avatar = criar("span", { class: "avatar", "aria-hidden": "true" });
  preencherAvatar(avatar, perfil, u);
  const rotulo = criar("span", { id: "acao-conta-rotulo", class: "nome-conta" }, nome);
  const seta = criar("span", { class: "seta-conta", "aria-hidden": "true" }, "▾");
  botao.replaceChildren(avatar, rotulo, seta);
  botao.classList.add("conta-logada");
  botao.setAttribute("aria-haspopup", "menu");
  botao.setAttribute("aria-expanded", "false");
  botao.setAttribute("aria-label", `Minha conta, ${nome}. Abrir menu`);
  botao.setAttribute("aria-controls", "menu-conta");

  const menu = criar("div", { class: "menu-conta", id: "menu-conta", role: "menu", hidden: "" });
  const cab = criar("div", { class: "menu-conta-cab", role: "presentation" });
  const quem = criar("div");
  quem.append(criar("strong", {}, (perfil && perfil.nome_exibicao) || nome), criar("span", {}, u.email || ""));
  const grande = criar("span", { class: "avatar avatar-grande", "aria-hidden": "true" });
  preencherAvatar(grande, perfil, u);
  cab.append(grande, quem);
  menu.append(cab);
  const aqui = location.pathname.split("/").pop() + location.search;
  for (const [t, href] of MENU_CONTA) {
    const a = criar("a", { href, role: "menuitem", tabindex: "-1" }, t);
    if (href === aqui || (href === "conta.html?aba=perfil" && aqui === "conta.html")) a.setAttribute("aria-current", "page");
    menu.append(a);
  }
  let admin = false;
  try { admin = await souAdmin(u.uid); } catch (e) { /* sem rede: sem o item */ }
  if (admin) {
    const a = criar("a", { href: "ideias.html", role: "menuitem", tabindex: "-1", class: "menu-admin" }, "Administração do mural");
    if (aqui.startsWith("ideias.html")) a.setAttribute("aria-current", "page");
    const p = criar("a", { href: "admin.html", role: "menuitem", tabindex: "-1", class: "menu-admin" }, "Painel de administração");
    if (aqui.startsWith("admin.html")) p.setAttribute("aria-current", "page");
    menu.append(criar("hr", { role: "separator" }), a, p);
  }
  menu.append(criar("hr", { role: "separator" }));
  const sairBotao = criar("button", { type: "button", role: "menuitem", tabindex: "-1", class: "menu-sair" }, "Sair");
  sairBotao.addEventListener("click", async () => {
    sairBotao.disabled = true;
    await sair();
    location.replace("entrar.html?motivo=saiu");
  });
  menu.append(sairBotao);
  const caixa = criar("div", { class: "caixa-conta" });
  botao.replaceWith(caixa);
  caixa.append(botao, menu);

  const itens = () => [...menu.querySelectorAll("[role=menuitem]")];
  const abrir = (foco) => {
    menu.hidden = false; botao.setAttribute("aria-expanded", "true");
    // Alinhado à direita do botão; se assim sair da tela (botão à esquerda, no celular), à esquerda.
    menu.classList.remove("menu-esquerda");
    if (menu.getBoundingClientRect().left < 8) menu.classList.add("menu-esquerda");
    if (foco != null) itens().at(foco).focus();
  };
  const fechar = (devolver) => {
    if (menu.hidden) return;
    menu.hidden = true; botao.setAttribute("aria-expanded", "false");
    if (devolver) botao.focus();
  };
  botao.addEventListener("click", e => { e.preventDefault(); menu.hidden ? abrir() : fechar(); });
  botao.addEventListener("keydown", e => {
    if (e.key === "ArrowDown" || e.key === " ") { e.preventDefault(); abrir(0); }
    if (e.key === "ArrowUp") { e.preventDefault(); abrir(-1); }
    if (e.key === "Escape") fechar(true);
  });
  menu.addEventListener("keydown", e => {
    const l = itens(), i = l.indexOf(document.activeElement);
    if (e.key === "Escape") { e.preventDefault(); fechar(true); }
    else if (e.key === "ArrowDown") { e.preventDefault(); l[(i + 1) % l.length].focus(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); l[(i - 1 + l.length) % l.length].focus(); }
    else if (e.key === "Home") { e.preventDefault(); l[0].focus(); }
    else if (e.key === "End") { e.preventDefault(); l[l.length - 1].focus(); }
    else if (e.key === "Tab") fechar(false);
  });
  document.addEventListener("click", e => { if (!caixa.contains(e.target)) fechar(false); });
}

// Página que exige login: manda para entrar.html e volta depois.
export async function exigirLogin() {
  const u = await usuario();
  if (!u) {
    const pagina = location.pathname.split("/").pop() + location.search;
    location.replace("entrar.html?voltar=" + encodeURIComponent(pagina || "./"));
  }
  return u;
}

// ------------------------------------------------------ painel (administração)
// Só números e sugestões anônimas; nenhum perfil é lido. As regras só liberam
// estas leituras para quem está em admins/{uid}.
export async function lerContadores() {
  const f = await iniciar();
  const s = await f.S.getDoc(refContas(f));
  return s.exists() ? s.data() : null;
}

export async function contarIdeias(statusLista) {
  const f = await iniciar(), col = refIdeias(f), r = {};
  r.total = (await f.S.getCountFromServer(col)).data().count;
  for (const st of statusLista) {
    r[st] = (await f.S.getCountFromServer(f.S.query(col, f.S.where("status", "==", st)))).data().count;
  }
  return r;
}

export async function lerSugestoes(maximo = 30) {
  const f = await iniciar(), col = refSugestoes(f);
  const total = (await f.S.getCountFromServer(col)).data().count;
  const q = f.S.query(col, f.S.orderBy("criado_em", "desc"), f.S.limit(maximo));
  return { total, itens: (await f.S.getDocs(q)).docs.map(comData) };
}
