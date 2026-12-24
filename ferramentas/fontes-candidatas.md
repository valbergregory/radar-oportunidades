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
| Física e astronomia | SBF (religar) | www.sbfisica.org.br/v1/sbf/wp-json/wp/v2/posts, categorias Bolsas, Editais, Eventos e Processos Seletivos | wordpress | Voltou a responder. O site mudou para /v1/sbf/ |
| Física e astronomia | LNA (MCTI) | www.gov.br/lna/pt-br/assuntos/oportunidades/oportunidades | html | Bolsas PCI, IC e pós-doc. Pouco volume |
| Eng. mecânica, naval e aeroespacial | ABCM (religar) | abcm.org.br/news | html | Voltou a responder. Inclui seleções de pós |
| Artes | Funarte | www.gov.br/funarte/pt-br/fomento/chamadas-2026 | html | O endereço muda a cada ano |
| Artes | Per Musi (UFMG) | periodicos.ufmg.br/index.php/permusi/announcement | html | O feed Atom da UFMG vem com data malformada, por isso ler o HTML |
| Artes | PÓS (EBA/UFMG) | periodicos.ufmg.br/index.php/revistapos/announcement | html | Idem |
| Letras e linguística | RELIN, Aletria e Caligrama (UFMG) | periodicos.ufmg.br/index.php/{relin,aletria,caligrama}/announcement | html | Chamadas de dossiê de 2026 |
| Ensino de ciências e matemática | RBPEC (UFMG) | periodicos.ufmg.br/index.php/rbpec/announcement | html | Chamada de dossiê de 2026 |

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

## Bloqueadas (depende de liberar o site na rede)

| Área | Candidatas |
|---|---|
| Eng. civil, sanitária e de transportes | ABES, ANPET, ANTAC, ABENGE |
| Eng. elétrica e biomédica | SBA, SBEB |
| Materiais | ABM, SBPMat |
| Letras e linguística | ANPOLL, ABRALIC, GEL |
| Artes | ANPAP, ANPPOM, ABRACE, SOCINE |
| Geociências | SBGf, SBGeo |
| Ciência da computação | SBC (portal e revistas) |
| Ensino de ciências e matemática | SBEnBio, ABRAPEC, SBEM |
| Ciências ambientais | ANPPAS |

## Inviáveis por enquanto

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
- Embrapa: a página "Estágios e concursos" só traz vagas, que ficam para quando
  a seção de empregos sair do "em breve".
