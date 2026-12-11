# Nexo: montar o pedido do EBM pela conversa (etapa 1)

10/12/2026 · desenho combinado com o Marcos

## Para que serve

O vendedor recebe o pedido do cliente no WhatsApp, do jeito que o cliente fala
("01 cx de cosmo pto, 37 ao 42", "Marte PRETO, 123321, 56/3 +56, imediato"), e hoje
digita tudo à mão no EBM. Com isto, ele cola ou escreve o pedido no Nexo, e o Nexo
devolve a **planilha de importação do EBM** (layout de 64 colunas do catálogo
digital) e um **PDF do pedido** para conferir com o cliente.

Esta é a etapa 1. A etapa 2 (fora daqui) ensina o Nexo a importar a planilha no
EBM e salvar a digitação, ainda sem gerar a encomenda. Por isso a planilha precisa
sair exatamente como o EBM aceita.

## Metas

- Ler pedido em texto livre: vários itens numa mensagem, ou um por vez
  ("adiciona…"), e o mesmo item para vários clientes (lista de códigos).
- Achar produto e cor no cadastro mesmo com erro de escrita ou cor abreviada
  ("pto", "PRETO", "PT DRD" sem a barra). Se houver mais de um candidato, perguntar
  com botões antes de seguir.
- **Perguntar tudo o que faltar**, uma coisa por vez, com botões quando der:
  cliente, produto, cor, grade (tamanhos e composição), caixas, prazo, data
  (ou imediato), comissionista (só DEV/CMS) e tabela promocional quando pedida.
  O prazo **sempre** é perguntado se não vier: não há sugestão pelo histórico.
- Mostrar o **resumo** do pedido e só gerar a planilha e o PDF depois que o
  vendedor confirmar.

## Fora do escopo (não fazer)

- Nada no EBM (etapa 2).
- **Só calçado** nesta etapa (decisão dele). Roupa, meia e acessório: o Nexo avisa
  que ainda não monta pedido desses.
- Não sugerir prazo, campanha ou tabela pelo histórico do cliente.
- Não gravar o pedido no GitHub (repo público) nem no worker.

## O que faria isto dar errado mesmo funcionando

- Um código, cor, data ou tabela que **não** veio do cadastro (a IA inventou).
- Pedido para cliente fora da carteira do vendedor.
- Planilha gerada sem o vendedor ter visto o resumo.
- Colunas de tamanho com a composição de UMA caixa em vez do total da linha.

## Quem usa e o que pode

- Cada vendedor no próprio Nexo, **só clientes da carteira dele**. Cliente de outro
  vendedor é separado e avisado; os demais seguem.
- DEV e CMS: o Nexo pergunta **para qual comissionista** (lista do catálogo:
  114611 Jorge, 109839 Mariana, 1333497 Rafael, 25471 Willame, 25745 Leandro,
  4322318 Christian Lucas, 25846 CMS). Para o vendedor, o comissionista é o código
  do login.
- Limitação conhecida e aceita: a trava por vendedor é na tela (como no resto do
  Nexo), até a migração para login no servidor.

## Abordagens consideradas

1. **A IA entende, o código decide (escolhida).** A IA só transforma o texto numa
   estrutura (clientes, produto como escrito, cor como escrita, tamanhos, grade,
   caixas, prazo, campanha, data/imediato, pedido de tabela promocional). A página
   casa com o cadastro, confere carteira, pergunta o que falta, calcula datas e
   monta resumo, planilha e PDF. É o padrão que o Nexo já usa.
2. Só código (regras fixas): barato, mas quebra com o jeito livre de escrever.
3. A IA conduz tudo: mais conversado, mas pode trocar cor ou inventar data sem
   ninguém notar.

## Como funciona

### Leitura da mensagem

Uma ferramenta nova do agente (`pedido`), no mesmo protocolo das outras. A IA
devolve só o que leu; nunca códigos de produto que não estavam no texto. Uma
regra em `corrigeFerramenta` garante que "faz um pedido…/pedido de…" vá para ela.
O pedido fica **aberto na conversa** até ser confirmado ou cancelado: mensagens
seguintes ("adiciona 1cx de Marte preto", "tira o 13186", "o prazo é 56/3")
emendam nele.

### Vocabulário (do Marcos)

| Escrito | Significa |
|---|---|
| `37-42`, `do 37 ao 42` | faixa de tamanhos |
| `123321` | composição da caixa, um dígito por tamanho da faixa |
| `1cx`, `01 caixa` | 1 caixa de 12 pares |
| `1cx de 6` | 1 caixa de 6 pares |
| `56/3` | prazo médio 56, 3 parcelas (28/56/84) |
| `+56` / `+28` | campanha de prazo: OLY CO693 / CO692, UA CO690 / CO684 |
| `imediato`, `pronta entrega` | a data mais próxima com disponibilidade |
| `tabela promocional` | listar as tabelas especiais do produto e o vendedor escolhe |

