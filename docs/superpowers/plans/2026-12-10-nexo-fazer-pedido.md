# Nexo: fazer pedido (etapa 1) — plano de construção

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** o vendedor escreve o pedido em texto livre no Nexo. O Nexo pergunta o que falta, mostra o resumo e, depois do "Confirmar", entrega a planilha de importação do EBM (64 colunas) e um PDF por cliente.

**Architecture:**
- **A IA só lê a mensagem:** a ferramenta nova `fazer_pedido` devolve os campos como foram escritos.
- **Toda a regra é código puro, testável no Node:** `js/pedido-novo.js`, exposto como `window.PEDIDO_NOVO`, com vocabulário, datas, casamento produto/cor, o que falta e as linhas do EBM.
- **O Nexo cuida do resto:** a conversa, a carteira, o resumo e os arquivos ficam em `assistente/index.html`, nos padrões que ele já usa (ferramentas em `FERRAMENTAS`, cartões com botões, anexos com capa).

**Tech Stack:**
- JavaScript puro, sem build.
- Testes de lógica: `node:test`, Node 24.
- XLSX: SheetJS 0.18.5 (já carregado sob demanda no Nexo).
- PDF: jsPDF 2.5.1 (já usado por `pdfCopiaPedido`).
- Teste de ponta: Playwright Python com `channel='msedge'`.

**Spec:** `docs/superpowers/specs/2026-12-10-nexo-pedido-ebm-design.md`

## Global Constraints

**Publicação e escopo**
- Nada de commit nem push sem ele dizer "subir". Ele testa no ambiente primeiro. O commit vai junto com o push.
- Só calçado: no catálogo, `categoria === 'FTW'`; na disponibilidade, `categoriaProduto === 'TENIS'`. Para o resto, a resposta é: "Por enquanto eu só monto pedido de calçado."

**Campos da planilha**
- Os padrões são os do catálogo: Forma de Embalar `M` (vários tamanhos) ou `S` (um tamanho), Tipo de Entrega `3`, Data Firme `N`, Pedido Mãe `N`, Aceita Antecipação `N`.
- Tabela padrão: `OL032` (Olympikus) e `UA040` (Under Armour). A promocional escolhida entra no lugar, na mesma coluna.
- Campanha: `+28` → OLY `CO692`, UA `CO684`; `+56` → OLY `CO693`, UA `CO690`. Na planilha vai só o código, de 5 caracteres.
- As colunas de tamanho levam a composição × caixas. A coluna Total leva a soma.
- Coluna Nº: um número por cliente + marca, começando em 1.

**Datas**
- Dia útil = nem sábado, nem domingo, nem feriado nacional fixo (01/01, 21/04, 01/05, 07/09, 12/10, 02/11, 15/11, 20/11, 25/12). A lista de feriados é decisão minha.
- Imediato com estoque: o próximo dia útil depois de hoje.
- Quinzena: 1ª = dia 1º, 2ª = dia 16, empurrado para o dia útil seguinte.
- Data sem disponibilidade: o Nexo avisa e deixa seguir.

**Conversa**
- Prazo que não veio: sempre perguntado, sem sugestão do histórico.
- Pergunta uma coisa por vez, com botões quando houver opções.
- A planilha e os PDFs só saem pelo botão "Confirmar e gerar" do resumo.

**Quem pode o quê**
- Vendedor: só os clientes da carteira dele. DEV/CMS: o Nexo pergunta o comissionista e vale a carteira dele.
- Comissionistas: 114611 JORGE, 109839 MARIANA, 1333497 RAFAEL, 25471 WILLAME, 25745 LEANDRO, 4322318 CHRISTIAN LUCAS, 25846 CMS.

**Segurança**
- Nada do pedido vai ao GitHub nem ao worker. Os testes interceptam `addConversaNexo`, `limparConversaNexo` e `getConversaNexo`.

## Review Focus

1. **Cor ambígua ou abreviada:** "cosmo pto" com duas cores de preto. Espera-se botões com as duas, e nunca a primeira escolhida em silêncio. Pinado na Task 2.
2. **Composição que não fecha a caixa:** "123321" com "1cx de 6", ou faixa 37–42 com 5 dígitos. Espera-se a pergunta da grade, e nunca uma linha errada na planilha. Pinado na Task 1.
3. **Lista de clientes com um fora da carteira:** os outros seguem, e o de fora aparece no resumo como "fora da sua carteira". Pinado na Task 4.
4. **Virada de ano:** em dezembro, "2Q_JAN" é janeiro do ano seguinte, e "imediato" numa sexta-feira 31/12 vai para 04/01 (o dia 01/01 é feriado). Pinado na Task 1.
5. **Emenda depois do resumo:** "adiciona 1cx de Marte preto" depois do resumo mostrado volta a perguntar o que falta, mostra um resumo novo, e nada é gerado sozinho. Pinado na Task 5.

