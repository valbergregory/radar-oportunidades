# Radar de Oportunidades

> Projeto de extensão da Universidade Federal de Alagoas (Unidade Educacional
> Penedo), registrado no SIGAA sob o código PJ850-2026.
> "Radar de Oportunidades" ainda é um nome provisório. A base de fontes
> pesquisadas é ampliada semanalmente.

Robô que visita diariamente portais públicos (CNPq, CAPES, Ipea, FAPEAL, UFAL e
ASI/Ufal, FAPs de Sergipe, Ceará, Paraíba, Bahia, São Paulo, Rio de Janeiro e Minas
Gerais, CONFAP, Unicamp Grant Office), associações científicas (ANPEC, SOBER, SBG,
SBAP, ANPAD, ABEPRO, IBCCRIM, SBPC, ABEIN e, de outras grandes áreas, SBQ, ABRASCO,
ANPEd, ABRALIN, ANPUH, CONPEDI, SBM e ANPUR), revistas (RSP/Enap, Rosa dos Ventos) e
programas de bolsas no exterior (GCUB, Fulbright, FCT, Campus France, MSCA),
guarda editais, bolsas, seleções, eventos e vagas em um banco SQLite e gera

- um **site com filtros** por área, tipo, para quem (graduação, iniciação científica,
  mestrado, doutorado, pós-doutorado, docentes e pesquisadores, técnicos, extensão e
  instituições, pelos termos de `publico` em `config/classificacao.yaml`), alcance
  (estadual, regional, nacional, internacional, em relação ao estado da pessoa) e idioma
  (`docs/index.html`, publicado no GitHub Pages),
  que também é um **aplicativo instalável no celular** (PWA) e abre sem internet
- os **dados do site** em `docs/dados.json`
- um **rascunho de newsletter** em Markdown (`saida/newsletter-<perfil>.md`)
- um **calendário de prazos** assinável (`docs/prazos.ics`)
- um **boletim da semana** (`docs/boletim.html`): novidades dos últimos 7 dias e prazos
  dos próximos 21, por área e público, para imprimir, salvar em PDF ou mandar no grupo
  da turma (montado no navegador a partir de `dados.json`, sem envio de e-mail)
- a página **Onde publicar** (`docs/publicar.html`), que busca revistas no Qualis/CAPES
  2021-2024 de qualquer área de avaliação, por título, ISSN e estrato, além do guia de
  periódicos de Sistemas de Informação
- a página **Fontes oficiais** (`docs/fontes.html`, lida de `docs/fontes.json`), com a
  página de editais de cada fonte, o tipo de coleta (RSS, API ou HTML), a última
  leitura, os itens analisados, os abertos e a situação (ok, erro ou desligada, com o
  motivo). O link fica no topo da página inicial, ao lado da data e hora da última
  atualização, e no rodapé de todas as páginas
- um **arquivo de agenda por oportunidade** (`docs/ics/<id>.ics`)
- um **aviso no Telegram** com as novidades (opcional)

Cada pessoa escolhe as próprias áreas. No site, pelos filtros, que ficam salvos no
navegador. Na newsletter, por um perfil de `config/areas.yaml` ou pela opção `--areas`
(`--perfil todos` usa todas).

São 49 áreas, que cobrem as 50 áreas de avaliação da CAPES, agrupadas nas 9 grandes
áreas (Ciências Exatas e da Terra, Biológicas, Engenharias, Saúde, Agrárias, Sociais
Aplicadas, Humanas, Linguística, Letras e Artes e Multidisciplinar). Nos filtros,
no cadastro, nos interesses e nos grupos cada grande área fica recolhida e mostra
quantas áreas estão marcadas. Perfis e grupos aceitam até 20 áreas, que é o limite
das regras do banco. Algumas áreas do Radar são mais finas que as da CAPES
(Sistemas de informação e Ciência da computação ficam ambas em Computação, por
exemplo), por isso o campo `capes` de cada área diz a que área de avaliação ela
corresponde.

## O que entra na lista

- Só entra o item com link para a página ou o PDF da chamada (não para a listagem
  da fonte nem para a página inicial dela).
- Com prazo identificado, o item vai para a guia **Com prazo**, que mostra a
  contagem ("Faltam 3 dias", "Termina hoje"). Sem prazo, vai para a guia
  **Fluxo contínuo e sem prazo**, com o aviso para conferir o prazo no edital.
- Saem resultados, homologações, convocações, erratas e retificações soltas e
  notícias sem chamada ("conquista", "parabeniza", "premiados"), em todas as fontes
  (`DESCARTE` em `radar.py`). Também sai o edital sem prazo com ano antigo no
  título, mesmo que republicado num endereço novo.
