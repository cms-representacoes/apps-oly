# Aviso de versão nova no admin — plano

> **Para quem executa:** uma tarefa por vez, teste antes do código.
> Os testes são no molde da casa: script Python com `checa(nome, cond, visto)`
> imprimindo OK/FALHOU e `sys.exit(1)`, Selenium Chrome oculto em
> `http://127.0.0.1:5500` (única porta que o Worker aceita).

**Objetivo:** quem está com uma tela do admin aberta há horas descobre que saiu
versão nova, vê o que mudou e atualiza num clique.

**Desenho:** `docs/2026-12-08-aviso-de-versao-design.md`

**Como:** um módulo compartilhado (`js/versao.js`) lê `data/versao.json`, guarda
a versão da abertura e compara de novo a cada 2 minutos e quando a aba volta ao
foco. Diferente, sobe o aviso. O módulo desenha o próprio HTML e injeta o
próprio CSS: as telas só o carregam e chamam `Versao.instalar()`.

## Regras que valem em todas as tarefas

- Toda a interface em português.
- O aviso **nunca** derruba a tela: qualquer erro de leitura falha calado.
- Tema claro e escuro, pelas variáveis `--card`, `--text`, `--line`, `--brand`,
  `--muted`, `--muted-soft`, que as seis telas já definem.
- Mobile pronto: caixa cabendo em 390px, sem rolagem lateral, alvo de dedo ≥ 44px.
- Esc e clique no fundo fecham, igual aos outros modais do admin.
- Ids prefixados `cmsVer` para não colidir com nada das telas.

## Decisão minha, sobre o desenho

O `js/versao.css` continua em arquivo próprio (padrão da casa), mas quem o
injeta é o `js/versao.js`, pela URL do próprio script (`document.currentScript`).
Assim cada tela ganha **uma** linha, não duas, e ninguém esquece o CSS numa
delas.

## O que pode morder (e qual tarefa cobre)

1. `data/versao.json` fora do ar, 404 ou JSON quebrado — a tela segue normal,
   sem aviso e sem erro na cara do usuário. (Tarefa 1)
2. Primeira abertura — nunca avisar de cara: a versão lida na abertura é "a
   minha". (Tarefa 1)
3. Versão publicada que não está na lista de novidades (ou lista vazia) — avisa
   assim mesmo, com o aviso sem itens, nunca quebrado. (Tarefa 1)
4. Publicação para trás (versão nova é mais velha) — qualquer diferença avisa;
   a comparação é por igualdade de texto, nunca por ordem. (Tarefa 1)
5. Clicar em Depois e abrir outra tela do admin — fica dispensado nas duas, até
   sair outra versão. (Tarefa 2)

---

### Tarefa 1: o módulo e a primeira tela

**Arquivos:**
- Criar: `js/versao.js`, `js/versao.css`, `data/versao.json`
- Alterar: `admin/index.html` (uma linha no `<head>`, junto de `desmembrado.js`,
  e a chamada `Versao.instalar()` perto do fim do script da tela)
- Teste: `C:\SCRIPTS AUTONOMOS\testes\teste_aviso_versao.py`

**Interface que as outras telas vão usar:**

```js
Versao.instalar({ arquivo:'../data/versao.json', intervalo:120000 });
// arquivo e intervalo são opcionais; esses são os padrões.
```

O arquivo de dados:

```json
{ "versao": "2026.12.08-c",
  "versoes": [ { "v":"2026.12.08-c", "dia":"8 de dezembro",
                 "itens":["texto de uma novidade"] } ] }
```