---

### Task 1: Vocabulário e datas (`js/pedido-novo.js`)

**Files:**
- Create: `js/pedido-novo.js`, no molde de `js/campanhas.js`: `(function (raiz) { … raiz.PEDIDO_NOVO = {…}; if (typeof module !== 'undefined') module.exports = raiz.PEDIDO_NOVO; })(typeof window !== 'undefined' ? window : globalThis);`
- Test: `testes/pedido-novo.test.mjs`

**Interfaces:**
- Produces:
  - `lerGrade(faixa: string, comp: string) -> { tam: {[tamanho:string]: number}, soma: number } | { erro: string }`
    - Aceita a faixa como `"37-42"`, `"37 ao 42"` ou `"do 37-42"`.
    - A composição tem um dígito por tamanho. Se faixa e dígitos não baterem, devolve erro.
  - `lerCaixas(txt: string) -> { caixas: number, porCaixa: 6|12 } | null`
    - `"1cx"`, `"01 caixa"` e `"2 cxs"` = caixa de 12.
    - `"1cx de 6"` = caixa de 6.
  - `lerPrazo(txt: string) -> { prazoMedio: number, parcelas: number } | null`
    - Entende `"56/3"`.
    - Entende `"28/56/84"`: a média, com o número de parcelas.
  - `campanhaDe(marca: 'OLY'|'UA', txt: string) -> string` devolve o código (`'CO693'`) ou `''`.
  - `ehDiaUtil(d: Date) -> boolean` e `proximoDiaUtil(d: Date) -> Date`. A segunda devolve o 1º dia útil **depois** de `d`.
  - `dataDaQuinzena(chave: string, hoje: Date) -> Date`. A chave vem no formato de `disponibilidades.json`, como `'2Q_JAN'`.
    - Usa a próxima ocorrência do mês, contando o mês atual.
    - Se o dia cair em dia não útil, vai para o próximo dia útil.
  - `fmtBr(d: Date) -> 'DD/MM/AAAA'`

- [ ] **Step 1: Escrever os testes**

```js
import test from 'node:test'; import assert from 'node:assert/strict';
import P from '../js/pedido-novo.js';
const d = s => new Date(s + 'T12:00:00');
test('grade 37-42 123321', () => assert.deepEqual(P.lerGrade('do 37-42', '123321'), { tam: {37:1,38:2,39:3,40:3,41:2,42:1}, soma: 12 }));
test('grade 37 ao 42 com 5 dígitos é erro', () => assert.ok(P.lerGrade('37 ao 42', '12332').erro));
test('caixas', () => { assert.deepEqual(P.lerCaixas('01 cx'), { caixas: 1, porCaixa: 12 }); assert.deepEqual(P.lerCaixas('1cx de 6'), { caixas: 1, porCaixa: 6 }); assert.deepEqual(P.lerCaixas('2 cxs'), { caixas: 2, porCaixa: 12 }); });
test('prazo', () => { assert.deepEqual(P.lerPrazo('56/3'), { prazoMedio: 56, parcelas: 3 }); assert.deepEqual(P.lerPrazo('28/56/84'), { prazoMedio: 56, parcelas: 3 }); });
test('campanha', () => { assert.equal(P.campanhaDe('OLY', '+56'), 'CO693'); assert.equal(P.campanhaDe('UA', '+28'), 'CO684'); assert.equal(P.campanhaDe('OLY', ''), ''); });
test('próximo dia útil pula fim de semana e feriado', () => { assert.equal(P.fmtBr(P.proximoDiaUtil(d('2026-12-11'))), '14/12/2026'); assert.equal(P.fmtBr(P.proximoDiaUtil(d('2026-12-31'))), '04/01/2027'); });
test('quinzena vira o ano em dezembro', () => { assert.equal(P.fmtBr(P.dataDaQuinzena('2Q_JAN', d('2026-12-10'))), '18/01/2027'); assert.equal(P.fmtBr(P.dataDaQuinzena('1Q_MAR', d('2026-12-10'))), '01/03/2027'); });
```

