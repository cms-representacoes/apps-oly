# Aviso de cliente inativo com pedido para faturar

**Desenho aprovado em 05/12/2026.** Decisões tomadas por ele ao longo da
conversa; o que estiver marcado como *minha escolha* é decisão técnica
minha, e ele pode derrubar.

## Por que isso existe

Cliente inativo no EBM **não fatura**. Hoje o escritório descobre isso
quando o faturamento falha — tarde demais. O vendedor, que é quem tem a
relação com a loja, muitas vezes nem sabe que o cliente dele caiu.

Nas palavras dele: *"um cliente que tem um pedido para janeiro de 2027 e
por algum problema financeiro ficou inativo hoje... o vendedor pode
entrar em contato com o escritório e com o próprio cliente e tentar
resolver com bastante antecedência para não ter problemas com o
faturamento."*

O aviso existe para **comprar tempo**. Não é cobrança, não é relatório:
é um toque no ombro do vendedor enquanto ainda dá para resolver.

## O que entra e o que não entra

**Entra:** cliente que **ficar inativo de 05/12/2026 em diante** e que
tenha, em qualquer das três fontes, pedido com faturamento **no futuro**.

**Não entra:**

- **Os 259 clientes já inativos em 05/12.** Decisão dele: *"os que já
  estão inativos não precisa colocar no alerta; vamos começar a mensurar
  a partir de hoje"*. Consequência medida e aceita: o aviso nasce vazio,
  e os 4 casos de hoje (VESTUARIO 12 pares/09-12, GLOBO 276/30-01,
  FIT STORE 264/31-01, MANANCIAL 48/30-03, todos do Jorge) ficam de
  fora até que voltem a ficar ativos e caiam de novo.
- **O que já venceu.** Decisão dele: *"o foco é em quem vai faturar, o
  que já faturou não tem jeito"*. Faturamento com data passada não conta
  nem para entrar no aviso nem para o total de pares.
- **Cliente sem pedido nenhum pela frente.** Inativo sem carteira não
  interessa a este aviso — isso é assunto da enquete de clientes sem
  compra, que já existe.

## As três fontes

| Fonte | Arquivo | O que conta | Como achar o cliente |
|---|---|---|---|
| Pedido já no EBM | `data/carteira-aberta.json` (`cart`) | pares com data **>= hoje** | chave do mapa = código do cliente |
| GTM 1S27 | `data/pedidos.json` | item com `colecao` preenchida, `prevFaturamento` futura | `clienteCodigo` |
| Repasse | `data/pedidos.json` | item **sem** `colecao`, `prevFaturamento` futura | `clienteCodigo` |

Em todos os casos, pedido `Cancelado` ou `archived` fica fora.

**Qual data vale, nas duas pernas da CMS.** A `prevFaturamento` gravada no
item é uma fotografia do dia do pedido; a data viva mora na DISPO, pelo
Nº do lote. O painel de inativos já faz assim (`CFG.prevFat(num) ||
it.prevFaturamento`), então o aviso faz igual: **a DISPO manda, a cópia do
item é o reserva**. Sem isso, um lote que escorregou para 2027 pareceria
vencido e o cliente ficaria de fora. Isso acrescenta `data/dispo.json`
como leitura do robô — não como fonte de pares, só de data.

**Contagem dupla.** Um pedido da CMS que já foi digitado no EBM vira
carteira na Detalhada e apareceria duas vezes. Medido em 05/12: hoje
**nenhum GCI** aparece nas duas pontas. Mesmo assim o robô descarta o
item da CMS cujo **GCI já está na carteira daquele cliente** — é questão
de tempo até acontecer. *(minha escolha: o lado do EBM manda, porque é o
que de fato vai faturar.)*

## Desde quando o cliente está inativo

Ele pediu: *"seria interessante o vendedor saber que o cliente ficou
inativo agora, ou está inativo há 15 dias, ou há 90 dias"*.

**Essa data não existe hoje.** Duas portas, as duas fechadas e
conferidas em 05/12:

- o relatório que o robô baixa (Agrupamento de Clientes, 41 colunas) só
  traz **Ativo: Sim/Não**;
- o `clientes-ebm.json` nasceu em 04/12/2026 — não há passado.

**Então o robô passa a medir.** A cada publicação ele compara a lista de
inativos com a da véspera e guarda, por cliente, o dia em que entrou.
Quem sai da lista perde a marca; se voltar, começa de novo.

Três detalhes que fazem isso funcionar de verdade (*minha escolha nos
três*):

- **A primeira rodada é semente, não entrada.** Os 259 de hoje entram no
  relógio marcados como semente, sem data. Semente nunca gera aviso — é
  assim que a decisão dele ("os que já estão inativos não entram") se
  cumpre sozinha, sem lista fixa. Se um deles reativar e cair de novo,
  perde a semente e passa a ter data de verdade.