- [ ] **Passo 1: escrever o teste**, com stub de `fetch` plantado por
  `Page.addScriptToEvaluateOnNewDocument` (o molde é
  `teste_tabela_promocional.py`) e sessão em
  `localStorage['cms_portal_session_v1']`. Os casos, nesta ordem:
  - `o modulo esta na pagina` — `typeof window.Versao.instalar === 'function'`
  - `abrindo na versao publicada, nao avisa` — `#cmsVerAviso` ausente ou oculto
  - `versao nova faz o aviso subir` — troca o stub, chama `Versao.conferir()`,
    `#cmsVerAviso` visível
  - `o aviso diz a versao nova e a aberta` — os dois selos com os dois códigos
  - `lista as novidades entre uma e outra` — 3 itens com 1 versão de diferença,
    9 itens com 3
  - `com pouca novidade nao ha botao de expandir` — `#cmsVerExpandir` oculto
  - `com muita novidade o botao diz quantas sao` — texto `Ver tudo (9 novidades)`
  - `expandir mostra tudo e vira Mostrar menos`
  - `Depois fecha o aviso`
  - `depois de dispensar, a mesma versao nao volta` — `Versao.conferir()` de novo
  - `sai outra versao e o aviso volta`
  - `Atualizar recarrega com a versao na URL` — espionar `location.replace`
  - `arquivo quebrado nao quebra a tela` — stub devolvendo HTML no lugar de
    JSON: sem erro SEVERE no console e sem aviso
  - `arquivo fora do ar nao quebra a tela` — stub rejeitando a promessa
  - `lista de novidades vazia ainda avisa` — `versoes: []`, aviso visível
  - `versao publicada mais velha tambem avisa`
  - `Esc fecha` e `clique no fundo fecha`
  - no celular (390px por `Emulation.setDeviceMetricsOverride`, nunca
    `set_window_size`): `a caixa cabe`, `nao da rolagem para o lado`,
    `Atualizar vem acima de Depois`, `alvo de dedo >= 44px`
- [ ] **Passo 2: rodar e ver falhar** — `py.exe teste_aviso_versao.py`.
  Esperado: FALHOU em `o modulo esta na pagina`.
- [ ] **Passo 3: escrever `js/versao.css`** com a aparência já aprovada em
  `admin/preview-novidades.html` (caixa de 28px de raio, selos, lista dobrada
  com degradê, botões), trocando os nomes das classes para o prefixo `cmsVer`.
- [ ] **Passo 4: escrever `js/versao.js`** — IIFE em `window.Versao`, no molde
  de `js/inativos.js`, expondo `instalar(cfg)` e `conferir()` (esta é o gancho
  do teste e o que o `setInterval` e o `visibilitychange` chamam).
- [ ] **Passo 5: criar `data/versao.json`** com a versão de hoje e as novidades
  dos últimos três dias, escritas para quem usa a tela.
- [ ] **Passo 6: pôr a linha em `admin/index.html`** e chamar `Versao.instalar()`.
- [ ] **Passo 7: rodar o teste** — esperado: tudo verde.
- [ ] **Passo 8: rodar `teste_trava_nas_telas.py`** para provar que o admin não
  quebrou.

### Tarefa 2: as outras cinco telas

**Arquivos:**
- Alterar: `admin/dispo.html`, `admin/dispo_consulta.html`,
  `admin/dispo_desm.html`, `admin/desmembrados.html`, `admin/dashboard.html`
- Teste: `C:\SCRIPTS AUTONOMOS\testes\teste_aviso_versao_telas.py`

**Consome:** `Versao.instalar({...})` e `Versao.conferir()` da Tarefa 1.

- [ ] **Passo 1: escrever o teste** que, para cada uma das seis telas (as cinco
  novas mais `index.html`), com o mesmo stub da Tarefa 1:
  - `<tela>: carrega o modulo`
  - `<tela>: o aviso sobe com versao nova`
  - `<tela>: o aviso segue o tema escuro da tela`
  e, no fim, `dispensar numa tela vale na outra` — dispensa em `dispo.html`,
  abre `dispo_consulta.html` com a mesma versão nova e o aviso não sobe.
- [ ] **Passo 2: rodar e ver falhar** — esperado: FALHOU nas cinco telas novas,
  verde em `index.html`.
- [ ] **Passo 3: pôr a linha e a chamada nas cinco telas**, cada uma no mesmo
  lugar onde já carrega os outros módulos de `../js/`.
- [ ] **Passo 4: rodar os dois testes** — esperado: tudo verde nos dois.
- [ ] **Passo 5: parar e mostrar para ele testar.** Sem commit até o ok dele.
