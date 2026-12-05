# Aviso de cliente inativo com pedido para faturar — plano

> **Para quem for construir:** SUB-SKILL OBRIGATÓRIA: use
> superpowers:subagent-driven-development (recomendado) ou
> superpowers:executing-plans para implementar tarefa por tarefa. Os
> passos usam caixinha (`- [ ]`) para marcar o andamento.

**Objetivo:** o vendedor é avisado, ao abrir o Portal, quando um cliente
dele fica inativo no EBM tendo pedido que ainda vai faturar — e o
escritório vê quem foi avisado e quem disse que está resolvendo.

**Arquitetura:** a conta inteira é do robô `CMS_CLIENTES` (06:00), num
módulo novo e sem rede, cujo resultado viaja dentro do `saveClientesEbm`
que ele já manda; o Portal só lê os casos prontos do vendedor, por uma
ação nova do worker, e grava uma linha por visualização e por "estou
resolvendo". Nenhuma tela faz cruzamento.

**Tecnologia:** Python 3 puro (stdlib) no robô; JavaScript de navegador
sem framework, no molde de `js/sem-compra.js`; Cloudflare Worker.

**Desenho:** [docs/2026-12-05-alerta-inativo-com-carteira-design.md](2026-12-05-alerta-inativo-com-carteira-design.md)
— leia antes; ele é a autoridade, este plano só argumenta a partir dele.

## Restrições gerais

- **Tudo o que o usuário lê, em português**, inclusive avisos de erro.
- **Só entra quem ficar inativo de 05/12/2026 em diante.** Os 259 de hoje
  são semente: nunca geram aviso.
- **Só faturamento futuro** (data >= hoje). O que venceu não conta nem
  para entrar nem para somar pares.
- **Inativo é pelo código da porta**, nunca pelo líder (decisão dele,
  05/12).
- **Nada de idade chutada:** o robô grava a data; quem conta os dias é a
  tela.
- **Cadência:** 7 dias; 2 dias quando o próximo faturamento estiver a 15
  dias ou menos; "estou resolvendo" empurra 7 mesmo na janela de 2.
- **A régua antiga de `js/inativos.js` (`PERTO_DO_FAT = 45`,
  `PASSO_LONGE = 7`) não é alterada** — as duas convivem (decisão dele).
- **O aviso nunca trava o Portal** e nunca impede um pedido.
- **Mobile pronto:** fileira de botões rola de lado, nunca vira grade;
  botão com 50px de altura mínima.
- **Teste é script da casa**, no molde de `C:\SCRIPTS AUTONOMOS\testes\`:
  imprime `OK`/`FALHOU` por item e sai com código 1 se houver falha. Não
  há pytest nesta máquina.
- **`worker/worker.js` não é publicado por quem constrói:** terminada a
  tarefa dele, o arquivo vai para a área de transferência e o deploy na
  Cloudflare é manual do Marcos.
- **O ambiente local roda em `http://127.0.0.1:5500`** — fora dessa porta
  o Worker recusa.

## Pontos de atenção para a revisão

1. **Vendedor sem nenhum caso** (o normal nos primeiros dias): o aviso não
   pode abrir vazio, piscar nem travar a rolagem — Tarefa 5.
2. **Os dois avisos no mesmo dia** (este e a enquete de sem compra): um de
   cada vez, este primeiro, e a rolagem do corpo volta ao normal entre os
   dois — Tarefa 5.
3. **`clientes-ebm.json` sem as chaves novas** (antes do deploy do worker,
   ou publicação de um robô velho): a tela não pode quebrar o Portal, e o
   relógio que já estiver no ar não pode ser apagado — Tarefas 4 e 5.
4. **Gravação do registro falha** (sem rede, worker fora): o aviso não
   repete na cara do vendedor nem perde o "estou resolvendo" — Tarefa 5.
5. **Guarda travada / carteira velha:** o arquivo do dia anterior continua
   no ar sem mostrar idade errada, e o motivo fica registrado — Tarefa 3.

---

## Estrutura de arquivos