(16/01/2027 é sábado, por isso o 18/01.)

- [ ] **Step 2: Rodar e ver falhar**

Run: `node --test testes/` · Expected: FAIL (não acha `../js/pedido-novo.js`)

- [ ] **Step 3: Implementar as funções acima em `js/pedido-novo.js`**

- [ ] **Step 4: Rodar e ver passar**

Run: `node --test testes/` · Expected: todos PASS

### Task 2: Catálogo de calçados e casamento produto/cor

**Files:**
- Modify: `js/pedido-novo.js`
- Test: `testes/pedido-novo.test.mjs`

**Interfaces:**
- Consumes: nada da Task 1.
- Produces:
  - `montarCatalogo(produtos: Array, disponibilidades: Array) -> Array<{ artigo, produto, cor, marca: 'OLY'|'UA', genero }>`
    - Junta as duas fontes, só calçado, uma entrada por artigo+cor.
    - Quando as duas têm o artigo+cor, vale a disponibilidade.
    - A marca vem de `marca` ('Olympikus' → 'OLY'; 'UA' e 'Under Armour' → 'UA').
  - `casarProduto(nome: string, cor: string, catalogo) -> { ok: Item } | { opcoes: Item[] } | { nenhum: true, parecidos: string[] }`
    - Compara sem acento, sem caixa e sem barra/espaço.
    - Cor: aceita prefixo ("pto" casa com "PTO/BG") e sinônimos `PRETO→PT|PTO`, `BRANCO→BR|BCO`, `AZUL→AZ`, `CINZA→CZ`.
    - Mais de uma cor casando → `opcoes`, nunca a primeira.
    - Nome errado → `nenhum` com até 3 nomes parecidos (distância de edição).

- [ ] **Step 1: Escrever os testes**

Usar um catálogo de exemplo no próprio teste. Ele tem dois MARTE (`PT/DRD`, `PTRLEO`), um COSMO (`PTO/BG`), um COSMO (`BCO/AZ`) e uma camiseta (`categoria:'APP'`).

```js
test('cor única por prefixo', () => assert.equal(P.casarProduto('cosmo', 'pto', CAT).ok.cor, 'PTO/BG'));
test('preto ambíguo pergunta', () => assert.equal(P.casarProduto('marte', 'PRETO', CAT).opcoes.length, 2));
test('barra ausente', () => assert.equal(P.casarProduto('MARTE', 'PT DRD', CAT).ok.cor, 'PT/DRD'));
test('nome com erro sugere', () => assert.deepEqual(P.casarProduto('marrte', 'pt drd', CAT).nenhum && P.casarProduto('marrte','pt drd',CAT).parecidos[0], 'MARTE'));
test('vestuário fica fora do catálogo', () => assert.ok(P.montarCatalogo(PRODS, []).every(i => i.produto !== 'CAMISETA')));
test('disponibilidade ganha do cadastro', () => assert.equal(P.montarCatalogo([{codigo:'1',produto:'X',cor:'A',categoria:'FTW',marca:'Olympikus'}],[{artigo:'1',descricao:'X NOVO',cor:'A',categoriaProduto:'TENIS',marca:'OLY'}])[0].produto, 'X NOVO'));
```

- [ ] **Step 2: Rodar e ver falhar** — `node --test testes/` · FAIL nos testes novos.
- [ ] **Step 3: Implementar `montarCatalogo` e `casarProduto`**
- [ ] **Step 4: Rodar e ver passar** — todos PASS.

### Task 3: O que falta, data imediata e linhas do EBM

**Files:**
- Modify: `js/pedido-novo.js`
- Test: `testes/pedido-novo.test.mjs`

