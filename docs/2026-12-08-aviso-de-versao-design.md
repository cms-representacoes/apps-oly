# Aviso de versão nova no admin — desenho

**Data:** 08/12/2026 · **Pedido por:** ele · **Tamanho:** mudança pequena

## Por que

As telas do admin ficam abertas dias seguidos. O service worker do Portal não
guarda cache — a página vem sempre da rede —, então quem recarrega pega a
versão nova. O problema é que ninguém recarrega: o Chris deixa a tela aberta e
continua usando a versão de três dias atrás, sem saber que algo mudou nem que
um defeito que o atrapalhou já foi consertado.

Hoje não existe nenhum número de versão nas telas. O único precedente é
`versaoExtensaoDesm()`, que lê a versão da extensão do Chrome — e serve de
molde: a tela sabe dizer que está atrasada, e avisa.

## O que é

Um aviso que sobe por cima da tela quando sai versão nova, dizendo qual é a
versão, o que mudou e oferecendo o botão de atualizar.

- Título, a versão nova e a versão em que a pessoa está, lado a lado.
- As novidades agrupadas por versão e por data, da mais nova para a mais velha.
  Quem ficou três dias sem atualizar vê as três versões.
- Com muito texto, a lista aparece cortada com um degradê e um botão
  **Ver tudo (N novidades)**, que abre e vira **Mostrar menos**. Com pouca
  novidade o botão nem aparece.
- **Atualizar agora** recarrega na versão nova. **Depois** fecha.
- Acompanha o tema claro/escuro do admin e cabe no celular.

Exemplo aprovado por ele em 08/12/2026: `admin/preview-novidades.html`.

## Decisões dele

- **O Depois fica.** O aviso nunca trava a tela e nunca recarrega sozinho:
  derrubar alguém no meio de um cancelamento ou de um desmembramento é pior do
  que ficar um dia na versão velha. Fechado, o aviso só volta quando sair
  **outra** versão.
- **Vale em todas as telas do admin:** `index.html` (Repasse), `dispo.html`,
  `dispo_consulta.html`, `dispo_desm.html`, `desmembrados.html` e
  `dashboard.html`. Uma lista de novidades só, a mesma em todas.

## Decisões minhas (ele corrige se quiser)

- **Onde mora a versão:** `data/versao.json` no próprio repo, publicado no mesmo
  commit da mudança. Não envolve o Worker, não precisa de deploy manual na
  Cloudflare nem de token.

  ```json
  { "versao": "2026.12.08-c",
    "versoes": [ { "v": "2026.12.08-c", "dia": "8 de dezembro",
                   "itens": ["Nexo: janela de Notificações…"] } ] }
  ```

- **Como a tela percebe:** ao abrir, lê o arquivo e guarda aquela versão como
  "a minha". Depois relê de 2 em 2 minutos e toda vez que a aba volta ao foco —
  esse segundo gatilho é o que pega o caso real, porque a tela fica minimizada
  e volta. Leitura com `cache:'no-store'` e `?t=` na URL, senão o navegador
  devolve a cópia velha e o aviso nunca aparece.
- **O que o Atualizar faz:** recarrega com `?v=<versão nova>` na URL, para o
  HTML vir da rede e não do cache do navegador.
- **O Depois é lembrado por versão:** fica guardado em `localStorage` qual
  versão foi dispensada; sai outra, o aviso volta.
- **Onde mora o código:** `js/versao.js` + `js/versao.css`, no molde de
  `js/inativos.js` — módulo compartilhado, `Versao.instalar({...})` em cada
  tela. Repetir o aviso em seis telas seria seis lugares para esquecer de
  ajustar.
- **Quem escreve as novidades:** eu, no mesmo commit da mudança, em linguagem
  de quem usa a tela — não a mensagem do commit.

## Não faz parte

- Não vale para as telas dos vendedores (Showroom, Repasses, Catálogo). Se um
  dia valer, o texto das novidades precisa ser escrito para eles.
- Não força atualização, não tem contagem regressiva e não bloqueia nada.
- Não mexe no service worker nem no Worker da Cloudflare.

## O que seria um fracasso

- O aviso subir no meio de um cancelamento e fazer alguém perder o que digitou.
- Aparecer toda hora pela mesma versão, virando ruído que se fecha no reflexo.
- A pessoa clicar em Atualizar e continuar na versão velha.