| Arquivo | Responsabilidade |
|---|---|
| `C:\SCRIPTS AUTONOMOS\cms_alerta_inativos.py` (**novo**) | A conta: o relógio da inatividade, as três fontes, as guardas. Funções puras, sem rede e sem Selenium. |
| `C:\SCRIPTS AUTONOMOS\CMS_CLIENTES.py` (modificar) | Chama o módulo dentro de `rodar()`, lê os arquivos do repo e manda as duas chaves novas em `publicar()`. |
| `C:\SCRIPTS AUTONOMOS\testes\teste_alerta_inativos.py` (**novo**) | Prova do relógio, das fontes e das guardas. |
| `worker/worker.js` (modificar) | Passa as chaves novas adiante em `saveClientesEbm`; duas ações novas para a tela. |
| `js/alerta-carteira.js` (**novo**) | O aviso: lê, decide se abre, desenha os três estados, grava o registro. |
| `js/alerta-carteira.css` (**novo**) | O visual aprovado na prévia. |
| `index.html` (modificar) | Carrega e chama no login, como já faz com `SemCompra`. |
| `js/sem-compra.js` (modificar, 1 linha) | Opção `esperar`, para a enquete entrar na fila atrás deste aviso. |
| `js/inativos.js` (modificar) | O painel do escritório: quem foi avisado e quem está resolvendo. |
| `C:\SCRIPTS AUTONOMOS\testes\teste_alerta_carteira_tela.py` (**novo**) | Prova da tela nos três estados, no computador e no celular. |

---

## Tarefa 1: o relógio da inatividade

**Arquivos:**
- Criar: `C:\SCRIPTS AUTONOMOS\cms_alerta_inativos.py`
- Criar: `C:\SCRIPTS AUTONOMOS\testes\teste_alerta_inativos.py`

**Interfaces:**
- Consome: nada.
- Produz: `relogio_novo(inativos: list[str], anterior: dict | None, hoje: datetime.date) -> dict`
  devolvendo `{"rodada": "AAAA-MM-DD", "clientes": {cod: {"desde": "AAAA-MM-DD"|None, "vistoEm": "AAAA-MM-DD", "semente": bool}}}`.

- [ ] **Passo 1: escrever o teste que falha**

```python
# ── o relogio ────────────────────────────────────────────────────────
import datetime
import cms_alerta_inativos as A

D5 = datetime.date(2026, 12, 5)
D6 = datetime.date(2026, 12, 6)
D9 = datetime.date(2026, 12, 9)

# primeira rodada: todo mundo e semente e ninguem tem data
r1 = A.relogio_novo(["100", "200"], None, D5)
checa("primeira rodada marca semente", all(c["semente"] for c in r1["clientes"].values()), r1)
checa("semente nao tem data", all(c["desde"] is None for c in r1["clientes"].values()), r1)
checa("rodada gravada", r1["rodada"] == "2026-12-05", r1)

# quem entra no dia seguinte tem data de verdade
r2 = A.relogio_novo(["100", "200", "300"], r1, D6)
checa("entrada nova tem data", r2["clientes"]["300"]["desde"] == "2026-12-06", r2["clientes"]["300"])
checa("entrada nova nao e semente", r2["clientes"]["300"]["semente"] is False, r2["clientes"]["300"])
checa("semente continua semente", r2["clientes"]["100"]["semente"] is True, r2["clientes"]["100"])

# quem sai da lista perde a marca; se volta, comeca de novo sem semente
r3 = A.relogio_novo(["100"], r2, D9)
checa("quem saiu perde a marca", "300" not in r3["clientes"], r3)
r4 = A.relogio_novo(["100", "300"], r3, D9)
checa("quem volta nao e semente", r4["clientes"]["300"]["semente"] is False, r4["clientes"]["300"])

# buraco de dias: nao inventa idade
r5 = A.relogio_novo(["100", "400"], r2, D9)   # ultima rodada foi 06/12
checa("buraco nao da data", r5["clientes"]["400"]["desde"] is None, r5["clientes"]["400"])
checa("buraco guarda o dia que viu", r5["clientes"]["400"]["vistoEm"] == "2026-12-09", r5["clientes"]["400"])
checa("buraco nao e semente", r5["clientes"]["400"]["semente"] is False, r5["clientes"]["400"])
```

- [ ] **Passo 2: rodar o teste e ver falhar**

Executar: `python "C:\SCRIPTS AUTONOMOS\testes\teste_alerta_inativos.py"`
Esperado: FALHA com `ModuleNotFoundError: No module named 'cms_alerta_inativos'`

- [ ] **Passo 3: implementar `relogio_novo` em `cms_alerta_inativos.py`**