**Interfaces:**
- Consumes: `lerGrade`, `campanhaDe`, `proximoDiaUtil`, `dataDaQuinzena` e `fmtBr` (Task 1).
- Produces:
  - **Formato do pedido** (o mesmo em todo o plano):
    ```
    { comissionista: '114611'|'', clientes: [{ codigo, nome }], prazo: { prazoMedio, parcelas }|null,
      campanha: '+56'|'+28'|'', itens: [{ artigo, produto, cor, marca, faixa, comp, caixas, porCaixa,
      data: 'AAAA-MM-DD'|'', imediato: bool, tabela: ''|'E4867', aviso: '' }] }
    ```
  - `faltando(pedido) -> null | { campo, item?: number, pergunta: string }`
    - Devolve o 1º que faltar, nesta ordem: `comissionista`, `clientes`, `produto`, `cor`, `grade`, `caixas`, `prazo`, `data`.
    - `grade` falta quando `lerGrade` dá erro **ou** quando a soma ≠ `porCaixa`.
  - `dataImediata(disp: {pronta?, meta?:{quinzenas:[{k,v}]}} | null, pares: number, hoje: Date) -> { data: 'AAAA-MM-DD', origem: 'estoque'|'producao'|'sem', aviso: string }`
    - Com estoque (`pronta`): `proximoDiaUtil(hoje)`.
    - Sem estoque: a 1ª quinzena com `v >= pares`.
    - Sem nenhuma das duas: `origem 'sem'`, data = `proximoDiaUtil(hoje)` e aviso "sem disponibilidade para N pares".
  - `CABECALHO_EBM: string[]` — as 64 colunas, copiadas literalmente de `ORDER_EXPORT_HEADERS` (apps-oly-v2/index.html:9411).
  - `linhasEbm(pedido) -> { aoa: any[][], numeros: Array<{ n, cliente, marca }> }`
    - Uma linha por cliente × item.
    - Nº por cliente+marca, na ordem em que aparecem.
    - Tabela: `item.tabela` ou o padrão da marca.
    - Data Desejada = Data de Faturamento = `fmtBr(data)`.

- [ ] **Step 1: Escrever os testes**

```js
const PED = { comissionista: '114611', clientes: [{codigo:'15392'},{codigo:'108766'}], prazo: {prazoMedio:56,parcelas:3}, campanha: '+56',
  itens: [{ artigo:'43395156', produto:'MARTE', cor:'PT/DRD', marca:'OLY', faixa:'37-42', comp:'123321', caixas:2, porCaixa:12, data:'2027-01-18', imediato:false, tabela:'' }] };
test('nada falta', () => assert.equal(P.faltando(PED), null));
test('falta prazo', () => assert.equal(P.faltando({ ...PED, prazo: null }).campo, 'prazo'));
test('caixa de 6 com grade de 12 pede a grade', () => assert.equal(P.faltando({ ...PED, itens: [{ ...PED.itens[0], porCaixa: 6 }] }).campo, 'grade'));
test('linhas: 2 clientes, total = grade × caixas', () => { const { aoa } = P.linhasEbm(PED); const h = aoa[0], r = aoa[1];
  assert.equal(h.length, 64); assert.equal(aoa.length, 3); assert.equal(r[h.indexOf('Nº')], 1); assert.equal(aoa[2][h.indexOf('Nº')], 2);
  assert.equal(r[h.indexOf('40')], 6); assert.equal(r[h.indexOf('Total')], 24); assert.equal(r[h.indexOf('Tabela de Preço')], 'OL032');
  assert.equal(r[h.indexOf('Campanha')], 'CO693'); assert.equal(r[h.indexOf('Data Firme')], 'N'); assert.equal(r[h.indexOf('Forma de Embalar')], 'M');
  assert.equal(r[h.indexOf('Data de Faturamento')], '18/01/2027'); assert.equal(r[h.indexOf('Quantidade de Caixas')], 2); });
test('OLY e UA do mesmo cliente viram dois Nº', () => { const p = { ...PED, clientes: [{codigo:'15392'}], itens: [PED.itens[0], { ...PED.itens[0], artigo:'3026', marca:'UA' }] };
  const { aoa } = P.linhasEbm(p), h = aoa[0]; assert.deepEqual(aoa.slice(1).map(r => r[h.indexOf('Nº')]), [1, 2]); assert.equal(aoa[2][h.indexOf('Tabela de Preço')], 'UA040'); assert.equal(aoa[2][h.indexOf('Campanha')], 'CO690'); });
test('promocional substitui a tabela', () => assert.equal(P.linhasEbm({ ...PED, itens: [{ ...PED.itens[0], tabela: 'E4867' }] }).aoa[1][P.CABECALHO_EBM.indexOf('Tabela de Preço')], 'E4867'));
test('imediato com estoque', () => assert.equal(P.dataImediata({ pronta: { total: 50 } }, 24, d('2026-12-10')).data, '2026-12-11'));
test('imediato pela produção', () => assert.equal(P.dataImediata({ meta: { quinzenas: [{k:'2Q_DEZ',v:10},{k:'2Q_JAN',v:900}] } }, 24, d('2026-12-10')).data, '2027-01-18'));
test('sem disponibilidade avisa e segue', () => { const r = P.dataImediata(null, 24, d('2026-12-10')); assert.equal(r.origem, 'sem'); assert.match(r.aviso, /24 pares/); });
test('um tamanho só embala S', () => assert.equal(P.linhasEbm({ ...PED, itens: [{ ...PED.itens[0], faixa: '40-40', comp: '6', porCaixa: 6, caixas: 1 }] }).aoa[1][P.CABECALHO_EBM.indexOf('Forma de Embalar')], 'S'));
```