A soma da composição tem de bater com o tamanho da caixa (12 ou 6); se não bater,
o Nexo pergunta. Faixa e composição de tamanhos diferentes: pergunta.

### De onde vem cada coisa

- **Produto e cor:** `data/produtos.json` (tem Olympikus e UA). Casamento
  aproximado por nome e cor; mais de um candidato vira botões.
- **Disponibilidade / imediato:** a mesma conta do Showroom (`js/disponivel.js`:
  estoque e quinzenas de produção por artigo+cor).
- **Tabelas promocionais:** `tabelasEspeciais` do artigo (Showroom /
  `data/tabela_especial.json`).
- **Carteira do vendedor:** a mesma base de clientes que o Nexo já usa para travar
  por vendedor.
- **Campos fixos:** os padrões do catálogo digital (`buildOrderExportRows` em
  apps-oly-v2/index.html, `ORDER_EXPORT_DEFAULTS`): Data Firme **N** (padrão do
  catálogo desde 21/11/2026, a pedido dele), Pedido Mãe N, Tipo de Entrega 3,
  Aceita Antecipação N. Forma de Embalar M quando a caixa leva vários tamanhos e
  S quando leva um só. A página lê esses valores do mesmo lugar sempre que
  possível, para não divergir do catálogo.

### Datas (decisões dele, 10/12/2026)

- **Imediato com estoque:** o próximo dia útil.
- **Imediato só com produção:** a primeira quinzena com pares suficientes para o
  pedido inteiro (somando todos os clientes). Decisão minha: dia 1º para a 1ª
  quinzena e dia 16 para a 2ª, empurrado para o dia útil seguinte.
- **Data ou mês dito pelo vendedor:** conferido contra a disponibilidade. Se não
  houver, o Nexo **avisa e deixa seguir**. Mês sem dia usa a mesma regra das
  quinzenas.
- Data sempre em dia útil. Data Desejada = Data de Faturamento, como no catálogo.

### Tabela de preço (decisão minha, corrigível)

- Sem pedido de promocional: OL032 (Olympikus) ou UA040 (UA), o padrão do
  catálogo. Vale também para produto de coleção anterior em estoque, porque desde
  30/11/2026 a OL032 é a única que recebe pedido.
- Com tabela promocional escolhida: o código dela (E4867, E4807…) entra **no lugar**
  do padrão, na mesma coluna Tabela de Preço. Se o produto não estiver em nenhuma,
  o Nexo avisa e mantém o padrão.

### Decisões minhas depois da revisão (corrigíveis)

- **Produto e cor saem de duas fontes:** `data/produtos.json` **e**
  `data/disponibilidades.json`. A 1S27 está quase toda só na segunda (559 artigos
  e 2.171 artigo+cor faltam no produtos.json). Quando as duas têm o artigo, vale o
  código e a cor da disponibilidades.
- **Olympikus e Under Armour no mesmo pedido:** o Nº passa a ser por cliente **e**
  marca. Tabela e campanha são diferentes por marca.
- **DEV/CMS:** depois de escolher o comissionista, vale a carteira dele.
- **Nome da ferramenta:** `fazer_pedido`. A ferramenta `pedido`, que já existe, é
  a consulta. A regra em `corrigeFerramenta` só desvia frases de criar
  ("faz/fazer/monta/digita um pedido", "pedido novo"), nunca "o pedido da X".

### Resumo e confirmação

Antes de gerar, um balão com o pedido inteiro e os botões **Confirmar e gerar** e
**Corrigir**. Exemplo:

```
Pedido · 3 clientes · Jorge
Clientes: 15392 · 108766 · 13186
• COSMO PTO/… · 37–42 123321 · 1 cx (12 pares) · 16/01/2027
Prazo 28/56/84 · Campanha CO693 +56 · Tabela OL032
Total: 3 digitações · 36 pares
[Confirmar e gerar]  [Corrigir]
```

### O que sai

- **Uma planilha** no layout do catálogo digital (aba "Pedido", 64 colunas), uma
  linha por cliente + artigo + cor + data. A coluna **Nº** junta as linhas de cada
  cliente: o EBM cria uma digitação por Nº num upload só (é o que a etapa 2 usa).
  As colunas de tamanho levam o **total** (composição × caixas).
- **Um PDF por cliente**, no desenho do PDF de pedido que o Nexo já faz
  (`pdfCopiaPedido`), marcado como pedido ainda não digitado.
- Os arquivos aparecem no chat como os anexos que o Nexo já mostra (capa de PDF e
  de XLSX, com ver e baixar).

## Fica para quem construir

- O formato exato que a IA devolve e as frases das perguntas.
- O casamento aproximado de cor (abreviações PTO/PT/PRETO, barra ausente).
- Onde o pedido aberto fica guardado durante a conversa.
- Os testes, no padrão dos scripts de teste do Nexo (worker interceptado; nada
  grava no histórico real).