Regra, por cliente da lista de inativos: já estava no anterior → a
entrada é copiada sem tocar; é novo e `anterior is None` → semente
(`desde` nulo); é novo e a rodada anterior foi **ontem** → `desde` = hoje;
é novo e houve buraco (rodada anterior antes de ontem) → `desde` nulo,
`semente` falso. `vistoEm` é sempre a data da rodada que o viu primeiro.
Quem não está na lista de inativos sai do relógio.

- [ ] **Passo 4: rodar o teste e ver passar**

Executar: `python "C:\SCRIPTS AUTONOMOS\testes\teste_alerta_inativos.py"`
Esperado: todos os itens `OK`, saída 0

- [ ] **Passo 5: commitar**

O módulo e o teste moram fora do repo (`C:\SCRIPTS AUTONOMOS`), que não é
versionado. Em vez de commit, guardar o backup no padrão da casa:
`cms_alerta_inativos.py.antes-<assunto>-AAAAMMDD` só quando houver versão
anterior. Nesta tarefa não há o que commitar — registrar no ledger que o
arquivo é novo e fora do git.

---

## Tarefa 2: as três fontes e os casos do dia

**Arquivos:**
- Modificar: `C:\SCRIPTS AUTONOMOS\cms_alerta_inativos.py`
- Modificar: `C:\SCRIPTS AUTONOMOS\testes\teste_alerta_inativos.py`

**Interfaces:**
- Consome: `relogio_novo` (Tarefa 1).
- Produz:
  `casos_do_dia(relogio: dict, fontes: dict, hoje: datetime.date) -> dict`
  com `fontes` = `{"carteira":…, "pedidos":…, "dispo":…, "base":…, "fantasia":…, "vendedores":…}`
  — o conteúdo cru dos JSON do repo, menos `dispo`, que é um mapa
  `{Nº do lote: "DD/MM/AAAA"}` montado por quem chama a partir de
  `data/dispo.json` (uma lista, campos `num` e `dataEntrega`) — e resultado
  `{"porVendedor": {codVendedor: [caso]}, "semDono": [caso], "geradoEm": str}`.
  Cada **caso**:
  `{"cod": str, "nome": str, "desde": str|None, "vistoEm": str, "pares": {"ebm": int, "gtm": int, "repasse": int}, "total": int, "prox": {"data": "AAAA-MM-DD", "pares": int}, "entregas": [{"data": "AAAA-MM-DD", "pares": int}]}`.

- [ ] **Passo 1: escrever o teste que falha**

Montar as fontes à mão (nada de arquivo real) e provar sete coisas:

```python
# ── as tres fontes ───────────────────────────────────────────────────
rel = {"rodada": "2026-12-06", "clientes": {
    "900": {"desde": "2026-12-06", "vistoEm": "2026-12-06", "semente": False},
    "901": {"desde": None, "vistoEm": "2026-12-05", "semente": True},
}}
fontes = {
    # ancora: dataDia 10 == 06/12/2026, entao serial 10 = 06/12
    "carteira": {"dataDia": 10, "cart": {"900": [[0, 0, "7001", 40, 100],   # 05/01/2027
                                                 [0, 0, "7002", 9, 50]]},   # 05/12/2026: passou
                 "gerado": "2026-12-06T06:00:00"},
    "pedidos": [
        {"clienteCodigo": "900", "num": "500", "items": [
            {"colecao": "1S27", "prevFaturamento": "20/01/2027", "totalUnits": 12, "gci": "8001"},
            {"colecao": "",     "prevFaturamento": "25/01/2027", "totalUnits": 7,  "gci": "8002"},
            {"colecao": "1S27", "prevFaturamento": "01/11/2026", "totalUnits": 99, "gci": "8003"}]},
        {"clienteCodigo": "901", "num": "501", "items": [
            {"colecao": "1S27", "prevFaturamento": "20/01/2027", "totalUnits": 30, "gci": "8004"}]},
        {"clienteCodigo": "900", "num": "502", "status": "Cancelado", "items": [
            {"colecao": "1S27", "prevFaturamento": "20/01/2027", "totalUnits": 55, "gci": "8005"}]},
    ],
    "dispo": {"500": "10/02/2027"},          # a DISPO manda: 20/01 virou 10/02
    "base": {"clientes": {"900": {"nome": "LOJA NOVE", "prep": "JORGE"}}},
    "fantasia": {},
    "vendedores": {"114611": "JORGE LUIZ DAS NEVES BEZERRA"},
}
r = A.casos_do_dia(rel, fontes, datetime.date(2026, 12, 6))
caso = r["porVendedor"]["114611"][0]

checa("semente nao entra", all(c["cod"] != "901" for v in r["porVendedor"].values() for c in v), r)
checa("so o futuro na carteira", caso["pares"]["ebm"] == 100, caso["pares"])
checa("gtm separado do repasse", (caso["pares"]["gtm"], caso["pares"]["repasse"]) == (12, 7), caso["pares"])
checa("cancelado fora", caso["total"] == 119, caso)
checa("a DISPO manda na data", {"data": "2027-01-05", "pares": 100} == caso["prox"], caso["prox"])
checa("dono pelo prep, via codigo", "114611" in r["porVendedor"], list(r["porVendedor"]))
checa("entregas em ordem", [e["data"] for e in caso["entregas"]] == ["2027-01-05", "2027-01-25", "2027-02-10"], caso["entregas"])

# GCI que ja esta na carteira nao conta duas vezes: o lado do EBM manda
f2 = dict(fontes); f2["carteira"] = {"dataDia": 10, "cart": {"900": [[0, 0, "8001", 40, 12]]}}
c2 = A.casos_do_dia(rel, f2, datetime.date(2026, 12, 6))["porVendedor"]["114611"][0]
checa("GCI repetido conta uma vez", c2["total"] == 19, c2["pares"])

# cliente sem prep vai para semDono; codigo da casa fica fora
rel3 = {"rodada": "2026-12-06", "clientes": {
    "902": {"desde": "2026-12-06", "vistoEm": "2026-12-06", "semente": False},
    "6744": {"desde": "2026-12-06", "vistoEm": "2026-12-06", "semente": False}}}
f3 = dict(fontes)
f3["carteira"] = {"dataDia": 10, "cart": {"902": [[0, 0, "9001", 40, 8]],
                                          "6744": [[0, 0, "9002", 40, 79968]]}}
r3 = A.casos_do_dia(rel3, f3, datetime.date(2026, 12, 6))
checa("sem prep vai para semDono", [c["cod"] for c in r3["semDono"]] == ["902"], r3["semDono"])
checa("codigo da casa fica fora", all(c["cod"] != "6744" for c in r3["semDono"]), r3["semDono"])

# inativo sem nada a faturar nao entra; cliente liberado pelo escritorio entra
rel4 = {"rodada": "2026-12-06", "clientes": {
    "903": {"desde": "2026-12-06", "vistoEm": "2026-12-06", "semente": False}}}
f4 = dict(fontes); f4["carteira"] = {"dataDia": 10, "cart": {}}; f4["pedidos"] = []
r4 = A.casos_do_dia(rel4, f4, datetime.date(2026, 12, 6))
checa("inativo sem carteira nao entra", not r4["porVendedor"] and not r4["semDono"], r4)
# a liberacao fura a trava de pedido novo, nao reativa no EBM: o aviso continua
f5 = dict(fontes); f5["liberados"] = {"clientes": [{"codigo": "900"}]}
r5 = A.casos_do_dia(rel, f5, datetime.date(2026, 12, 6))
checa("liberado continua no aviso", r5["porVendedor"]["114611"][0]["cod"] == "900", r5)
```

- [ ] **Passo 2: rodar o teste e ver falhar**

Executar: `python "C:\SCRIPTS AUTONOMOS\testes\teste_alerta_inativos.py"`
Esperado: FALHA com `AttributeError: module 'cms_alerta_inativos' has no attribute 'casos_do_dia'`

- [ ] **Passo 3: implementar `casos_do_dia` em `cms_alerta_inativos.py`**

Pontos que a assinatura e os testes não decidem:

- a âncora da carteira: `dia(serial) = ancora + serial`, onde
  `ancora = data_do_gerado - dataDia` — a mesma conta que
  `js/carteira.js` faz; a linha é `[refIdx, corIdx, gci, dataDia, pares]`.
- a data das pernas da CMS: `fontes["dispo"].get(num)` primeiro, a
  `prevFaturamento` do item como reserva.
- o nome: `fontes["fantasia"]` primeiro, depois `base`, depois o código.
- o dono: `prep` do cliente → código do vendedor, pelo primeiro nome de
  `fontes["vendedores"]` sem acento e sem espaço (`"C M S"` → `CMS`).
  Vendedor não encontrado → `semDono`.
- os códigos da casa: cliente cujo nome começa por `CMS` ou cujo `prep`
  resolve para `CMS` fica fora dos dois baldes.
- `entregas` é a soma de pares por data, ordenada, incluindo a primeira;
  `prox` é a primeira delas.

