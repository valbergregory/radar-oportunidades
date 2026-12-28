# Fontes candidatas por área (levantamento de 24/12/2026)

Levantamento da semana 1 (G1) da expansão por área. Só entram páginas oficiais
(sociedades científicas, órgãos públicos e revistas). A lista é conferida de novo
antes de cada fonte entrar em `config/fontes.yaml`.

Situação: **verificada** (página aberta, robots.txt lido, itens de 2026 com link
próprio), **bloqueada** (a rede do ambiente de desenvolvimento ainda não libera o
site, então nada foi aberto) ou **inviável** (o próprio site impede: robots.txt,
403, lista montada só por JavaScript ou sem itens).

## Verificadas, prontas para entrar

| Área | Fonte | Listagem | Formato | Observação |
|---|---|---|---|---|

## Já cadastradas

Semana 2 (G2, Saúde e Agrárias), conferidas em 24/12/2026:

| Área | Fonte | Listagem | Formato | Observação |
|---|---|---|---|---|
| Saúde coletiva e áreas da saúde | Ministério da Saúde (formação em saúde) | www.gov.br/saude/pt-br/search_rss (pastas de chamamento) | rss | Fica só o que é da SGTES (residências, PET-Saúde, VER-SUS). Chamamentos para entidades, empresas e provimento de médicos ficam de fora |
| Saúde coletiva e áreas da saúde | Fiocruz | fiocruz.br/oportunidades | html | Bolsas em projetos de pesquisa e convocatórias. portal.fiocruz.br redireciona para fiocruz.br |
| Engenharia de pesca | Ministério da Pesca e Aquicultura | www.gov.br/mpa (busca Plone de notícias) | plone | Prêmios e seleções. Ignora defeso, embarcações e vistorias |
| Agronomia | SBCS (Ciência do Solo) | www.sbcs.org.br/noticias | html | Só inscrições, chamadas e prêmios no meio das notícias |
| Odontologia | ABENO | abeno.org.br/feed/ | rss | Pouco volume. Só inscrições, submissões, prêmios e chamadas |

Semana 3 (G3, Humanas e Sociais Aplicadas), conferidas em 24/12/2026:

| Área | Fonte | Listagem | Formato | Observação |
|---|---|---|---|---|
| Filosofia | ANPOF (chamadas de revistas e eventos) | www.anpof.org/agenda/lancamentos-e-chamadas-de-revistas e /agenda/eventos | html | Páginas enormes. Só os 20 primeiros itens. Nos eventos ficam congressos, colóquios e chamadas, sem cursos e palestras |
| Antropologia | ABA | portal.abant.org.br/feed/ | rss | Quase tudo são notas. Ficam prêmios, editais e chamadas |
| Serviço social | ABEPSS | www.abepss.org.br (API do WordPress) | wordpress | Pouco volume |
| Geografia | AGB | www.agb.org.br (API do WordPress) | wordpress | Pouco volume |
| Comunicação | Compós | www.compos.org.br (API do WordPress) | wordpress | Chamada do Encontro anual |
| Ciência política | ABCP | cienciapolitica.org.br/web (API do WordPress) | wordpress | Prêmios, Fórum e encontros |
| Sociologia | ANPOCS | anpocs.org.br (API do WordPress) | wordpress | www.anpocs.org redireciona para cá. Posts de opinião ficam de fora |
| Sociologia | SBS | sbsociologia.org.br (API do WordPress) | wordpress | www.sbsociologia.com.br saiu do ar. Congresso e chamadas de dossiê |
| Psicologia | ABRAPSO | site.abrapso.org.br (API do WordPress) | wordpress | Convocatórias da editora. Assembleias ficam de fora |

Semana 4 (G4, Engenharias, Letras e Artes), conferidas em 24/12/2026:

| Área | Fonte | Listagem | Formato | Observação |
|---|---|---|---|---|
| Eng. civil, sanitária e de transportes | ABES | abes-dn.org.br (API do WordPress) | wordpress | Chamada de trabalhos do CBESA. Notícias institucionais ficam de fora |
| Eng. mecânica | ABCM (religada) | abcm.org.br/news | html | Informativos semanais ficam de fora |
| Eng. elétrica e biomédica | SBEB | sbeb.org.br (API do WordPress) | wordpress | Pouco volume |
| Materiais | SBPMat | www.sbpmat.org.br/pt (API do WordPress) | wordpress | Bolsas de pós-doutorado e chamadas do B-MRS |
| Física e astronomia | SBF (religada) | www.sbfisica.org.br/v1/sbf (API do WordPress, categorias de bolsas, editais, eventos e seleções) | wordpress | Divulgação científica fica de fora |
| Física e astronomia | LNA | www.gov.br/lna (oportunidades) | html | Bolsas PCI |
| Geociências | SBGeo | sbgeo.org.br/home/news | html | Moções e cartas ficam de fora |
| Artes | Funarte | www.gov.br/funarte/pt-br/fomento/chamadas-2026 | html | Endereço muda todo ano. Conferir em janeiro |
| Artes | ANPPOM, SOCINE | anppom.org.br e socine.org (API do WordPress) | wordpress | Música e cinema |
| Artes | Per Musi e PÓS (UFMG) | periodicos.ufmg.br/…/announcement | html | Na PÓS só os 3 avisos mais recentes, porque a página traz dossiês antigos |
| Letras e linguística | RELIN, Aletria e Caligrama (UFMG) | periodicos.ufmg.br/…/announcement | html | Chamadas de dossiê |
| Ensino | RBPEC (UFMG), ABRAPEC, SBEnBio e SBEM | periodicos.ufmg.br, abrapec.net, sbenbio.org.br e sbembrasil.org.br | html, wordpress e rss | A SBEM tem RSS do Joomla |

