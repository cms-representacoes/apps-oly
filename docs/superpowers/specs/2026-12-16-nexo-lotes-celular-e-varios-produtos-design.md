# Nexo: lotes no celular e pedido do GTM com vários produtos (16/12/2026)

## Por quê
No celular, a tabela de lotes rolava para o lado e os botões "Ver detalhes"/"Pedir" ficavam espremidos
embaixo do número do lote. E o pedido do GTM só aceitava outro lote falando ("adiciona o lote 713"):
tocar em "Pedir" num segundo lote começava outro pedido e perdia o primeiro.

## Abordagens consideradas
- A · um cartão por lote: tudo à vista, mas só ~3 lotes por tela.
- B · lista enxuta (duas linhas por lote) com um botão "+" à direita: ~6 lotes por tela. **Escolhida**,
  com o agrupamento da C.
- C · agrupado por produto: o nome do produto uma vez só em cima. Entrou como cabeçalho da B quando a
  lista tem mais de um produto ("o que tem pra fevereiro").

## Como ficou
- Celular (até 520 px): no lugar da tabela, a lista. Linha 1: cor · lote; linha 2: entrega (fev-27) ·
  faixa · grade · pares. Tocar na linha abre caixas, data inteira, referência e a grade por tamanho.
  Tela larga: a tabela de antes. As duas vêm no mesmo HTML (`res.listaCel` em `tabelaHtml`).
- O botão do lote segue o pedido aberto (`gtmBotaoLote` / `gtmSincroniza`, roda depois de cada resposta,
  em todas as listas da conversa):
  sem pedido "Pedir" / "+" → pede; com pedido "+ Adicionar" / "+ Add" → soma; já no pedido "✓ N cx" →
  pergunta as caixas de novo, com "Tirar do pedido".
- Faixa escura presa acima da caixa de texto enquanto o pedido estiver aberto: lotes, caixas, pares e
  "Ver pedido".
- Resumo do pedido ganha "+ Adicionar produto": o Nexo pergunta o produto ou o mês e mostra os lotes já
  no modo "+ Adicionar" (sem passar pela IA).

## Decisões minhas (ele pode mudar)
- Um cliente, um prazo e uma campanha para o pedido inteiro.
- "+ Add" num lote que já está no pedido não duplica: o botão vira "✓" e muda as caixas.
- Listas antigas da conversa também passam a adicionar ao pedido aberto.