- [ ] **Passo 4: rodar o teste e ver passar**

Executar: `python "C:\SCRIPTS AUTONOMOS\testes\teste_alerta_inativos.py"`
Esperado: todos os itens `OK`, saída 0

- [ ] **Passo 5: provar contra os dados de verdade**

Executar um script de uma vez que carrega os JSON reais de
`c:\Github\apps-oly\data\` com o relógio de hoje forçado sem semente, e
imprime os casos.
Esperado: os quatro casos medidos em 05/12 — VESTUARIO 12 pares/09-12,
GLOBO 276/30-01, FIT STORE 264/31-01, MANANCIAL 48/30-03, todos do
Jorge. Se algum número divergir, o motivo é a data da DISPO: anotar qual
e por quê no ledger antes de seguir.

---

## Tarefa 3: as guardas e o encaixe no robô

**Arquivos:**
- Modificar: `C:\SCRIPTS AUTONOMOS\cms_alerta_inativos.py`
- Modificar: `C:\SCRIPTS AUTONOMOS\CMS_CLIENTES.py` (`rodar()` ~linha 940, `publicar()` ~linha 1000)
- Modificar: `C:\SCRIPTS AUTONOMOS\testes\teste_alerta_inativos.py`

**Interfaces:**
- Consome: `casos_do_dia`, `relogio_novo`.
- Produz:
  - `guarda_carteira(carteira: dict, hoje: datetime.date, limite_dias: int = 4) -> tuple[bool, str]`
  - `guarda_salto(casos: dict, quantos_antes: int, limite: int = 10) -> tuple[bool, str]`
  - `montar(cadastro: dict, fontes: dict, publicado: dict, hoje: datetime.date) -> dict`
    devolvendo `{"inativosDesde": …, "alertaCarteira": …, "conferencia": str, "pode": bool}`.
    `publicado` é o `clientes-ebm.json` que está no ar (de onde vêm o
    relógio e a contagem de casos do dia anterior). `alertaCarteira` é o
    resultado de `casos_do_dia` tal e qual, ou `None` quando uma guarda
    trava.

- [ ] **Passo 1: escrever o teste que falha**

```python
# ── as guardas ───────────────────────────────────────────────────────
pode, motivo = A.guarda_carteira({"gerado": "2026-11-28T06:00:00"}, D5)
checa("carteira velha trava", pode is False, motivo)
checa("o motivo diz a idade", "7" in motivo, motivo)
pode, _ = A.guarda_carteira({"gerado": "2026-12-04T06:00:00"}, D5)
checa("carteira de ontem passa", pode is True, "")
pode, motivo = A.guarda_carteira({}, D5)
checa("carteira sem data trava", pode is False, motivo)

muitos = {"porVendedor": {"114611": [{"cod": str(i)} for i in range(14)]}, "semDono": []}
pode, motivo = A.guarda_salto(muitos, 1)
checa("salto de casos trava", pode is False, motivo)
pode, _ = A.guarda_salto({"porVendedor": {"114611": [{"cod": "1"}]}, "semDono": []}, 0)
checa("um caso novo passa", pode is True, "")

# montar(): guarda travada mantem o relogio e NAO publica alerta novo
cad = {"listaInativos": ["900"], "gerado": "2026-12-05T06:00:00"}
noAr = {"inativosDesde": {"rodada": "2026-12-04", "clientes": {
    "900": {"desde": "2026-12-04", "vistoEm": "2026-12-04", "semente": False}}}}