- **Se o robô perder dias, ele diz que perdeu.** A tarefa agendada desta
  máquina já falhou por bateria; um cliente que caiu no dia 1 e só foi
  visto no dia 4 não pode aparecer como "ficou inativo hoje". Então o
  relógio guarda também o dia da rodada anterior: quando houve buraco, a
  tela diz **"visto inativo em DD/MM"** em vez de contar dias.
- **O robô grava a data, não a contagem.** Quem conta os dias é a tela, no
  dia em que o vendedor abre. Um arquivo de ontem no ar nunca mostra
  idade errada.

A idade é exibida só quando for verdade — nunca um número chutado.

## O que o vendedor vê

Prévia aprovada: `vitrine/preview-alerta-inativo.html` (três estados,
com números reais da carteira de 04/12).

**O aviso abre junto com o Portal**, no mesmo motor do alerta de
clientes sem compra (`js/sem-compra.js`): espera a animação de entrada,
não trava nada, e some com "Lembrar depois".

Um cliente:

- selo "cliente inativo", nome e código;
- **há quanto tempo** está inativo ("ficou inativo hoje", "há 6 dias");
- **pares a faturar**, somando as três fontes;
- **próximo faturamento**, com a data e a contagem de dias;
- a quebra das entregas seguintes, resumida;
- a frase que explica a urgência: *enquanto estiver inativo, esse pedido
  não fatura*;
- **Copiar recado para o escritório** — texto pronto com cliente,
  código, pares e data, no mesmo jeito da trava de pedido que já existe;
- **Lembrar depois**.

Mais de um cliente: vira lista com pares e data de cada um; tocar abre o
cartão acima.

Na volta (7 ou 2 dias depois): o aviso **muda de tom** em vez de repetir
igual — "inativo há 14 dias", "você viu este aviso em 05/12" — e o
segundo botão passa a ser **Já estou resolvendo**, que silencia aquele
cliente por 7 dias e registra que o vendedor viu.

## De quanto em quanto tempo volta

Decisão dele: **a cada 7 dias** enquanto o cliente seguir inativo com
faturamento pela frente; **a cada 2 dias** quando o próximo faturamento
estiver a **15 dias ou menos**.

O relógio é por **cliente**, não por vendedor: cada caso tem a sua
própria próxima cobrança. "Já estou resolvendo" empurra aquele cliente
em 7 dias, mesmo na janela de 2 dias. *(minha escolha: sem isso, o
"estou resolvendo" não serviria para nada justamente quando mais
aperta.)*

**O relógio mora no servidor**, não no aparelho. É a única forma de o
aviso dizer "você viu este aviso em 05/12" e de o escritório cobrar pelo
que o vendedor de fato viveu — e de ele não ser cobrado duas vezes por
abrir no celular e no notebook. O aparelho guarda uma cópia só para o
caso de a gravação falhar: aí ele segura o lembrete e tenta de novo
depois, em vez de repetir o aviso na cara do vendedor. *(minha escolha.)*

## Quem vê o quê

- **O vendedor** vê só os clientes dele. O dono é o **`prep` do cliente**
  em `data/clientes-base.json` — não o `preposto` do pedido. São 11
  pedidos em 1.149 onde os dois divergem, e o aviso é sobre a *relação com
  a loja*, que é do `prep`. *(minha escolha.)*
- **O `prep` é nome, o login é código.** O arquivo do aviso é separado por
  **nome do vendedor**, e o Portal usa o mesmo mapa código→nome que a
  enquete de clientes sem compra já carrega. Quem mantém o mapa é quem já
  mantém: o robô que publica. *(minha escolha.)*
- **CMS e DEV** veem todos, sem alerta de abertura — do mesmo jeito que
  a enquete faz hoje.
- **Cliente fora da base** (sem `prep`) não tem dono: vai para a CMS.
  São 16 dos 505 clientes com pedido, e dos 259 inativos de hoje só 24
  estão na base — então esse balde não é detalhe, é o destino da maioria
  enquanto a base não crescer. Ele aparece no painel do escritório com a
  etiqueta *sem vendedor*, nunca somem calados. *(minha escolha.)*
- **Os códigos da casa** (CMS, filiais, representação) ficam fora do
  aviso — um deles tem 79.968 pares em carteira e viraria o aviso inteiro.
  *(minha escolha.)*
- **Cliente liberado pelo escritório** (`data/clientes-liberados.json`)
  **continua** no aviso: a liberação fura a trava de enviar pedido novo,
  não reativa o cliente no EBM, então o faturamento segue parado.
  *(minha escolha.)*

## O escritório acompanha

Decisão dele: **registra no servidor**, como a enquete. Cada vez que o
vendedor vê o aviso e cada "Já estou resolvendo" vira **linha nova** —
nada se edita nem se apaga, vale a mais recente de cada cliente.