(Antes de escrever a Task 3, conferir em `disponibilidades.json` e em `DISPONIVEL.montar` o nome exato da chave da quinzena dentro de `meta.quinzenas`, e ajustar `k` no teste e no código.)

- [ ] **Step 2: Rodar e ver falhar**
- [ ] **Step 3: Implementar `faltando`, `dataImediata`, `CABECALHO_EBM` e `linhasEbm`**
- [ ] **Step 4: Rodar e ver passar** — `node --test testes/`, todos PASS.

### Task 4: Ferramenta `fazer_pedido` no Nexo (leitura, emenda, carteira, perguntas)

**Files:**
- Modify: `assistente/index.html`
  - `<script src="../js/pedido-novo.js">` junto de `disponivel.js` (linha ~592).
  - Descrição da ferramenta nas REGRAS/ferramentas do prompt (perto da linha 2036).
  - `FERRAMENTAS.fazer_pedido` (linha ~2354).
  - Regra em `corrigeFerramenta` (linha ~6142).
- Test: `testes/teste_fazer_pedido.py` (Playwright msedge, IA e worker simulados por interceptação de rota).

**Interfaces:**
- Consumes: tudo de `PEDIDO_NOVO` (Tasks 1–3); `baseDisponivel()` para disponibilidade, tabelas e `disponibilidades.json`; `APP.sessao`, `APP.veTudo` e a base de clientes que o Nexo já usa para travar por vendedor.
- Produces:
  - **O que a IA devolve:** a IA chama `fazer_pedido` com os args
    `{ clientes: string[], itens: [{ produto, cor, faixa, comp, caixas, imediato, data, tabela_promocional: bool }], prazo, campanha, comissionista }`.
    Tudo vem como texto, do jeito que veio na mensagem. Cada mensagem que emenda manda só o que mudou, mais `acao: 'novo'|'adiciona'|'tira'|'muda'|'cancela'`.
  - **Onde o pedido mora:** `AG.pedidoAberto`, no formato da Task 3, só na memória da página.
  - `agFazerPedido(a) -> { texto } | { cartao }`
    1. Funde os args em `AG.pedidoAberto`.
    2. Casa produto e cor. Na dúvida, devolve `escolha` com `opcoes` no padrão do Nexo (`{rotulo, valor}`); o valor é a frase que completa o pedido.
    3. Separa os clientes fora da carteira.
    4. Se `faltando()` não for null, devolve a pergunta dele, com botões quando houver opções:
       - grade: 3 composições de 12 mais "outra";
       - prazo: "28/56/84 (56/3)", "35/63/91" e "outro";
       - comissionista: a lista.
    5. Com tabela promocional pedida, os botões são as `tabelasEspeciais` do artigo. Se não houver nenhuma, avisa e mantém o padrão.
    6. Se nada falta, chama o resumo (Task 5).
  - **Regra em `corrigeFerramenta`:** a IA é desviada para `fazer_pedido` quando
    `/\b(faz|fazer|monta|montar|digita|digitar|gera|gerar)\b.{0,20}\bpedido\b|\bpedido novo\b|\bnovo pedido\b/i`, ou quando há `AG.pedidoAberto` e a mensagem é emenda (`adiciona|tira|muda|troca|prazo|grade|imediato|cx|caixa`).
    "o pedido da X" e "pedido do cliente" continuam na `pedido`.

- [ ] **Step 1: Escrever o teste de ponta (falhando)**

Em `testes/teste_fazer_pedido.py`:
- Abrir `http://127.0.0.1:5500/assistente/?agente=1` com a sessão de um vendedor (114611) no localStorage.
- Interceptar `agenteDetalhada` para devolver o JSON da ferramenta.
- Interceptar `addConversaNexo`, `limparConversaNexo` e `getConversaNexo`.