m = A.montar(cad, {"carteira": {"gerado": "2026-11-28T06:00:00"}}, noAr, D5)
checa("travado nao publica alerta", m["alertaCarteira"] is None, m)
checa("travado mantem o relogio", m["inativosDesde"]["clientes"]["900"]["desde"] == "2026-12-04", m)
checa("travado diz o motivo", m["pode"] is False and motivo, m["conferencia"])
```

- [ ] **Passo 2: rodar o teste e ver falhar**

Executar: `python "C:\SCRIPTS AUTONOMOS\testes\teste_alerta_inativos.py"`
Esperado: FALHA com `AttributeError: … has no attribute 'guarda_carteira'`

- [ ] **Passo 3: implementar as três funções**

`guarda_carteira` compara `gerado` da carteira com hoje e recusa acima de
`limite_dias` (o mesmo 4 que `js/carteira.js` usa) ou sem data.
`guarda_salto` conta os casos de todos os baldes e recusa quando a
diferença contra `quantos_antes` passa de `limite`. `montar` roda o
relógio sempre (ele é memória, e perdê-lo custa mais que um dia sem
aviso) e só monta `alertaCarteira` quando as duas guardas passam;
travado, devolve `None` e o motivo em `conferencia`.

- [ ] **Passo 4: rodar o teste e ver passar**

Executar: `python "C:\SCRIPTS AUTONOMOS\testes\teste_alerta_inativos.py"`
Esperado: todos os itens `OK`, saída 0

- [ ] **Passo 5: encaixar no robô**

Em `CMS_CLIENTES.py`: uma função `_ler_do_repo(nome)` que busca o JSON no
raw do GitHub e, se falhar, cai no clone local avisando no log (os dois
caminhos registrados) — ela lê `carteira-aberta.json`, `pedidos.json`,
`dispo.json`, `clientes-base.json`, `clientes-fantasia.json`,
`clientes-liberados.json` e `sem-compra/lote.json`, e converte a lista da
DISPO no mapa `{num: dataEntrega}` que a Tarefa 2 espera; dentro de `rodar()`, depois da conferência atual,
chamar `cms_alerta_inativos.montar(...)` e guardar o resultado em
`cadastro["inativosDesde"]`, `cadastro["alertaCarteira"]` e
`cadastro["alertaConferencia"]`, logando o motivo; em `publicar()`,
acrescentar as duas chaves ao corpo de `saveClientesEbm` (sem tirar
nenhuma das que já vão). Nenhuma falha deste bloco pode derrubar a
publicação do cadastro: ele é extra, o cadastro é o principal.

- [ ] **Passo 6: rodar o robô sem abrir o EBM e conferir**

Executar: `python "C:\SCRIPTS AUTONOMOS\CMS_CLIENTES.py" --publicar` com o
envio ao worker dublado (sem rede), partindo do `clientes-ebm.json` que
já está na pasta.
Esperado: o log diz quantos casos entraram e para quais vendedores, e o
corpo que iria ao worker traz `inativosDesde` e `alertaCarteira`.

- [ ] **Passo 7: guardar o backup**

```bash
cp "C:/SCRIPTS AUTONOMOS/CMS_CLIENTES.py" "C:/SCRIPTS AUTONOMOS/CMS_CLIENTES.py.antes-alerta-carteira-20261205"
```

---

## Tarefa 4: o worker

**Arquivos:**
- Modificar: `worker/worker.js` (`saveClientesEbm` ~linha 3136; ações novas junto das de sem-compra, ~linha 1637)

**Interfaces:**
- Consome: as duas chaves que a Tarefa 3 manda.
- Produz:
  - `saveClientesEbm` passa `inativosDesde` e `alertaCarteira` para o
    arquivo; **ausentes no corpo, mantém o que já está no arquivo**.
  - `getAlertaCarteira { vendedor?, tudo? }` →
    `{ casos: [...], registros: [...], geradoEm: str, conferencia: str }`.
    `tudo` devolve também `semDono`.
  - `responderAlertaCarteira { cliente_cod, acao, respondido_por }` →
    `{ success: true, registro: {...} }`, acrescentando uma linha em
    `data/alerta-carteira/registros.json`. `acao` só aceita `"visto"` ou
    `"resolvendo"`; o `vendedor_cod` vem do arquivo, nunca do corpo.

- [ ] **Passo 1: escrever o teste que falha**

Criar `C:\SCRIPTS AUTONOMOS\testes\teste_alerta_worker.py`: sobe o
`worker.js` com `npx wrangler dev --local` **ou**, se o wrangler não
estiver disponível nesta máquina, exercita o handler por um dublê de
`getFile`/`saveFile` em Node puro. Provar: (a) publicação sem as chaves
novas preserva o relógio que estava no arquivo; (b) publicação com as
chaves grava as duas; (c) `getAlertaCarteira` de um vendedor devolve só os
casos dele; (d) `acao` inválida é recusada com 400 e mensagem em
português; (e) duas respostas ao mesmo tempo não apagam uma à outra
(`comRetry`, como `responderSemCompra` já faz).

- [ ] **Passo 2: rodar o teste e ver falhar**

Executar: `python "C:\SCRIPTS AUTONOMOS\testes\teste_alerta_worker.py"`
Esperado: FALHA — as ações não existem

- [ ] **Passo 3: implementar no `worker/worker.js`**

Seguir o molde de `responderSemCompra`: `GITHUB_ALERTA_REGISTROS` apontando
para `data/alerta-carteira/registros.json`, arquivo **só de inserção**, e
`comRetry` na gravação. Na `saveClientesEbm`, as chaves novas entram no
`payload` com `?? atual?.<chave>` para nunca apagar o que está no ar.

- [ ] **Passo 4: rodar o teste e ver passar**

Executar: `python "C:\SCRIPTS AUTONOMOS\testes\teste_alerta_worker.py"`
Esperado: todos os itens `OK`, saída 0

- [ ] **Passo 5: commitar e entregar para o deploy**

```bash
git add worker/worker.js
git commit -m "alerta de inativo com carteira: acoes do worker"
git push
```

Depois do push, copiar `worker/worker.js` para a área de transferência e
avisar o Marcos que o deploy na Cloudflare é dele. **A tela da Tarefa 5
não depende desse deploy para ser construída e provada** — ela tem modo
local.

---

## Tarefa 5: o aviso na tela do vendedor

**Arquivos:**
- Criar: `js/alerta-carteira.js`, `js/alerta-carteira.css`
- Modificar: `index.html` (`<link>`/`<script>` perto da linha 1116; chamada no login, linha ~1735)
- Modificar: `js/sem-compra.js` (linha ~951: a opção `esperar`)
- Criar: `C:\SCRIPTS AUTONOMOS\testes\teste_alerta_carteira_tela.py`
- Referência visual: `vitrine/preview-alerta-inativo.html` (prévia aprovada)

**Interfaces:**
- Consome: `getAlertaCarteira` e `responderAlertaCarteira` (Tarefa 4).
- Produz:
  - `window.AlertaCarteira = { entrar, sair, pronto }`.
    `entrar({ worker, dados, sessao, souCms, meuCodigo, abertura, aoMudar })`
    no mesmo formato de `SemCompra.entrar`; `pronto()` devolve uma
    Promise que resolve quando o aviso fechou — ou na hora, se ele não
    tinha o que mostrar.
  - `SemCompra.entrar` passa a aceitar `esperar: () => Promise`, e espera
    essa promessa antes de `talvezAlertar`.

- [ ] **Passo 1: escrever o teste que falha**

`teste_alerta_carteira_tela.py`, com Chrome oculto em
`http://127.0.0.1:5500`, servindo um `clientes-ebm.json` de teste pela
pasta local. Medir, sem clicar em nada que grave:

- um cliente: o modal abre, traz o nome, os pares somados, a data do
  próximo faturamento e a contagem de dias;
- vendedor sem caso nenhum: o modal **não** abre e `document.body` não
  fica travado (`overflow` volta ao valor normal);
- três clientes: vira lista e o número no alto é 3;
- sem `alertaCarteira` no arquivo: o modal não abre e **nenhum erro no
  console** — o Portal segue funcionando;
- cadência: com um registro de ontem e faturamento longe, não abre; com
  faturamento a 10 dias e registro de ontem, abre; com `resolvendo` de
  ontem e faturamento a 10 dias, não abre;
- um só aviso por vez: com a enquete também pendente, o segundo modal só
  aparece depois que este fecha;
- o botão **Copiar recado para o escritório** põe na área de transferência
  um texto com o nome do cliente, o código, os pares e a data do próximo
  faturamento;
- CMS e DEV: o aviso **não** abre na entrada (eles acompanham pelo painel),
  e nada trava;
- gravação que falha (worker respondendo erro): o aviso fecha, o registro
  fica na fila do aparelho, e **ao reabrir o Portal o mesmo aviso não
  aparece de novo**; quando a rede volta, a fila é enviada;
- celular (390px, `Emulation.setDeviceMetricsOverride`): a página não rola
  de lado e a altura da fileira de botões é a de um botão só — medindo
  **altura do container x altura do filho mais alto**, nunca `top`.

- [ ] **Passo 2: rodar o teste e ver falhar**

Executar: `python "C:\SCRIPTS AUTONOMOS\testes\teste_alerta_carteira_tela.py"`
Esperado: FALHA — `AlertaCarteira` não existe

- [ ] **Passo 3: implementar `js/alerta-carteira.js` e `.css`**

Copiar do `js/sem-compra.js` o que já está provado: `comPrazo`, o modo
local (`localhost`/`127.0.0.1` lê de `data/` e grava no aparelho),
`quandoAberturaSair`, a fila de envio em `localStorage` e `travar()`. O
visual sai da prévia aprovada — as cores, a letra, a carta branca de raio
22px e os botões de 50px vêm de `js/sem-compra.css`. Os três estados são
os da prévia; os textos, os de lá.