Semana 5 (G5, pós-graduação do Nordeste e áreas sem fonte), conferidas em 28/12/2026:

| Área | Fonte | Listagem | Formato | Observação |
|---|---|---|---|---|
| Várias (pós) | UFPE, UFCG e UFCA | sigaa.…/sigaa/public/processo_seletivo/lista.jsf (stricto sensu) | sigaa | Tabela do SIGAA; o prazo vem do período de inscrições. Sem página própria por edital |
| Várias (pós) | UFMA | sigaa.ufma.br, mesma lista em cartões | blocos | Link para "Edital e documentos" |
| Enfermagem | (pelas seleções acima) | — | — | UFPE e outras abrem seleções de mestrado e doutorado em Enfermagem |
| Ciências da religião | REVER (PUC-SP) | revistas.pucsp.br/index.php/rever/announcement | html | Chamadas de dossiê |
| Várias (fomento PE) | FACEPE (religada) | www.facepe.br (API do WordPress) | wordpress | O certificado voltou a valer; o site mudou e as páginas de edital ficam em www2.facepe.br |

Semana 6 (G6, consolidação), conferida em 29/12/2026:

| Área | Fonte | Listagem | Formato | Observação |
|---|---|---|---|---|
| Materiais | ABM | abmbrasil.com.br/noticias (cartões com título próprio) | blocos | Quase tudo é notícia do setor; ficam só chamadas, editais, prêmios e submissões |

## Bloqueadas (depende de liberar o site na rede)

| Área | Candidatas |
|---|---|

## Inviáveis por enquanto

- SIGAA da UFS: robots.txt proíbe `/sigaa/public/`.
- SIGAA da UFRB: robots.txt proíbe tudo.
- SIGAA da UFRN e da UFPB: a lista só aparece com login (gov.br) ou formulário.
- SIGAA da Ufal: não respondeu de novo em 29/12/2026 (o servidor não é alcançado pela internet).
- SIGAA da UFERSA, UNIVASF e UFOB: não responderam na conferência (28/12/2026). Tentar de novo.
- SIGAA da UFPI: certificado inválido (cadeia incompleta).
- SIGAA da UNILAB: redireciona para outro endereço (sig.unilab.edu.br), ainda não conferido.
- SBPC e FUNCAP: certificado continua com cadeia incompleta (28/12/2026).
- RSP (Enap): a página de avisos responde 403 (28/12/2026).
- Horizonte (PUC Minas) e Numen (UFJF), Ciências da religião: sem chamadas nos avisos. Religare (UFPB) não respondeu.
- ANPEPP (Psicologia): robots.txt proíbe robôs.
- Intercom (Comunicação): HTTP 403.
- SBZ (Zootecnia): robots.txt proíbe robôs.
- ABEn notícias (Enfermagem): a lista só aparece com JavaScript.
- SBC JEMS: aplicativo em JavaScript e conexão instável.
- SGB (Geociências): HTTP 403.
- Revista Ensaio (UFMG): HTTP 500.
- MAPA (Agricultura): só licitações, nada acadêmico.
- Eventos da ABEn (Enfermagem): eventosaben.org.br abre, mas cada evento é uma
  página própria sem lista de chamadas. O feed parou em 2023. O 76º CBEn (Recife,
  agosto de 2027) e o 20º SENADEn podem entrar como itens manuais quando o edital
  de trabalhos sair.
- ASBRAN (Nutrição): o site redireciona feed e API para uma página de erro e a
  home não tem lista de notícias com link próprio.
- SBAN (Nutrição): a página de eventos parou em 2024.
- SBPqO (Odontologia): as notícias são só convocações de assembleia.
- Revistas da UFMG em Saúde e Agrárias (REME, Arquivos em Odontologia, Caderno de
  Ciências Agrárias): sem avisos ou avisos parados em 2023.
- ANPTUR (Turismo): só a página de cada seminário anual, sem lista de chamadas.
- ANPTECRE e SOTER (Ciências da religião): só páginas de congressos, sem feed nem
  lista datada. Ficam como itens manuais quando o edital do congresso sair.
- ANPEGE (www.anpege.ggf.br) e SAB (Arqueologia): sites estáticos, sem notícias.
- ABRI (Relações internacionais): a página inicial só traz vídeos; a API do
  WordPress redireciona.
- ABEP (Demografia): página única muito grande, sem lista de chamadas com link
  próprio.
- ANPARQ (Arquitetura): o site novo (anparq.org.br) não tem feed nem API.
- ANCIB (Ciência da informação): o site é montado só por JavaScript.
- ANPET (Transportes): HTTP 403 na página de notícias.
- ANTAC (Ambiente construído) e SBA (Automática): sem feed nem lista de notícias
  que o robô consiga ler (a SBA repete o mesmo título em todos os links).
- ABENGE: o site novo (admin.abenge.org.br) não abriu na conferência.
- ANPOLL, ABRALIC e GEL (Letras), ANPAP e ABRACE (Artes) e SBGf (Geofísica):
  sites montados por JavaScript ou sem notícias datadas.
- SBC (Computação): o portal não respondeu no tempo da coleta.
- ANPPAS (Ambiente e sociedade): o último post é de 2022.
- Embrapa: a página "Estágios e concursos" só traz vagas, que ficam para quando
  a seção de empregos sair do "em breve".