Casos (os nomes são as funções de teste):
- `test_pergunta_cor_ambigua`: "Marte PRETO" → aparecem 2 botões, PT/DRD e PTRLEO.
- `test_pergunta_prazo_quando_falta`: sem prazo → o balão pergunta o prazo.
- `test_cliente_fora_da_carteira`: lista com um código de outro vendedor → o aviso cita esse código, e o pedido segue com os outros.
- `test_dev_pergunta_comissionista`: sessão DEV → a 1ª pergunta é o comissionista, com 7 botões.
- `test_pedido_da_x_continua_consulta`: "o pedido da Degraus" não vai para `fazer_pedido`.

- [ ] **Step 2: Rodar e ver falhar** — `py -I testes/teste_fazer_pedido.py` · FAIL.
- [ ] **Step 3: Implementar a ferramenta, a descrição no prompt, a regra em `corrigeFerramenta` e o script.** Na descrição, deixar claro: "nunca invente código, cor, data ou tabela; mande o texto como veio".
- [ ] **Step 4: Rodar e ver passar.**

### Task 5: Resumo, confirmação, planilha e PDF

**Files:**
- Modify: `assistente/index.html`
  - `cartaoResumoPedido(pedido)`.
  - O clique em `data-pedido-ok` / `data-pedido-corrigir`.
  - `xlsxPedidoEbm(pedido)`.
  - `pdfPedidoNovo(pedido, cliente)`, perto de `pdfCopiaPedido` (linha ~5345).
- Test: `testes/teste_fazer_pedido.py`

**Interfaces:**
- Consumes: `linhasEbm`, `faltando` e `fmtBr` (Tasks 1 e 3); `AG.pedidoAberto` (Task 4); o mecanismo de anexos do chat (capa PDF/XLSX, linhas ~1440–1510).
- Produces:
  - `cartaoResumoPedido(pedido) -> string (html)`
    - Comissionista, clientes (com os de fora da carteira riscados).
    - Uma linha por item: `PRODUTO COR · faixa comp · N cx (P pares) · data`, com o aviso em amarelo.
    - Prazo, campanha e tabela; total de digitações e de pares.
    - Botões "Confirmar e gerar" e "Corrigir".
  - `xlsxPedidoEbm(pedido) -> Blob`: aba "Pedido", feita com `aoa_to_sheet(linhasEbm(p).aoa)`. Nome do arquivo: `pedido_nexo_<comissionista>_<AAAAMMDD-HHMM>.xlsx`.
  - `pdfPedidoNovo(pedido, cliente) -> Blob`
    - Mesmo desenho e cabeçalho de `pdfCopiaPedido`, com a tarja "PEDIDO NÃO DIGITADO — conferir antes de subir no EBM".
    - Sem número de pedido nem GCI.
    - Grade por tamanho com o total da linha.
  - **"Confirmar":** gera o XLSX e um PDF por cliente da carteira, mostra os anexos e limpa `AG.pedidoAberto`.
  - **"Corrigir":** pergunta "O que eu mudo?" e mantém o pedido aberto.
  - **Emenda depois do resumo:** volta a `faltando()` e mostra um resumo novo.

- [ ] **Step 1: Acrescentar os testes ao `teste_fazer_pedido.py`**
  - `test_resumo_antes_de_gerar`: com tudo informado, aparece o resumo e **nenhum** anexo antes do clique.
  - `test_confirmar_gera_planilha`: clicar "Confirmar e gerar" → aparecem 1 XLSX e N PDFs. Ler o XLSX baixado com openpyxl: 64 colunas, Nº 1 e 2, Total 24, Data Firme `N`.
  - `test_emenda_apos_resumo`: depois do resumo, "adiciona 1cx de cosmo pto" → pergunta o que falta do item novo ou mostra um resumo novo, sem anexo.
- [ ] **Step 2: Rodar e ver falhar.**
- [ ] **Step 3: Implementar.**
- [ ] **Step 4: Rodar e ver passar.**
- [ ] **Step 5: Ele testa no ambiente**
  - Abrir a janela de teste já logada.
  - Pedir que ele mande o exemplo da foto (7 clientes + "01 cx de cosmo pto 37 ao 42") e o do Marte.
  - **Sem commit até ele dizer "subir".**
