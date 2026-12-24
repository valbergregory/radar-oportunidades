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
| Filosofia | ANPOF | www.anpof.org/agenda/concursos-e-selecoes, /agenda/eventos e /agenda/lancamentos-e-chamadas-de-revistas | html | Muitos itens de 2026. Páginas grandes, ler só os primeiros. Mistura concursos de professor, que vão para "Concursos e seleções" |
| Antropologia | ABA | portal.abant.org.br/feed/ | rss | Poucas oportunidades (prêmios). Filtrar por palavra-chave no título |
| Física e astronomia | SBF (religar) | www.sbfisica.org.br/v1/sbf/wp-json/wp/v2/posts, categorias Bolsas, Editais, Eventos e Processos Seletivos | wordpress | Voltou a responder. O site mudou para /v1/sbf/ |
| Física e astronomia | LNA (MCTI) | www.gov.br/lna/pt-br/assuntos/oportunidades/oportunidades | html | Bolsas PCI, IC e pós-doc. Pouco volume |
| Eng. mecânica, naval e aeroespacial | ABCM (religar) | abcm.org.br/news | html | Voltou a responder. Inclui seleções de pós |
| Artes | Funarte | www.gov.br/funarte/pt-br/fomento/chamadas-2026 | html | O endereço muda a cada ano |
| Artes | Per Musi (UFMG) | periodicos.ufmg.br/index.php/permusi/announcement | html | O feed Atom da UFMG vem com data malformada, por isso ler o HTML |
| Artes | PÓS (EBA/UFMG) | periodicos.ufmg.br/index.php/revistapos/announcement | html | Idem |
| Letras e linguística | RELIN, Aletria e Caligrama (UFMG) | periodicos.ufmg.br/index.php/{relin,aletria,caligrama}/announcement | html | Chamadas de dossiê de 2026 |
| Ensino de ciências e matemática | RBPEC (UFMG) | periodicos.ufmg.br/index.php/rbpec/announcement | html | Chamada de dossiê de 2026 |
| Saúde (várias áreas) | Ministério da Saúde, chamamentos | www.gov.br/saude/pt-br/search_rss (pastas de chamamento) | rss | Ignorar chamamentos de DSEI/SESAI, resultados e homologações |
| Engenharia de pesca | Ministério da Pesca e Aquicultura | www.gov.br/mpa (busca Plone de notícias com "edital", "chamada" ou "bolsa") | plone | Ignorar defeso, embarcações e vistorias |
| Agronomia | SBCS (Ciência do Solo) | www.sbcs.org.br/noticias | html | Chamadas da RBCS e prêmios no meio de notícias |

## Bloqueadas (depende de liberar o site na rede)

| Área | Candidatas |
|---|---|
| Enfermagem | ABEn (eventos em eventosaben.org.br) |
| Nutrição | ASBRAN, SBAN |
| Odontologia | SBPqO, ABENO |
| Serviço social | ABEPSS |
| Turismo | ANPTUR |
| Ciências da religião | ANPTECRE, SOTER |
| Geografia | AGB, ANPEGE (www.anpege.ggf.br) |
| Antropologia e arqueologia | SAB |
| Psicologia | ABRAPSO |
| Sociologia | SBS, ANPOCS |
| Ciência política e RI | ABCP, ABRI |
| Planejamento urbano e demografia | ABEP |
| Arquitetura e urbanismo | ANPARQ |
| Comunicação e ciência da informação | Compós, ANCIB |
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