- Ao ler a página e os PDFs do edital, o robô guarda, quando acha,
  - `valor` (ex.: "R$ 2.100,00/mês", "até R$ 200 mil"),
  - `objeto`, uma frase de até 200 caracteres a partir do objetivo do edital,
  - `elegibilidade`, notas curtas escritas por nós (ex.: "Exige título de doutor"),
  - `publico`, a lista de públicos,
  - `divulgado_por`, a fonte que só repassa a chamada de outro órgão (link em outro site).
- A área vem do título, do resumo e do objeto. Se nada bater, vale a área com pelo
  menos duas menções no texto do edital, e só então "Geral". Chamada que cita mais
  de 6 áreas ("todas as áreas, inclusive medicina, direito…") fica "Geral", ou seja,
  aparece para todos. Os termos evitam palavras comuns em editais (nada de "física"
  sozinha, por causa de "pessoa física", nem "educação", "ética" ou "comunicação"
  sozinhas). Quando `config/areas.yaml` ganha áreas, o robô soma as novas aos itens
  já gravados, sem tirar as que vieram da fonte ou da página.
- O mesmo edital vindo de duas fontes (ex.: chamada do CNPq repassada pela Unicamp)
  vira um item só. O robô reconhece o edital pelo link (sem http/https, www e barra
  final) ou pelo órgão e número no título ("CNPq nº 33/2026" é o mesmo que "CNPq
  033/2026"). Fica o item da fonte de origem, e o cartão mostra "Divulgado por: CNPq
  e Unicamp Grant Office".
  Títulos diferentes também se juntam quando as fontes são outras, o prazo é o mesmo
  e os títulos têm ao menos 4 palavras em comum e semelhança de 45% (ex.: a mesma
  bolsa de pós-doutorado da FGV divulgada pela FAPESP e pela ANPAD). O log da coleta
  lista cada junção ("mesmo edital, títulos parecidos"), para conferir.
- **Ficha do edital.** Ao ler a página ou o PDF, o robô procura a taxa de inscrição
  (valor ou "gratuita"), a previsão de isenção e, em bolsas, fomento, pós e estágio,
  a duração ("vigência de até 24 meses"). Vai para `ficha` em `dados.json` e aparece
  na página da oportunidade.
- **Histórico do prazo.** Quando o prazo passa para uma data mais tarde, o anterior
  fica em `prazos_anteriores` e o cartão ganha a etiqueta "Prazo prorrogado". A
  mudança é vista de três formas, isto é, pela listagem da própria fonte do item
  (sem requisição a mais; quem só repassa não muda o prazo), pela retificação
  publicada como item novo e pela releitura da página dos itens com prazo nos
  próximos 5 dias (no máximo a cada 3 dias). A releitura nunca troca um prazo
  conhecido por uma data anterior nem o apaga.
- Títulos iguais na mesma fonte só viram um item quando um deles é retificação,
  alteração ou prorrogação. Com links diferentes e sem esse sufixo, são editais
  diferentes (ex.: duas "Bolsa de PD em Biologia Molecular" da FAPESP) e os dois
  aparecem.
- Bolsas e programas fora do Brasil (GCUB, Fulbright, FCT, Campus France, MSCA) levam
  a etiqueta **Bolsas no exterior** e o alcance internacional. Não é um tipo novo
  porque a lista de tipos do perfil está nas regras do Firestore, que ficam como estão.
- O robô respeita o `robots.txt` de cada site e espera 1 segundo entre duas
  requisições ao mesmo site, ou o `Crawl-delay` que o site pedir (até 30 s). Fonte que responde com erro (403, certificado, tempo
  esgotado) fica registrada com o erro, sem tentativa de contornar.
- Ao fim de `python radar.py tudo`, uma tabela mostra, por fonte, os itens
  analisados, os abertos publicados, os sem prazo e o status (também em
  `saida/leitura-fontes.json`).

## Cadastrar uma oportunidade à mão

Quando uma oportunidade não vem de nenhuma fonte (ou chega antes de a fonte
publicá-la), ela entra em `config/manuais.yaml`. O cabeçalho do arquivo explica os
campos, que são os mesmos dos itens coletados (título, fonte, link, tipo, áreas,
prazo, público, marcadores, alcance, objeto, valor, elegibilidade). Há também
`evento` (início, fim e local), que põe os dias do evento no calendário
`prazos.ics` além do prazo.

Eventos internacionais avulsos (congressos, workshops e escolas de verão de
economia e finanças, como QFFE, FMND, FBA, Red Rock, IYFS, IASS e AFSS) também
entram por aqui. A dica pode vir de redes sociais, mas os dados saem sempre da
página oficial do evento. Evento sem página oficial ou com site que bloqueia
robôs (ex.: AMSE e CEPR, que respondem com desafio anti-bot) não entra.

- O robô lê o arquivo a cada `coletar`, `gerar` e `tudo`, e o item aparece como
  "Divulgado por: <fonte>", igual aos outros.
- Ele sai da lista sozinho quando o prazo passa.
- O robô não relê nem reclassifica o item manual, ou seja, vale o que está no arquivo.
- Se a fonte coletar a mesma página (mesmo link, mesmo com http/https ou www
  diferentes) ou um título que bate com o `casar` do item, o coletado não é
  gravado de novo. Se o prazo lido no site for outro, a coleta avisa.
- Campo obrigatório ausente ou inválido interrompe a execução com a mensagem do erro.

## Rodar no computador

```bash
pip install -r requirements.txt
python radar.py tudo --perfil valber
python radar.py gerar --areas turismo,economia   # outra combinação de áreas
python radar.py detalhar --limite 200             # só relê as páginas dos editais
python -m unittest discover -s tests              # testes (não acessam a internet)
```

## Abrir no celular

O Radar se instala como aplicativo pelo navegador, sem loja:

- **Android (Chrome):** abra o endereço do site e toque em **Instalar** no convite,
  ou no menu ⋮ → **Instalar app**.
- **iPhone (Safari):** abra o endereço, toque em **Compartilhar** e depois em
  **Adicionar à Tela de Início**.

O ícone vai para a tela inicial, e o app abre em tela cheia, mesmo sem internet.

Cada oportunidade tem uma página própria (`oportunidade.html?id=…`), com resumo,
orientações antes da inscrição e o link para o portal original. Na parte
"Compartilhar e lembrar" ficam os botões
- **Enviar no WhatsApp**, com título, prazo e link da página no Radar;
- **Copiar link**;
- **Google Agenda**, que abre um evento já preenchido no dia do prazo;
- **Outlook/Apple**, que baixa o `.ics` gerado pelo robô, com lembrete 3 dias antes;
- **Avisar erro**, que abre o formulário anônimo de sugestões já marcado como
"Problema" e grava o id do item no campo `pagina` (sem conta e sem dados de quem
envia). Sem Firebase configurado, o botão vira um link para abrir uma issue no
GitHub.

Logo abaixo do resumo, um aviso diz quando a fonte foi lida pela última vez
(horário de Brasília, a partir de `fontes.json`). Se a última leitura falhou ou a
fonte foi desativada, o aviso fica em destaque e pede para conferir no edital.

Na lista, dois atalhos mostram só o que **termina em até 3 dias** e o que
**chegou nos últimos 2 dias** (estas ganham a etiqueta "Nova"). As contas de dias
usam a data de São Paulo, ou seja, não mudam conforme o fuso do aparelho. No
computador, a coluna de filtros fica fixa ao rolar a lista e tem rolagem própria.

O formulário de sugestões tem um campo-isca invisível contra robôs e aceita no
máximo 5 envios por sessão do navegador, para proteger a cota gratuita do
Firebase. No
celular, uma barra inferior leva a Início, Buscar, Calendário e, com contas
ativas, Salvos e Perfil.

## Para o estudante

**Lista para a inscrição.** Na página de cada oportunidade, a seção "Antes de
continuar" é uma lista de passos para marcar. Os passos mudam conforme o tipo
(currículo para bolsas e seleções, normas do trabalho para submissões, taxa para
eventos), e a pessoa pode incluir até 10 passos seus. Tudo fica no `localStorage`
do navegador (chave `radar-lista:<id>`), sem conta e sem enviar nada ao Radar.

**Agenda dos favoritos.** Em Minha conta, na aba Acompanhando, "Prazos dos
favoritos na agenda (.ics)" baixa um arquivo só com os prazos ainda abertos das
oportunidades salvas, com lembrete 3 dias antes. O arquivo é montado no
navegador por `RC.baixarIcs`.

**Indicar uma fonte.** A página de fontes leva a
`ideias.html?aba=nova&categoria=fonte`, que abre o formulário do mural já na
categoria "Nova fonte", com exemplos próprios e o aviso de que só entram páginas
oficiais. As regras do Firestore não mudaram, porque a categoria já existia.

## Guia, aviso e primeiros passos

**Guia do Radar (`guia.html`).** Página estática com "Como funciona" (fontes,
frequência e critérios de entrada e saída), trilhas acadêmicas (iniciação
científica, primeiro artigo, mestrado, doutorado e internacionalização), guias
curtos de Lattes, ORCID e submissão, perguntas frequentes e "Possibilidades de
melhoria" (`#melhorias`). As trilhas levam à lista já filtrada, por exemplo
`./?publico=iniciacao-cientifica`. Fica no rodapé de todas as páginas e no botão
"Guia e trilhas" da página inicial.

**Aviso de entrada e OK de privacidade.** `js/sugestao.js` decide o que abrir.
Quem entra sem conta vê, a cada visita (uma vez por aba, em `sessionStorage`), o
aviso de que o Radar é um projeto de extensão da Ufal em atualização constante,
junto com o OK sobre cookies e armazenamento no aparelho. Quem tem conta não vê
o aviso do projeto, só as novidades da semana, e dá o OK de privacidade uma vez
por versão do texto (`VERSAO_OK`, gravado em `radar-ok-privacidade`). Saber se há
conta não espera o Firebase. `js/firebase.js` grava a marca `radar-com-conta`
quando a sessão abre e a apaga quando fecha. O diálogo só fecha pelo botão (Esc
não fecha) e não abre em `privacidade.html` e `termos.html`. A seção "Cookies e
armazenamento no aparelho" da Política de Privacidade explica o mesmo. Ao mudar
esse texto, mude também `VERSAO_OK`. Os testes e2e e de acessibilidade já criam
o navegador com o aviso visto e o OK dado, salvo quando o contexto pede
`comAviso: true`. O rodapé de todas as páginas lembra que o Radar é um projeto de
extensão em atualização constante.

**Novidades da semana.** `docs/novidades.json` é escrito à mão uma vez por
semana (na segunda-feira), com as principais mudanças. O robô diário não mexe
nele. `js/novidades.js` mostra a semana mais recente na página inicial, aberta
até a pessoa fechar (`radar-novidades-vista`, por semana), e todas as semanas no
Guia (`guia.html#novidades`). Para publicar uma semana nova, ponha um bloco
`{"inicio", "fim", "itens"}` no topo de `semanas`.

**Primeiros passos.** Na aba Perfil de Minha conta, um roteiro curto sugere
escolher interesses, salvar uma oportunidade, assinar o calendário e cadastrar
grupos ou estudos. "Ocultar roteiro" grava `radar-primeiros-passos` no aparelho.

**Empregos em breve.** `TIPOS_EM_BREVE` em `radar.py` faz os itens de emprego
saírem no site como "Concursos e seleções" até a seção abrir. O banco guarda o
tipo lido, então basta tirar a entrada do dicionário para a seção voltar.

## Divulgar e números

**Links com filtros prontos.** A página inicial lê filtros do endereço, por
exemplo `?grande=ciencias-humanas&publico=graduacao`. Os parâmetros são `grande`
(grande área, sem acento e com hífen), `area`, `publico`, `tipo`, `alcance`,
`idioma` (listas separadas por vírgula), `uf`, `q` (busca) e `guia=sem-prazo`. A
seleção do link vale só naquela visita, ou seja, não apaga os filtros guardados
da pessoa nem é trocada pelo perfil da conta. O botão "Copiar link destes
filtros", no painel de filtros, faz o caminho inverso.

**Divulgar (`divulgar.html`).** A pessoa escolhe a área e o público e recebe o
link, a contagem do dia, um cartaz A4 para imprimir (com QR code e o brasão da
Ufal) e dois textos curtos, um para grupos de estudantes e outro para
coordenações. O QR é gerado no próprio navegador pela biblioteca
`qrcode-generator` (MIT, ver `docs/vendor/LEIAME.md`), sem serviço externo.

**Cartão do edital.** Na página de cada oportunidade, "Cartão para divulgar"
monta um PNG 1080x1350 com título, fonte, prazo, data da atualização, QR code da
página no Radar e o vínculo institucional. No celular abre o compartilhamento do
sistema; no computador, baixa a imagem.

**Números (`numeros.html`).** O robô grava `docs/numeros.json` a cada coleta,
com as abertas por grande área, tipo, público, alcance e estado, as fontes
ativas e quantas oportunidades foram registradas por mês. Só conta
oportunidades e fontes, isto é, nenhum dado de quem usa o site. Cada número leva
à lista já filtrada.

**Cobertura por área.** O `numeros.json` traz também, para cada uma das 49
áreas, quantas oportunidades estão abertas, quantas o robô registrou nos últimos
90 dias (`COBERTURA_DIAS`) e quantas fontes as trouxeram. A página Números mostra
essa tabela agrupada por grande área, para saber onde faltam fontes. No terminal,
`python radar.py cobertura` lista as áreas da mais fraca para a mais forte, a
partir do banco e do `docs/dados.json`.
O levantamento de fontes candidatas para as áreas fracas fica em
`ferramentas/fontes-candidatas.md`.

**Fontes de Saúde e Agrárias (G2).** Entraram Ministério da Saúde (chamamentos
da área de formação, como residências, PET-Saúde e VER-SUS), Fiocruz (bolsas em
projetos de pesquisa), Ministério da Pesca e Aquicultura, SBCS (Ciência do Solo)
e ABENO (ensino de Odontologia). As candidatas descartadas e o motivo de cada uma
estão no mesmo levantamento.

**Fontes de Humanas e Sociais (G3).** Entraram ANPOF (chamadas de revistas e
eventos de Filosofia), ABA (Antropologia), ABEPSS (Serviço Social), AGB
(Geografia), Compós (Comunicação), ABCP (Ciência Política), ANPOCS e SBS
(Sociologia) e ABRAPSO (Psicologia Social). As sete últimas são lidas pela API
aberta do WordPress, com "exigir" para deixar só chamadas, prêmios e eventos.

**Fontes de Engenharias, Letras e Artes (G4).** Entraram ABES (Engenharia
sanitária, a primeira fonte de Engenharia civil), SBEB, SBPMat, SBGeo, LNA,
Funarte, ANPPOM, SOCINE, ABRAPEC, SBEnBio e SBEM, além das revistas Per Musi,
PÓS, RELIN, Aletria, Caligrama e RBPEC (UFMG). SBF e ABCM foram religadas, porque
os sites voltaram. ANPUH e SBQ ficaram desligadas (`ativa: false`) até os sites
voltarem. Em 02/01/2027 SBQ, SBEM e RSP (Enap) foram religadas. A ANPUH voltou ao
ar, mas recusa o acesso (HTTP 403), e continua desligada.

**Seleções de pós-graduação do Nordeste e áreas sem fonte (G5).** Entraram as
listas públicas de processos seletivos de mestrado e doutorado do SIGAA da UFPE,
UFCG, UFCA e UFMA. As três primeiras usam o formato novo `sigaa`, que lê a
tabela (edital, cursos e período de inscrições) e põe o período como prazo. Ou
seja, cada seleção entra com o curso no título e a área sai do nome do programa.
Como o SIGAA não tem página própria por edital, o link é a lista com uma âncora
e o robô não tenta abrir detalhes. Entrou também a revista REVER (PUC-SP), a
primeira fonte de Ciências da religião. A FACEPE foi religada pela API do
WordPress, porque o certificado voltou a valer. SBPC, FUNCAP e RSP continuam
desligadas. Enfermagem passa a ter seleções pelas listas do SIGAA.

**Consolidação (G6).** Entrou a ABM (Metalurgia, Materiais e Mineração), que
publica notícias em cartões. O formato `blocos` lê só o título do cartão e o
filtro deixa passar apenas chamadas, editais, prêmios e submissões. As revistas
da UFMG e a REVER ganharam o ISSN no cadastro, isto é, os avisos delas contam
sempre como chamada para publicação e mostram o Qualis. "Colóquio" passou a
contar como evento. Um post repetido pelo WordPress (link terminado em "-2")
deixou de aparecer duas vezes. ANPOF, SBS e SBEnBio ganharam termos para tirar
notícias que não são oportunidade (lançamento de dossiê, balanço de evento).

## Contas (opcional)

O site é aberto a todos. Quem quiser pode criar uma conta (Firebase
Authentication, com e-mail e senha ou link por e-mail) para:
- salvar oportunidades nos favoritos (estrela nos cartões e filtro "Meus favoritos");
- guardar áreas e tipos de interesse, que passam a ser os filtros da lista;
- escolher a frequência e os canais de alerta. O envio de alertas ainda não
  existe: por enquanto a preferência só fica guardada.

Com a pessoa logada, o botão do cabeçalho mostra um círculo com as iniciais e o
primeiro nome dela (do perfil ou, sem nome, o começo do e-mail). Ao clicar, abre a
lista das abas da conta (Perfil, Interesses, Acompanhando, Meus favoritos, Meus
estudos, Meus grupos, Alertas, Privacidade e dados, Segurança) e "Sair". O menu funciona pelo
teclado (setas, Home, End e Esc). Quem administra o mural vê também o item
"Administração do mural".

A foto é opcional (Minha conta › Perfil). O navegador recorta o centro, reduz
para 160x160 em JPEG e grava o data URL no próprio perfil (campo `foto`, até 60
mil caracteres pelas regras), ou seja, sem Cloud Storage, que pediria o plano
pago. Sem foto, a bolinha mostra as iniciais.

O perfil aceita também a página pessoal (site, blog ou portfólio), só com
endereço https.

No mesmo formulário, "Buscar dados públicos do ORCID" lê o registro público em
`pub.orcid.org` (API aberta, sem chave) direto do navegador. Mostra nome,
vínculo atual, palavras-chave e número de produções, preenche nome e instituição
se a pessoa quiser e sugere áreas de interesse pelos termos de
`config/areas.yaml` (o robô grava `areas_termos` em `dados.json`). Lattes não tem
consulta aberta (o CNPq exige captcha ou convênio) e o LinkedIn proíbe coleta
automática nos termos de uso, por isso os dois ficam só como link no perfil. O
currículo Lattes pode ser importado em "Meus estudos", a partir do XML que a
própria pessoa baixa.

### Painel de administração

A página `admin.html` só abre para quem está em `admins/{uid}` (o documento é
criado à mão no console). Ela mostra apenas números, ou seja, nenhum perfil é
lido. São quatro blocos.
- Contas com perfil, no total e por vínculo principal, vindas do contador
  anônimo `estatisticas/contas`.
- Ideias do mural por situação.
- Sugestões anônimas da fase de testes (total e as 30 mais recentes).
- Números do catálogo (`numeros.json`).

O contador não usa Cloud Functions (pediriam o plano pago). Cada pessoa soma ou
subtrai 1 no próprio navegador, na mesma gravação em que cria, apaga ou troca o
vínculo do perfil, e as regras conferem que isso aconteceu de fato. Enquanto as
regras novas não forem publicadas, o site grava o perfil normalmente, só sem
contar. Para o painel começar do número certo, publique as regras e crie no
console o documento `estatisticas/contas` com os valores atuais, isto é,
`perfis` (número) e `por_vinculo` (mapa, por exemplo `docente: 3`,
`estudante-pos: 5`, `nao-informado: 1`). Quem só fez login e não terminou o
cadastro aparece apenas em Authentication, no console.

### Sugestões com resposta

O "Dar sugestão" continua anônimo por padrão. Quem tem conta pode escolher
"Com o meu nome, para receber resposta". Aí a sugestão guarda também o `uid` e o
nome de exibição, e só a própria pessoa e quem administra a leem. Quem administra
responde no painel (`resposta`, `respondido_em`) e a pessoa vê a resposta em Minha
conta, na aba Minhas sugestões, onde também pode apagá-la. As sugestões com nome
são apagadas junto com a conta e entram na exportação dos dados. Quem administra
pode apagar qualquer sugestão, por exemplo as de teste. As regras conferem tudo
isso (`firestore.rules`) e precisam ser publicadas pelo console.

### Tema e requisitos nos cartões

O rodapé tem a escolha do tema (automático, claro ou escuro), guardada no aparelho
e aplicada por um script curto no `<head>` de cada página, antes de desenhar. Na
lista, cada cartão mostra uma linha "Requisitos" com para quem é (a elegibilidade
lida no edital ou o público estimado pelo robô), a taxa e a duração, quando houver.

### Meus estudos

A página `estudos.html` lista os trabalhos da pessoa em cinco grupos (em
desenvolvimento, concluídos, apresentados ou publicados, orientações e bancas),
com as linhas de pesquisa do perfil. Há quatro jeitos de adicionar.

- **Lattes**: o XML que a Plataforma Lattes exporta (o .zip ou o .xml de dentro
  dele). Entram artigos, trabalhos em eventos, capítulos, livros, projetos,
  formação, orientações e bancas. Nomes de orientandos e de bancas ficam de fora.
- **ORCID**: as produções públicas do registro (`pub.orcid.org/v3.0/{id}/works`).
- **Arquivo do trabalho**: PDF com texto, DOCX ou TXT. O navegador procura título,
  resumo e palavras-chave (PDF.js em `docs/vendor/`, só baixado nessa hora).
- **À mão**, com sugestão de áreas pelo texto.

Páginas de sistemas acadêmicos que pedem login (como os perfis do SIGAA) não são
lidas, porque o navegador não pode buscá-las em outro domínio e elas dependem de
sessão. O Lattes costuma reunir a mesma produção.

O robô lê no edital as regras de submissão (`leitura` em `dados.json`), isto é,
se pede trabalho inédito, se aceita versão estendida, idiomas, modalidades
(resumo, resumo expandido, artigo completo, pôster etc.), eixos temáticos e as
palavras mais frequentes. O navegador cruza isso com cada estudo
(`docs/js/estudos-regras.js`) e mostra as oportunidades por relevância, com o
motivo e ideias de adaptação (eixo, modalidade, recorte inédito, tradução). Um
trabalho já apresentado só volta a aparecer em evento que não pede trabalho
inédito ou que aceita versão estendida. As bancas não geram alertas e servem para
apontar as "áreas potenciais", que a pessoa pode somar aos interesses.

As ideias vêm de regras, não de IA. O botão "Pedir ideias a uma IA" copia um
pedido pronto (trabalho, edital, regras lidas) para a pessoa colar no assistente
que preferir, ou seja, sem chave, sem custo e sem enviar dados a terceiros.

Só o e-mail é obrigatório, e ele não é copiado para o banco. A newsletter tem
consentimento separado e datado. A pessoa baixa os próprios dados (JSON) e
exclui a conta sozinha, na hora. Perfis e favoritos ficam no Cloud Firestore,
em São Paulo, protegidos por `firestore.rules`.

As contas estão ligadas (`apiKey` preenchida em `docs/conta-config.js`). Com a
`apiKey` vazia, elas se desligam e o site funciona sem contas. A configuração do
Firebase e a rotina estão em `CONTAS.md`. As páginas de
conta, `docs/privacidade.html` e `docs/termos.html` são estáticas; só
`index.html`, `dados.json` e `prazos.ics` são gerados pelo `radar.py`.

## Publicar e automatizar (GitHub)

1. Crie um repositório e envie estes arquivos.
2. Em **Settings > Pages**, escolha a branch `main` e a pasta `/docs`.
3. Em **Settings > Actions > General**, marque *Read and write permissions*.
4. Na aba **Actions**, rode o fluxo "Radar de Oportunidades" uma vez à mão.
   Depois disso ele roda sozinho todos os dias.
5. Telegram (opcional): crie um bot com o @BotFather, adicione-o como
   administrador do canal e cadastre os segredos `TELEGRAM_TOKEN` e
   `TELEGRAM_CHAT` em **Settings > Secrets and variables > Actions**.

Quando uma fonte falha, o fluxo termina com erro e o GitHub avisa por e-mail.
O que foi coletado das outras fontes é salvo normalmente.

## Acessibilidade

O site segue a WCAG 2.2 nível AA no que dá para conferir de forma automática.
O teste `tests/a11y/acessibilidade.test.js` roda no GitHub Actions (fluxo
"Acessibilidade") em todo PR que mexe no site e confere

- o axe-core nas 15 páginas, no computador e no celular, nos temas claro e escuro;
- os estados abertos, isto é, filtros no celular, atalhos ligados, guia "sem prazo"
  e o diálogo de sugestão;
- letra a 150% numa tela de 320 px, sem nada passar da borda, com a fonte do
  sistema e com uma fonte mais larga (DejaVu Sans), comum no Linux;
- o teclado, ou seja, "Ir para a lista" no primeiro Tab, foco visível em todas as
  paradas e Esc fechando o diálogo com o foco de volta ao botão.

O site também respeita o tamanho de letra escolhido no navegador, marca guias e
atalhos ligados com "✓" (não só pela cor) e se ajusta a quem pede mais contraste
no sistema e ao modo de alto contraste do Windows. Os formulários mostram o erro
fixo abaixo do campo, ligado a ele e anunciado pelo leitor de tela.

Para rodar no computador, de dentro de `tests/`, use `npm install` e depois
`npm run a11y`. As páginas de conta são vistas como quem não entrou. Com a conta
aberta, quem cobre é o teste e2e. A revisão com leitor de tela de verdade (NVDA,
TalkBack, VoiceOver) continua manual.

## Aplicativo (PWA)

O site é gerado a partir de `modelo_site.html` (HTML, CSS e JavaScript puros, sem
etapa de build). Os arquivos fixos do aplicativo ficam em `docs/` e não são
gerados pelo robô:

- `docs/manifest.webmanifest`: nome, cores e ícones do aplicativo
- `docs/estilo.css`: estilos de todas as páginas
- `docs/sw.js`: service worker. Páginas públicas e `dados.json` vêm da rede
  primeiro, com o cache como reserva; ícones e estilos vêm do cache. Páginas de
  conta, o SDK do Firebase e as chamadas ao Firebase nunca vão para o cache.
- `docs/icones/`: ícone em SVG e PNG (192 e 512)
- `docs/js/`, `docs/vendor/`: scripts das páginas de conta e da oportunidade

O aplicativo lê `dados.json`. Se não conseguir, usa a cópia dos dados embutida no
`index.html`. Todos os caminhos são relativos, porque o site fica em
`/radar-oportunidades/` no GitHub Pages.

Para testar no computador:

```bash
python radar.py gerar --perfil valber
cd docs && python -m http.server 8000
```

Abra `http://localhost:8000/` e confira, nas ferramentas do navegador (aba
Application), o manifest e o service worker. O selo de prazo fica laranja até 14
dias, azul acima disso e cinza quando o prazo não foi identificado.

## Ajustar

- **Áreas e palavras-chave** em `config/areas.yaml`. Cada área tem `nome`,
  `grande_area`, `capes` (áreas de avaliação correspondentes), `termos` e, se
  quiser, `termos_extras`.
- **Qualis** em `docs/qualis/`, gerado por `python ferramentas/qualis.py planilha.xlsx`
  a partir da planilha "classificações publicadas, todas as áreas" da Plataforma
  Sucupira. São 50 arquivos, um por área de avaliação, e o site baixa só o da
  área escolhida.
- **Fontes** em `config/fontes.yaml`. Para incluir uma, basta nome e endereço da
  página de listagem. Se vier lixo, restrinja com `padrao_link`.
  Cada fonte tem `uf`, `alcance` (local, estadual, nacional, internacional) e
  `idioma` padrão; há um bloco comentado com modelos de fontes de estágio e emprego.
  Os coletores, por ordem de preferência, são RSS, API (Plone, WordPress) e HTML.
  Para páginas em HTML há também
  - `blocos`, para listas com um cartão por chamada (FAPESP, Unicamp, FCT),
  - `nuxt`, para sites que montam a lista no navegador mas trazem os dados na
    própria página (FAPEMIG),
  - `programa`, para a página única de um programa (Eiffel, MSCA). O item só entra
    com a chamada aberta e prazo futuro, isto é, uma chamada anunciada para depois
    não aparece. Datas em inglês ("January 6, 2027") são lidas.
  - `pagina-evento`, para eventos anuais com uma página por edição (ENEI).
- **Alcance internacional e idioma** em `config/classificacao.yaml`: termos que
  tornam um item internacional e palavras usadas para detectar o idioma.
- **Tipos**: fomento, bolsa, pós-graduação, evento, concurso, estágio, emprego,
  competição e chamadas para publicação (dossiês e números especiais de revistas).
  Quando o prazo de um item muda ou sai retificação, o robô grava
  `alterado_em` (aviso "Mudou desde a sua última visita" para quem acompanha).

## Limites conhecidos

- O prazo é estimado e deve ser conferido no edital antes de divulgar. O robô abre
  a página de cada edital e, se ela não trouxer o prazo, lê os PDFs de edital,
  retificação ou prorrogação anexos (na UFAL, pela API do site). Vale a maior
  data ligada a inscrição ou submissão. Em cronogramas, cada data é julgada só
  pelo texto que a antecede: "resultado da análise das inscrições: 19/11" não é
  prazo. Na falta disso, vale uma data após "prazo" ou "até".
- Quando a página não traz prazo, mas já lista um resultado, homologação ou
  comunicado de encerramento, o item é marcado como encerrado e sai do site.
- Itens sem prazo são relidos a cada 7 dias. Ao melhorar a leitura, aumente
  `VERSAO_LEITURA` em `radar.py`: tudo que está aberto será relido.
- Prazos que ficam em sites externos (ex.: chamadas internacionais divulgadas
  pela FAPEAL) não são encontrados e aparecem como "não informado".
- A classificação por área usa palavras-chave e erra em títulos genéricos.
- Cada site novo precisa ser liberado na rede do ambiente em que o robô é calibrado.
  O GitHub Actions acessa qualquer site, mas alguns (JEMS/SBC, SBPC, Maratona)
  recusam conexões de fora do Brasil. Esses entram à mão, por `config/manuais.yaml`.
- Desligadas, com o motivo em `docs/fontes.html`: ANPOCS (certificado vencido desde o fim
  de dezembro de 2026), ANPUH (o site voltou, mas recusa o acesso com HTTP 403),
  Chevening (o site não responde), Intercom (HTTP 403), SBZ e ANPEPP (o robots.txt proíbe a
  coleta), ABCM (o servidor recusa a conexão), SBF, FAPESQ-PB e FAPITEC-SE (o servidor não responde) e DAAD (as páginas de bolsas só apresentam os
  programas; os prazos ficam na busca do DAAD, que depende de JavaScript).
- O robots.txt é lido como manda a RFC 9309, isto é, vale a regra mais longa e os
  curingas `*` e `$` funcionam. Assim "Allow: /etc/revistas/*" seguido de "Disallow: /"
  libera as revistas da UCS. O leitor padrão do Python 3.12 não entende curingas.
- Páginas que dependem de JavaScript (como o SIGAA) não são lidas por este coletor.
- O LinkedIn não é fonte do robô, pois os termos de uso proíbem coleta
  automatizada. A newsletter é colada e publicada lá manualmente.

## Identidade institucional (Ufal)

A Assessoria de Comunicação da Ufal (Ascom) autorizou o uso da marca no projeto
por e-mail de 14/12/2026 e orientou como aplicá-la. O que o site faz:

- **Topo de todas as páginas.** A linha "Projeto de extensão da Universidade
  Federal de Alagoas · Unidade Educacional Penedo", na redação sugerida pela Ascom.
- **Rodapé de todas as páginas.** O brasão na versão principal do Manual de
  Identidade Visual (vertical, com o nome por extenso), com 96 px de altura. O
  mínimo do Manual para tela é 70 px. No tema escuro entra a versão em negativo
  (branca), prevista no Manual para fundos escuros.
- **Boletim impresso e newsletter.** O brasão e a mesma linha de vínculo no fim.
  O texto do boletim enviado pelo WhatsApp termina com o vínculo.
- **Termos de uso.** Enquanto o site estiver fora do domínio ufal.br, ele não é
  um site oficial da Universidade. O NTI só considera oficiais os sites no
  domínio da Ufal. O endereço institucional foi pedido ao NTI (chamado 94907).
- **Identidade do projeto mantida.** O nome, o ícone e as cores do Radar não
  mudam. A Ascom orientou que o brasão não substitua a identidade do projeto e
  considerou adequados as cores e o contraste atuais.

Não use o selo comemorativo de 65 anos, que vale só em 2026, nem o brasão
sozinho, que o Manual reserva aos documentos oficiais. Não altere cores,
proporção ou posição do nome. A origem dos arquivos está em `docs/marca/LEIAME.md`.
Quando sair o domínio ufal.br, troque `SITE` em `radar.py` e inclua o novo
domínio nos domínios autorizados do Firebase (console).

## Licença

O código está sob a licença MIT (`LICENSE`). Os editais, prazos e demais
informações coletados pertencem aos portais de origem, indicados em cada item.
A marca da Ufal (`docs/marca/`) pertence à Universidade Federal de Alagoas e não está
sob a licença MIT. Veja `docs/marca/LEIAME.md`.