Com isso o escritório abre a lista e sabe: a Fit Store foi avisada ao
Jorge em 05/12, ele marcou "estou resolvendo" em 08/12, e desde então
nada mudou. Dá para cobrar.

O lugar natural dessa lista é **o painel de clientes inativos que já
existe** (`js/inativos.js`, nas telas de DISPO e Desmembramentos), onde
o Chris já decide o que fazer com pedido parado. *(minha escolha — a
alternativa seria uma tela nova, e ele já tem telas demais.)*

## O que o robô grava

Um arquivo por dia, publicado pelo robô das 06:00
(`CMS_CLIENTES_AUTO.py`), já com a conta pronta e **separado por
vendedor** — o Portal só lê e mostra. Decisão de arquitetura aprovada
por ele: a alternativa (cruzar no navegador) custaria **2,7 MB** por
vendedor por sessão.

**O robô não escreve no repositório** — ele manda tudo pelo worker, que
é quem faz o commit. Por isso as duas coisas novas viajam **dentro do
que ele já manda** (`saveClientesEbm`, que hoje grava
`data/clientes-ebm.json`), e não em arquivos com ação própria:

- **o relógio da inatividade** — código do cliente → dia em que entrou,
  mais a marca de semente e o dia da rodada anterior. É a única coisa que
  precisa sobreviver entre as publicações.
- **os casos prontos** — por vendedor, cada cliente com nome, código,
  **data** em que ficou inativo, pares por fonte (EBM, GTM, repasse),
  próximo faturamento e as entregas seguintes.

*(minha escolha, e ela economiza trabalho: zero ação nova de worker do
lado do robô, zero deploy manual para o aviso nascer. A única ação nova
é a que grava as respostas do vendedor, no molde de
`data/sem-compra/respostas.json` — e essa é inevitável.)*

**De onde o robô lê** a carteira, os pedidos e a DISPO: do GitHub, não do
clone desta máquina. O clone pode estar atrás, e `pedidos.json` recebe
commit a cada pedido novo. *(minha escolha.)*

## Guardas

Este robô publica sozinho todo dia, e o aviso aparece para todo mundo.
Então, no espírito das guardas que já existem:

- **nada de idade chutada** — cliente sem data registrada aparece sem o
  "há X dias";
- **se o `carteira-aberta.json` estiver velho** (mais de 4 dias, o mesmo
  limiar que o aviso de carteira já usa), o robô não publica alerta novo
  e registra o motivo: carteira velha gera aviso errado;
- **se o número de inativos pular de uma vez**, o alerta do dia não sai.
  Atenção: a guarda que o robô de clientes tem hoje **só avisa**, não
  trava, e o limiar dela (65 inativos novos) é frouxo para algo que vai no
  celular de todo mundo. Então a trava é **nova**, e mede o que importa:
  **casos novos com carteira**. Mais de 10 num dia é erro de leitura, não
  realidade — o alerta do dia não sai e o motivo fica registrado.
  *(minha escolha.)*
- **quando uma guarda trava**, o arquivo do dia anterior continua no ar e
  o vendedor não vê nada de errado: a tela conta os dias a partir da data
  de entrada, que não muda. Nenhum aviso desaparece sem explicação, e
  nenhum aparece com idade errada. *(minha escolha.)*
- **o aviso nunca trava** o Portal, e nunca impede um pedido. Ele avisa.

## O que fica para quem construir

- O formato exato dos dois JSON e da ação nova do worker.
- O texto do recado que o botão copia (seguir o da trava de pedido).
- Onde exatamente o painel entra dentro de `js/inativos.js`.
- A animação/ordem quando os dois avisos (este e o da enquete) caírem no
  mesmo dia: *um de cada vez, este primeiro, porque tem prazo* (minha
  escolha).

## Duas respostas que faltavam

Perguntei, ele respondeu em 05/12:

1. **Inativo é do código da porta, não do grupo.** Os 10 códigos ativos
   com carteira futura cujo líder está inativo (ex.: 5746 F.M. COMERCIAL,
   líder 591) ficam **fora** do aviso: a porta que vai faturar está ativa.
   O robô não cruza por líder.
2. **As duas cadências valem.** A régua do painel de inativos (45 dias e
   daí em diante todo dia, fixada em 04/12) cobra o **escritório** sobre
   pedido parado; a desta tela (7 dias, 2 quando faltar 15) avisa o
   **vendedor**. Nada do que já está no ar é alterado.

## Não é isto

- Não é a enquete de clientes sem compra — aquela pergunta **por que**
  não comprou; esta avisa que **o que já foi comprado não vai faturar**.
- Não é a trava de pedido de cliente inativo, que impede um pedido
  **novo** de ser enviado. Esta olha para trás, para o que já está
  comprometido.
- Não mexe no robô de desmembramento nem na tela de Estoque.
