# SDD ledger — plan: c:/Github/apps-oly/docs/superpowers/plans/2026-12-10-nexo-fazer-pedido.md
Ruling: trabalho no main sem worktree e sem commits — regra dele (testa no ambiente, commit só com "subir") — custo: nenhum isolamento; mitigado por não tocar em arquivos alheios.
Pre-flight: T3 consome lerGrade/campanhaDe/proximoDiaUtil/dataDaQuinzena/fmtBr (T1) — ok; T4/T5 consomem formato do pedido (T3) — ok; chave da quinzena em meta.quinzenas a conferir em T3.
Task 1: Ruling: comando de teste `node --test testes/*.test.mjs` (o `node --test testes/` do plano não roda no Node 24) — custo: nenhum.
Task 3: Ruling: dataImediata recebe {pronta, quinzenas:{'2Q_JAN':v}} cru da disponibilidades.json (meta.quinzenas do disponivel.js perde a chave) — custo: Task 4 precisa achar a linha crua.
Task 1: complete (sem commits por regra; tests: node --test testes/*.test.mjs → 7/7)
Task 2: complete (tests: node --test testes/*.test.mjs → 14/14; conferido com dados reais: 919 calçados)
Task 3: Ruling: ordem do faltando = comissionista, clientes, produto, cor, caixas, grade, data (por item), prazo — caixas antes da grade porque a grade se confere contra a caixa (6/12) — custo: só a ordem das perguntas.
Task 3: Ruling: acrescentei confereData(disp,pares,dataIso,hoje) — o desenho manda conferir data dita e avisar — custo: nenhum.
Task 3: complete (tests: node --test testes/*.test.mjs → 27/27)
Task 4: Ruling: comissionista perguntado antes de cor/produto (proximoPassoPedido) — a carteira que vale é a dele — custo: nenhum.
Task 4: Ruling: corrigeFerramenta não troca a ferramenta à força; devolve fazer_pedido com _refazer, que pede à IA para chamar de novo com os campos — só a IA copia os campos do texto — custo: um passo a mais de IA.
Task 4: Ruling: comissionista CMS (25846) = qualquer cliente (carteiraDe devolve null) — CMS é a casa — custo: CMS poderia pedir para cliente de vendedor.
Task 4: Ruling: mês sem dia = dia 1º do mês (1Q), em dia útil — custo: data um pouco antes da quinzena com produção (avisa).
Task 4: Ruling: imediato conta só o estoque da fábrica (pronta do Showroom) e a produção; repasse não entra — custo: pedido que caberia em repasse vai para produção.
Task 4: complete (tests: py -I testes/teste_fazer_pedido.py → Tudo certo, 25 checagens)
Task 5: complete (mesmo teste; xlsx lido com openpyxl: 64 col, Nº 1/2, Total 12, N/M/OL032/CO693, 56x3; PDF conferido em imagem)
Final: fixed pre-hook engolia mensagens com número/mês — 7 casos "pre-hook não engole" RED→GREEN, suite 29/29 + e2e ok
Final: fixed prazo "+56" virava parcela — "prazo com campanha não vira parcela" + "aplicarArgs: prazo com +56 vira 3x" RED→GREEN
Final: fixed corrigeFerramenta sequestrava consultas — 4 casos RED→GREEN
Final: fixed pedido sobrevivia a limpar conversa / ver como — "limpar a conversa fecha o pedido" RED→GREEN
Final: fixed cor de mesmo nome pegava a 1ª — "cor de mesmo nome escolhe pelo artigo" (botão manda artigo)
Final: fixed cartão velho gerava o pedido novo — "cartão velho não gera pedido novo" RED→GREEN
Final: fixed tamanhos fora de 28–48 sumiam — "tamanho fora de 28–48 é erro" RED→GREEN
Final: fixed mês sem dia no passado / dd/mm de hoje — "dezembro sem dia não cai no passado" RED→GREEN
Final: fixed "cancel..." descartava o pedido — "cancelamento do pedido 123 no EBM" RED→GREEN
Final: minor (deferred): tabela promocional não confere a vigência contra a data
Final: minor (deferred): "tira a Degraus" (por nome) não faz nada; P.fora não é reavaliado se o comissionista mudar
Final: minor (deferred): feriados móveis (Carnaval, Sexta Santa, Corpus Christi) não contam
Final: minor (deferred): caixa diferente de 6 vira 12 (a soma da grade pega)
11/12: teste dele achou "Qual produto?" — a IA real (Haiku) recusava ("só consulto") ou mandava campos com outros nomes (cliente, grade, condicao, entrega...). Corrigido: roteiro diz que o Nexo monta pedido; _refazer insiste; aplicarArgs aceita item solto e nomes variantes; lerDoTexto completa faixa/comp/caixas/imediato/data/prazo/campanha; clientes do texto se a IA não mandar; casarProduto separa a cor grudada no nome ("cosmo pto"). Testes: 34 contas + e2e ok; IA real conferida nos dois exemplos.