O botão do recado segue o texto da trava de pedido de cliente inativo que
já existe em `js/inativos.js`, trocando o motivo: aqui é pedido que não
vai faturar, não pedido barrado.

A decisão de abrir, por cliente: nunca registrado → abre; passo = 2 dias
quando `prox.data - hoje <= 15`, senão 7; último registro `resolvendo` →
passo 7 sempre. A idade sai de `desde` (contada na hora); `desde` nulo com
`semente` falso → "visto inativo em DD/MM"; `semente` verdadeiro nunca
chega à tela.

- [ ] **Passo 4: ligar no `index.html` e na enquete**

No `index.html`, `<link>` e `<script>` ao lado dos de sem-compra e
`AlertaCarteira.entrar({...})` logo **antes** de `SemCompra.entrar`,
passando `esperar: () => AlertaCarteira.pronto()` para a enquete. No
logout, `AlertaCarteira.sair()` junto do `SemCompra.sair()`.

- [ ] **Passo 5: rodar o teste e ver passar**

Executar: `python "C:\SCRIPTS AUTONOMOS\testes\teste_alerta_carteira_tela.py"`
Esperado: todos os itens `OK`, saída 0

- [ ] **Passo 6: parar e pedir o teste dele**

Ele testa em `http://127.0.0.1:5500` e aprova **antes** do commit. Não
commitar esta tarefa sem o ok dele.

- [ ] **Passo 7: commitar**

```bash
git add js/alerta-carteira.js js/alerta-carteira.css js/sem-compra.js index.html
git commit -m "alerta de inativo com carteira: o aviso no Portal"
git push
```

---

## Tarefa 6: o painel do escritório

**Arquivos:**
- Modificar: `js/inativos.js`
- Modificar: `C:\SCRIPTS AUTONOMOS\testes\teste_alerta_carteira_tela.py`

**Interfaces:**
- Consome: `getAlertaCarteira { tudo: true }` (Tarefa 4).
- Produz: dentro do painel que já existe, uma seção **"Avisados com
  carteira"**: uma linha por cliente com o vendedor, a data em que o aviso
  foi visto, se ele marcou "estou resolvendo" e quando, os pares e o
  próximo faturamento. Só aparece para quem já vê o painel; não altera
  `PERTO_DO_FAT`, `PASSO_LONGE`, `paradosInativos()` nem
  `voltasPendentes()`.

- [ ] **Passo 1: escrever o teste que falha**

Acrescentar ao teste da tela: abrir `admin/dispo.html` no ambiente local
com registros de teste e provar que a seção lista o cliente com o nome do
vendedor e a data do "estou resolvendo"; que um cliente avisado e sem
resposta aparece como *só visto*; que a seção some quando não há nenhum
registro; e que os itens de `paradosInativos()` continuam aparecendo
exatamente como antes (contagem igual com e sem a seção nova).

- [ ] **Passo 2: rodar o teste e ver falhar**

Executar: `python "C:\SCRIPTS AUTONOMOS\testes\teste_alerta_carteira_tela.py"`
Esperado: FALHA na seção nova; os itens antigos continuam `OK`

- [ ] **Passo 3: implementar a seção em `js/inativos.js`**

Entra depois de `voltasPendentes()` na ordem de `itens()`, com cabeçalho
próprio, porque é informação de acompanhamento e não uma decisão a tomar
— o que o Chris decide (voltar, liberar) continua em primeiro lugar.

- [ ] **Passo 4: rodar o teste e ver passar**

Executar: `python "C:\SCRIPTS AUTONOMOS\testes\teste_alerta_carteira_tela.py"`
Esperado: todos os itens `OK`, saída 0

- [ ] **Passo 5: parar e pedir o teste dele**, depois commitar

```bash
git add js/inativos.js
git commit -m "alerta de inativo com carteira: o painel do escritorio"
git push
```

---

## Depois do plano

- O aviso **nasce vazio** por decisão dele: os quatro casos de hoje são
  semente. O primeiro aviso de verdade só aparece quando alguém ficar
  inativo de 06/12 em diante — então a prova de ponta é a primeira
  rodada que pegar um caso novo, e não há como antecipá-la.
- A publicação depende do deploy manual do worker (Tarefa 4). Até ele
  acontecer, a tela funciona só no ambiente local.
