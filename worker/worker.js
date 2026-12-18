export default {
  async fetch(request, env, ctx) {
    // ── CORS: lista de origens permitidas ────────────────────────────────────
    // Adicione aqui qualquer outro domínio que vá consumir o Worker (catálogo, admin, etc)
    const ALLOWED_ORIGINS = [
      "https://cms-representacoes.github.io",
      "https://marcosrep-cms.workers.dev",
      "http://localhost:3000",
      "http://127.0.0.1:5500",
      // O ambiente serve dois repositórios em portas diferentes: a 5500 é o
      // apps-oly e a 5504 é o apps-oly-v2 (Detalhada, RFV, catálogo). Sem a
      // 5504 aqui, tudo que grava a partir dessas telas morre num "Failed to
      // fetch" que não diz o motivo.
      "http://127.0.0.1:5504",
      "http://localhost:5500",
      "http://localhost:5504"
    ];
    const origin = request.headers.get("Origin") || "";
    const isAllowedOrigin = ALLOWED_ORIGINS.includes(origin);
    const corsHeaders = {
      "Access-Control-Allow-Origin": isAllowedOrigin ? origin : ALLOWED_ORIGINS[0],
      "Vary": "Origin",
      "Access-Control-Allow-Headers": "Content-Type, X-Admin-Token, If-None-Match",
      "Access-Control-Expose-Headers": "ETag",
      "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, PATCH, OPTIONS",
      "Content-Type": "application/json; charset=utf-8"
    };

    // ── ACTIONS QUE EXIGEM AUTENTICAÇÃO (writes) ────────────────────────────
    const WRITE_ACTIONS = new Set([
      "save",
      "saveDispo",
      "saveProdutos",
      "uploadImagem",
      "saveImagensHistorico",
      "saveDisponibilidades",
      "saveOcultosDisp",
      "saveOcultos",
      "saveCategoryImage",
      "saveHeroImage",
      "saveTabelaEspecial",
      "saveStatus",
      "setStatusVitrine",
      "saveCarteira",
      "saveAcaoCarteira",
      "saveClientesCadastrados",
      "liberarCliente",
      "cancelarLiberacao",
      "descartarPedidoBloqueado",
      "reenviarPedidoBloqueado",
      "decidirInativo",
      "sincronizarInativosNaFila",
      "devolverLinhasAFila",
      "saveFaturados",
      "saveRateio",
      "saveCampanhas",
      "saveCancelamentosDispo",
      "resolverMatrizPendente",
      "cadastrarMatrizItem",
      "deleteMatrizItens",
      "limparHistoricoMatriz",
      "uploadMatrizImagem",
      "clearPedidosHistorico",
      "deletePedidosHistorico",
      "tsBuscarImagens",
      "tsFicha",
      "tsFichas",
      "uacFicha",
      "uacFichas",
      "tsDiagnostico",
      "tsInspecionarLogin",
      "saveExclusivos",
      "addAmostras",
      "updateAmostra",
      "removeAmostra",
      "tsPreviaImagem",
      "venderAmostra",
      "venderAmostras",
      "saveAmostrasConfig",
      "removeAmostras",
      "desfazerVendaAmostra",
      "salvarImagemCatalogo",
      "anexarComprovante",
      "verComprovante",
      "removerComprovante"
    ]);

    function requireAdmin(action) {
      // Só exige token em writes
      if (!WRITE_ACTIONS.has(action)) return null;
      // Se não houver token configurado no Worker, registra aviso mas libera (modo de transição)
      if (!env.ADMIN_TOKEN) {
        console.warn("[SECURITY] ADMIN_TOKEN não configurado — write liberado em modo legado:", action);
        return null;
      }
      const provided = request.headers.get("X-Admin-Token") || "";
      if (provided !== env.ADMIN_TOKEN) {
        return new Response(
          JSON.stringify({ success: false, error: "Não autorizado" }),
          { status: 401, headers: corsHeaders }
        );
      }
      return null;
    }

    // Versão por método HTTP — DESATIVADA: vendedor precisa criar/editar pedidos
    // sem login (POST/PUT/DELETE liberados). A proteção fica nas actions de write
    // do PATCH (saveDisponibilidades, uploadImagem, etc).

    const githubHeaders = {
      Authorization: `Bearer ${env.GITHUB_TOKEN}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "repasse-worker"
    };

    // Defesa contra espaço invisível colado nas variáveis de ambiente da Cloudflare
    // (já causou 404 silencioso antes em GITHUB_BRANCH — agora protegido pra sempre).
    env.GITHUB_OWNER = String(env.GITHUB_OWNER || "").trim();
    env.GITHUB_REPO  = String(env.GITHUB_REPO  || "").trim();
    if (env.GITHUB_IMG_REPO) env.GITHUB_IMG_REPO = String(env.GITHUB_IMG_REPO).trim();

    const GITHUB_PEDIDOS       = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/data/pedidos.json`;
    const GITHUB_DESM          = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/data/desmembramentos.json`;
    const GITHUB_OCULTOS       = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/data/ocultos.json`;
    const GITHUB_DISPO         = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/data/dispo.json`;
    const GITHUB_PRODUTOS      = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/data/produtos.json`;
    const GITHUB_DISPONIB      = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/data/disponibilidades.json`;
    const GITHUB_OCULTOS_DISP  = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/data/ocultos_disponibilidades.json`;
    const GITHUB_TABELA_ESP    = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/data/tabela_especial.json`;
    // Produtos de canal exclusivo (DTC / ML) — NÃO vão para a vitrine.
    // Mapa { "ARTIGO|COR": "DTC" | "ML" | "DTC+ML" }
    const GITHUB_EXCLUSIVOS    = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/data/exclusivos.json`;
    const GITHUB_LINKS         = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/data/links_compartilhados.json`;
    const GITHUB_IMG_HIST      = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/data/disponibilidades_imagens.json`;
    const GITHUB_STATUS        = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/data/app_status.json`;

    /* ── Trava de entrada de pedidos ────────────────────────────────
       Decide se um pedido pode nascer, conforme o que esta pausado.
       Sao duas travas independentes:
         status.paused     -> repasse do dia a dia (campo historico, e o
                              que a vitrine antiga de Repasses le)
         status.pausedGtm  -> bolsao da colecao (GTM - 1S27)
       O item diz de que estoque saiu no campo `colecao`, gravado desde
       19/11/2026. Item sem esse campo e repasse comum, que e o que ele
       sempre foi.
       Sacola MISTA com so um lado pausado e recusada inteira: gravar a
       metade liberada faria o vendedor achar que mandou tudo. */
    /* Cliente inativo no EBM nao entra pedido (04/12/2026).

       Tres estados, nao dois: ATIVO passa, INATIVO barra, e quem NAO ESTA
       no cadastro tambem passa. Esse terceiro caso e de verdade - hoje seis
       pedidos vivos sao de codigos que o relatorio do EBM nao tem, um deles
       o 3068598000022290 do lote 71. Barrar por falta de dado seria segurar
       cliente bom, e o vendedor nao teria como saber a diferenca.

       O cadastro e de uma vez por dia: a liberacao na mao e a valvula para
       o cliente que voltou hoje. Ela anota qual cadastro viu, e por isso
       expira sozinha quando o robo publica o do dia seguinte. */
    function clienteBarradoPorInativo(pedido, cadastro, liberados) {
      const cod = String((pedido && pedido.clienteCodigo) || "").trim();
      if (!cod) return null;
      const mapa = (cadastro && typeof cadastro === "object") ? cadastro.clientes : null;
      if (!mapa || typeof mapa !== "object") return null;
      const ficha = mapa[cod];
      if (!ficha) return null;              // fora do cadastro: passa
      if (ficha.ativo !== false) return null;
      const selo = String((cadastro && cadastro.atualizadoEm) || "");
      const lista = (liberados && Array.isArray(liberados.clientes)) ? liberados.clientes : [];
      const liberado = lista.some(l => l && String(l.codigo || "").trim() === cod
                                    && String(l.cadastroEm || "") === selo);
      if (liberado) return null;
      return {
        codigo: cod,
        nome: String(ficha.razao || ficha.nome || (pedido && pedido.clienteNome) || "").trim()
      };
    }

    function pedidoBarradoPelaPausa(pedido, status) {
      const st = (status && typeof status === "object") ? status : {};
      if (!st.paused && !st.pausedGtm) return null;
      const itens = Array.isArray(pedido && pedido.items) ? pedido.items : [];
      const ehGtm = (it) => String((it && it.colecao) || "").trim().toUpperCase() === "1S27";
      const temGtm = itens.some(ehGtm);
      // pedido sem itens, ou com item sem colecao: repasse comum
      const temRepasse = !itens.length || itens.some((it) => !ehGtm(it));
      const barraRepasse = temRepasse && !!st.paused;
      const barraGtm = temGtm && !!st.pausedGtm;
      if (!barraRepasse && !barraGtm) return null;
      const recado = String(st.message || "").trim();
      // Sacola mista, um lado so pausado: o vendedor precisa saber o que
      // tirar da sacola, nao so que "esta pausado".
      if (temGtm && temRepasse && !(st.paused && st.pausedGtm)) {
        return st.pausedGtm
          ? "O bolsão da coleção (GTM - 1S27) está pausado. Tire esses itens da sacola para enviar o resto."
          : "O repasse do dia a dia está pausado. Tire esses itens da sacola para enviar o bolsão da coleção.";
      }
      if (recado) return recado;
      if (barraGtm && !barraRepasse) return "O bolsão da coleção (GTM - 1S27) está pausado no momento.";
      return "A entrada de pedidos está pausada no momento.";
    }
    // Ficha técnica vinda do Trade Squash: { "ARTIGO|COR": {...} }
    const GITHUB_FICHAS        = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/data/fichas.json`;
    const GITHUB_RATEIO        = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/data/rateio.json`;
    // Campanhas de incentivo: prêmio por par repassado, por produto e período
    const GITHUB_CAMPANHAS     = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/data/campanhas.json`;
    // Cancelamentos de lote da DISPO: o que a fábrica tirou, e quando
    const GITHUB_CANC_DISPO    = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/data/cancelamentos-dispo.json`;
    // Estoque de amostras fora de linha (Catálogo de Amostras)
    const GITHUB_AMOSTRAS      = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/data/amostras/estoque.json`;
    // WhatsApp e nome de quem atende a loja do cliente (o link fica sem eles)
    const GITHUB_AMOSTRAS_CONFIG = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/data/amostras/config.json`;
    const GITHUB_AMOSTRAS_VENDAS = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/data/amostras/vendas.json`;
    // cores em linha (1S27 do Catálogo Digital), geradas pelo amostras/gerar_banco.py
    const GITHUB_AMOSTRAS_LINHA = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/data/amostras/em-linha.json`;
    const GITHUB_PREPOSTOS     =`https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/data/prepostos.json`;
    // Histórico de pedidos do Catálogo Digital — 1 arquivo por comissionista
    const GITHUB_CAT_HIST_BASE = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/data/catalogo-historico`;
    // Rascunhos de pedido do Catálogo Digital — 1 arquivo por comissionista
    const GITHUB_CAT_RASC_BASE = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/data/catalogo-rascunhos`;
    // Imagens das categorias da home do Catálogo Digital
    const GITHUB_CAT_IMG_BASE  = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/imagens_olympikus/categorias`;
    const GITHUB_HERO_IMG_BASE = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/imagens_olympikus/hero`;
    // Listagem de clientes — 1 arquivo por vendedor (código)
    const GITHUB_CLIENTES_BASE = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/data/clientes`;
    // Desejos do vendedor (watchlist de produtos)
    const GITHUB_DESEJOS_BASE = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/data/desejos`;
    // Status da vitrine (pausada / ativa)
    const GITHUB_VITRINE_STATUS = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/data/vitrine_status.json`;
    // Análise de Giro — o que o cliente marcou para cancelar, 1 arquivo por
    // cliente: { itens: [...], atualizadoEm, por }
    const GITHUB_GIRO_CORTES = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/data/giro-cortes`;
    // Carteira CMS — pedidos importados + ações dos vendedores
    const GITHUB_CARTEIRA       = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/data/carteira-cms.json`;
    // Carteira CMS — apenas as AÇÕES (arquivo pequeno: { acoes: { chave: {acao, repasse} } })
    const GITHUB_CARTEIRA_ACOES = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/data/carteira-cms-acoes.json`;
    // Carteira CMS — clientes cadastrados manualmente (sem compra): { clientes: { cod: {codigo,razao,nomeFantasia,porta} } }
    const GITHUB_CLIENTES = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/data/carteira-cms-clientes.json`;
    // Carteira CMS — histórico de faturados: { faturados: { cod: { artigo: {desc, cores:{cor:pares}} } } }
    const GITHUB_FATURADOS = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/data/carteira-cms-faturados.json`;
    const GITHUB_PERFORMANCE = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/data/performance.json`;
    // Relatório RFV (Recência · Frequência · Valor) — dados publicados
    const GITHUB_RFV = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/data/rfv.json`;
    // Resumo por líder (tier e classificação ABC), que a tela do RFV manda
    // pronto, e a base de clientes montada a partir dele.
    const GITHUB_RFV_LIDERES = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/data/rfv-lideres.json`;
    const GITHUB_CLI_RESUMO = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/data/clientes-base.json`;
    // Cadastro vindo do EBM (robo CMS_CLIENTES): quem existe, de quem e,
    // e - o que nenhuma outra base nossa sabe - se o cliente esta ATIVO.
    const GITHUB_CLIENTES_EBM = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/data/clientes-ebm.json`;
    // Clientes que o escritorio liberou na mao, por estarem inativos no
    // cadastro de ontem mas resolvidos hoje. A liberacao guarda qual
    // cadastro ela viu: publicado um novo, ela cai sozinha.
    const GITHUB_CLIENTES_LIBERADOS = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/data/clientes-liberados.json`;
    // Pedidos que a trava recusou. Nao e lixo: e a fila do que o
    // escritorio precisa resolver com a fabrica ou com o cliente.
    const GITHUB_PEDIDOS_BLOQUEADOS = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/data/pedidos-bloqueados.json`;
    /* O que o escritorio decidiu sobre cada pedido parado por cliente inativo:
       aguardar (e ate quando lembrar de novo), devolver o saldo a vitrine ou
       resolvido por fora. So a DECISAO mora aqui - o pedido continua no lugar
       dele, e a lista de parados e calculada na hora. */
    const GITHUB_INATIVOS_DECISOES = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/data/inativos-decisoes.json`;
    const GITHUB_CLI_GTM = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/data/clientes-gtm.json`;
    // Estoque Virtual — Matriz Esportes (lojas + itens reportados por cada loja + pendentes de cadastro)
    const GITHUB_MATRIZ = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/data/matriz_estoque.json`;
    // Detalhada por preposto — base publicada pelo script diário (CMS_DETALHADA_GERAL)
    // e pela tela de admin do app. O resumo fica num arquivo à parte: assim o app
    // pergunta "mudou?" gastando alguns bytes, em vez de baixar 3 MB a cada abertura.
    const GITHUB_DETALHADA      = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/data/detalhada.json`;
    const GITHUB_DETALHADA_INFO = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/data/detalhada-info.json`;
    const GITHUB_CLI_FANTASIA   = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/data/clientes-fantasia.json`;
    // Carteira em aberto por cliente, derivada da detalhada na publicação
    // diária. Existe para a tela de repasse poder avisar "esse cliente já tem
    // esse par chegando" sem baixar os 5 MB da base: aqui são ~700 KB, e só o
    // que serve para essa conferência.
    const GITHUB_CARTEIRA_ABERTA = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/data/carteira-aberta.json`;
    // Grade da carteira CORRE — planilha importada pela tela de admin da
    // Detalhada. Não é diária: entra quando a CMS resolve atualizar. Guarda a
    // planilha inteira (todas as colunas), porque o envio à fábrica vai
    // precisar de endereço, campanha e condição de pagamento — hoje a tela
    // do vendedor usa só a grade. Mesmo par de arquivos da detalhada: o
    // resumo à parte evita baixar 1 MB só para perguntar "mudou?".
    const GITHUB_GRADE_CORRE      = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/data/grade-corre.json`;
    const GITHUB_GRADE_CORRE_INFO = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/data/grade-corre-info.json`;
    // Segunda família de grade: tudo que não é CORRE (tênis e chinelo, Oly e
    // UA). Arquivo separado de propósito — cada importação substitui só a sua
    // família, e uma não tem como apagar a outra por engano.
    const GITHUB_GRADE_GERAL      = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/data/grade-geral.json`;
    const GITHUB_GRADE_GERAL_INFO = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/data/grade-geral-info.json`;
    // Clientes sem compra (CMS PASS): o lote que a gestão comercial manda,
    // já filtrado pelo scripts/montar_lote_sem_compra.py, e as respostas dos
    // vendedores. respostas.json é SÓ INSERÇÃO: nenhuma ação deste worker
    // edita ou apaga uma linha dele — vale a mais recente de cada cliente.
    const GITHUB_SC_LOTE      = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/data/sem-compra/lote.json`;
    const GITHUB_SC_RESPOSTAS = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/data/sem-compra/respostas.json`;
    // Aviso de cliente inativo com pedido para faturar: cada vez que o
    // vendedor ve e cada "ja estou resolvendo" e uma LINHA NOVA aqui.
    // Nada se edita nem se apaga - vale a mais recente de cada cliente,
    // e o escritorio cobra por ela.
    const GITHUB_ALERTA_REGISTROS = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/data/alerta-carteira/registros.json`;
    const GRADE_ARQ = {
      corre: { base: GITHUB_GRADE_CORRE, info: GITHUB_GRADE_CORRE_INFO },
      geral: { base: GITHUB_GRADE_GERAL, info: GITHUB_GRADE_GERAL_INFO }
    };
    // Repositório onde ficam as imagens de produto (pode ser diferente do repo de dados)
    const GITHUB_IMG_REPO = env.GITHUB_IMG_REPO || "apps-oly-v2";
    // Painel de TV — os dois arquivos vivem no repo do painel (apps-oly-v2),
    // porque a TV os lê pelo GitHub Pages, com caminho relativo.
    //   tv_data.json          o que a TV mostra (alguns KB)
    //   tv_gci_registry.json  as encomendas já conhecidas, para saber quais são novas
    const GITHUB_TV_REPO = env.GITHUB_TV_REPO || GITHUB_IMG_REPO;
    const GITHUB_TV_DATA = `https://api.github.com/repos/${env.GITHUB_OWNER}/${GITHUB_TV_REPO}/contents/data/tv_data.json`;
    const GITHUB_TV_REG  = `https://api.github.com/repos/${env.GITHUB_OWNER}/${GITHUB_TV_REPO}/contents/data/tv_gci_registry.json`;

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    // ── LOGIN DO PORTAL E A PONTE DO ESCRITÓRIO (16/12/2026) ─────────────────
    // O portal confere a senha na tela; aqui ele troca código + senha por uma chave assinada
    // (código.validade.assinatura), que o Nexo manda junto. A ponte é o serviço de boletos/DAE/PDF/
    // disponível que roda no computador do escritório: um túnel da Cloudflare chega nele, a ponte
    // avisa o endereço (que muda a cada vez que liga) e aqui ele é guardado no KV. O Nexo pede em
    // /ponte/<caminho>?t=<chave>; o worker confere a chave e repassa com a senha da ponte
    // (PONTE_SEGREDO), que nunca sai daqui. As senhas do portal são as mesmas da tela (decisão dele,
    // 16/12/2026); PORTAL_SENHAS (JSON {"código":"senha"}) troca qualquer uma sem mexer no código.
    const PORTAL_LOGINS = { "114611": "JORGE", "109839": "MARIANA", "1333497": "RAFAEL", "25471": "WILLAME",
      "25745": "LEANDRO", "4322318": "CHRISTIAN LUCAS", "25846": "CMS", "3616654": "MARCOS (DEV)" };
    const PORTAL_DIAS = 15;
    const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    async function assinar(txt) {
      const chave = env.SESSAO_SEGREDO || env.PONTE_SEGREDO || env.GITHUB_TOKEN || "";
      const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(chave), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
      return b64u(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(txt)));
    }
    // A chave do login → { codigo, nome } ou null.
    async function quemPelaChave(chave) {
      const [codigo, validade, assin] = String(chave || "").split(".");
      if (!codigo || !validade || !assin || !PORTAL_LOGINS[codigo] || Number(validade) < Date.now()) return null;
      return (await assinar(`${codigo}.${validade}`)) === assin ? { codigo, nome: PORTAL_LOGINS[codigo] } : null;
    }
    const urlReq = new URL(request.url);
    const caminhoReq = urlReq.pathname.replace(/\/+$/, "");
    const jsonResp = (o, st = 200) => new Response(JSON.stringify(o), { status: st, headers: corsHeaders });
    if (caminhoReq === "/login" && request.method === "POST") {
      let b = {}; try { b = await request.json(); } catch (_) {}
      const codigo = String(b.codigo || "").trim(), senha = String(b.senha || "").trim();
      let especiais = { "25846": "300269", "3616654": "104464" };
      try { especiais = { ...especiais, ...JSON.parse(env.PORTAL_SENHAS || "{}") }; } catch (_) {}
      if (!PORTAL_LOGINS[codigo] || senha !== (especiais[codigo] || codigo)) return jsonResp({ ok: false, erro: "Código ou senha não conferem." }, 401);
      const validade = Date.now() + PORTAL_DIAS * 864e5;
      return jsonResp({ ok: true, chave: `${codigo}.${validade}.${await assinar(`${codigo}.${validade}`)}`, nome: PORTAL_LOGINS[codigo] });
    }
    if (caminhoReq.startsWith("/ponte/")) {
      const sub = caminhoReq.slice("/ponte".length);
      if (!env.SACOLAS) return jsonResp({ ok: false, erro: "Armazenamento nao configurado." }, 501);
      // A ponte avisa onde está (só com a senha da ponte; o endereço tem de ser um túnel da Cloudflare).
      if (sub === "/registrar" && request.method === "POST") {
        if (!env.PONTE_SEGREDO || request.headers.get("X-Ponte-Segredo") !== env.PONTE_SEGREDO) return jsonResp({ ok: false, erro: "nao autorizado" }, 401);
        let b = {}; try { b = await request.json(); } catch (_) {}
        const url = String(b.url || "");
        if (!/^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/.test(url)) return jsonResp({ ok: false, erro: "endereco invalido" }, 400);
        const atual = await env.SACOLAS.get("ponte:url", { type: "json" });
        // O KV grátis tem cota de gravação: só grava se mudou ou a cada hora.
        if (!atual || atual.url !== url || Date.now() - (atual.em || 0) > 3600e3) await env.SACOLAS.put("ponte:url", JSON.stringify({ url, em: Date.now() }));
        return jsonResp({ ok: true });
      }
      const quem = await quemPelaChave(urlReq.searchParams.get("t"));
      if (!quem) return jsonResp({ ok: false, codigo: "login", erro: "Entre de novo no portal para usar o computador do escritório por aqui." }, 401);
      if (!["/ping", "/arquivo", "/resultado", "/boletos", "/pedido", "/dae", "/disponivel"].includes(sub)) return jsonResp({ ok: false, erro: "caminho desconhecido" }, 404);
      const reg = await env.SACOLAS.get("ponte:url", { type: "json" });
      const fora = { ok: false, codigo: "fora", erro: "O computador do escritório não respondeu. Ele precisa estar ligado." };
      if (!reg || !reg.url || !env.PONTE_SEGREDO) return jsonResp(fora, 503);
      const q = new URLSearchParams(urlReq.search); q.delete("t");
      try {
        const r = await fetch(reg.url + sub + (q.toString() ? "?" + q : ""), {
          method: request.method === "POST" ? "POST" : "GET",
          headers: { "Content-Type": "application/json", "X-Ponte-Segredo": env.PONTE_SEGREDO, "X-Ponte-Quem": `${quem.codigo} ${quem.nome}` },
          body: request.method === "POST" ? await request.text() : undefined,
          signal: AbortSignal.timeout(60000),
        });
        if (r.status >= 500 || r.status === 401) return jsonResp(fora, 503);
        const h = { ...corsHeaders, "Content-Type": r.headers.get("Content-Type") || "application/json; charset=utf-8" };
        const disp = r.headers.get("Content-Disposition"); if (disp) h["Content-Disposition"] = disp;
        return new Response(r.body, { status: r.status, headers: h });
      } catch (e) {
        return jsonResp(fora, 503);
      }
    }

    // ── HELPERS ──────────────────────────────────────────────────────────────

    // Decodifica Base64 (suporta UTF-8 corretamente)
    function decodeB64(b64) {
      const clean = String(b64 || "").replace(/\s/g, "");
      if (!clean) return "";
      const bin = atob(clean);
      // Converte binário → UTF-8
      const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
      return new TextDecoder("utf-8").decode(bytes);
    }

    /** Devolve o arquivo do GitHub como veio, sem abrir.
     *
     *  A base da Detalhada tem 3,7 MB. Lendo pelo getFile(), cada pedido
     *  decodificava ~5 MB de base64 caractere a caractere, fazia JSON.parse
     *  e JSON.stringify de novo — três passadas no arquivo inteiro. Isso
     *  estourava o limite de CPU do Cloudflare e uma em cada cinco respostas
     *  voltava 503 ("Worker exceeded resource limits"), jogando o app na
     *  cópia de reserva, que vive atrasada. Pedindo o formato cru e
     *  devolvendo o corpo em fluxo, o worker não toca no conteúdo. */
    async function streamFile(url) {
      const res = await fetch(url, {
        headers: { ...githubHeaders, Accept: "application/vnd.github.raw" }
      });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`GET cru GitHub falhou (${res.status})`);
      return res;
    }

    async function getFile(url) {
      const res = await fetch(url, { headers: githubHeaders });
      if (res.status === 404) return { content: null, sha: null };
      if (!res.ok) throw new Error(`GET GitHub falhou (${res.status}): ${await res.text()}`);
      const data = await res.json();
      const sha = data.sha;

      let rawText = "";
      // A Contents API só retorna 'content' em Base64 para arquivos até 1 MB.
      // Acima disso, 'content' vem vazio e precisamos buscar o blob pela git_url.
      if (data.content && data.content.trim() !== "") {
        rawText = decodeB64(data.content);
      } else if (data.git_url) {
        // Arquivo grande (> 1 MB): busca o blob diretamente (sem limite de tamanho)
        const blobRes = await fetch(data.git_url, { headers: githubHeaders });
        if (!blobRes.ok) {
          throw new Error(`GET blob GitHub falhou (${blobRes.status}): ${await blobRes.text()}`);
        }
        const blob = await blobRes.json();
        rawText = decodeB64(blob.content);
      } else if (data.download_url) {
        // Fallback final: baixa o conteúdo cru
        const dlRes = await fetch(data.download_url, { headers: githubHeaders });
        if (!dlRes.ok) {
          throw new Error(`GET download GitHub falhou (${dlRes.status})`);
        }
        rawText = await dlRes.text();
      } else {
        throw new Error("GET GitHub: não foi possível obter o conteúdo do arquivo.");
      }

      let parsed;
      try {
        parsed = JSON.parse(rawText);
      } catch (e) {
        // JSON inválido NÃO deve ser tratado como "arquivo vazio" —
        // isso protegeria contra sobrescrever dados bons com lista vazia.
        throw new Error(`JSON inválido no arquivo: ${e.message}`);
      }
      return { content: parsed, sha, raw: rawText };
    }

    // Repassa o arquivo CRU, sem JSON.parse e sem re-serializar.
    // Ler os ~550 KB de pedidos.json, decodificar de base64, parsear e
    // stringificar de volta estourava o limite de CPU do worker: a Cloudflare
    // matava a requisicao com erro 1102 e derrubava vendedor e admin em
    // horario de movimento. O media type "raw" entrega o arquivo direto,
    // entao o corpo so atravessa — custo de CPU praticamente zero.
    // pedidos.json passa de 900 KB e cada vitrine aberta pede o arquivo a cada
    // minuto para saber o que esgotou. Com a marca da versao (ETag) devolvida
    // aqui e reenviada pelo app, quase sempre a resposta e 304 sem corpo: o
    // app so baixa o arquivo quando alguem fez um pedido de verdade.
    async function streamFile(url, vazio = "[]", usarMarca = false) {
      const { owner, repo, path } = parseRepoUrl(url);
      const branch = env.GITHUB_BRANCH || "main";
      const rawUrl = `https://api.github.com/repos/${owner}/${repo}/contents/${path}?ref=${encodeURIComponent(branch)}`;
      const marca = usarMarca ? request.headers.get("If-None-Match") : null;
      const res = await fetch(rawUrl, {
        headers: {
          ...githubHeaders,
          Accept: "application/vnd.github.raw",
          ...(marca ? { "If-None-Match": marca } : {})
        }
      });
      if (res.status === 304) {
        return new Response(null, { status: 304, headers: { ...corsHeaders, ETag: marca } });
      }
      if (res.status === 404) {
        return new Response(vazio, { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      if (!res.ok) throw new Error(`GET raw falhou (${res.status}): ${await res.text()}`);
      const etag = res.headers.get("ETag");
      return new Response(res.body, {
        status: 200,
        headers: {
          ...corsHeaders,
          "Content-Type": "application/json",
          ...(etag ? { ETag: etag } : {})
        }
      });
    }

    // ── Git Data API: cria/atualiza um arquivo via blob+tree+commit ─────────
    // Substitui a Contents API simples (PUT /contents/{path}), que falha com
    // 404/erro em arquivos que passam de ~1MB depois de codificados em Base64.
    // A Git Data API não tem esse limite prático de tamanho.
    function parseRepoUrl(url) {
      const m = url.match(/^https:\/\/api\.github\.com\/repos\/([^/]+)\/([^/]+)\/contents\/(.+)$/);
      if (!m) throw new Error(`URL de repositório inesperada: ${url}`);
      return { owner: m[1].trim(), repo: m[2].trim(), path: m[3].trim() };
    }

    // Converte texto -> base64 sem criar copias gigantes da string.
    // O caminho antigo, btoa(unescape(encodeURIComponent(s))), fazia TRES
    // copias do conteudo inteiro antes de codificar. Numa base de 3 MB isso
    // estourava o limite de memoria do worker: a Cloudflare matava a
    // requisicao com um erro DELA, que nao carrega os cabecalhos de CORS -
    // e o navegador reportava "Failed to fetch", escondendo a causa real.
    function textoParaBase64(texto) {
      const bytes = new TextEncoder().encode(texto);
      let bin = "";
      for (let i = 0; i < bytes.length; i += 0x8000) {
        bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      }
      return btoa(bin);
    }

    async function gitCreateBlob(owner, repo, contentStr) {
      const res = await fetch(`https://api.github.com/repos/${owner}/${repo}/git/blobs`, {
        method: "POST",
        headers: { ...githubHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({ content: textoParaBase64(contentStr), encoding: "base64" })
      });
      if (!res.ok) throw new Error(`Git blob falhou (${res.status}): ${await res.text()}`);
      const data = await res.json();
      return data.sha;
    }

    // Para conteúdo binário que JÁ vem em base64 (ex: imagens) — sem re-codificar como texto.
    async function gitCreateBlobFromBase64(owner, repo, base64Content) {
      const res = await fetch(`https://api.github.com/repos/${owner}/${repo}/git/blobs`, {
        method: "POST",
        headers: { ...githubHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({ content: base64Content, encoding: "base64" })
      });
      if (!res.ok) throw new Error(`Git blob (binário) falhou (${res.status}): ${await res.text()}`);
      const data = await res.json();
      return data.sha;
    }

    // Passos 1-2 e 4-6 do commit via Git Data API, reutilizável tanto para texto quanto para
    // binário — recebe um blobSha já pronto em vez de criar o blob internamente.
    // O GitHub às vezes recusa o último passo (atualizar a ponta do branch) com
    // 500, ou com 409/422 quando outro commit entrou no meio (os robôs gravam o
    // dia todo). Nesses casos refaz a partir da ponta nova, até 3 vezes.
    async function gitCommitBlob(owner, repo, branch, path, blobSha, message) {
      let ultimo;
      for (let tentativa = 0; tentativa < 3; tentativa++) {
        try {
          return await gitCommitBlobUmaVez(owner, repo, branch, path, blobSha, message);
        } catch (e) {
          ultimo = e;
          if (!e || !e.repetir) throw e;
          await new Promise(r => setTimeout(r, 500 * (tentativa + 1)));
        }
      }
      throw ultimo;
    }

    async function gitCommitBlobUmaVez(owner, repo, branch, path, blobSha, message) {
      const cleanBranch = String(branch || "main").trim();
      const refUrl = `https://api.github.com/repos/${owner}/${repo}/git/ref/heads/${encodeURIComponent(cleanBranch)}`;
      const refRes = await fetch(refUrl, { headers: githubHeaders });
      if (!refRes.ok) throw new Error(`Git ref falhou (${refRes.status}) em ${refUrl}: ${await refRes.text()}`);
      const parentCommitSha = (await refRes.json()).object.sha;

      const commitRes = await fetch(`https://api.github.com/repos/${owner}/${repo}/git/commits/${parentCommitSha}`, { headers: githubHeaders });
      if (!commitRes.ok) throw new Error(`Git commit (get) falhou (${commitRes.status}): ${await commitRes.text()}`);
      const baseTreeSha = (await commitRes.json()).tree.sha;

      const treeRes = await fetch(`https://api.github.com/repos/${owner}/${repo}/git/trees`, {
        method: "POST",
        headers: { ...githubHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({ base_tree: baseTreeSha, tree: [{ path, mode: "100644", type: "blob", sha: blobSha }] })
      });
      if (!treeRes.ok) throw new Error(`Git tree falhou (${treeRes.status}): ${await treeRes.text()}`);
      const treeSha = (await treeRes.json()).sha;

      const newCommitRes = await fetch(`https://api.github.com/repos/${owner}/${repo}/git/commits`, {
        method: "POST",
        headers: { ...githubHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({ message, tree: treeSha, parents: [parentCommitSha] })
      });
      if (!newCommitRes.ok) {
        const erro = new Error(`Git commit (create) falhou (${newCommitRes.status}): ${await newCommitRes.text()}`);
        erro.repetir = newCommitRes.status >= 500;
        throw erro;
      }
      const newCommitSha = (await newCommitRes.json()).sha;

      const updateRefRes = await fetch(`https://api.github.com/repos/${owner}/${repo}/git/refs/heads/${encodeURIComponent(cleanBranch)}`, {
        method: "PATCH",
        headers: { ...githubHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({ sha: newCommitSha })
      });
      if (!updateRefRes.ok) {
        const erro = new Error(`Git ref (update) falhou (${updateRefRes.status}): ${await updateRefRes.text()}`);
        erro.repetir = updateRefRes.status === 409 || updateRefRes.status === 422 || updateRefRes.status >= 500;
        throw erro;
      }
      return newCommitSha;
    }

    // Vários arquivos num commit só: ou entram todos, ou nenhum.
    // arquivos: [{ path, conteudo }] (conteudo já em texto). Repete como o gitCommitBlob.
    async function gitCommitArquivos(owner, repo, branch, arquivos, message) {
      const blobs = [];
      for (const a of arquivos) blobs.push({ path: a.path, sha: await gitCreateBlob(owner, repo, a.conteudo) });
      const cleanBranch = String(branch || "main").trim();
      let ultimo;
      for (let tentativa = 0; tentativa < 3; tentativa++) {
        try {
          const refRes = await fetch(`https://api.github.com/repos/${owner}/${repo}/git/ref/heads/${encodeURIComponent(cleanBranch)}`, { headers: githubHeaders });
          if (!refRes.ok) throw new Error(`Git ref falhou (${refRes.status})`);
          const pai = (await refRes.json()).object.sha;
          const cRes = await fetch(`https://api.github.com/repos/${owner}/${repo}/git/commits/${pai}`, { headers: githubHeaders });
          if (!cRes.ok) throw new Error(`Git commit (get) falhou (${cRes.status})`);
          const base = (await cRes.json()).tree.sha;
          const tRes = await fetch(`https://api.github.com/repos/${owner}/${repo}/git/trees`, {
            method: "POST", headers: { ...githubHeaders, "Content-Type": "application/json" },
            body: JSON.stringify({ base_tree: base, tree: blobs.map(b => ({ path: b.path, mode: "100644", type: "blob", sha: b.sha })) })
          });
          if (!tRes.ok) throw new Error(`Git tree falhou (${tRes.status})`);
          const nRes = await fetch(`https://api.github.com/repos/${owner}/${repo}/git/commits`, {
            method: "POST", headers: { ...githubHeaders, "Content-Type": "application/json" },
            body: JSON.stringify({ message, tree: (await tRes.json()).sha, parents: [pai] })
          });
          if (!nRes.ok) { const e = new Error(`Git commit (create) falhou (${nRes.status})`); e.repetir = nRes.status >= 500; throw e; }
          const novo = (await nRes.json()).sha;
          const uRes = await fetch(`https://api.github.com/repos/${owner}/${repo}/git/refs/heads/${encodeURIComponent(cleanBranch)}`, {
            method: "PATCH", headers: { ...githubHeaders, "Content-Type": "application/json" }, body: JSON.stringify({ sha: novo })
          });
          if (!uRes.ok) { const e = new Error(`Git ref (update) falhou (${uRes.status})`); e.repetir = uRes.status === 409 || uRes.status === 422 || uRes.status >= 500; throw e; }
          return novo;
        } catch (e) {
          ultimo = e;
          if (!e || !e.repetir) throw e;
          await new Promise(r => setTimeout(r, 500 * (tentativa + 1)));
        }
      }
      throw ultimo;
    }

    async function gitCommitFile(owner, repo, branch, path, contentStr, message) {
      const blobSha = await gitCreateBlob(owner, repo, contentStr);
      return gitCommitBlob(owner, repo, branch, path, blobSha, message);
    }

    // ── Cópia no Supabase (migração) ──────────────────────────────────────
    // Depois de gravar no GitHub, o mesmo conteúdo vai para o banco, em
    // segundo plano (ctx.waitUntil): quem salvou não espera, e se o banco
    // falhar o GitHub já gravou — a cópia da noite acerta o que faltar.
    // Sem SUPABASE_URL e SUPABASE_SECRETA nas variáveis do Worker, não faz nada.
    function espelhar(caminho, conteudo) {
      if (!env.SUPABASE_URL || !env.SUPABASE_SECRETA) return;
      const envio = fetch(`${String(env.SUPABASE_URL).trim()}/rest/v1/rpc/receber_arquivo`, {
        method: "POST",
        headers: { apikey: String(env.SUPABASE_SECRETA).trim(), "Content-Type": "application/json",
                   "Content-Profile": "sistema" },
        body: JSON.stringify({ caminho, conteudo })
      }).then(async r => {
        const resp = await r.text();
        if (!r.ok || resp.includes("erro")) console.warn("[supabase]", caminho, r.status, resp.slice(0, 200));
      }).catch(e => console.warn("[supabase]", caminho, String(e)));
      if (ctx && ctx.waitUntil) ctx.waitUntil(envio);
    }

    async function saveFile(url, content, sha, message, compacto = false) {
      const { owner, repo, path } = parseRepoUrl(url);
      const branch = env.GITHUB_BRANCH || "main";

      // Backup: salva snapshot antes de sobrescrever (só para arquivos principais)
      const isMainFile = [GITHUB_PEDIDOS, GITHUB_DISPO, GITHUB_PRODUTOS].includes(url);
      if (isMainFile && sha) {
        try {
          const backupPath = path.replace("data/", "data/backups/").replace(".json", `_backup_${new Date().toISOString().slice(0,10)}.json`);
          const backupUrl = `https://api.github.com/repos/${owner}/${repo}/contents/${backupPath}`;
          // Verifica se backup do dia já existe
          const existingBackup = await fetch(backupUrl, { headers: githubHeaders });
          if (existingBackup.status === 404) {
            // Lê o conteúdo atual (getFile já lida com arquivos > 1 MB)
            const cur = await getFile(url);
            if (cur && cur.raw) {
              await gitCommitFile(owner, repo, branch, backupPath, cur.raw, `backup: ${message}`);
            }
          }
        } catch (_) { /* não bloqueia a escrita principal se backup falhar */ }
      }

      // compacto = sem indentacao. Só a detalhada usa: são 3 MB que a
      // indentacao de 2 espacos transformava em 9 MB antes do base64.
      // Os demais arquivos continuam legiveis no diff do GitHub.
      const jsonStr = compacto ? JSON.stringify(content) : JSON.stringify(content, null, 2);
      await gitCommitFile(owner, repo, branch, path, jsonStr, message);
      espelhar(`${repo}/${path}`, content);
      return { success: true };
    }

    // Atalhos para pedidos
    async function getPedidos() { return getFile(GITHUB_PEDIDOS); }
    async function savePedidos(list, sha, msg = "update pedidos") {
      /* COMPACTO (19/11/2026). Cada pedido novo relê o arquivo inteiro,
         acrescenta um item e serializa tudo de volta - a mesma operacao que
         derrubava o getDispo com erro 1102 (CPU) quando o dispo.json tinha
         0,68 MB. O pedidos.json estava em 2,24 MB com indentacao de 2
         espacos; sem ela cai para 1,32 MB (38% menos), e o GTM 1S27 acabou
         de abrir para os prepostos, o que vai aumentar o ritmo. O preco e o
         diff do GitHub ficar ilegivel - a Detalhada ja paga esse preco pelo
         mesmo motivo. */
      return saveFile(GITHUB_PEDIDOS, list, sha, msg, true);
    }

    // ── Retry para colisao de gravacao ────────────────────────────────────
    // O GitHub recusa o PATCH da branch quando outra gravacao entrou entre a
    // leitura e o commit (nao-fast-forward). Repetir SO o commit seria pior
    // que o erro: o conteudo veio de uma leitura velha e apagaria o pedido do
    // outro vendedor. Por isso o retry recebe a operacao INTEIRA -- cada
    // tentativa rele o arquivo e refaz a alteracao sobre o estado mais novo.
    function ehConflitoDeGravacao(e) {
      const msg = String((e && e.message) || e);
      if (/Git ref \(update\) falhou/.test(msg)) return true;   // nao-fast-forward
      if (/falhou \((?:409|422)\)/.test(msg)) return true;      // conflito
      if (/falhou \(5\d\d\)/.test(msg)) return true;           // instabilidade
      if (/falhou \((?:403|429)\)/.test(msg) && /rate limit|secondary|abuse/i.test(msg)) return true;
      return false;
    }

    async function comRetry(operacao, tentativas = 6) {
      for (let i = 0; i < tentativas; i++) {
        try { return await operacao(); }
        catch (e) {
          if (!ehConflitoDeGravacao(e) || i === tentativas - 1) throw e;
          // Espera crescente com variacao, para que duas gravacoes que
          // colidiram nao voltem a tentar no mesmo instante.
          // Eram 4 tentativas; viraram 6 em 19/11/2026, quando o bolsao
          // GTM 1S27 abriu para os seis prepostos e a chance de dois
          // enviarem no mesmo instante subiu. O teto de 2,5 s existe para
          // a soma das esperas (~9 s no pior caso) nao estourar o tempo
          // do proprio request.
          const espera = Math.min(2500, 300 * Math.pow(2, i))
                       + Math.floor(Math.random() * 250);
          await new Promise(r => setTimeout(r, espera));
        }
      }
    }

    // ═══════════════════════════════════════════════════════════════════════
    // TRADE SQUASH — busca automática de imagens de produto
    // ═══════════════════════════════════════════════════════════════════════
    // Porta o que o app Python fazia na máquina do usuário. O Selenium sai de
    // cena: o login vira um POST de formulário Rails, e o resto (busca e
    // download) já era HTTP puro lá.
    // Exige os secrets TS_USERNAME e TS_PASSWORD no painel da Cloudflare.

    const TS_BASE      = "https://app.tradesquash.com";
    const TS_SEARCH    = `${TS_BASE}/search/showcase/products`;
    const TS_TENANTS   = { oly: "olympikus", ua: "under-armour" };
    const TS_UA_HEADER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
                         "(KHTML, like Gecko) Chrome/124.0 Safari/537.36";

    // Espelha normalizarChave() do painel admin. As duas regras PRECISAM ser
    // idênticas, senão a imagem sobe com um nome que o painel não reconhece.
    function tsNormalizarChave(valor) {
      return String(valor || "")
        .replace(/\.(jpe?g|png|webp)$/i, "")
        .toUpperCase()
        .replace(/[\/\-\s.]+/g, "_")
        .replace(/_+/g, "_")
        .replace(/^_+|_+$/g, "")
        .trim();
    }
    function tsNomeArquivo(artigo, cor) {
      return `${tsNormalizarChave(artigo)}_${tsNormalizarChave(cor)}.jpg`;
    }

    // Comparação frouxa usada pelo Python: ignora espaço, _, - e /
    function tsSolto(texto) {
      return String(texto || "").replace(/[\s_\-/]/g, "").toUpperCase();
    }

    // Workers novos expõem getSetCookie(); mantemos fallback para o header
    // concatenado, que é como as runtimes antigas devolvem.
    function tsColherCookies(cookieAtual, res) {
      const jar = {};
      for (const par of String(cookieAtual || "").split(";")) {
        const [k, ...v] = par.trim().split("=");
        if (k) jar[k] = v.join("=");
      }
      let novos = [];
      try { novos = res.headers.getSetCookie ? res.headers.getSetCookie() : []; }
      catch (_) { novos = []; }
      if (!novos.length) {
        const bruto = res.headers.get("set-cookie");
        if (bruto) novos = bruto.split(/,(?=[^;]+?=)/);
      }
      for (const sc of novos) {
        const [k, ...v] = String(sc).split(";")[0].trim().split("=");
        if (k) jar[k] = v.join("=");
      }
      return Object.entries(jar).map(([k, v]) => `${k}=${v}`).join("; ");
    }

    // Lê um atributo de uma tag HTML solta (ex.: name="x" de um <input ...>)
    function tsAttr(tag, attr) {
      const m = String(tag).match(new RegExp(attr + '\\s*=\\s*"([^"]*)"', "i"));
      return m ? m[1] : "";
    }

    // Encontra o <form> de login: é aquele que contém um input de senha.
    // A página tem outros formulários (busca, newsletter), e pegar o primeiro
    // levaria a postar no endereço errado.
    function tsFormLogin(html) {
      const forms = [...String(html).matchAll(/<form\b[^>]*>([\s\S]*?)<\/form>/gi)];
      for (const f of forms) {
        if (/type\s*=\s*"password"/i.test(f[1])) {
          const abre = f[0].match(/<form\b[^>]*>/i);
          return { tag: abre ? abre[0] : "", corpo: f[1] };
        }
      }
      return null;
    }

    // Monta o corpo do POST lendo os campos REAIS do formulário.
    // Não fixamos "user[email]" — o Trade Squash já renomeou esses campos antes
    // (o scraper Python tinha comentário sobre isso), e o Selenium não se
    // importava porque localizava por type. Aqui descobrimos os nomes na hora.
    function tsMontarPayload(corpo, usuario, senha) {
      const inputs = [...String(corpo).matchAll(/<input\b[^>]*>/gi)].map(m => m[0]);
      const dados = new URLSearchParams();
      const achados = { email: "", senha: "", termos: "", valorTermos: "1", ocultos: [] };

      for (const tag of inputs) {
        const name = tsAttr(tag, "name");
        if (!name) continue;
        const type = (tsAttr(tag, "type") || "text").toLowerCase();
        const value = tsAttr(tag, "value");

        if (type === "email" || (!achados.email && /e-?mail|login|user(name)?$/i.test(name))) {
          achados.email = name; continue;
        }
        if (type === "password") { achados.senha = name; continue; }
        if (type === "checkbox") {
          // "Remember me" fica de fora de propósito
          if (/term|accept|aceite|polic|privac/i.test(name)) {
            achados.termos = name;
            achados.valorTermos = value || "1";
          }
          continue;
        }
        // hidden (authenticity_token, utf8, _method...) e submit vão como estão
        if (type === "hidden" || type === "submit") {
          dados.set(name, value);
          if (type === "hidden") achados.ocultos.push(name);
        }
      }

      if (achados.email)  dados.set(achados.email, usuario);
      if (achados.senha)  dados.set(achados.senha, senha);
      // depois dos hidden: o Rails emite um hidden "0" com o mesmo nome do
      // checkbox, e o valor marcado precisa sobrescrever aquele zero
      if (achados.termos) dados.set(achados.termos, achados.valorTermos);

      return { dados, achados };
    }

    // Rails clássico: GET no formulário para pegar authenticity_token + cookie,
    // POST com as credenciais, e GET na showcase para o servidor contextualizar
    // o tenant (o Python fazia isso clicando no botão "Vitrine").
    async function tsLogin(tenant) {
      if (!env.TS_USERNAME || !env.TS_PASSWORD) {
        throw new Error("TS_USERNAME/TS_PASSWORD não configurados nos secrets do Worker.");
      }
      const cab = { "User-Agent": TS_UA_HEADER, "Accept-Language": "pt-BR,pt;q=0.9" };

      const r1 = await fetch(`${TS_BASE}/session/new`, { headers: cab, redirect: "follow" });
      if (!r1.ok) throw new Error(`GET /session/new falhou (${r1.status})`);
      const html = await r1.text();
      let cookie = tsColherCookies("", r1);

      const formulario = tsFormLogin(html);
      if (!formulario) {
        throw new Error("Formulário de login não encontrado (nenhum <form> com campo de senha).");
      }

      const acao = tsAttr(formulario.tag, "action") || "/session";
      const urlPost = acao.startsWith("http")
        ? acao
        : TS_BASE + (acao.startsWith("/") ? acao : "/" + acao);

      const { dados, achados } = tsMontarPayload(formulario.corpo, env.TS_USERNAME, env.TS_PASSWORD);
      if (!achados.email || !achados.senha) {
        throw new Error(`Campos de login não identificados (email="${achados.email}", senha="${achados.senha}").`);
      }

      const r2 = await fetch(urlPost, {
        method: "POST",
        headers: {
          ...cab,
          "Content-Type": "application/x-www-form-urlencoded",
          Cookie: cookie,
          Referer: `${TS_BASE}/session/new`,
          Origin: TS_BASE
        },
        body: dados.toString(),
        redirect: "manual"
      });
      cookie = tsColherCookies(cookie, r2);
      if (r2.status >= 400) throw new Error(`POST de login falhou (${r2.status})`);
      // Guarda o que foi detectado, para o diagnóstico conseguir mostrar
      globalThis.__TS_ULTIMO_FORM = { urlPost, ...achados, statusPost: r2.status };

      const showcase = `${TS_BASE}/${tenant}/showcase`;
      const r3 = await fetch(showcase, { headers: { ...cab, Cookie: cookie }, redirect: "follow" });
      cookie = tsColherCookies(cookie, r3);
      const htmlShow = await r3.text();
      if (/name="authenticity_token"/i.test(htmlShow) && /session/i.test(r3.url || "")) {
        throw new Error("Login recusado — voltou para a tela de sessão. Confira TS_USERNAME/TS_PASSWORD.");
      }
      return { cookie, tenant, showcase, criadoEm: Date.now() };
    }

    async function tsSessao(tenant, forcar) {
      const valida = globalThis.__TS_SESSAO &&
                     globalThis.__TS_SESSAO.tenant === tenant &&
                     (Date.now() - globalThis.__TS_SESSAO.criadoEm) < 20 * 60 * 1000;
      if (valida && !forcar) return globalThis.__TS_SESSAO;
      globalThis.__TS_SESSAO = await tsLogin(tenant);
      return globalThis.__TS_SESSAO;
    }

    // UA traz ARTIGO_COR_TAMANHO (vários tamanhos por cor); Olympikus, ARTIGO-COR.
    // Removemos o último pedaço só quando ele parece tamanho.
    function tsChaveSemTamanho(sku) {
      const partes = String(sku).split(/[_-]/);
      if (partes.length <= 2) return String(sku).toUpperCase();
      const ultimo = partes[partes.length - 1].toUpperCase();
      const tamanhos = ["P","PP","M","G","GG","EG","EGG","XS","S","L","XL","XXL"];
      const ehTamanho = ultimo.length <= 3 && (
        tamanhos.includes(ultimo) || /^\d+G+$/.test(ultimo) || /^\d{2,3}$/.test(ultimo)
      );
      return (ehTamanho ? partes.slice(0, -1).join("_") : String(sku)).toUpperCase();
    }

    async function tsBuscar(sessao, artigo, cor) {
      const url = `${TS_SEARCH}?format=json&tenant=${encodeURIComponent(sessao.tenant)}` +
                  `&limit=50&query=${encodeURIComponent(artigo)}`;
      const res = await fetch(url, {
        headers: {
          "User-Agent": TS_UA_HEADER,
          Accept: "application/json, text/html, */*",
          Referer: sessao.showcase,
          "X-Requested-With": "XMLHttpRequest",
          Cookie: sessao.cookie
        }
      });
      if (res.status === 401 || res.status === 403) throw new Error("SESSAO_EXPIRADA");
      if (!res.ok) return [];

      let lista;
      try { lista = await res.json(); } catch (_) { return []; }
      if (!Array.isArray(lista)) return [];

      const artigoN = tsSolto(artigo);
      const corN    = tsSolto(cor);
      const vistos  = new Set();
      const casados = [];
      for (const p of lista) {
        const sku = tsSolto(p && p.sku);
        if (!sku.includes(artigoN)) continue;
        if (corN && !sku.includes(corN)) continue;
        const chave = tsChaveSemTamanho(String((p && p.sku) || ""));
        if (vistos.has(chave)) continue;
        vistos.add(chave);
        casados.push(p);
      }
      return casados;
    }

    // Mesma escada de preferências do downloader.py, sem BeautifulSoup:
    // candidatas do CDN → exclui logos → prefere _FC (UA) → prefere a principal
    // da Olympikus (sem sufixo _A/_B antes do -500x500) → primeira candidata.
    async function tsUrlImagem(sessao, redirect, artigo) {
      const res = await fetch(TS_BASE + redirect, {
        headers: {
          "User-Agent": TS_UA_HEADER,
          Accept: "text/html,*/*",
          Referer: sessao.showcase,
          Cookie: sessao.cookie
        }
      });
      if (res.status === 401 || res.status === 403) throw new Error("SESSAO_EXPIRADA");
      if (!res.ok) return null;
      const html = await res.text();

      const todas = [...html.matchAll(/<img[^>]+src="([^"]*static\.tradesquash\.com[^"]*)"/gi)]
        .map(m => m[1]);
      const excluir = /(logo|lockup|tsq-logo|banner|powered|aws-logo)/i;
      const candidatas = todas.filter(src =>
        src && !excluir.test(src) && (!artigo || src.includes(artigo)));
      if (!candidatas.length) return null;

      const fc = candidatas.find(s => s.toUpperCase().includes("_FC"));
      if (fc) return fc;

      const principalOly = candidatas.find(src => {
        const nome = src.split("/").pop() || "";
        const m = nome.match(/^(.+?)-\d+x\d+\.[a-z]+$/i);
        return m ? !/_[A-Z]$/i.test(m[1]) : false;
      });
      return principalOly || candidatas[0];
    }

    // ── Ficha técnica do produto ─────────────────────────────────────────
    // Composição, origem, peso e tecnologias só existem na página do produto:
    // nenhuma planilha traz esses campos. O HTML vira uma lista de textos e os
    // rótulos conhecidos levam ao valor da linha seguinte — assim uma mudança
    // de layout não derruba a leitura inteira, só o campo que mudou.
    function tsTextos(html) {
      return String(html || "")
        .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/<[^>]+>/g, "\n")
        .replace(/&nbsp;/gi, " ")
        .replace(/&amp;/gi, "&").replace(/&quot;/gi, '"')
        .replace(/&#0?39;|&apos;/gi, "'")
        .replace(/&lt;/gi, "<").replace(/&gt;/gi, ">")
        .split("\n").map(t => t.replace(/\s+/g, " ").trim()).filter(Boolean);
    }

    // Na página, cada atributo é um bloco que termina em "Ver menos" e repete
    // o valor: ["Artigo", "1382797", "1382797", "Ver menos"]. Ler por esse
    // fecho vale para as duas marcas, que usam rótulos diferentes.
    function tsAtributos(t) {
      const attr = {};
      let buf = [];
      for (const linha of t) {
        if (/^ver menos$/i.test(linha)) {
          if (buf.length >= 2) {
            const n = buf.length;
            const repetiu = buf[n - 1] === buf[n - 2];
            const rot = repetiu ? buf[n - 3] : buf[n - 2];
            const val = buf[n - 1];
            if (rot && val && rot !== val) attr[rot] = val;
            else if (rot && val) attr[rot] = val;
          }
          buf = [];
          continue;
        }
        if (/^(ver mais|copiar)$/i.test(linha)) continue;
        buf.push(linha);
        if (buf.length > 4) buf.shift();
      }
      return attr;
    }

    // Descrição solta da Olympikus: vem depois de "Descrição"/"Copiar" e
    // segue até "Disclaimers", quebrada em várias linhas.
    function tsDescricaoSolta(t) {
      const i = t.findIndex((x, k) => /^descrição$/i.test(x) && /^copiar$/i.test(t[k + 1] || ""));
      if (i < 0) return "";
      const linhas = [];
      for (let j = i + 2; j < t.length && linhas.length < 20; j++) {
        if (/^(disclaimers|atributos|destaques|catálogo|catalogo|ver mais)$/i.test(t[j])) break;
        linhas.push(t[j]);
      }
      return linhas.join(" ").trim();
    }

    // O Trade Squash escreve "vazio" no atributo que a marca não preencheu:
    // isso é ausência de informação, não conteúdo, e não pode ir para a tela.
    function tsValorUtil(v) {
      const t = String(v || "").trim();
      return /^(vazio|vazia|n\/?a|nao informado|não informado|-{1,2}|\.)$/i.test(t) ? "" : t;
    }

    function tsPrimeiro(attr, nomes) {
      for (const n of nomes) {
        for (const k of Object.keys(attr)) {
          if (k.toLowerCase().replace(/\s+/g, " ").trim() === n) {
            const v = tsValorUtil(attr[k]);
            if (v) return v;
          }
        }
      }
      return "";
    }

    function tsFichaDoHtml(html) {
      const t = tsTextos(html);
      const attr = tsAtributos(t);
      const tec = tsPrimeiro(attr, ["tecnologias"]);
      const ficha = {
        artigo:        tsPrimeiro(attr, ["artigo"]),
        // cor só como referência do SKU que foi lido: a ficha vale para o
        // artigo inteiro
        corLida:       tsPrimeiro(attr, ["cód. cor", "codigo da cor", "código da cor"]),
        composicao:    tsPrimeiro(attr, ["material / composição", "material/composição", "composição"]),
        origem:        tsPrimeiro(attr, ["país origem do produto", "origem"]),
        peso:          tsPrimeiro(attr, ["unidade para peso", "peso"]),
        grade:         tsPrimeiro(attr, ["grade", "sistema de tamanho do item"]),
        genero:        tsPrimeiro(attr, ["gênero traduzido", "gênero"]),
        colecao:       tsPrimeiro(attr, ["coleção"]),
        tipo:          tsPrimeiro(attr, ["tipo de produto"]),
        categoria:     tsPrimeiro(attr, ["categoria (pai)", "tipo de produto geral"]),
        subcategoria:  tsPrimeiro(attr, ["sub categoria (filho)"]),
        pisada:        tsPrimeiro(attr, ["pisada"]),
        ean:           tsPrimeiro(attr, ["ean13", "upc / ean"]),
        precoSugerido: tsPrimeiro(attr, ["preço sugerido"]),
        // as tecnologias vêm separadas por barra vertical
        tecnologias:   tec ? tec.split("|").map(x => tsValorUtil(x)).filter(Boolean) : [],
        descricao:     tsPrimeiro(attr, ["descrição"]) || tsDescricaoSolta(t)
      };
      return { ficha, atributos: attr, textos: t };
    }

    // A ficha é do ARTIGO, não da cor: composição, origem, peso, grade e
    // tecnologias são as mesmas em todas as cores. Guardar por cor seria
    // repetir o mesmo conteúdo e multiplicar as consultas por quatro.
    // ── Catálogo oficial da Under Armour ─────────────────────────────────
    // O Trade Squash não tem tudo o que a UA publica. Este catálogo tem, mas
    // é fechado: login por e-mail e senha (Laravel), guardados nos secrets do
    // Worker. O endereço do produto é /colecoes/<colecao>/<artigo>/<cor>, e a
    // mesma peça pode estar em mais de uma coleção — por isso a busca tenta
    // uma coleção por vez e para na primeira que responder.
    const UAC_BASE = "https://catalogo.underarmourbr.com.br";
    // O catálogo é dividido em duas seções, cada uma com as suas coleções:
    // vestuário e calçados. O mesmo artigo nunca está nas duas.
    const UAC_SECOES = ["vestuario-e-acessorios", "calcados"];
    const UAC_LISTA = `${UAC_BASE}/user/${UAC_SECOES[0]}/colecoes`;

    // A lista de coleções é montada em JavaScript; o que sobra no HTML é o
    // seletor, com um data-slug por coleção. WHSL primeiro: é onde está o
    // atacado, que é o que a gente vende.
    function uacColecoes(html) {
      const achadas = [];
      const vistas = new Set();
      for (const m of String(html).matchAll(/data-slug="([a-z0-9\-]+)"/gi)) {
        const slug = m[1].toLowerCase();
        // DTC é canal direto: aqueles produtos não entram na nossa vitrine
        if (slug.includes("dtc") || vistas.has(slug)) continue;
        vistas.add(slug);
        achadas.push(slug);
      }
      achadas.sort((a, b) => (b.includes("whsl") ? 1 : 0) - (a.includes("whsl") ? 1 : 0));
      return achadas;
    }

    // ── Ficha do catálogo UA ─────────────────────────────────────────────
    // A página é direta: rótulo numa linha, valor na seguinte. As tecnologias
    // vêm em pares (nome + explicação) — é o que o Trade Squash não dá.
    const UAC_ROTULOS = {
      "pdv": "precoSugerido", "gênero": "genero", "genero": "genero",
      "peso": "peso", "origem": "origem",
      "composicao": "composicao", "composição": "composicao",
      "tamanhos": "tamanhos", "descrição": "descricao", "descricao": "descricao",
      "drop": "drop", "período de vendas": "periodoVendas"
    };

    function uacFichaDoHtml(html, artigo) {
      const t = tsTextos(html);
      const ficha = {
        artigo: String(artigo || ""), composicao: "", origem: "", peso: "",
        genero: "", tipo: "", descricao: "", precoSugerido: "", tamanhos: "",
        drop: "", tecnologias: [], cores: [], fonte: "ua-catalogo"
      };
      for (let i = 0; i < t.length; i++) {
        const rot = UAC_ROTULOS[t[i].toLowerCase().replace(/:\s*$/, "")];
        const val = t[i + 1];
        if (rot && !ficha[rot] && val && !UAC_ROTULOS[val.toLowerCase()]) {
          ficha[rot] = val.trim();
        }
        if (/^tecnologias$/i.test(t[i])) {
          for (let j = i + 1; j + 1 < t.length && ficha.tecnologias.length < 12; j += 2) {
            const nome = t[j], texto = t[j + 1];
            if (!nome || /enviar sugest|voltar|tabela de medidas/i.test(nome)) break;
            ficha.tecnologias.push({ nome, texto });
          }
        }
      }
      // O tipo não tem rótulo: vem logo acima do artigo, no topo da página
      const iArt = t.findIndex(x => x.trim() === String(artigo));
      if (iArt > 0) ficha.tipo = t[iArt - 1];
      // Cores: código seguido do nome comercial ("AEBLBK", "430 - Aegean Blue")
      for (let i = 0; i < t.length - 1; i++) {
        if (/^[A-Z0-9/_\-]{3,10}$/.test(t[i]) && /^\d{3}\s*-\s*\S/.test(t[i + 1])) {
          ficha.cores.push({ codigo: t[i], nome: t[i + 1] });
        }
      }
      return { ficha, textos: t };
    }

    async function uacLogin() {
      if (!env.UACAT_EMAIL || !env.UACAT_SENHA) {
        throw new Error("UACAT_EMAIL/UACAT_SENHA não configurados nos secrets do Worker.");
      }
      const cab = { "User-Agent": TS_UA_HEADER, "Accept-Language": "pt-BR,pt;q=0.9" };

      const r1 = await fetch(`${UAC_BASE}/acessos`, { headers: cab, redirect: "follow" });
      if (!r1.ok) throw new Error(`GET /acessos falhou (${r1.status})`);
      const html = await r1.text();
      let cookie = tsColherCookies("", r1);

      const formulario = tsFormLogin(html);
      if (!formulario) throw new Error("Formulário de login não encontrado no catálogo.");
      const acao = tsAttr(formulario.tag, "action") || "/admin/login";
      const urlPost = acao.startsWith("http") ? acao
        : UAC_BASE + (acao.startsWith("/") ? acao : "/" + acao);
      const { dados, achados } = tsMontarPayload(formulario.corpo, env.UACAT_EMAIL, env.UACAT_SENHA);
      if (!achados.email || !achados.senha) {
        throw new Error(`Campos de login não identificados (email="${achados.email}", senha="${achados.senha}").`);
      }

      const r2 = await fetch(urlPost, {
        method: "POST",
        headers: {
          ...cab,
          "Content-Type": "application/x-www-form-urlencoded",
          Cookie: cookie,
          Referer: `${UAC_BASE}/acessos`,
          Origin: UAC_BASE
        },
        body: dados.toString(),
        redirect: "manual"
      });
      cookie = tsColherCookies(cookie, r2);
      if (r2.status >= 400) throw new Error(`POST de login falhou (${r2.status})`);

      // Uma lista por seção: o endereço do produto leva a seção dentro dele
      const colecoes = [];
      for (const secao of UAC_SECOES) {
        const r3 = await fetch(`${UAC_BASE}/user/${secao}/colecoes`,
                               { headers: { ...cab, Cookie: cookie }, redirect: "follow" });
        cookie = tsColherCookies(cookie, r3);
        const htmlLista = await r3.text();
        if (/\/acessos/.test(r3.url || "") || /type\s*=\s*"password"/i.test(htmlLista)) {
          throw new Error("Login recusado — voltou para a tela de acesso. Confira UACAT_EMAIL/UACAT_SENHA.");
        }
        for (const slug of uacColecoes(htmlLista)) colecoes.push({ secao, slug });
      }
      if (!colecoes.length) throw new Error("Nenhuma coleção encontrada no catálogo.");
      return { cookie, colecoes, statusPost: r2.status, criadoEm: Date.now() };
    }

    async function uacSessao(forcar) {
      const valida = globalThis.__UAC_SESSAO &&
                     (Date.now() - globalThis.__UAC_SESSAO.criadoEm) < 20 * 60 * 1000;
      if (valida && !forcar) return globalThis.__UAC_SESSAO;
      globalThis.__UAC_SESSAO = await uacLogin();
      return globalThis.__UAC_SESSAO;
    }

    // ── Índice do catálogo ───────────────────────────────────────────────
    // A página de cada coleção traz a lista inteira de produtos embutida
    // (codigo, cor, numeração). Lendo isso uma vez, sabemos em que coleção
    // cada artigo está e uma cor válida dele — sem isso, era tentar sete
    // endereços por produto e ainda cair em erro 500 do próprio site.
    async function uacIndice(sessao, forcar) {
      const cache = globalThis.__UAC_INDICE;
      if (!forcar && cache && (Date.now() - cache.criadoEm) < 20 * 60 * 1000) {
        return cache.mapa;
      }
      const mapa = {};
      for (const c of (sessao.colecoes || [])) {
        const url = `${UAC_BASE}/user/${c.secao}/colecoes/${c.slug}`;
        const r = await fetch(url, {
          headers: {
            "User-Agent": TS_UA_HEADER, Accept: "text/html,*/*",
            "Accept-Language": "pt-BR,pt;q=0.9", Cookie: sessao.cookie, Referer: UAC_LISTA
          },
          redirect: "follow"
        });
        if (!r.ok) continue;
        const html = await r.text();
        // entre um campo e outro há quebras e campos vazios no meio: a janela
        // precisa de folga (o par fica a ~210 caracteres de distância)
        for (const m of html.matchAll(/codigo:\s*"([^"]+)"[\s\S]{0,400}?codigo_cor:\s*"([^"]*)"/g)) {
          const art = String(m[1]).trim().toUpperCase();
          if (!art || mapa[art]) continue;
          mapa[art] = { secao: c.secao, slug: c.slug, cor: String(m[2]).trim() };
        }
      }
      globalThis.__UAC_INDICE = { mapa, criadoEm: Date.now() };
      return mapa;
    }

    // Procura a página do produto, uma coleção por vez.
    async function uacPaginaProduto(sessao, artigo, cor) {
      const cab = { "User-Agent": TS_UA_HEADER, Accept: "text/html,*/*",
                    "Accept-Language": "pt-BR,pt;q=0.9", Cookie: sessao.cookie,
                    Referer: UAC_LISTA };
      const tentativas = [];

      // Caminho curto: o índice diz a coleção e uma cor que existe lá. A cor
      // que a gente usa internamente nem sempre é a do catálogo.
      const indice = await uacIndice(sessao);
      const achado = indice[String(artigo).trim().toUpperCase()];
      if (achado) {
        for (const tentarCor of [cor, achado.cor].filter(Boolean)) {
          const url = `${UAC_BASE}/user/${achado.secao}/colecoes/${achado.slug}` +
                      `/${encodeURIComponent(artigo)}/${encodeURIComponent(tentarCor)}`;
          const r = await fetch(url, { headers: cab, redirect: "follow" });
          const html = r.ok ? await r.text() : "";
          tentativas.push({ secao: achado.secao, slug: achado.slug, cor: tentarCor,
                            status: r.status, tamanho: html.length });
          if (r.ok && html.includes(String(artigo))) {
            return { url, html, slug: achado.slug, secao: achado.secao, tentativas };
          }
        }
        return { url: "", html: "", slug: "", secao: "", tentativas };
      }

      for (const c of (sessao.colecoes || [])) {
        const secao = c.secao || UAC_SECOES[0];
        const slug = c.slug || c;
        const url = `${UAC_BASE}/user/${secao}/colecoes/${slug}/${encodeURIComponent(artigo)}` +
                    (cor ? `/${encodeURIComponent(cor)}` : "");
        const r = await fetch(url, { headers: cab, redirect: "follow" });
        const html = r.ok ? await r.text() : "";
        tentativas.push({ secao, slug, status: r.status, tamanho: html.length });
        // a página de produto tem o artigo escrito nela; a de erro não
        if (r.ok && html.includes(String(artigo))) {
          return { url, html, slug, secao, tentativas };
        }
      }
      return { url: "", html: "", slug: "", secao: "", tentativas };
    }

    // Ficha de um artigo pelo Trade Squash, sem gravar nada: serve de reserva
    // para o catálogo da UA, que só publica as coleções da temporada.
    async function tsFichaDeArtigo(tenant, artigo) {
      try {
        const sessao = await tsSessao(tenant, false);
        const achados = await tsBuscar(sessao, artigo, "");
        const redirect = achados.length ? (achados[0].redirect || "") : "";
        if (!redirect) return null;
        const r = await fetch(TS_BASE + redirect, {
          headers: {
            "User-Agent": TS_UA_HEADER, Accept: "text/html,*/*",
            Referer: sessao.showcase, Cookie: sessao.cookie
          }
        });
        if (!r.ok) return null;
        const { ficha } = tsFichaDoHtml(await r.text());
        const temAlgo = ficha.composicao || ficha.origem || ficha.descricao ||
                        (ficha.tecnologias || []).length;
        if (!temAlgo) return null;
        ficha.marca = tenant === "under-armour" ? "ua" : "oly";
        ficha.fonte = "trade-squash";
        ficha.sku = achados[0].sku || "";
        ficha.lidoEm = new Date().toISOString();
        return ficha;
      } catch (_) {
        return null;
      }
    }

    function tsChaveFicha(artigo) {
      return tsNormalizarChave(artigo);
    }

    // O Python usava MD5, mas a Web Crypto não oferece MD5 — para detectar
    // "duas cores com a mesma foto", qualquer hash serve.
    async function tsHash(buf) {
      const d = await crypto.subtle.digest("SHA-256", buf);
      return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, "0")).join("");
    }

    function tsBase64(buf) {
      const bytes = new Uint8Array(buf);
      let bin = "";
      for (let i = 0; i < bytes.length; i += 0x8000) {
        bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      }
      return btoa(bin);
    }

    // ── ROTEAMENTO ───────────────────────────────────────────────────────────

    try {

      // GET /justificativa/export?desde=ISO — a cópia diária da gestão
      // comercial. Devolve as respostas com respondido_em depois de `desde`
      // (todas, sem ele), com os nomes de campo do contrato. Exige o segredo
      // JUSTIFICATIVA_TOKEN no Worker, mandado como "Authorization: Bearer".
      if (request.method === "GET" && new URL(request.url).pathname.replace(/\/+$/, "") === "/justificativa/export") {
        const sem = (status, error) => new Response(JSON.stringify({ success: false, error }), { status, headers: corsHeaders });
        if (!env.JUSTIFICATIVA_TOKEN) return sem(503, "Exportação ainda não configurada.");
        const dado = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
        if (dado !== env.JUSTIFICATIVA_TOKEN) return sem(401, "Não autorizado");
        const desde = new URL(request.url).searchParams.get("desde") || "";
        if (desde && isNaN(Date.parse(desde))) return sem(400, "O parâmetro desde precisa ser uma data ISO.");
        const { content } = await getFile(GITHUB_SC_RESPOSTAS);
        const todas = Array.isArray(content) ? content : [];
        const corte = desde ? Date.parse(desde) : -Infinity;
        const lista = todas.filter(r => Date.parse(r.respondido_em) > corte)
                           .sort((a, b) => String(a.respondido_em).localeCompare(String(b.respondido_em)));
        return new Response(JSON.stringify(lista), { status: 200, headers: corsHeaders });
      }

      // GET — retorna pedidos (array, mantém retrocompatibilidade).
      // É de longe a chamada mais frequente: cada vendedor consulta a cada
      // 30s. Por isso vai por repasse direto, sem parsear nada.
      if (request.method === "GET") {
        return await streamFile(GITHUB_PEDIDOS, "[]", true);
      }

      // POST — novo pedido (público — vendedor cria pedidos sem login)
      if (request.method === "POST") {
        const body = await request.json();

        // Cadastro de prepostos (compartilhado com outra aplicacao que usa este worker).
        // Guarda numa lista propria (data/prepostos.json), NUNCA em pedidos.json.
        if (body && body.action === "getPrepostos") {
          const { content } = await getFile(GITHUB_PREPOSTOS);
          const lista = Array.isArray(content) ? content : (content && Array.isArray(content.data) ? content.data : []);
          return new Response(JSON.stringify(lista), { status: 200, headers: corsHeaders });
        }
        if (body && body.action === "savePrepostos" && Array.isArray(body.data)) {
          const { sha } = await getFile(GITHUB_PREPOSTOS);
          await saveFile(GITHUB_PREPOSTOS, body.data, sha, "update prepostos");
          return new Response(JSON.stringify({ success: true }), { status: 200, headers: corsHeaders });
        }

        // Protecao: so grava se for REALMENTE um pedido (tem id e items).
        // Evita que chamadas como {action:"getPrepostos"} caiam no pedidos.json.
        if (!body || body.action || !body.id || !Array.isArray(body.items)) {
          return new Response(JSON.stringify({ success: false, error: "Payload nao e um pedido valido." }), { status: 400, headers: corsHeaders });
        }

        /* A trava mora aqui, e nao na tela: assim vale para o Showroom,
           para o Repasses antigo e para qualquer aba que ja estivesse
           aberta quando a pausa foi ligada. */
        try {
          const { content: statusAtual } = await getFile(GITHUB_STATUS);
          const recusa = pedidoBarradoPelaPausa(body, statusAtual);
          if (recusa) {
            return new Response(JSON.stringify({ success: false, pausado: true, error: recusa }),
              { status: 423, headers: corsHeaders });
          }
        } catch (e) {
          /* Sem conseguir ler o status, o pedido passa. Barrar por falha
             de leitura seria derrubar a vitrine por um erro nosso. */
          console.log("status nao veio, pedido segue:", e && e.message);
        }

        /* A segunda trava: cliente inativo. Mesma escolha da pausa - mora
           aqui, e nao na tela, para valer tambem para a aba que ficou aberta
           desde ontem e para qualquer outra ponta que poste um pedido. */
        try {
          const [cad, lib] = await Promise.all([
            getFile(GITHUB_CLIENTES_EBM),
            getFile(GITHUB_CLIENTES_LIBERADOS)
          ]);
          const barrado = clienteBarradoPorInativo(body, cad.content, lib.content);
          if (barrado) {
            /* O pedido nao se perde: fica guardado para o escritorio ver o
               que precisa resolver. Se gravar falhar, a recusa vale do mesmo
               jeito - o que nao pode e um pedido de cliente inativo entrar. */
            try {
              const { content: atual, sha } = await getFile(GITHUB_PEDIDOS_BLOQUEADOS);
              /* Nada sai daqui pelo relogio (04/12/2026): o pedido parado
                 espera o cliente ser resolvido, e some por decisao de gente -
                 reenviado, devolvido a vitrine ou marcado como resolvido.
                 Apagar sozinho era justamente o que ele nao queria. */
              const antes = (atual && Array.isArray(atual.pedidos)) ? atual.pedidos : [];
              const fica = antes.filter(p => p && String(p.id || "") !== String(body.id || ""));
              fica.push({
                ...body,
                bloqueadoEm: new Date().toISOString(),
                motivo: { tipo: "cliente-inativo", codigo: barrado.codigo, nome: barrado.nome }
              });
              await saveFile(GITHUB_PEDIDOS_BLOQUEADOS,
                { v: 1, pedidos: fica, total: fica.length, atualizadoEm: new Date().toISOString() },
                sha, `pedido barrado: cliente ${barrado.codigo} inativo`, true);
            } catch (e) {
              console.log("nao guardei o pedido barrado:", e && e.message);
            }
            const quem = barrado.nome ? `${barrado.codigo} — ${barrado.nome}` : barrado.codigo;
            return new Response(JSON.stringify({
              success: false,
              clienteInativo: true,
              cliente: barrado,
              error: `O cliente ${quem} está INATIVO no cadastro da Vulcabras. `
                   + `O pedido não foi enviado e ficou guardado; avise o escritório para verificar.`
            }), { status: 409, headers: corsHeaders });
          }
        } catch (e) {
          /* Mesmo princípio da pausa: sem conseguir ler o cadastro, o pedido
             passa. Derrubar o envio de todo mundo por uma falha nossa de
             leitura seria pior do que deixar um inativo entrar. */
          console.log("cadastro de clientes nao veio, pedido segue:", e && e.message);
        }

        const novo = { ...body, createdAt: body.createdAt || new Date().toISOString(), updatedAt: new Date().toISOString() };
        await comRetry(async () => {
          const { content, sha } = await getPedidos();
          const list = content || [];
          // Se uma tentativa anterior chegou a gravar antes de falhar, o
          // pedido ja esta na lista -- reenviar nao pode duplicar.
          if (list.some(p => p && p.id === novo.id)) return;
          list.push(novo);
          await savePedidos(list, sha, "novo pedido");
        });
        return new Response(JSON.stringify({ success: true }), { status: 200, headers: corsHeaders });
      }

      // PUT — atualiza pedido existente (público — vendedor edita seus próprios pedidos)
      if (request.method === "PUT") {
        const body = await request.json();

        // Atualizacao em LOTE: um unico commit para N pedidos.
        // Existe porque a exportacao do admin gravava um pedido por vez --
        // dezenas de commits seguidos no mesmo arquivo, o que derrubava os
        // vendedores que tentassem enviar pedido durante a exportacao.
        //
        // Recebe SO os campos que mudam, nunca o pedido inteiro: assim uma
        // copia velha na tela do admin nao pode sobrescrever nada que ele
        // desconheca. O merge acontece sempre sobre o que esta no servidor.
        if (body.action === "updateOrders" && Array.isArray(body.updates)) {
          if (body.updates.length > 1000) {
            return new Response(JSON.stringify({ success: false, error: "Lote grande demais (max 1000)." }), { status: 413, headers: corsHeaders });
          }
          let aplicados = [], naoEncontrados = [];
          await comRetry(async () => {
            // Zera a cada tentativa: o relatorio tem que refletir a gravacao
            // que realmente passou, nao a soma das tentativas.
            aplicados = []; naoEncontrados = [];
            const { content, sha } = await getPedidos();
            const list = content || [];
            const agora = new Date().toISOString();
            for (const u of body.updates) {
              if (!u || !u.id) continue;
              const idx = list.findIndex(p => p && p.id === u.id);
              if (idx === -1) { naoEncontrados.push(u.id); continue; }
              const atual = list[idx];
              const campos = (u.campos && typeof u.campos === "object") ? u.campos : {};
              const merged = { ...atual, ...campos, id: atual.id, updatedAt: agora };
              if (u.historyAppend) {
                const hist = Array.isArray(atual.history) ? atual.history : [];
                // Se a resposta se perdeu e o admin reenviou, o mesmo evento
                // nao pode entrar duas vezes no historico.
                const jaTem = u.historyAppend.id && hist.some(h => h && h.id === u.historyAppend.id);
                merged.history = jaTem ? hist : [...hist, u.historyAppend];
              }
              list[idx] = merged;
            }
            aplicados = body.updates.map(u => u && u.id).filter(id => id && !naoEncontrados.includes(id));
            if (aplicados.length) await savePedidos(list, sha, `update ${aplicados.length} pedido(s) em lote`);
          });
          return new Response(JSON.stringify({ success: true, aplicados, naoEncontrados }), { status: 200, headers: corsHeaders });
        }

        if (!body?.id) return new Response(JSON.stringify({ success: false, error: "ID não informado." }), { status: 400, headers: corsHeaders });
        let achou = false;
        await comRetry(async () => {
          const { content, sha } = await getPedidos();
          const list = content || [];
          const idx = list.findIndex(p => p && p.id === body.id);
          if (idx === -1) { achou = false; return; }
          achou = true;
          list[idx] = { ...list[idx], ...body, updatedAt: new Date().toISOString() };
          await savePedidos(list, sha, "update pedido");
        });
        if (!achou) return new Response(JSON.stringify({ success: false, error: "Pedido não encontrado." }), { status: 404, headers: corsHeaders });
        return new Response(JSON.stringify({ success: true }), { status: 200, headers: corsHeaders });
      }

      // DELETE — exclui pedido e limpa desmembramentos órfãos (público — vendedor cancela seus pedidos)
      if (request.method === "DELETE") {
        const body = await request.json();
        if (!body?.id) return new Response(JSON.stringify({ success: false, error: "ID não informado." }), { status: 400, headers: corsHeaders });

        // Remove o pedido
        let tentativa = 0, removido = false;
        await comRetry(async () => {
          tentativa++;
          const { content, sha } = await getPedidos();
          const atual = content || [];
          const list = atual.filter(p => p && p.id !== body.id);
          if (list.length === atual.length) {
            // Sumiu entre tentativas: a gravacao anterior passou. So e
            // "nao encontrado" de verdade se ja faltava na 1a leitura.
            removido = tentativa > 1;
            return;
          }
          await savePedidos(list, sha, "delete pedido");
          removido = true;
        });
        if (!removido) return new Response(JSON.stringify({ success: false, error: "Pedido não encontrado." }), { status: 404, headers: corsHeaders });

        // Limpa entradas do desmembramentos que referenciam este pedido
        // Chave do desmembramento: "codigo|cor|prevFat" → { "orderId||gci||cor": status }
        try {
          const { content: desm, sha: desmSha } = await getFile(GITHUB_DESM);
          if (desm && typeof desm === 'object') {
            const desmLimpo = {};
            for (const [chave, lojas] of Object.entries(desm)) {
              /* Nem toda chave do arquivo é um lote: `atualizadoEm` é o
                 carimbo da última marcação (08/12/2026). Sem este teste
                 ele virava um objeto com as letras da data, uma por
                 chave, e a hora se perdia. O que não é lote passa
                 inteiro, do jeito que estava. */
              if (!lojas || typeof lojas !== "object") {
                desmLimpo[chave] = lojas;
                continue;
              }
              const lojasFiltradas = {};
              for (const [lineKey, status] of Object.entries(lojas || {})) {
                // lineKey formato: "orderId||gci||cor" — remove se contém o id excluído
                if (!lineKey.startsWith(body.id + '||')) {
                  lojasFiltradas[lineKey] = status;
                }
              }
              // Só mantém a chave se ainda tem lojas
              if (Object.keys(lojasFiltradas).length > 0) {
                desmLimpo[chave] = lojasFiltradas;
              }
            }
            await saveFile(GITHUB_DESM, desmLimpo, desmSha, "limpar desmembramentos do pedido " + body.id);
          }
        } catch(_) { /* não bloqueia o delete se desmembramentos falhar */ }

        return new Response(JSON.stringify({ success: true, deletedId: body.id }), { status: 200, headers: corsHeaders });
      }

      // PATCH — salva/lê desmembramentos (arquivo separado)
      if (request.method === "PATCH") {
        const body = await request.json();

        // 🔒 Bloqueia writes sem token de admin (no-op para reads)
        const authFail = requireAdmin(body?.action);
        if (authFail) return authFail;

        // PATCH sem body ou com action:"get" → retorna desmembramentos
        if (!body || body.action === "get") {
          const { content } = await getFile(GITHUB_DESM);
          return new Response(JSON.stringify(content || {}), { status: 200, headers: corsHeaders });
        }

        /* PATCH com action:"save" e data:{} → salva desmembramentos.

           Não carimba `atualizadoEm` (ver "marcarDesmembrado"): por aqui
           passam desmarcar e "fora da fila", que não são execução de
           desmembramento nenhuma — carimbar aqui faria o aviso do admin
           dizer uma hora em que nada foi digitado no EBM. */
        if (body.action === "save" && body.data) {
          const { content, sha } = await getFile(GITHUB_DESM);
          const merged = { ...(content || {}), ...body.data };
          await saveFile(GITHUB_DESM, merged, sha, "update desmembramentos");
          return new Response(JSON.stringify({ success: true }), { status: 200, headers: corsHeaders });
        }

        /* PATCH com action:"marcarDesmembrado" → ACRESCENTA marcas.
           Entrou em 24/11/2026 para o robô do desmembramento fechar o
           laço: ele digita no EBM e precisa contar à CMS o que fez,
           senão a tela segue dizendo "nada desmembrado ainda" para um
           lote que já está feito.

           Por que não usar o "save" acima: ele troca cada lote INTEIRO
           e exige o ADMIN_TOKEN. Levar esse token para dentro do robô,
           que roda na máquina do Chris, seria espalhar a chave de tudo
           por causa de uma marca.

           Esta ação não remove, não troca o que já está marcado e não
           escreve outro valor além de "Desmembrado" — por isso fica
           fora do WRITE_ACTIONS. O pior que se consegue por aqui é
           marcar lotes como desmembrados, e isso se desfaz na tela.
           A defesa é a validação do payload, abaixo. */
        if (body.action === "marcarDesmembrado") {
          const linhas = Array.isArray(body.linhas) ? body.linhas : null;
          if (!linhas || !linhas.length || linhas.length > 500) {
            return new Response(
              JSON.stringify({ success: false, error: "linhas inválidas (1 a 500)" }),
              { status: 400, headers: corsHeaders });
          }
          // lote: só dígitos. chave: <id do pedido>||<meio>||<cor>
          const okLote = (v) => /^[0-9]{1,8}$/.test(String(v || ""));
          const okChave = (v) => /^[A-Za-z0-9._-]{3,60}\|\|[^|]{1,40}\|\|[^|]{0,40}$/
            .test(String(v || ""));
          for (const par of linhas) {
            if (!Array.isArray(par) || par.length !== 2
                || !okLote(par[0]) || !okChave(par[1])) {
              return new Response(
                JSON.stringify({ success: false, error: "linha fora do formato [lote, chave]" }),
                { status: 400, headers: corsHeaders });
            }
          }

          const { content, sha } = await getFile(GITHUB_DESM);
          const desm = { ...(content || {}) };
          let novas = 0;
          /* O que foi PULADO por estar fora da fila volta na resposta
             (11/12/2026). Pular continua certo — quem tirou da fila tem
             a última palavra —, mas o robô ACABOU DE DIGITAR essa linha
             no EBM: a digitação existe lá e a CMS segue achando que o
             cliente está fora da fila. Calado, isso não aparecia para
             ninguém; agora o robô grita no Registro da rodada. */
          const foraDaFila = [];
          for (const [lote, chave] of linhas) {
            const k = "lote:" + String(lote);
            const atual = { ...(desm[k] || {}) };
            const ja = String(atual[chave] || "").toLowerCase();
            // já marcada: não mexe (e não conta como nova)
            if (ja === "desmembrado" || ja === "finalizado") continue;
            /* FORA DA FILA tem a última palavra (02/12/2026). Alguém tirou
               aquele cliente da fila de propósito, por problema de cadastro;
               se uma planilha gerada ANTES disso chegar ao robô, ele digita
               e manda marcar — e a marca de "fora da fila" sumiria sem aviso,
               dando o serviço por feito. Quem decide é quem parou, não a
               planilha velha. */
            if (ja.startsWith("fora da fila")) {
              foraDaFila.push([String(lote), String(chave)]);
              continue;
            }
            atual[chave] = "Desmembrado";
            desm[k] = atual;
            novas++;
          }
          if (novas) {
            /* A HORA DA EXECUÇÃO (08/12/2026). O aviso de "N lotes
               desmembrados" do admin não tinha como dizer quando aquilo
               aconteceu: a marca é só a palavra "Desmembrado". O carimbo
               fica no próprio arquivo, ao lado dos "lote:N", e sai de
               graça no `get`. É gravado SÓ aqui, que é o único caminho
               em que linha vira desmembrada — nem o "save" (desmarcar,
               fora da fila) nem a varredura dos inativos o movem.
               Quem lê o arquivo trata a chave pelo nome ou pula o que
               não é objeto; por isso ele não atrapalha ninguém. */
            desm.atualizadoEm = new Date().toISOString();
            await saveFile(GITHUB_DESM, desm, sha,
                           `robo: ${novas} linha(s) desmembrada(s)`);
          }
          const quantosLotes = Object.keys(desm)
            .filter((k) => k.startsWith("lote:")).length;
          return new Response(
            JSON.stringify({ success: true, novas, lotes: quantosLotes,
                             foraDaFila }),
            { status: 200, headers: corsHeaders });
        }

        // ── clientes sem compra (CMS PASS) ─────────────────────────────
        // getSemCompra (público): o lote e as respostas, lidos na hora. A
        // tela filtra pelo vendedor; os dois arquivos são pequenos.
        if (body.action === "getSemCompra") {
          const [l, r] = await Promise.all([getFile(GITHUB_SC_LOTE), getFile(GITHUB_SC_RESPOSTAS)]);
          return new Response(JSON.stringify({
            lote: l.content || null,
            respostas: Array.isArray(r.content) ? r.content : []
          }), { status: 200, headers: corsHeaders });
        }

        // responderSemCompra { lote_id, lider_cod, marca, motivo, observacao, respondido_por }
        // Sempre acrescenta uma linha; nunca altera nem apaga as que existem.
        // O vendedor do cartão vem do lote, não de quem manda: a CMS pode
        // responder pelo vendedor e a linha continua sendo daquele código.
        if (body.action === "responderSemCompra") {
          const recusa = (error) => new Response(JSON.stringify({ success: false, error }), { status: 400, headers: corsHeaders });
          const loteId = String(body.lote_id || "").trim();
          const lider = String(body.lider_cod || "").trim();
          const marca = String(body.marca || "").trim();
          const motivo = String(body.motivo || "").trim();
          const obs = String(body.observacao || "").trim().slice(0, 600);
          const quem = String(body.respondido_por || "").trim().slice(0, 80);
          if (!quem) return recusa("Entre no Portal de novo para responder.");
          const { content: lote } = await getFile(GITHUB_SC_LOTE);
          if (!lote || lote.id !== loteId) return recusa("Este lote não está mais aberto. Atualize a tela.");
          const cartao = (lote.clientes || []).find(c => c.l === lider && c.m === marca);
          if (!cartao) return recusa("Este cliente não está no lote. Atualize a tela.");
          const mot = (lote.motivos || []).find(m => m.chave === motivo && m.ativo !== false);
          if (!mot) return recusa("Escolha um dos motivos da lista.");
          if (mot.exige_obs && !obs) return recusa("No \"" + mot.rotulo + "\" a observação é obrigatória.");
          const linha = {
            id_origem: crypto.randomUUID(),
            lote_id: loteId,
            vendedor_cod: cartao.v,
            respondido_por: quem,
            lider_cod: lider,
            porta_cod: null,
            marca,
            motivo,
            observacao: obs || null,
            respondido_em: new Date().toISOString()
          };
          // Cada tentativa relê o arquivo: duas respostas ao mesmo tempo não
          // podem apagar uma à outra.
          await comRetry(async () => {
            const { content, sha } = await getFile(GITHUB_SC_RESPOSTAS);
            const lista = Array.isArray(content) ? content : [];
            lista.push(linha);
            await saveFile(GITHUB_SC_RESPOSTAS, lista, sha,
              `sem compra: ${cartao.f || lider} (${marca}) - ${mot.rotulo}`, true);
          });
          return new Response(JSON.stringify({ success: true, resposta: linha }), { status: 200, headers: corsHeaders });
        }

        // ── aviso de cliente inativo com pedido para faturar ───────────
        // Os casos vem prontos de data/clientes-ebm.json, montados pelo robo
        // CMS_CLIENTES: o Portal nao cruza nada. Filtrar aqui, e nao na tela,
        // existe porque o arquivo inteiro passa de 2 MB e quem abre o aviso
        // esta no celular.
        if (body.action === "getAlertaCarteira") {
          // soRegistros: quem ja leu o cadastro (o painel do escritorio)
          // pede so as linhas de resposta - sem isto a tela baixaria o
          // clientes-ebm.json (2 MB) duas vezes a cada abertura.
          if (body.soRegistros === true) {
            const g = await getFile(GITHUB_ALERTA_REGISTROS);
            return new Response(JSON.stringify({
              casos: [], registros: Array.isArray(g.content) ? g.content : [],
              soRegistros: true
            }), { status: 200, headers: corsHeaders });
          }
          const [c, g] = await Promise.all([
            getFile(GITHUB_CLIENTES_EBM), getFile(GITHUB_ALERTA_REGISTROS)]);
          const cad = c.content || {};
          const a = cad.alertaCarteira || {};
          const porVend = a.porVendedor || {};
          const vend = String(body.vendedor || "").trim();
          const tudo = body.tudo === true;
          const casos = [];
          if (tudo) {
            for (const [v, lista] of Object.entries(porVend)) {
              for (const x of (lista || [])) casos.push({ ...x, vendedor_cod: v });
            }
            for (const x of (a.semDono || [])) casos.push({ ...x, vendedor_cod: null });
          } else if (vend) {
            for (const x of (porVend[vend] || [])) casos.push({ ...x, vendedor_cod: vend });
          }
          const meus = new Set(casos.map(x => String(x.cod)));
          const todos = Array.isArray(g.content) ? g.content : [];
          const registros = tudo ? todos
            : todos.filter(x => x && meus.has(String(x.cliente_cod)));
          return new Response(JSON.stringify({
            casos, registros,
            geradoEm: String(a.geradoEm || ""),
            conferencia: String(cad.alertaConferencia || "")
          }), { status: 200, headers: corsHeaders });
        }

        // responderAlertaCarteira { cliente_cod, acao, respondido_por }
        // acao = "visto" (o aviso apareceu) ou "resolvendo" (ele disse que
        // esta cuidando). Sempre acrescenta uma linha; nunca altera nem
        // apaga as que existem. O vendedor da linha vem do ARQUIVO, nao de
        // quem manda: a CMS pode registrar pelo vendedor e a linha continua
        // sendo daquele codigo.
        if (body.action === "responderAlertaCarteira") {
          const recusa = (error) => new Response(JSON.stringify({ success: false, error }),
            { status: 400, headers: corsHeaders });
          const cod = String(body.cliente_cod || "").trim();
          const acao = String(body.acao || "").trim();
          const quem = String(body.respondido_por || "").trim().slice(0, 80);
          if (!quem) return recusa("Entre no Portal de novo para registrar.");
          if (acao !== "visto" && acao !== "resolvendo") {
            return recusa("Só sei registrar \"visto\" ou \"resolvendo\".");
          }
          const { content: cad } = await getFile(GITHUB_CLIENTES_EBM);
          const a = (cad && cad.alertaCarteira) || {};
          let vendedor = null, nome = "", achou = false;
          for (const [v, lista] of Object.entries(a.porVendedor || {})) {
            const achado = (lista || []).find(x => String(x.cod) === cod);
            if (achado) { vendedor = v; nome = achado.nome || ""; achou = true; break; }
          }
          if (!achou) {
            const achado = (a.semDono || []).find(x => String(x.cod) === cod);
            if (achado) { nome = achado.nome || ""; achou = true; }
          }
          if (!achou) return recusa("Este cliente não está no aviso. Atualize a tela.");
          const linha = {
            id_origem: crypto.randomUUID(),
            cliente_cod: cod,
            cliente_nome: nome,
            vendedor_cod: vendedor,
            respondido_por: quem,
            acao,
            registrado_em: new Date().toISOString()
          };
          // Cada tentativa rele o arquivo: dois registros ao mesmo tempo nao
          // podem apagar um ao outro.
          await comRetry(async () => {
            const { content, sha } = await getFile(GITHUB_ALERTA_REGISTROS);
            const lista = Array.isArray(content) ? content : [];
            lista.push(linha);
            await saveFile(GITHUB_ALERTA_REGISTROS, lista, sha,
              `alerta inativo: ${nome || cod} - ${acao}`, true);
          });
          return new Response(JSON.stringify({ success: true, registro: linha }),
            { status: 200, headers: corsHeaders });
        }

        // ── aviso "entrou no Showroom" (08/12/2026) ─────────────────────
        // Quem calcula é a automação do GitHub (.github/workflows/nexo-showroom.yml,
        // scripts/nexo_showroom.mjs), com o mesmo js/disponivel.js da tela. Aqui só
        // fica a "foto" anterior (o que já tinha), as últimas novidades (o Nexo
        // mostra ao tocar no aviso) e o envio para todo aparelho inscrito.
        //   notifShowroom {etapa:"ler"}                         → { snap }
        //   notifShowroom {etapa:"gravar", snap, lote?, msg?}   → grava e avisa todos
        //   getNovidadesShowroom                                → { lotes } (público)
        if (body.action === "notifShowroom" || body.action === "getNovidadesShowroom") {
          const resp = (o, st = 200) => new Response(JSON.stringify(o), { status: st, headers: corsHeaders });
          if (!env.SACOLAS) return resp({ success: false, error: "Armazenamento nao configurado." }, 501);
          const lotes = (await env.SACOLAS.get("notif:showroom:lotes", { type: "json" })) || [];
          if (body.action === "getNovidadesShowroom") return resp({ success: true, lotes });
          if (!tokenDosAvisos(env, request)) return resp({ success: false, error: "Sem permissao." }, 403);
          if (body.etapa === "ler") return resp({ success: true, snap: (await env.SACOLAS.get("notif:showroom:snap", { type: "json" })) || null });
          if (body.etapa !== "gravar" || !body.snap || typeof body.snap !== "object") return resp({ success: false, error: "etapa invalida" }, 400);
          await env.SACOLAS.put("notif:showroom:snap", JSON.stringify(body.snap));
          let envio = null;
          if (body.lote && Array.isArray(body.lote.itens) && body.lote.itens.length) {
            lotes.push({ em: new Date().toISOString(), itens: body.lote.itens.slice(0, 400) });
            await env.SACOLAS.put("notif:showroom:lotes", JSON.stringify(lotes.slice(-15)));
          }
          if (body.msg && body.msg.titulo) {
            // Todo mundo que usa o Nexo: quem ligou as notificações e quem tem conversa guardada
            // (esse recebe o aviso só no chat) (09/12/2026).
            const codigos = new Set();
            for (const prefixo of ["notif:subs:", "nexo:conversa:"]) {
              let cursor;
              do {
                const pg = await env.SACOLAS.list({ prefix: prefixo, cursor });
                for (const k of pg.keys) codigos.add(k.name.slice(prefixo.length));
                cursor = pg.list_complete ? null : pg.cursor;
              } while (cursor);
            }
            envio = [];
            for (const c of codigos) envio.push({ codigo: c, ...(await enviarNotif(env, c, body.msg)) });
          }
          return resp({ success: true, envio });
        }

        // ── alertas de produto do Nexo (08/12/2026) ─────────────────────
        // O vendedor espera um produto aparecer no Showroom; a automação do Showroom
        // (scripts/nexo_alertas.mjs) confere a cada mudança e avisa. Um registro por
        // vendedor: alerta:prod:<código> = [ { id, art, cor ('' = qualquer cor), nome,
        // marca, criado, validade, ultimaVez, avisadoEm, pendente } ].
        //   alertasProduto {op:"listar"|"criar"|"remover"|"manter", codigo, ...}
        //   alertasProduto {op:"todos"} e {op:"marcar", mudancas} → só a automação (token)
        if (body.action === "alertasProduto") {
          const resp = (o, st = 200) => new Response(JSON.stringify(o), { status: st, headers: corsHeaders });
          if (!env.SACOLAS) return resp({ success: false, error: "Armazenamento nao configurado." }, 501);
          const LIMITE = 20, VALIDADE = 60 * 86400000;
          const hojeIso = () => new Date().toISOString();
          const vivos = l => (Array.isArray(l) ? l : []).filter(x => x && x.id && Date.parse(x.validade || 0) > Date.now());
          if (body.op === "todos" || body.op === "marcar") {
            if (!tokenDosAvisos(env, request)) return resp({ success: false, error: "Sem permissao." }, 403);
            if (body.op === "todos") {
              const porVendedor = {}; let cur;
              do {
                const pg = await env.SACOLAS.list({ prefix: "alerta:prod:", cursor: cur });
                for (const k of pg.keys) { const l = vivos(await env.SACOLAS.get(k.name, { type: "json" })); if (l.length) porVendedor[k.name.slice("alerta:prod:".length)] = l; }
                cur = pg.list_complete ? null : pg.cursor;
              } while (cur);
              return resp({ success: true, porVendedor });
            }
            // marcar: { "<código>": [ { id, ultimaVez?, avisadoEm?, pendente? } ] } — só esses campos mudam.
            const mud = body.mudancas && typeof body.mudancas === "object" ? body.mudancas : {};
            for (const [cod, lista] of Object.entries(mud)) {
              if (!/^[0-9A-Za-z_-]{1,32}$/.test(cod) || !Array.isArray(lista)) continue;
              const k = `alerta:prod:${cod}`, atual = vivos(await env.SACOLAS.get(k, { type: "json" }));
              for (const m of lista) {
                const a = atual.find(x => x.id === m.id); if (!a) continue;
                if (m.ultimaVez) a.ultimaVez = String(m.ultimaVez).slice(0, 10);
                if (m.avisadoEm) { a.avisadoEm = String(m.avisadoEm).slice(0, 30); a.pendente = true; if (m.onde) a.onde = String(m.onde).slice(0, 200); }
              }
              await env.SACOLAS.put(k, JSON.stringify(atual));
            }
            return resp({ success: true });
          }
          const codigo = String(body.codigo || "").trim();
          if (!/^[0-9A-Za-z_-]{1,32}$/.test(codigo)) return resp({ success: false, error: "Codigo invalido." }, 400);
          const chave = `alerta:prod:${codigo}`;
          let lista = vivos(await env.SACOLAS.get(chave, { type: "json" }));
          const grava = async () => { await env.SACOLAS.put(chave, JSON.stringify(lista)); return resp({ success: true, alertas: lista }); };
          if (body.op === "listar") return resp({ success: true, alertas: lista });
          if (body.op === "criar") {
            const a = body.alerta || {};
            const art = String(a.art || "").trim().toUpperCase().slice(0, 30), cor = String(a.cor || "").trim().toUpperCase().slice(0, 30);
            if (!art) return resp({ success: false, error: "Falta o produto." }, 400);
            const igual = lista.find(x => x.art === art && x.cor === cor);
            if (igual) { igual.validade = new Date(Date.now() + VALIDADE).toISOString(); return grava(); }
            if (lista.length >= LIMITE) return resp({ success: false, error: `Limite de ${LIMITE} alertas. Apague um para criar outro.`, limite: true }, 400);
            lista.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), art, cor,
              nome: String(a.nome || art).slice(0, 80), marca: String(a.marca || "").slice(0, 10),
              criado: hojeIso(), validade: new Date(Date.now() + VALIDADE).toISOString(),
              // Já está no Showroom quando cria: conta como visto hoje, para não avisar o que ele já sabe.
              ultimaVez: a.jaTem ? hojeIso().slice(0, 10) : "", avisadoEm: "", pendente: false });
            return grava();
          }
          if (body.op === "remover") { lista = lista.filter(x => x.id !== String(body.id || "")); return grava(); }
          if (body.op === "manter") {
            const a = lista.find(x => x.id === String(body.id || ""));
            if (a) { a.pendente = false; a.validade = new Date(Date.now() + VALIDADE).toISOString(); }
            return grava();
          }
          return resp({ success: false, error: "op invalida" }, 400);
        }

        // ── notificações do Nexo no celular (07/12/2026) ───────────────
        // Web Push sem conteúdo: o aviso chega vazio e o service worker do
        // Portal (sw.js) busca o texto aqui, em pegarNotif. Assim não precisa
        // cifrar a mensagem, só assinar (VAPID). A chave privada mora no
        // segredo VAPID_PRIVATE (JWK); a pública está no código, de propósito.
        // Escolha de cada vendedor (08/12/2026): notif:prefs:<código> = { off: [etiquetas desligadas] }.
        // Guarda o que está DESLIGADO: aviso novo já nasce ligado para todos.
        //   getPrefsNotif {codigo} → { off }      salvarPrefsNotif {codigo, off}
        if (["inscreverNotif", "desinscreverNotif", "testeNotif", "pegarNotif", "enviarNotif", "getPrefsNotif", "salvarPrefsNotif"].includes(body.action)) {
          if (!env.SACOLAS) {
            return new Response(JSON.stringify({ success: false, error: "Armazenamento nao configurado." }), { status: 501, headers: corsHeaders });
          }
          const resp = (o, st = 200) => new Response(JSON.stringify(o), { status: st, headers: corsHeaders });
          if (body.action === "pegarNotif") {
            const endpoint = String(body.endpoint || "");
            if (!endpoint) return resp({ msgs: [] });
            const k = "notif:fila:" + await notifId(endpoint);
            const fila = (await env.SACOLAS.get(k, { type: "json" })) || [];
            if (fila.length) await env.SACOLAS.delete(k);
            return resp({ msgs: fila });
          }
          if (body.action === "enviarNotif") {
            // Mandar para outra pessoa só com o token do admin (não vira canal de spam).
            if (!tokenDosAvisos(env, request)) return resp({ success: false, error: "Sem permissao." }, 403);
            const para = Array.isArray(body.para) ? body.para : [body.para];
            const r = [];
            for (const c of para) r.push({ codigo: c, ...(await enviarNotif(env, String(c), { titulo: body.titulo, texto: body.texto, url: body.url, tag: body.tag })) });
            return resp({ success: true, resultado: r });
          }
          const codigo = String(body.codigo || "").trim();
          if (!/^[0-9A-Za-z_-]{1,32}$/.test(codigo)) return resp({ success: false, error: "Codigo invalido." }, 400);
          if (body.action === "getPrefsNotif") {
            const pr = (await env.SACOLAS.get(`notif:prefs:${codigo}`, { type: "json" })) || {};
            return resp({ success: true, off: Array.isArray(pr.off) ? pr.off : [] });
          }
          if (body.action === "salvarPrefsNotif") {
            const off = (Array.isArray(body.off) ? body.off : []).map(t => String(t).slice(0, 40)).filter(t => /^[a-z0-9-]+$/.test(t)).slice(0, 30);
            await env.SACOLAS.put(`notif:prefs:${codigo}`, JSON.stringify({ off, em: new Date().toISOString() }));
            return resp({ success: true, off });
          }
          const chave = `notif:subs:${codigo}`;
          let subs = (await env.SACOLAS.get(chave, { type: "json" })) || [];
          if (body.action === "inscreverNotif") {
            const sub = body.sub || {};
            if (!sub.endpoint || !/^https:\/\//.test(sub.endpoint)) return resp({ success: false, error: "Inscricao invalida." }, 400);
            subs = subs.filter(x => x.endpoint !== sub.endpoint);
            // Um aparelho é de um login só (08/12/2026): trocou de usuário no mesmo aparelho, ele sai da lista do anterior.
            let cur;
            do {
              const pg = await env.SACOLAS.list({ prefix: "notif:subs:", cursor: cur });
              for (const k of pg.keys) {
                if (k.name === chave) continue;
                const outros = (await env.SACOLAS.get(k.name, { type: "json" })) || [];
                const fica = outros.filter(x => x.endpoint !== sub.endpoint);
                if (fica.length !== outros.length) await env.SACOLAS.put(k.name, JSON.stringify(fica));
              }
              cur = pg.list_complete ? null : pg.cursor;
            } while (cur);
            subs.push({ endpoint: sub.endpoint, em: new Date().toISOString(), nome: String(body.nome || "").slice(0, 60), aparelho: String(body.aparelho || "").slice(0, 120) });
            subs = subs.slice(-10);
            await env.SACOLAS.put(chave, JSON.stringify(subs));
            return resp({ success: true, aparelhos: subs.length });
          }
          if (body.action === "desinscreverNotif") {
            subs = subs.filter(x => x.endpoint !== String(body.endpoint || ""));
            await env.SACOLAS.put(chave, JSON.stringify(subs));
            return resp({ success: true, aparelhos: subs.length });
          }
          // testeNotif: só para o próprio código. Com chat:true é o teste completo de um aviso (título,
          // etiqueta e o balão no chat), para conferir como chega (09/12/2026).
          if (body.chat && AVISO_ATALHO[String(body.tag || "")]) {
            const r = await enviarNotif(env, codigo, { titulo: String(body.titulo || "Nexo").slice(0, 80), texto: body.texto || "", url: String(body.url || "./").slice(0, 300), tag: String(body.tag) });
            return resp({ success: true, ...r });
          }
          const r = await enviarNotif(env, codigo, { titulo: "Nexo", texto: body.texto || "Notificações ligadas! É assim que os avisos do Nexo vão chegar.", url: "./assistente/?agente=1", tag: "teste" });
          return resp({ success: true, ...r });
        }

        // ── histórico da conversa do Nexo (07/12/2026) ─────────────────
        // Uma conversa só por pessoa (pelo código do login), vista em
        // qualquer aparelho. Fica no mesmo KV das sacolas, NUNCA espelhada
        // no GitHub (o repositório é público). O que tem mais de 30 dias sai
        // a cada leitura/gravação, e a chave inteira expira em 30 dias sem uso.
        if (body.action === "getConversaNexo" || body.action === "addConversaNexo" || body.action === "limparConversaNexo") {
          if (!env.SACOLAS) {
            return new Response(JSON.stringify({ success: false, error: "Historico no servidor nao configurado." }),
              { status: 501, headers: corsHeaders });
          }
          const codigo = String(body.codigo || "").trim();
          if (!/^[0-9A-Za-z_-]{1,32}$/.test(codigo)) {
            return new Response(JSON.stringify({ success: false, error: "Codigo invalido." }),
              { status: 400, headers: corsHeaders });
          }
          const chave = `nexo:conversa:${codigo}`;
          const TTL = 60 * 60 * 24 * 30, corte = Date.now() - TTL * 1000;
          const podar = g => ({ itens: (Array.isArray(g && g.itens) ? g.itens : []).filter(x => Date.parse(x.em) >= corte),
                                msgs: Array.isArray(g && g.msgs) ? g.msgs : [] });

          if (body.action === "limparConversaNexo") {
            await env.SACOLAS.delete(chave);
            return new Response(JSON.stringify({ success: true }), { status: 200, headers: corsHeaders });
          }
          const g = podar(await env.SACOLAS.get(chave, { type: "json" }));
          if (body.action === "getConversaNexo") {
            return new Response(JSON.stringify(g), { status: 200, headers: corsHeaders });
          }

          // addConversaNexo: acrescenta (nunca troca), para dois aparelhos não apagarem um ao outro.
          const novos = Array.isArray(body.novos) ? body.novos : [];
          const ids = new Set(g.itens.map(x => x.id));
          for (const n of novos.slice(0, 20)) {
            if (!n || typeof n.html !== "string" || !n.id || ids.has(String(n.id))) continue;
            g.itens.push({ id: String(n.id).slice(0, 40), em: String(n.em || new Date().toISOString()).slice(0, 30),
                           quem: n.quem === "eu" ? "eu" : "ia", html: n.html.slice(0, 300000) });
            ids.add(String(n.id));
          }
          g.itens.sort((x, y) => String(x.em).localeCompare(String(y.em)));
          if (Array.isArray(body.msgs)) g.msgs = body.msgs.slice(-16).map(m => ({ role: m && m.role === "assistant" ? "assistant" : "user", content: String(m && m.content || "").slice(0, 6000) }));
          // Teto de tamanho: sai o mais antigo primeiro.
          let valor = JSON.stringify(g);
          while (valor.length > 4e6 && g.itens.length > 2) { g.itens.splice(0, 2); valor = JSON.stringify(g); }
          await env.SACOLAS.put(chave, valor, { expirationTtl: TTL });
          return new Response(JSON.stringify({ success: true, n: g.itens.length }), { status: 200, headers: corsHeaders });
        }

        // ── sacola do vendedor (CMS PASS) ──────────────────────────────
        // A sacola vivia so no aparelho: trocar de celular ou limpar o
        // navegador jogava fora a grade montada. Aqui ela fica no KV, uma
        // chave por vendedor e marca. Nao vai para o GitHub porque cada
        // ajuste de grade viraria um commit.
        // Publica como o resto das leituras do app: a vitrine roda no
        // navegador do vendedor e nao tem onde guardar segredo.
        if (body.action === "getSacola" || body.action === "saveSacola") {
          if (!env.SACOLAS) {
            return new Response(JSON.stringify({ success: false, error: "Sacola no servidor nao configurada." }),
              { status: 501, headers: corsHeaders });
          }
          const codigo = String(body.codigo || "").trim();
          const marca  = String(body.marca || "").trim().toLowerCase();
          if (!/^[0-9A-Za-z_-]{1,32}$/.test(codigo) || !/^[a-z]{1,12}$/.test(marca)) {
            return new Response(JSON.stringify({ success: false, error: "Vendedor ou marca invalidos." }),
              { status: 400, headers: corsHeaders });
          }
          const chave = `sacola:${codigo}:${marca}`;

          if (body.action === "getSacola") {
            const guardado = await env.SACOLAS.get(chave, { type: "json" });
            return new Response(JSON.stringify(guardado || { itens: null, em: null }),
              { status: 200, headers: corsHeaders });
          }

          // saveSacola. Sacola vazia tambem fica gravada, com a data: apagar a
          // chave fazia o outro aparelho achar que o servidor tinha perdido a
          // sacola e mandar a dele de volta — o esvaziar nao se espalhava.
          const itens = Array.isArray(body.itens) ? body.itens : null;
          if (!itens) {
            return new Response(JSON.stringify({ success: false, error: "Itens ausentes." }),
              { status: 400, headers: corsHeaders });
          }
          if (itens.length > 400) {
            return new Response(JSON.stringify({ success: false, error: "Sacola grande demais (max 400 itens)." }),
              { status: 413, headers: corsHeaders });
          }
          const em = new Date().toISOString();
          const valor = JSON.stringify({ itens, em, de: String(body.de || "").slice(0, 40) });
          if (valor.length > 2e6) {
            return new Response(JSON.stringify({ success: false, error: "Sacola grande demais." }),
              { status: 413, headers: corsHeaders });
          }
          // 90 dias sem mexer e a sacola se apaga sozinha.
          await env.SACOLAS.put(chave, valor, { expirationTtl: 60 * 60 * 24 * 90 });
          espelhar("kv/" + chave, JSON.parse(valor));
          return new Response(JSON.stringify({ success: true, em }), { status: 200, headers: corsHeaders });
        }

        // PATCH com action:"getMixGtm"/"saveMixGtm" → o mix do GTM.
        //
        // Cada vendedor reparte 100% da compra de cada modelo entre as cores,
        // e a CMS le isso tudo junto para digitar o pedido.
        //
        // Uma chave por vendedor, e nao um documento com todos dentro: dois
        // enviando ao mesmo tempo num documento so se apagariam, porque
        // ler-alterar-gravar perde o que chegou no meio. Com `codigo` devolve
        // so o daquele vendedor — e o que a tela dele precisa, e um nao ve o
        // mix do outro; sem `codigo`, devolve todos, que e o painel da CMS.
        if (body.action === "getMixGtm" || body.action === "saveMixGtm") {
          if (!env.SACOLAS) {
            return new Response(JSON.stringify({ success: false, error: "Armazenamento nao configurado." }),
              { status: 501, headers: corsHeaders });
          }
          const colecao = String(body.colecao || "").trim().toUpperCase();
          const marca   = String(body.marca || "oly").trim().toLowerCase();
          if (!/^[0-9A-Z]{1,10}$/.test(colecao) || !/^[a-z]{1,12}$/.test(marca)) {
            return new Response(JSON.stringify({ success: false, error: "Colecao ou marca invalidas." }),
              { status: 400, headers: corsHeaders });
          }
          const prefixo = `gtmmix:${colecao}:${marca}:`;
          const codigoOk = (c) => /^[0-9A-Za-z_-]{1,32}$/.test(c);

          if (body.action === "getMixGtm") {
            const codigo = String(body.codigo || "").trim();
            if (codigo) {
              if (!codigoOk(codigo)) {
                return new Response(JSON.stringify({ success: false, error: "Vendedor invalido." }),
                  { status: 400, headers: corsHeaders });
              }
              const um = await env.SACOLAS.get(prefixo + codigo, { type: "json" });
              return new Response(JSON.stringify(um ? { [codigo]: um } : {}),
                { status: 200, headers: corsHeaders });
            }
            const todos = {};
            let cursor = undefined;
            for (let volta = 0; volta < 20; volta++) {
              const pagina = await env.SACOLAS.list({ prefix: prefixo, cursor });
              for (const k of pagina.keys) {
                const v = await env.SACOLAS.get(k.name, { type: "json" });
                if (v && v.codigo) todos[String(v.codigo)] = v;
              }
              if (pagina.list_complete) break;
              cursor = pagina.cursor;
            }
            return new Response(JSON.stringify(todos), { status: 200, headers: corsHeaders });
          }

          // saveMixGtm — o mix de UM vendedor, assinado com o codigo dele.
          const mix = (body.mix && typeof body.mix === "object") ? body.mix : null;
          const codigo = String((mix && mix.codigo) || "").trim();
          if (!mix || !codigoOk(codigo) || !Array.isArray(mix.itens)) {
            return new Response(JSON.stringify({ success: false, error: "Mix invalido." }),
              { status: 400, headers: corsHeaders });
          }
          if (mix.itens.length > 600) {
            return new Response(JSON.stringify({ success: false, error: "Mix grande demais." }),
              { status: 413, headers: corsHeaders });
          }
          // So os campos que a tela usa, e com tamanho limitado: o que chega
          // daqui vem de um navegador, nao de alguem de confianca.
          const registro = {
            codigo,
            nome: String(mix.nome || "").slice(0, 60),
            em: new Date().toISOString(),
            itens: mix.itens.map((it) => ({
              artigo:  String(it && it.artigo  || "").slice(0, 20),
              produto: String(it && it.produto || "").slice(0, 60),
              cor:     String(it && it.cor     || "").slice(0, 20),
              rotulo:  String(it && it.rotulo  || "").slice(0, 40),
              pct: Math.max(0, Math.min(100, Math.round(Number(it && it.pct) || 0)))
            }))
          };
          const valor = JSON.stringify(registro);
          if (valor.length > 2e6) {
            return new Response(JSON.stringify({ success: false, error: "Mix grande demais." }),
              { status: 413, headers: corsHeaders });
          }
          // Um ano: o mix vale a temporada inteira, nao a semana.
          await env.SACOLAS.put(prefixo + codigo, valor, { expirationTtl: 60 * 60 * 24 * 365 });
          espelhar("kv/" + prefixo + codigo, registro);
          return new Response(JSON.stringify({ success: true, em: registro.em }),
            { status: 200, headers: corsHeaders });
        }

        // ---- quando cada base foi publicada ----
        //
        // Os arquivos do Showroom sao listas puras, sem cabecalho de data, e
        // o Last-Modified do GitHub Pages responde a hora do DEPLOY para
        // todos iguais. Quem sabe a hora de verdade e quem grava, e e aqui.
        //
        // Vai no KV e nao num arquivo: um arquivo renderia um commit a mais
        // a cada publicacao, so para guardar uma data.
        const carimbar = async (o_que) => {
          if (!env.SACOLAS) return;
          try { await env.SACOLAS.put("atualizado:" + o_que, new Date().toISOString()); }
          catch (e) { /* o carimbo nao vale derrubar a publicacao */ }
        };

        // PATCH com action:"getAtualizado" → quando cada base subiu. Publico:
        // e o que o portal mostra no card, antes de abrir o aplicativo.
        if (body.action === "getAtualizado") {
          if (!env.SACOLAS) {
            return new Response(JSON.stringify({}), { status: 200, headers: corsHeaders });
          }
          const quais = ["dispo", "disponibilidades"];
          const saida = {};
          for (const q of quais) {
            try {
              const v = await env.SACOLAS.get("atualizado:" + q);
              if (v) saida[q] = v;
            } catch (e) { /* segue sem esse */ }
          }
          return new Response(JSON.stringify(saida), { status: 200, headers: corsHeaders });
        }

        // PATCH com action:"getDispo" → retorna dispo.json
        // Repassa o arquivo CRU (ver streamFile). Ler o base64, decodificar,
        // parsear e stringificar de volta custava CPU demais: desde que o
        // bolsão 1S27 entrou, o dispo.json passou de 400 KB e a Cloudflare
        // matava uma de cada cinco chamadas com erro 1102 — a tela do
        // vendedor dizia "não foi possível carregar a DISPO" e parecia que o
        // app tinha caído. É a mesma correção que pedidos.json já tinha.
        if (body.action === "getDispo") {
          return await streamFile(GITHUB_DISPO, "[]");
        }

        // PATCH com action:"saveDispo" e data:[] → salva dispo.json completo
        if (body.action === "saveDispo" && body.data !== undefined) {
          const { sha } = await getFile(GITHUB_DISPO);
          await saveFile(GITHUB_DISPO, Array.isArray(body.data) ? body.data : [], sha, "update dispo");
          await carimbar("dispo");
          return new Response(JSON.stringify({ success: true }), { status: 200, headers: corsHeaders });
        }

        // PATCH com action:"getStatus" → retorna status do app (manutenção). Público.
        if (body.action === "getStatus") {
          const { content } = await getFile(GITHUB_STATUS);
          const status = (content && typeof content === "object")
            ? { paused: false, pausedGtm: false, message: "", ...content }
            : { paused: false, pausedGtm: false, message: "" };
          return new Response(JSON.stringify(status), { status: 200, headers: corsHeaders });
        }

        // PATCH com action:"saveStatus" → pausa/retoma o app (write, exige admin)
        if (body.action === "saveStatus" && body.data !== undefined) {
          const { sha } = await getFile(GITHUB_STATUS);
          const status = {
            paused: !!body.data.paused,
            pausedGtm: !!body.data.pausedGtm,
            message: String(body.data.message || ""),
            updatedAt: new Date().toISOString()
          };
          const oQue = status.paused && status.pausedGtm ? "repasse e GTM pausados"
                     : status.paused ? "repasse pausado"
                     : status.pausedGtm ? "GTM pausado"
                     : "entrada retomada";
          await saveFile(GITHUB_STATUS, status, sha, "vitrine: " + oQue);
          return new Response(JSON.stringify({ success: true, status }), { status: 200, headers: corsHeaders });
        }

        // PATCH com action:"getFichas" → ficha técnica por "ARTIGO|COR". Público:
        // a vitrine mostra composição e origem para o vendedor.
        if (body.action === "getFichas") {
          const { content } = await getFile(GITHUB_FICHAS);
          const fichas = (content && typeof content === "object" && !Array.isArray(content)) ? content : {};
          return new Response(JSON.stringify(fichas), { status: 200, headers: corsHeaders });
        }

        // PATCH com action:"getRateio" → cotas por vendedor (objeto por Nº). Público.
        if (body.action === "getRateio") {
          const { content } = await getFile(GITHUB_RATEIO);
          const rateio = (content && typeof content === "object" && !Array.isArray(content)) ? content : {};
          return new Response(JSON.stringify(rateio), { status: 200, headers: corsHeaders });
        }

        // PATCH com action:"saveRateio" → grava cotas (write, exige admin)
        if (body.action === "saveRateio" && body.data !== undefined) {
          const { sha } = await getFile(GITHUB_RATEIO);
          const data = (body.data && typeof body.data === "object" && !Array.isArray(body.data)) ? body.data : {};
          await saveFile(GITHUB_RATEIO, data, sha, "update rateio");
          return new Response(JSON.stringify({ success: true }), { status: 200, headers: corsHeaders });
        }

        // PATCH com action:"getCampanhas" → campanhas de incentivo (lista). Público:
        // o vendedor precisa ler para saber o que está valendo.
        if (body.action === "getCampanhas") {
          const { content } = await getFile(GITHUB_CAMPANHAS);
          const lista = Array.isArray(content) ? content : [];
          return new Response(JSON.stringify(lista), { status: 200, headers: corsHeaders });
        }

        // PATCH com action:"saveCampanhas" → grava a lista inteira (write, exige admin)
        if (body.action === "saveCampanhas" && body.data !== undefined) {
          const { sha } = await getFile(GITHUB_CAMPANHAS);
          const lista = Array.isArray(body.data) ? body.data : [];
          await saveFile(GITHUB_CAMPANHAS, lista, sha, "update campanhas");
          return new Response(JSON.stringify({ success: true }), { status: 200, headers: corsHeaders });
        }

        // ── TRADE SQUASH: só mostra a foto, não grava ─────────────────────
        // { action:"tsPreviaImagem", marca:"oly"|"ua", artigo, cor }
        //   → { success, achou:true, base64:"data:image/jpeg;base64,..." } ou { success, achou:false, motivo }
        // As Amostras mostram a foto e perguntam antes; quem grava depois é o
        // salvarImagemCatalogo (com o base64 que veio daqui).
        if (body.action === "tsPreviaImagem") {
          const tenant = TS_TENANTS[String(body.marca || "oly").toLowerCase()];
          const artigo = String(body.artigo || "").trim();
          const cor = String(body.cor || "").trim();
          if (!tenant || !artigo || !cor) {
            return new Response(JSON.stringify({ success: false, error: "Marca, artigo ou cor inválido." }), { status: 400, headers: corsHeaders });
          }
          const nada = motivo => new Response(JSON.stringify({ success: true, achou: false, motivo }), { status: 200, headers: corsHeaders });
          for (let tentativa = 0; tentativa < 2; tentativa++) {
            try {
              const sessao = await tsSessao(tenant, tentativa > 0);
              const matches = await tsBuscar(sessao, artigo, cor);
              if (!matches.length || !matches[0].redirect) {
                // A UA usa outros códigos de cor (ex.: nosso SCSCBK x BKBKMP lá).
                // Sem a cor exata, devolve as cores que o artigo tem no Trade
                // Squash, para a pessoa escolher olhando a foto.
                const todas = await tsBuscar(sessao, artigo, "");
                const artN = tsSolto(artigo), vistas = new Set(), cores = [];
                for (const p of todas) {
                  const c = tsSolto(tsChaveSemTamanho(String((p && p.sku) || ""))).replace(artN, "");
                  if (!c || vistas.has(c) || !p.redirect) continue;
                  vistas.add(c);
                  cores.push({ cor: c, sku: p.sku, nome: String(p.name || p.title || p.label || p.description || "").slice(0, 80) });
                }
                return new Response(JSON.stringify({ success: true, achou: false, motivo: "Nenhum produto casou com artigo + cor", cores: cores.slice(0, 24) }), { status: 200, headers: corsHeaders });
              }
              const urlImg = await tsUrlImagem(sessao, matches[0].redirect, artigo);
              if (!urlImg) return nada("Produto sem imagem no Trade Squash");
              const ir = await fetch(urlImg, { headers: { "User-Agent": TS_UA_HEADER, Referer: sessao.showcase } });
              const tipo = ir.headers.get("Content-Type") || "";
              if (!ir.ok || !/image/i.test(tipo)) return nada(`Download falhou (${ir.status})`);
              const buf = await ir.arrayBuffer();
              if (buf.byteLength < 2048) return nada("Imagem suspeita (menos de 2 KB)");
              return new Response(JSON.stringify({
                success: true, achou: true, base64: `data:${tipo.split(";")[0]};base64,${tsBase64(buf)}`
              }), { status: 200, headers: corsHeaders });
            } catch (e) {
              const msg = String((e && e.message) || e);
              if (msg === "SESSAO_EXPIRADA" && tentativa === 0) { globalThis.__TS_SESSAO = null; continue; }
              return new Response(JSON.stringify({ success: false, error: "Trade Squash: " + msg }), { status: 200, headers: corsHeaders });
            }
          }
        }

        // { action:"salvarImagemCatalogo", artigo, cor, url? , base64? }
        // Baixa a imagem (url) ou recebe o arquivo (base64, para o upload) e grava
        // em Catalogo/<artigo>_<cor>.jpg, o mesmo nome que as outras telas leem.
        if (body.action === "salvarImagemCatalogo") {
          const artigo = String(body.artigo || "").trim();
          const cor = String(body.cor || "").trim();
          if (!artigo || !cor) {
            return new Response(JSON.stringify({ success: false, error: "Artigo ou cor vazio." }), { status: 400, headers: corsHeaders });
          }
          let b64 = "";
          if (body.base64) {
            b64 = String(body.base64).replace(/^data:[^,]*,/, "");
          } else if (/^https?:\/\//i.test(String(body.url || ""))) {
            const ir = await fetch(String(body.url), {
              headers: { "User-Agent": TS_UA_HEADER, "Accept": "image/avif,image/webp,image/*,*/*;q=0.8" },
              redirect: "follow"
            });
            if (!ir.ok) {
              return new Response(JSON.stringify({ success: false, error: `O site da foto respondeu ${ir.status}. Escolha outra.` }),
                { status: 200, headers: corsHeaders });
            }
            const tipo = ir.headers.get("Content-Type") || "";
            if (!/image/i.test(tipo)) {
              return new Response(JSON.stringify({ success: false, error: "O link não é uma imagem. Escolha outra." }),
                { status: 200, headers: corsHeaders });
            }
            b64 = tsBase64(await ir.arrayBuffer());
          } else {
            return new Response(JSON.stringify({ success: false, error: "Falta a imagem (url ou arquivo)." }), { status: 400, headers: corsHeaders });
          }
          const bytes = Math.floor(b64.length * 3 / 4);
          if (bytes < 2048) {
            return new Response(JSON.stringify({ success: false, error: "Imagem pequena demais (menos de 2 KB)." }), { status: 200, headers: corsHeaders });
          }
          if (bytes > 8 * 1024 * 1024) {
            return new Response(JSON.stringify({ success: false, error: "Imagem grande demais (mais de 8 MB)." }), { status: 200, headers: corsHeaders });
          }
          const nome = tsNomeArquivo(artigo, cor);
          const blobSha = await gitCreateBlobFromBase64(env.GITHUB_OWNER, env.GITHUB_REPO, b64);
          await gitCommitBlob(env.GITHUB_OWNER, env.GITHUB_REPO, env.GITHUB_BRANCH || "main", `Catalogo/${nome}`, blobSha,
            `amostras: imagem ${body.base64 ? "enviada" : "da web"} — ${nome}`);
          return new Response(JSON.stringify({ success: true, nome }), { status: 200, headers: corsHeaders });
        }

        // PATCH com action:"getAmostras" → estoque de amostras fora de linha
        // (data/amostras/estoque.json). Público: só leitura.
        if (body.action === "getAmostras") {
          const { content } = await getFile(GITHUB_AMOSTRAS);
          const lista = Array.isArray(content) ? content : [];
          return new Response(JSON.stringify(lista), { status: 200, headers: corsHeaders });
        }

        // PATCH com action:"addAmostras" → acrescenta amostras ao estoque
        // (write, exige admin). Lê o arquivo na hora e recusa a que já existe
        // com o mesmo artigo + cor + tamanho, para duas telas abertas não
        // gravarem a mesma amostra duas vezes. Devolve o que entrou e o que
        // ficou de fora por já estar lá.
        if (body.action === "addAmostras" && Array.isArray(body.data)) {
          const { content, sha } = await getFile(GITHUB_AMOSTRAS);
          const lista = Array.isArray(content) ? content : [];
          const chaveAm = a => [a.artigo, a.cor, a.tamanho]
            .map(v => String(v || "").toUpperCase().replace(/[^A-Z0-9]/g, "")).join("|");
          const existentes = new Set(lista.map(chaveAm));
          // trava: cor em linha não vira amostra (sem a lista, segue a tela)
          const soAm = v => String(v || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
          let linha = new Set();
          try {
            const { content: lc } = await getFile(GITHUB_AMOSTRAS_LINHA);
            if (lc && Array.isArray(lc.cores)) linha = new Set(lc.cores);
          } catch (e) { /* lista indisponível: não trava aqui */ }
          const agora = new Date().toISOString();
          const adicionadas = [], repetidas = [], emLinha = [];
          for (const a of body.data) {
            if (!a || !a.artigo || !a.cor) continue;
            if (linha.has(soAm(a.artigo) + "|" + soAm(a.cor))) { emLinha.push(a); continue; }
            const k = chaveAm(a);
            if (existentes.has(k)) { repetidas.push(a); continue; }
            existentes.add(k);
            adicionadas.push({
              id: crypto.randomUUID(),
              artigo: String(a.artigo).trim(),
              descricao: String(a.descricao || "").trim(),
              cor: String(a.cor).trim().toUpperCase(),
              descricaoCor: String(a.descricaoCor || "").trim(),
              genero: String(a.genero || "").trim(),
              tamanho: String(a.tamanho || "").trim(),
              quantidade: Math.max(1, parseInt(a.quantidade, 10) || 1),
              preco: Number(a.preco) || 0,
              // preço da etiqueta; a amostra sai pela metade (preco)
              precoOriginal: Number(a.precoOriginal) || 0,
              foto: String(a.foto || "").trim(),
              cadastradoEm: agora
            });
          }
          if (adicionadas.length) {
            await saveFile(GITHUB_AMOSTRAS, lista.concat(adicionadas), sha,
              `amostras: +${adicionadas.length} no estoque`);
          }
          return new Response(JSON.stringify({ success: true, adicionadas, repetidas, emLinha }),
            { status: 200, headers: corsHeaders });
        }

        // PATCH com action:"updateAmostra" → ajusta tamanho, quantidade, preço,
        // descrição da cor e/ou foto de
        // uma amostra pelo id (write, exige admin). Recusa trocar para um
        // tamanho que já existe no mesmo artigo + cor.
        if (body.action === "updateAmostra" && body.id) {
          const { content, sha } = await getFile(GITHUB_AMOSTRAS);
          const lista = Array.isArray(content) ? content : [];
          const am = lista.find(a => a.id === body.id);
          if (!am) return new Response(JSON.stringify({ success: false, error: "Amostra não encontrada. Atualize a tela." }), { status: 404, headers: corsHeaders });
          const so = v => String(v || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
          if (body.tamanho !== undefined) {
            const tam = String(body.tamanho).trim();
            const outra = lista.find(a => a.id !== am.id && a.artigo === am.artigo && so(a.cor) === so(am.cor) && so(a.tamanho) === so(tam));
            if (outra) return new Response(JSON.stringify({ success: false, error: `Já existe ${am.descricao} ${am.cor} no tamanho ${tam}.` }), { status: 409, headers: corsHeaders });
            am.tamanho = tam;
          }
          if (body.quantidade !== undefined) am.quantidade = Math.max(1, parseInt(body.quantidade, 10) || 1);
          if (body.preco !== undefined) am.preco = Math.max(0, Number(body.preco) || 0);
          if (body.precoOriginal !== undefined) am.precoOriginal = Math.max(0, Number(body.precoOriginal) || 0);
          if (body.descricaoCor !== undefined) am.descricaoCor = String(body.descricaoCor || "").trim();
          if (body.foto !== undefined) am.foto = String(body.foto || "").trim();
          am.alteradoEm = new Date().toISOString();
          await saveFile(GITHUB_AMOSTRAS, lista, sha, `amostras: ajuste ${am.artigo} ${am.cor}`);
          return new Response(JSON.stringify({ success: true, amostra: am }), { status: 200, headers: corsHeaders });
        }

        // ── CONFIG DA LOJA (CMS STORE) ─────────────────────────────────────
        // getAmostrasConfig (público) → { whatsapp, atende }
        if (body.action === "getAmostrasConfig") {
          const { content } = await getFile(GITHUB_AMOSTRAS_CONFIG);
          const c = content && typeof content === "object" && !Array.isArray(content) ? content : {};
          return new Response(JSON.stringify({ success: true, whatsapp: c.whatsapp || "", atende: c.atende || "" }), { status: 200, headers: corsHeaders });
        }
        // saveAmostrasConfig { whatsapp, atende } (admin)
        if (body.action === "saveAmostrasConfig") {
          const whatsapp = String(body.whatsapp || "").replace(/\D/g, "");
          if (whatsapp.length < 12 || whatsapp.length > 13) {
            return new Response(JSON.stringify({ success: false, error: "WhatsApp inválido: use DDI + DDD + número." }), { status: 400, headers: corsHeaders });
          }
          const atende = String(body.atende || "").trim().slice(0, 40);
          const { sha } = await getFile(GITHUB_AMOSTRAS_CONFIG);
          await saveFile(GITHUB_AMOSTRAS_CONFIG, { whatsapp, atende, alteradoEm: new Date().toISOString() }, sha, "amostras: WhatsApp da loja");
          return new Response(JSON.stringify({ success: true, whatsapp, atende }), { status: 200, headers: corsHeaders });
        }

        // ── COMPROVANTES DE PAGAMENTO DAS AMOSTRAS ────────────────────────
        // O repositório é público, então o arquivo NÃO vai para o GitHub: fica no
        // KV (SACOLAS), na chave "comprovante:<lote ou id da venda>". No vendas.json
        // a venda só ganha o aviso { tipo, nome, em }. Ler exige o X-Admin-Token.
        const COMP_TIPOS = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
        const chaveComp = v => "comprovante:" + (v.lote || v.id);
        const respComp = (d, status = 200) => new Response(JSON.stringify(d), { status, headers: corsHeaders });
        // devolve { meta } ou { erro }
        function validarComprovante(c) {
          if (!env.SACOLAS) return { erro: "O Worker está sem o armazenamento de comprovantes (KV SACOLAS)." };
          const m = String((c && c.dados) || "").match(/^data:([\w/+.-]+);base64,([A-Za-z0-9+/=]+)$/);
          if (!m || !COMP_TIPOS.includes(m[1])) return { erro: "O comprovante precisa ser imagem (JPG, PNG) ou PDF." };
          if (m[2].length > 8 * 1024 * 1024) return { erro: "Comprovante grande demais (máximo 6 MB)." };
          return { meta: { tipo: m[1], nome: String(c.nome || "comprovante").slice(0, 80), em: new Date().toISOString() } };
        }
        const gravarComprovante = (chave, meta, dados) => env.SACOLAS.put(chave, JSON.stringify({ ...meta, dados }));

        // anexarComprovante { vendaId, comprovante:{ dados:dataURL, nome } } → vale para o lote inteiro
        // removerComprovante { vendaId }
        if ((body.action === "anexarComprovante" || body.action === "removerComprovante") && body.vendaId) {
          const { content: cv, sha } = await getFile(GITHUB_AMOSTRAS_VENDAS);
          const vendas = Array.isArray(cv) ? cv : [];
          const v = vendas.find(x => x.id === body.vendaId);
          if (!v) return respComp({ success: false, error: "Essa venda não está mais no registro. Atualize a tela." }, 404);
          const chave = chaveComp(v);
          const doLote = vendas.filter(x => chaveComp(x) === chave);
          if (body.action === "removerComprovante") {
            if (env.SACOLAS) await env.SACOLAS.delete(chave);
            doLote.forEach(x => { delete x.comprovante; });
            await saveFile(GITHUB_AMOSTRAS_VENDAS, vendas, sha, `amostras: comprovante removido (${v.comprador})`);
            return respComp({ success: true, vendas: doLote.map(x => x.id) });
          }
          const ck = validarComprovante(body.comprovante);
          if (ck.erro) return respComp({ success: false, error: ck.erro }, 400);
          await gravarComprovante(chave, ck.meta, body.comprovante.dados);
          doLote.forEach(x => { x.comprovante = ck.meta; });
          await saveFile(GITHUB_AMOSTRAS_VENDAS, vendas, sha, `amostras: comprovante de ${v.comprador}`);
          return respComp({ success: true, comprovante: ck.meta, vendas: doLote.map(x => x.id) });
        }

        // verComprovante { vendaId } → { tipo, nome, em, dados }
        if (body.action === "verComprovante" && body.vendaId) {
          if (!env.SACOLAS) return respComp({ success: false, error: "O Worker está sem o armazenamento de comprovantes (KV SACOLAS)." }, 500);
          const { content: cv } = await getFile(GITHUB_AMOSTRAS_VENDAS);
          const v = (Array.isArray(cv) ? cv : []).find(x => x.id === body.vendaId);
          if (!v) return respComp({ success: false, error: "Essa venda não está mais no registro." }, 404);
          const c = await env.SACOLAS.get(chaveComp(v), { type: "json" });
          if (!c) return respComp({ success: false, error: "Esta venda não tem comprovante guardado." }, 404);
          return respComp({ success: true, ...c });
        }

        // ── VENDAS DE AMOSTRAS ────────────────────────────────────────────
        // getVendasAmostras (público): data/amostras/vendas.json
        if (body.action === "getVendasAmostras") {
          const { content } = await getFile(GITHUB_AMOSTRAS_VENDAS);
          return new Response(JSON.stringify(Array.isArray(content) ? content : []), { status: 200, headers: corsHeaders });
        }

        // venderAmostra { id, quantidade, comprador, pagamento:"pix"|"dinheiro"|"cartao", valor }
        // Baixa do estoque (ou tira, se vendeu tudo) e registra a venda no MESMO commit.
        if (body.action === "venderAmostra" && body.id) {
          const PAGTOS = ["pix", "dinheiro", "cartao"];
          const comprador = String(body.comprador || "").trim();
          const pagamento = String(body.pagamento || "").toLowerCase();
          if (!comprador || !PAGTOS.includes(pagamento)) {
            return new Response(JSON.stringify({ success: false, error: "Falta o comprador ou a forma de pagamento." }), { status: 400, headers: corsHeaders });
          }
          const { content: ce } = await getFile(GITHUB_AMOSTRAS);
          const estoque = Array.isArray(ce) ? ce : [];
          const am = estoque.find(a => a.id === body.id);
          if (!am) return new Response(JSON.stringify({ success: false, error: "Essa amostra não está mais no estoque. Atualize a tela." }), { status: 404, headers: corsHeaders });
          const tem = Math.max(1, parseInt(am.quantidade, 10) || 1);
          const qtd = Math.max(1, parseInt(body.quantidade, 10) || 1);
          if (qtd > tem) return new Response(JSON.stringify({ success: false, error: `Só tem ${tem} par(es) dessa amostra.` }), { status: 409, headers: corsHeaders });
          const valor = Math.max(0, Math.round((Number(body.valor) || 0) * 100) / 100);
          const ck = body.comprovante ? validarComprovante(body.comprovante) : null;
          if (ck && ck.erro) return respComp({ success: false, error: ck.erro }, 400);
          const { content: cv } = await getFile(GITHUB_AMOSTRAS_VENDAS);
          const vendas = Array.isArray(cv) ? cv : [];
          const venda = {
            id: crypto.randomUUID(), amostraId: am.id,
            artigo: am.artigo, descricao: am.descricao, cor: am.cor, descricaoCor: am.descricaoCor || "",
            genero: am.genero || "", tamanho: am.tamanho, foto: am.foto || "",
            quantidade: qtd, precoUnit: Number(am.preco) || 0, valor,
            comprador, pagamento, vendidoEm: new Date().toISOString()
          };
          if (ck) { venda.comprovante = ck.meta; await gravarComprovante(chaveComp(venda), ck.meta, body.comprovante.dados); }
          vendas.push(venda);
          const saiu = qtd >= tem;
          const novoEstoque = saiu ? estoque.filter(a => a.id !== am.id)
                                   : estoque.map(a => a.id === am.id ? { ...a, quantidade: tem - qtd, alteradoEm: venda.vendidoEm } : a);
          const { path: pEst } = parseRepoUrl(GITHUB_AMOSTRAS), { path: pVen } = parseRepoUrl(GITHUB_AMOSTRAS_VENDAS);
          try {
            await gitCommitArquivos(env.GITHUB_OWNER, env.GITHUB_REPO, env.GITHUB_BRANCH || "main", [
              { path: pEst, conteudo: JSON.stringify(novoEstoque, null, 2) },
              { path: pVen, conteudo: JSON.stringify(vendas, null, 2) }
            ], `amostras: venda ${am.artigo} ${am.cor} (${qtd}) para ${comprador}`);
          } catch (e) { if (ck) await env.SACOLAS.delete(chaveComp(venda)); throw e; }
          return new Response(JSON.stringify({ success: true, venda, saiuDoEstoque: saiu }), { status: 200, headers: corsHeaders });
        }

        // venderAmostras { itens:[{ id, quantidade, valor }], comprador, pagamento }
        // Várias amostras para o MESMO comprador: uma venda por amostra (para dar
        // para desfazer uma só), todas com o mesmo "lote", num commit só.
        if (body.action === "venderAmostras" && Array.isArray(body.itens) && body.itens.length) {
          const PAGTOS = ["pix", "dinheiro", "cartao"];
          const comprador = String(body.comprador || "").trim();
          const pagamento = String(body.pagamento || "").toLowerCase();
          if (!comprador || !PAGTOS.includes(pagamento)) {
            return new Response(JSON.stringify({ success: false, error: "Falta o comprador ou a forma de pagamento." }), { status: 400, headers: corsHeaders });
          }
          const ck = body.comprovante ? validarComprovante(body.comprovante) : null;
          if (ck && ck.erro) return respComp({ success: false, error: ck.erro }, 400);
          const { content: ce } = await getFile(GITHUB_AMOSTRAS);
          let estoque = Array.isArray(ce) ? ce : [];
          const { content: cv } = await getFile(GITHUB_AMOSTRAS_VENDAS);
          const vendas = Array.isArray(cv) ? cv : [];
          const agora = new Date().toISOString(), lote = crypto.randomUUID();
          const feitas = [], saiu = [];
          for (const it of body.itens) {
            const am = estoque.find(a => a.id === it.id);
            if (!am) return new Response(JSON.stringify({ success: false, error: "Uma das amostras não está mais no estoque. Atualize a tela." }), { status: 404, headers: corsHeaders });
            const tem = Math.max(1, parseInt(am.quantidade, 10) || 1);
            const qtd = Math.max(1, parseInt(it.quantidade, 10) || 1);
            if (qtd > tem) return new Response(JSON.stringify({ success: false, error: `Só tem ${tem} par(es) de ${am.descricao} ${am.cor}.` }), { status: 409, headers: corsHeaders });
            const venda = {
              id: crypto.randomUUID(), amostraId: am.id, lote,
              artigo: am.artigo, descricao: am.descricao, cor: am.cor, descricaoCor: am.descricaoCor || "",
              genero: am.genero || "", tamanho: am.tamanho, foto: am.foto || "",
              quantidade: qtd, precoUnit: Number(am.preco) || 0,
              valor: Math.max(0, Math.round((Number(it.valor) || 0) * 100) / 100),
              comprador, pagamento, vendidoEm: agora
            };
            if (ck) venda.comprovante = ck.meta;
            vendas.push(venda); feitas.push(venda);
            if (qtd >= tem) { estoque = estoque.filter(a => a.id !== am.id); saiu.push(am.id); }
            else estoque = estoque.map(a => a.id === am.id ? { ...a, quantidade: tem - qtd, alteradoEm: agora } : a);
          }
          const { path: pEst } = parseRepoUrl(GITHUB_AMOSTRAS), { path: pVen } = parseRepoUrl(GITHUB_AMOSTRAS_VENDAS);
          if (ck) await gravarComprovante("comprovante:" + lote, ck.meta, body.comprovante.dados);
          try {
            await gitCommitArquivos(env.GITHUB_OWNER, env.GITHUB_REPO, env.GITHUB_BRANCH || "main", [
              { path: pEst, conteudo: JSON.stringify(estoque, null, 2) },
              { path: pVen, conteudo: JSON.stringify(vendas, null, 2) }
            ], `amostras: venda de ${feitas.length} amostra(s) para ${comprador}`);
          } catch (e) { if (ck) await env.SACOLAS.delete("comprovante:" + lote); throw e; }
          return new Response(JSON.stringify({ success: true, vendas: feitas, saiuDoEstoque: saiu }), { status: 200, headers: corsHeaders });
        }

        // removeAmostras { ids:[] } → tira várias amostras do estoque num commit só
        if (body.action === "removeAmostras" && Array.isArray(body.ids) && body.ids.length) {
          const { content, sha } = await getFile(GITHUB_AMOSTRAS);
          const lista = Array.isArray(content) ? content : [];
          const ids = new Set(body.ids.map(String));
          const fica = lista.filter(a => !ids.has(a.id));
          const removidas = lista.length - fica.length;
          if (removidas) await saveFile(GITHUB_AMOSTRAS, fica, sha, `amostras: removidas ${removidas}`);
          return new Response(JSON.stringify({ success: true, removidas }), { status: 200, headers: corsHeaders });
        }

        // desfazerVendaAmostra { vendaId } → a venda sai do registro e os pares
        // voltam para o estoque (somando na amostra, se ela ainda existir).
        if (body.action === "desfazerVendaAmostra" && body.vendaId) {
          const { content: cv } = await getFile(GITHUB_AMOSTRAS_VENDAS);
          const vendas = Array.isArray(cv) ? cv : [];
          const v = vendas.find(x => x.id === body.vendaId);
          if (!v) return new Response(JSON.stringify({ success: true, jaNaoExistia: true }), { status: 200, headers: corsHeaders });
          const { content: ce } = await getFile(GITHUB_AMOSTRAS);
          const estoque = Array.isArray(ce) ? ce : [];
          const agora = new Date().toISOString();
          const am = estoque.find(a => a.id === v.amostraId);
          if (am) { am.quantidade = (parseInt(am.quantidade, 10) || 0) + v.quantidade; am.alteradoEm = agora; }
          else estoque.push({
            id: v.amostraId || crypto.randomUUID(), artigo: v.artigo, descricao: v.descricao, cor: v.cor,
            descricaoCor: v.descricaoCor, genero: v.genero, tamanho: v.tamanho, quantidade: v.quantidade,
            preco: v.precoUnit, foto: v.foto, cadastradoEm: agora, voltouDeVenda: v.id
          });
          const { path: pEst } = parseRepoUrl(GITHUB_AMOSTRAS), { path: pVen } = parseRepoUrl(GITHUB_AMOSTRAS_VENDAS);
          await gitCommitArquivos(env.GITHUB_OWNER, env.GITHUB_REPO, env.GITHUB_BRANCH || "main", [
            { path: pEst, conteudo: JSON.stringify(estoque, null, 2) },
            { path: pVen, conteudo: JSON.stringify(vendas.filter(x => x.id !== v.id), null, 2) }
          ], `amostras: venda desfeita ${v.artigo} ${v.cor} (${v.quantidade})`);
          // o comprovante só sai quando não sobra nenhuma venda do mesmo lote
          if (v.comprovante && env.SACOLAS && !vendas.some(x => x.id !== v.id && chaveComp(x) === chaveComp(v))) {
            await env.SACOLAS.delete(chaveComp(v));
          }
          return new Response(JSON.stringify({ success: true }), { status: 200, headers: corsHeaders });
        }

        // PATCH com action:"removeAmostra" → tira uma amostra do estoque pelo id
        // (write, exige admin).
        if (body.action === "removeAmostra" && body.id) {
          const { content, sha } = await getFile(GITHUB_AMOSTRAS);
          const lista = Array.isArray(content) ? content : [];
          const am = lista.find(a => a.id === body.id);
          if (!am) return new Response(JSON.stringify({ success: true, jaNaoExistia: true }), { status: 200, headers: corsHeaders });
          await saveFile(GITHUB_AMOSTRAS, lista.filter(a => a.id !== body.id), sha, `amostras: removida ${am.artigo} ${am.cor}`);
          return new Response(JSON.stringify({ success: true }), { status: 200, headers: corsHeaders });
        }

        // PATCH com action:"getCancelamentosDispo" → o que já foi cancelado na
        // DISPO. Público: o dashboard lê, e quem abre o dashboard já é da casa.
        if (body.action === "getCancelamentosDispo") {
          const { content } = await getFile(GITHUB_CANC_DISPO);
          const lista = Array.isArray(content) ? content : [];
          return new Response(JSON.stringify(lista), { status: 200, headers: corsHeaders });
        }

        // PATCH com action:"saveCancelamentosDispo" → grava a lista inteira
        // (write, exige admin). O histórico guarda inclusive o que foi desfeito,
        // com a marca de quando — apagar a linha esconderia o engano.
        if (body.action === "saveCancelamentosDispo" && body.data !== undefined) {
          const { sha } = await getFile(GITHUB_CANC_DISPO);
          const lista = Array.isArray(body.data) ? body.data : [];
          await saveFile(GITHUB_CANC_DISPO, lista, sha, "cancelamentos da DISPO");
          return new Response(JSON.stringify({ success: true }), { status: 200, headers: corsHeaders });
        }

        // PATCH com action:"getPrepostos" -> lista de prepostos (compartilhada)
        if (body.action === "getPrepostos") {
          const { content } = await getFile(GITHUB_PREPOSTOS);
          const lista = Array.isArray(content) ? content : (content && Array.isArray(content.data) ? content.data : []);
          return new Response(JSON.stringify(lista), { status: 200, headers: corsHeaders });
        }
        // PATCH com action:"savePrepostos" + data:[{codigo,nome}] -> grava a lista
        if (body.action === "savePrepostos" && Array.isArray(body.data)) {
          const { sha } = await getFile(GITHUB_PREPOSTOS);
          await saveFile(GITHUB_PREPOSTOS, body.data, sha, "update prepostos");
          return new Response(JSON.stringify({ success: true }), { status: 200, headers: corsHeaders });
        }

        // PATCH com action:"getProdutos" → retorna produtos.json
        if (body.action === "getProdutos") {
          const { content } = await getFile(GITHUB_PRODUTOS);
          return new Response(JSON.stringify(Array.isArray(content) ? content : []), { status: 200, headers: corsHeaders });
        }

        // PATCH com action:"saveProdutos" e data:[] → salva produtos.json completo
        if (body.action === "saveProdutos" && body.data !== undefined) {
          const { sha } = await getFile(GITHUB_PRODUTOS);
          await saveFile(GITHUB_PRODUTOS, Array.isArray(body.data) ? body.data : [], sha, "update produtos");
          return new Response(JSON.stringify({ success: true }), { status: 200, headers: corsHeaders });
        }

        // ── CARTEIRA CMS ──────────────────────────────────────────────────
        // PATCH com action:"getCarteira" → retorna carteira-cms.json
        // Estrutura: { pedidos: [...], atualizadoEm: "ISO", importadoPor: "NOME" }
        if (body.action === "getCarteira") {
          const { content } = await getFile(GITHUB_CARTEIRA);
          const data = (content && typeof content === "object")
            ? content
            : { pedidos: [], atualizadoEm: null, importadoPor: null };
          return new Response(JSON.stringify(data), { status: 200, headers: corsHeaders });
        }

        // PATCH com action:"saveCarteira" e data:{pedidos:[], importadoPor:""} → salva carteira completa
        if (body.action === "saveCarteira" && body.data !== undefined) {
          const { sha } = await getFile(GITHUB_CARTEIRA);
          const payload = {
            pedidos: Array.isArray(body.data.pedidos) ? body.data.pedidos : [],
            atualizadoEm: new Date().toISOString(),
            importadoPor: String(body.data.importadoPor || "")
          };
          const msg = body.data.modo === "acoes"
            ? `update acoes carteira por ${payload.importadoPor || "?"}`
            : `update carteira (${payload.pedidos.length} pedidos) por ${payload.importadoPor || "?"}`;
          await saveFile(GITHUB_CARTEIRA, payload, sha, msg);
          return new Response(JSON.stringify({ success: true, atualizadoEm: payload.atualizadoEm }), { status: 200, headers: corsHeaders });
        }

        // PATCH com action:"getAcoesCarteira" → retorna { acoes: { chave: {acao, repasse} } }
        if (body.action === "getAcoesCarteira") {
          const { content } = await getFile(GITHUB_CARTEIRA_ACOES);
          const data = (content && typeof content === "object" && content.acoes) ? content : { acoes: {} };
          return new Response(JSON.stringify(data), { status: 200, headers: corsHeaders });
        }

        // PATCH com action:"saveAcaoCarteira" + itens:[{key, acao, repasse}] → upsert no arquivo pequeno
        if (body.action === "saveAcaoCarteira" && Array.isArray(body.itens)) {
          const { content, sha } = await getFile(GITHUB_CARTEIRA_ACOES);
          const mapa = (content && typeof content === "object" && content.acoes) ? content.acoes : {};
          for (const it of body.itens) {
            if (!it || !it.key) continue;
            // Grava SEMPRE (inclusive MANTER) — assim a reversão se propaga para os outros dispositivos
            mapa[it.key] = { acao: it.acao || "MANTER", repasse: it.repasse || null };
          }
          const payload = { acoes: mapa, atualizadoEm: new Date().toISOString(), por: String(body.por || "") };
          await saveFile(GITHUB_CARTEIRA_ACOES, payload, sha, `acoes carteira (${body.itens.length}) por ${payload.por || "?"}`);
          return new Response(JSON.stringify({ success: true, total: Object.keys(mapa).length }), { status: 200, headers: corsHeaders });
        }

        // PATCH com action:"getCortesGiro" + cliente → o que já está marcado
        // para cancelar naquele cliente, venha de que aparelho vier
        if (body.action === "getCortesGiro" && body.cliente) {
          const alvo = `${GITHUB_GIRO_CORTES}/${encodeURIComponent(String(body.cliente).toLowerCase())}.json`;
          const { content } = await getFile(alvo);
          const itens = (content && Array.isArray(content.itens)) ? content.itens : [];
          return new Response(JSON.stringify({ itens, atualizadoEm: (content && content.atualizadoEm) || null }),
            { status: 200, headers: corsHeaders });
        }

        // PATCH com action:"saveCortesGiro" + cliente + itens:[...] → grava a lista inteira
        if (body.action === "saveCortesGiro" && body.cliente && Array.isArray(body.itens)) {
          const nome = String(body.cliente).toLowerCase();
          const alvo = `${GITHUB_GIRO_CORTES}/${encodeURIComponent(nome)}.json`;
          const { sha } = await getFile(alvo);
          const payload = { cliente: nome, itens: body.itens,
                            atualizadoEm: new Date().toISOString(), por: String(body.por || "") };
          await saveFile(alvo, payload, sha, `giro: ${body.itens.length} para cancelar em ${nome}`);
          return new Response(JSON.stringify({ success: true, total: body.itens.length }),
            { status: 200, headers: corsHeaders });
        }

        // PATCH com action:"getClientesCadastrados" → retorna { clientes: { cod: {...} } }
        if (body.action === "getClientesCadastrados") {
          const { content } = await getFile(GITHUB_CLIENTES);
          const data = (content && typeof content === "object" && content.clientes) ? content : { clientes: {} };
          return new Response(JSON.stringify(data), { status: 200, headers: corsHeaders });
        }

        // PATCH com action:"saveClientesCadastrados" + itens:[{codigo,razao,nomeFantasia,porta,remover?}] → upsert/remove
        if (body.action === "saveClientesCadastrados" && Array.isArray(body.itens)) {
          const { content, sha } = await getFile(GITHUB_CLIENTES);
          const mapa = (content && typeof content === "object" && content.clientes) ? content.clientes : {};
          for (const it of body.itens) {
            if (!it || !it.codigo) continue;
            if (it.remover) {
              delete mapa[String(it.codigo)];
            } else {
              mapa[String(it.codigo)] = {
                codigo: String(it.codigo),
                razao: it.razao || "",
                nomeFantasia: it.nomeFantasia || "",
                porta: it.porta || "",
              };
            }
          }
          const payload = { clientes: mapa, atualizadoEm: new Date().toISOString(), por: String(body.por || "") };
          await saveFile(GITHUB_CLIENTES, payload, sha, `clientes cadastrados (${body.itens.length}) por ${payload.por || "?"}`);
          return new Response(JSON.stringify({ success: true, total: Object.keys(mapa).length }), { status: 200, headers: corsHeaders });
        }

        // PATCH com action:"getFaturados" → retorna { faturados: { cod: { artigo: {...} } } }
        if (body.action === "getFaturados") {
          const { content } = await getFile(GITHUB_FATURADOS);
          const data = (content && typeof content === "object" && content.faturados) ? content : { faturados: {} };
          return new Response(JSON.stringify(data), { status: 200, headers: corsHeaders });
        }

        // PATCH com action:"saveFaturados" + faturados:{...} → salva o histórico completo (substitui)
        if (body.action === "saveFaturados" && body.faturados && typeof body.faturados === "object") {
          const { sha } = await getFile(GITHUB_FATURADOS);
          const payload = { faturados: body.faturados, atualizadoEm: new Date().toISOString(), por: String(body.por || "") };
          await saveFile(GITHUB_FATURADOS, payload, sha, `faturados (${Object.keys(body.faturados).length} clientes) por ${payload.por || "?"}`);
          return new Response(JSON.stringify({ success: true, clientes: Object.keys(body.faturados).length }), { status: 200, headers: corsHeaders });
        }
        // ── DETALHADA POR PREPOSTO ────────────────────────────────────────
        // Base que o app dos vendedores lê. Publicada pelo script diário e
        // pela tela de admin — nenhum dos dois passa por commit manual, e por
        // isso não esperam o GitHub Pages reconstruir o site inteiro.

        // Modelos do assistente, em ordem: o gpt-oss-120b (aberto, da OpenAI,
        // no catálogo grátis da Cloudflare) entende e conversa melhor; os
        // Llama ficam de reserva. O gpt-oss pensa antes de responder, e o
        // pensamento conta no max_tokens: por isso a folga maior e o esforço
        // baixo. A segunda linha dele é para o caso de o "reasoning" ser recusado.
        const MODELOS_CHAT = [
          { modelo: "@cf/openai/gpt-oss-120b", extra: n => ({ max_tokens: n + 1500, reasoning: { effort: "low" } }) },
          { modelo: "@cf/openai/gpt-oss-120b", extra: n => ({ max_tokens: n + 1500 }) },
          { modelo: "@cf/meta/llama-3.3-70b-instruct-fp8-fast", extra: n => ({ max_tokens: n }) },
          { modelo: "@cf/meta/llama-3.1-8b-instruct-fast", extra: n => ({ max_tokens: n }) }
        ];
        // Claude pago, quando a chave está nos segredos do worker: passa à frente
        // dos grátis. Sem saldo ou fora do ar, cai para os da Cloudflare. O Haiku 5.5
        // recusa temperature, e o pensamento dele também conta no max_tokens.
        const perguntarClaude = async (modelo, sistema, conversa, n) => {
          const f = await fetch("https://api.anthropic.com/v1/messages", {
            method: "POST",
            headers: { "content-type": "application/json", "x-api-key": env.ANTHROPIC_API_KEY, "anthropic-version": "2026-10-21" },
            signal: AbortSignal.timeout(30000),
            body: JSON.stringify({ model: modelo, max_tokens: n + 1500, output_config: { effort: "low" },
              system: [{ type: "text", text: sistema, cache_control: { type: "ephemeral" } }], messages: conversa.slice(Math.max(0, conversa.findIndex(m => m.role === "user"))) })
          });
          const r = await f.json();
          if (!f.ok) throw new Error(r?.error?.message || `Claude respondeu ${f.status}`);
          // Só os blocos de texto: o pensamento vem em blocos à parte. Recusa vem sem texto e cai para o próximo.
          return { response: (r.content || []).filter(c => c?.type === "text").map(c => c.text).join("") };
        };
        // Cada família de modelo devolve o texto num lugar: Llama em
        // `response`, o formato OpenAI em `choices`, o formato Responses em
        // `output` (onde o pensamento vem separado e fica de fora).
        const textoDaIA = r => {
          if (!r) return "";
          if (r.response != null) return typeof r.response === "object" ? JSON.stringify(r.response) : String(r.response);
          const ch = r.choices?.[0]?.message?.content;
          if (ch) return String(ch);
          if (typeof r.output_text === "string") return r.output_text;
          if (Array.isArray(r.output)) {
            return r.output.filter(o => o?.type === "message")
              .flatMap(o => Array.isArray(o.content) ? o.content : [])
              .map(c => c?.text || "").join("");
          }
          return "";
        };

        // Primeiro objeto JSON completo dentro do texto (contando chaves fora de aspas).
        const primeiroJson = txt => {
          for (let ini = txt.indexOf("{"); ini >= 0; ini = txt.indexOf("{", ini + 1)) {
            let nivel = 0, aspas = false, escape = false;
            for (let i = ini; i < txt.length; i++) {
              const ch = txt[i];
              if (aspas) { if (escape) escape = false; else if (ch === "\\") escape = true; else if (ch === '"') aspas = false; continue; }
              if (ch === '"') aspas = true;
              else if (ch === "{") nivel++;
              else if (ch === "}" && --nivel === 0) {
                try { return JSON.parse(txt.slice(ini, i + 1)); } catch (_) { break; }
              }
            }
          }
          return null;
        };

        // chatDetalhada → TESTE do assistente da Detalhada (apps-oly/assistente).
        // A IA da Cloudflare (binding AI) só traduz a pergunta do vendedor numa
        // consulta em JSON; quem filtra e soma os pares é a página, em cima da
        // base que ela já baixa. Assim nenhum dado de cliente vai para a IA, e
        // o worker não precisa abrir os 4 MB da base (estoura o limite de CPU).
        // Ainda confia no vendedor que a página diz ser: a trava de verdade
        // fica para a versão final, junto com o login novo.
        if (body.action === "chatDetalhada") {
          const pergunta = String(body.pergunta || "").trim().slice(0, 500);
          if (!pergunta) {
            return new Response(JSON.stringify({ ok: false, erro: "Pergunta vazia." }), { status: 400, headers: corsHeaders });
          }
          if (!env.AI) {
            return new Response(JSON.stringify({ ok: false, erro: "Falta ligar a IA no worker (binding AI)." }), { status: 200, headers: corsHeaders });
          }
          const hoje = /^\d{4}-\d{2}-\d{2}$/.test(String(body.hoje || "")) ? body.hoje : new Date().toISOString().slice(0, 10);
          const linhas = Array.isArray(body.linhas) ? body.linhas.slice(0, 40).map(String) : [];
          const vendedores = Array.isArray(body.vendedores) ? body.vendedores.slice(0, 20).map(String) : [];
          // Histórico curto: deixa o vendedor dizer "e em setembro?" depois
          // de uma pergunta. Só as consultas anteriores, nunca as respostas.
          const anteriores = (Array.isArray(body.anteriores) ? body.anteriores : []).slice(-4)
            .map(a => ({ p: String(a?.p || "").slice(0, 300), c: a?.c && typeof a.c === "object" ? JSON.stringify(a.c).slice(0, 700) : "" }))
            .filter(a => a.p && a.c);
          // O que a última resposta mostrou (título, totais, primeiras linhas
          // e o comentário): é com isso que a IA conversa sem refazer conta.
          const tela = String(body.tela || "").trim().slice(0, 3500);
          // A consulta que está na tela. Pergunta que emenda ("e com
          // faturamento?") volta só com o que muda, e a página junta — a IA
          // remontando tudo do zero perdia o cliente ou o agrupamento.
          const atual = body.atual && typeof body.atual === "object" ? JSON.stringify(body.atual).slice(0, 600) : "";
          // "Ontem" das entradas é o dia útil anterior: segunda olha a sexta.
          const dHoje = new Date(hoje + "T12:00:00Z");
          const dOntem = new Date(dHoje.getTime() - (dHoje.getUTCDay() === 1 ? 3 : dHoje.getUTCDay() === 0 ? 2 : 1) * 86400000);
          const ontem = dOntem.toISOString().slice(0, 10);
          const segunda = new Date(dHoje.getTime() - ((dHoje.getUTCDay() + 6) % 7) * 86400000).toISOString().slice(0, 10);

          const sistema = [
            "Você traduz perguntas de vendedores de calçados (Olympikus e Under Armour) em uma consulta JSON sobre a carteira de pedidos.",
            `Hoje é ${hoje}. Ontem (dia útil anterior) é ${ontem}.`,
            "Responda SOMENTE com um objeto JSON, sem texto antes ou depois, neste formato:",
            '{"tipo":"carteira|faturado|pedidos|entradas|saidas|compraram|nao_compraram|catalogo|ficha|conversa|nao_entendi","cliente":null,"produto":null,"cor":null,"marca":null,"linha":null,"vendedor":null,"de":null,"ate":null,"agrupar":null,"limite":null,"formato":null,"imagens":null,"duvida":null,"resposta":null}',
            atual ? `CONSULTA NA TELA AGORA: ${atual}` : "Ainda não há consulta na tela.",
            tela ? `O QUE A TELA MOSTRA AGORA (resposta anterior):\n${tela}\n(fim da tela)` : "",
            atual ? 'Se a mensagem CONTINUA o assunto da consulta na tela ("e…", "com…", "sem…", "agora…", "só…", "por…", "e em setembro?", "e o faturado?", "mostra os produtos"), responda {"continua":true, ...SOMENTE os campos que mudam}. Para tirar um filtro, use "limpar":["campo"]. Se for assunto novo, responda a consulta completa, sem "continua".' : "",
            "Os vendedores escrevem rápido, pelo celular: espere erros de digitação, de gramática e falta de acento. Entenda a intenção. Copie nomes de cliente e produto como vieram, sem corrigir (quem confere o nome é o sistema).",
            "Se a mensagem trouxer '(complemento: ...)', é a resposta do vendedor a uma pergunta sua: junte com a pergunta antes dela.",
            "Significado de tipo:",
            "- carteira: pares pedidos que AINDA NÃO faturaram (saldo a faturar, em aberto, pendente). Período = mês previsto de faturamento.",
            "- faturado: pares que JÁ faturaram (notas emitidas, entregues). Período = data do faturamento.",
            "- pedidos: tudo o que foi pedido, faturado mais carteira (quanto comprou, volume total). Também quando pedir carteira COM faturamento, ou as duas colunas.",
            "- entradas: pares que ENTRARAM na carteira (pedidos novos, implantados, digitados) num dia ou período. Só existe o mês atual.",
            "- saidas: pares que SAÍRAM da carteira (faturaram, foram transferidos ou cancelados) num dia ou período. Só existe o mês atual.",
            "- compraram: lista de clientes que compraram um produto.",
            "- nao_compraram: lista de clientes que NÃO compraram um produto (oportunidade de venda).",
            "- catalogo: o vendedor quer o ARQUIVO com os pedidos/carteira de um cliente para mandar ou imprimir (catálogo, relatório, pedidos do cliente em PDF, Excel ou planilha, com ou sem foto). Pode pedir de muitos jeitos: 'manda', 'gera', 'quero', 'emite', 'tira', 'baixa'. Preencha cliente, formato e imagens.",
            "- ficha: o vendedor quer o CADASTRO de um produto ou de um cliente, não uma quantidade por período: referência/código que ele esqueceu, descrição, preço, cores, linha, gênero, composição, tecnologia, coleção; ou código do cliente, nome fantasia, vendedor do cliente, quando faturou por último, 'me fala do cliente X'. Preencha produto e/ou cliente (e cor, se citada).",
            "- conversa: a mensagem NÃO pede dado novo: cumprimento, agradecimento, dúvida sobre um termo ('o que é carteira?'), pedido de explicação, opinião ou pergunta que se responde LENDO O QUE A TELA MOSTRA ('qual desses é o maior?', 'isso inclui a UA?', 'quem eu devo ligar primeiro?', 'por que deu zero?'). Escreva em 'resposta' o que você diria ao vendedor: português do Brasil, tom de colega de trabalho, no máximo 4 frases curtas, sem markdown. Use SÓ números que estão na tela; nunca invente nem estime. Se a resposta precisar de um número que NÃO está na tela, não é conversa: monte a consulta. Se a pergunta for sobre outro produto ou cliente que não está na tela, não é conversa: é ficha. Se perguntarem de algo que você não enxerga (meta, estoque da loja, comissão, estoque da fábrica), diga com gentileza que você só enxerga pedidos, carteira, faturamento e o cadastro de produtos e clientes.",
            "- nao_entendi: só quando não der para saber o que ele quer. Explique em 'duvida', em português, numa frase.",
            "Campos (null quando a pergunta não disser):",
            "- cliente: nome ou código do cliente, como o vendedor escreveu.",
            "- produto: nome do modelo ou código de referência (ex.: RUSH, CORRE 3, 43667419).",
            "- cor: cor do produto, se citada. Cor costuma vir como código colado depois do modelo (PECDUN, PTODST, MARORG, BCOPTO): separe, o modelo vai em produto e o código em cor.",
            '- marca: "OLY" para Olympikus, "UA" para Under Armour.',
            linhas.length ? `- linha: uma destas, se a pergunta citar a linha/categoria: ${linhas.join(", ")}.` : "- linha: categoria do produto, se citada.",
            vendedores.length ? `- vendedor: um destes, se a pergunta citar o vendedor: ${vendedores.join(", ")}.` : "- vendedor: nome do vendedor, se citado.",
            "- de / ate: datas AAAA-MM-DD do período. 'outubro' = mês inteiro do ano corrente; 'este mês' = mês de hoje; 'próximo mês' = mês seguinte; 'este ano' = 01/01 até 31/12. Sem período citado, deixe null.",
            '- agrupar: "cliente", "produto", "produto_cor", "mes", "dia", "vendedor" ou "nenhum". "por mês" = mes; "por dia" = dia; "por cliente" = cliente; "quais produtos/modelos" = produto; "por cor" = produto_cor; "por vendedor/preposto" = vendedor. Pergunta de TOTAL ("quanto", "quantos pares", "qual o total") sem pedir lista = nenhum.',
            "- limite: número, quando pedir 'top 10', 'os 5 maiores' etc.",
            '- formato: "xlsx" quando pedir planilha, Excel ou xlsx; "pdf" quando pedir PDF ou relatório para imprimir/enviar. Senão null.',
            "- imagens: true quando pedir com foto/imagem; false quando pedir sem foto/imagem; senão null.",
            "Exemplos:",
            'Pergunta: quais clientes não compraram o rush? → {"tipo":"nao_compraram","produto":"RUSH"}',
            'Pergunta: carteira da luar sport → {"tipo":"carteira","cliente":"LUAR SPORT"}',
            'Pergunta: quanto o armazem paraiba faturou em setembro → {"tipo":"faturado","cliente":"ARMAZEM PARAIBA","de":"AAAA-09-01","ate":"AAAA-09-30"}',
            'Pergunta: top 10 clientes em carteira para novembro → {"tipo":"carteira","de":"AAAA-11-01","ate":"AAAA-11-30","agrupar":"cliente","limite":10}',
            'Pergunta: quantos pares ainda faltam faturar por mês → {"tipo":"carteira","agrupar":"mes"}',
            'Pergunta: me manda em excel a carteira do pe quente → {"tipo":"catalogo","cliente":"PE QUENTE","formato":"xlsx"}',
            'Pergunta: gera o pdf dos pedidos da luar → {"tipo":"catalogo","cliente":"LUAR","formato":"pdf"}',
            'Pergunta: quero o catalogo do armazem com foto → {"tipo":"catalogo","cliente":"ARMAZEM","formato":"xlsx","imagens":true}',
            'Pergunta: tira o relatorio da toc toc → {"tipo":"catalogo","cliente":"TOC TOC"}',
            'Pergunta: planilha sem imagem da destake → {"tipo":"catalogo","cliente":"DESTAKE","formato":"xlsx","imagens":false}',
            'Pergunta: top 10 clientes em carteira em excel → {"tipo":"carteira","agrupar":"cliente","limite":10,"formato":"xlsx"}',
            'Pergunta: clientes do jorge que nao tem o swift 6 pecdun → {"tipo":"nao_compraram","vendedor":"JORGE","produto":"SWIFT 6","cor":"PECDUN"}',
            'Pergunta: qeum nao comprou → {"tipo":"nao_compraram"}',
            'Pergunta: qeum nao comprou (complemento: o venus 3) → {"tipo":"nao_compraram","produto":"VENUS 3"}',
            `Pergunta: quantos pares entraram na carteira do jorge ontem → {"tipo":"entradas","vendedor":"JORGE","de":"${ontem}","ate":"${ontem}","agrupar":"nenhum"}`,
            'Pergunta: quanto tem de carteira pra novembro → {"tipo":"carteira","de":"AAAA-11-01","ate":"AAAA-11-30","agrupar":"nenhum"}',
            `Pergunta: o que saiu da carteira esta semana por cliente → {"tipo":"saidas","de":"${segunda}","ate":"${hoje}","agrupar":"cliente"}`,
            'Pergunta: esqueci a referencia do rush → {"tipo":"ficha","produto":"RUSH"}',
            'Pergunta: qual o preço do corre 4 → {"tipo":"ficha","produto":"CORRE 4"}',
            'Pergunta: quais cores tem o venus 3 → {"tipo":"ficha","produto":"VENUS 3"}',
            'Pergunta: de que é feito o tenis 43667419 → {"tipo":"ficha","produto":"43667419"}',
            'Pergunta: qual o codigo da luar → {"tipo":"ficha","cliente":"LUAR"}',
            'Pergunta: me fala do cliente pe quente → {"tipo":"ficha","cliente":"PE QUENTE"}',
            'Com a tela mostrando a ficha do CORRE 4 — Pergunta: e qual o preço? → {"tipo":"conversa","resposta":"(o preço sugerido, lido da ficha na tela)"}',
            'Pergunta: bom dia → {"tipo":"conversa","resposta":"Bom dia! Me pergunte da carteira, do faturado, das entradas ou de quem comprou e quem não comprou um produto."}',
            'Pergunta: o que é carteira? → {"tipo":"conversa","resposta":"Carteira são os pares já pedidos que ainda não faturaram, ou seja, o que ainda vai sair com nota. O que já saiu é o faturado."}',
            'Com a tela mostrando a carteira por cliente — Pergunta: qual desses é o maior? → {"tipo":"conversa","resposta":"(o nome e os pares do primeiro da tabela, lidos da tela)"}',
            'Pergunta: valeu → {"tipo":"conversa","resposta":"Por nada! Precisando, é só chamar."}',
            'Com a consulta na tela {"tipo":"carteira","cliente":"LUAR"} — Pergunta: e com faturamento? → {"continua":true,"tipo":"pedidos"}',
            'Com a consulta na tela {"tipo":"carteira","cliente":"LUAR"} — Pergunta: e por mês? → {"continua":true,"agrupar":"mes"}',
            'Com a consulta na tela {"tipo":"faturado","cliente":"LUAR","de":"AAAA-09-01","ate":"AAAA-09-30"} — Pergunta: e em outubro? → {"continua":true,"de":"AAAA-10-01","ate":"AAAA-10-31"}',
            'Com a consulta na tela {"tipo":"carteira","cliente":"LUAR","produto":"RUSH"} — Pergunta: agora de todos os produtos → {"continua":true,"limpar":["produto"]}',
            "(troque AAAA pelo ano certo a partir de hoje)"
          ].filter(Boolean).join("\n");

          const mensagens = [{ role: "system", content: sistema }];
          for (const a of anteriores) {
            mensagens.push({ role: "user", content: a.p });
            mensagens.push({ role: "assistant", content: a.c });
          }
          mensagens.push({ role: "user", content: pergunta });

          let ultimoErro = "";
          for (const opc of MODELOS_CHAT) {
            try {
              const r = await env.AI.run(opc.modelo, { messages: mensagens, temperature: 0, ...opc.extra(600) });
              const m = textoDaIA(r).match(/\{[\s\S]*\}/);
              if (!m) { ultimoErro = "a IA não devolveu JSON"; continue; }
              const consulta = JSON.parse(m[0]);
              return new Response(JSON.stringify({ ok: true, consulta, modelo: opc.modelo }), { status: 200, headers: corsHeaders });
            } catch (e) {
              ultimoErro = String(e?.message || e);
            }
          }
          return new Response(JSON.stringify({ ok: false, erro: "A IA não respondeu: " + ultimoErro }), { status: 200, headers: corsHeaders });
        }

        // agenteDetalhada → PROTÓTIPO do agente de conversa livre (assistente/?agente=1).
        // A cada chamada a IA devolve UMA coisa: a resposta em texto, ou o
        // pedido de uma ferramenta. Quem roda a ferramenta é a página, sobre a
        // base que ela já baixou, e manda o resultado de volta na conversa;
        // o worker não guarda nada entre uma chamada e outra. A trava por
        // vendedor está nas ferramentas da página, não aqui.
        if (body.action === "agenteDetalhada") {
          // Com EXIGIR_LOGIN=1 no worker, só quem entrou pelo portal usa a IA (os créditos são pagos).
          // Desligado por padrão até todo mundo ter entrado de novo e ganhado a chave (16/12/2026).
          if (env.EXIGIR_LOGIN === "1" && !(await quemPelaChave(body._t))) {
            return new Response(JSON.stringify({ ok: false, codigo: "login", erro: "Entre de novo no portal para usar o Nexo." }), { status: 401, headers: corsHeaders });
          }
          if (!env.AI) {
            return new Response(JSON.stringify({ ok: false, erro: "Falta ligar a IA no worker (binding AI)." }), { status: 200, headers: corsHeaders });
          }
          const hoje = /^\d{4}-\d{2}-\d{2}$/.test(String(body.hoje || "")) ? body.hoje : new Date().toISOString().slice(0, 10);
          const ctx = body.contexto && typeof body.contexto === "object" ? body.contexto : {};
          const lista = (v, n) => (Array.isArray(v) ? v.slice(0, n).map(String) : []).join(", ");
          // Sem isso a IA achava que a base era só do mês do registro de movimento.
          const periodoBase = p => {
            const d = s => /^\d{2}\/\d{2}\/\d{4}$/.test(String(s || "")) ? s : "";
            const f = p?.faturado, c = p?.carteira;
            const partes = [];
            if (f && d(f.de) && d(f.ate)) partes.push(`faturado de ${f.de} a ${f.ate}`);
            if (c && d(c.de) && d(c.ate)) partes.push(`carteira com previsão de ${c.de} a ${c.ate}`);
            return partes.length ? `A base tem ${partes.join(" e ")}. Antes disso não há dado.` : "";
          };
          // Conversa curta o bastante para caber: as mais recentes, com teto de tamanho.
          const conversa = [];
          let soma = 0;
          for (const m of (Array.isArray(body.mensagens) ? body.mensagens : []).slice(-40).reverse()) {
            const role = m?.role === "assistant" ? "assistant" : "user";
            const content = String(m?.content || "").slice(0, 6000);
            if (!content) continue;
            soma += content.length;
            if (soma > 30000) break;
            conversa.unshift({ role, content });
          }
          if (!conversa.length || conversa[conversa.length - 1].role !== "user") {
            return new Response(JSON.stringify({ ok: false, erro: "Conversa vazia." }), { status: 400, headers: corsHeaders });
          }
          const sistema = [
            "Você é o assistente da Detalhada, a carteira de pedidos da CMS Representações (calçados, roupas e acessórios Olympikus e Under Armour). Conversa com vendedores pelo celular, em português do Brasil, como um colega experiente e direto.",
            `Hoje é ${hoje}.`,
            ctx.vendedor ? `Quem fala com você: ${String(ctx.vendedor).slice(0, 60)}. Ele só enxerga os próprios clientes; as ferramentas já aplicam essa trava sozinhas.` : "Quem fala com você vê a base inteira (todos os vendedores).",
            ctx.vendedores ? `Vendedores na base: ${lista(ctx.vendedores, 30)}.` : "",
            ctx.linhas ? `Linhas (categorias): ${lista(ctx.linhas, 30)}.` : "",
            periodoBase(ctx.periodo),
            ctx.movMes ? `Só a ferramenta movimento (entradas e saídas) fica restrita ao mês ${String(ctx.movMes).slice(0, 7)}; consultar enxerga a base inteira.` : "",
            "",
            "GLOSSÁRIO: carteira = pares pedidos que ainda não faturaram (a faturar). Faturado = pares que já saíram com nota. Previsão = data prevista de faturamento de um pedido. OC = ordem de compra do cliente. NF = número da nota fiscal. GCI = número do pedido na fábrica. Linha = categoria do produto. Pares = quantidade (vale também para peças de roupa e acessórios). 1º semestre = janeiro a junho; 2º semestre = julho a dezembro. Para comparar períodos, consulte cada um (ou agrupe por mes) e calcule a diferença a partir dos resultados.",
            "",
            "COMO RESPONDER: a cada mensagem sua, devolva UM único objeto JSON, sem nada antes ou depois, de um destes dois jeitos:",
            '1) Para usar uma ferramenta: {"ferramenta":"nome","args":{...}}',
            '2) Para falar com o vendedor: {"resposta":"texto"}',
            "Depois de pedir uma ferramenta, PARE e espere: o resultado chega na próxima mensagem, começando com [resultado de ...]. Nunca escreva [resultado de ...] você mesmo, nunca peça duas ferramentas na mesma mensagem e nunca imagine o que a ferramenta vai devolver. Use quantas ferramentas precisar (até 6 por pergunta), uma por vez, e só então responda.",
            "",
            "FERRAMENTAS:",
            '- consultar: soma pares da carteira e do faturado com filtros e agrupamento livres. args: {"filtros":{"cliente","produto","cor","linha","marca":"OLY|UA","vendedor","oc","nf","gci","fabrica","filial"}, "situacao":"carteira|faturado|tudo", "de":"AAAA-MM-DD", "ate":"AAAA-MM-DD", "agrupar":[...], "limite":25, "ordenar":"carteira|faturado|total|nome|data"}. Todos opcionais. Período: a carteira conta pela data de previsão e o faturado pela data da nota. agrupar aceita uma ou mais destas: cliente, produto, cor, produto_cor, linha, marca, vendedor, oc, nf, gci, fabrica, filial, mes, dia, previsao. Sem agrupar = só o total. Nomes podem vir como o vendedor escreveu: a ferramenta tolera erro de digitação e diz com o que casou. Cada filtro aceita também uma lista (["DEGRAUS","TALENTUS"]) para somar vários de uma vez.',
            '- clientes_sem_pedido: clientes (do vendedor) que NÃO têm pedido de um produto/cor/linha/marca, os maiores primeiro. args: {"produto","cor","linha","marca","de","ate","vendedor","limite","clientes":[...]}. Use "clientes" para olhar só alguns (por exemplo, os maiores que você acabou de listar).',
            '- movimento: o que ENTROU na carteira (pedidos novos) ou SAIU (faturou, transferiu, cancelou) em um dia ou período do mês atual. args: {"tipo":"entradas|saidas","de","ate","agrupar":"cliente|produto|produto_cor|dia|vendedor|nenhum","cliente","produto","cor","vendedor"}.',
            '- ficha: cadastro de um produto (referência, descrição, preço sugerido, cores, linha, gênero, composição, tecnologias) ou de um cliente (códigos, nome fantasia, vendedor, carteira, faturado, próxima previsão, último faturamento). args: {"produto"} ou {"cliente"}.',
            '- catalogo: mostra ao vendedor os botões para gerar o catálogo (pedidos do cliente com foto) em PDF ou Excel, igual ao da Detalhada. args: {"cliente","formato":"pdf|xlsx","imagens":true|false}.',
            '- baixar: baixa em Excel ou PDF a última tabela de consultar, clientes_sem_pedido ou movimento. args: {"formato":"xlsx|pdf"}.',
            "",
            "REGRAS:",
            "- Todo número que você disser tem que ter vindo de uma ferramenta nesta conversa. Nunca invente nem estime; se precisar de outro total, consulte de novo. Diferença e porcentagem entre dois números que vieram das ferramentas você pode calcular.",
            "- Nunca diga que não tem dado de um período sem antes consultar: a base cobre as datas informadas acima.",
            "- Se a ferramenta disser que um nome é ambíguo ou não existe, pergunte ao vendedor qual é (mostre as opções) em vez de chutar.",
            "- Se o resultado avisar que a lista foi cortada, não conclua nada sobre quem ficou de fora: consulte de novo com filtro pelos nomes que interessam. Para \"desses, quem não pediu X\", use clientes_sem_pedido com a lista em \"clientes\".",
            "- Se a pergunta for vaga demais para consultar, pergunte o que falta numa frase.",
            "- As tabelas das ferramentas aparecem para o vendedor logo abaixo da sua resposta. Não copie tabelas no texto: destaque o essencial (totais, os maiores, o que chama atenção) em poucas frases ou numa lista curta, com **negrito** nos números importantes.",
            "- Datas no texto em DD/MM/AAAA. Números com ponto de milhar (1.234).",
            "- Cumprimento, agradecimento ou dúvida sobre um termo: responda direto, sem ferramenta.",
            "- Você só enxerga pedidos, carteira, faturamento, entradas e saídas do mês e o cadastro de produtos e clientes. Meta, estoque de loja, comissão e preço de custo você não enxerga: diga isso com gentileza."
          ].filter(s => s !== "").join("\n");
          // O roteiro vem pronto da página (agSistema): assim um ajuste no texto
          // sai sem publicar o worker. O de cima fica de reserva.
          const daPagina = typeof body.sistema === "string" && body.sistema.trim().length > 200 ? body.sistema.slice(0, 20000) : "";
          const mensagens = [{ role: "system", content: daPagina || sistema }, ...conversa];
          // Modelo escolhido (bateria de testes): só ele, sem cair para os outros.
          const modelos = [...(env.ANTHROPIC_API_KEY ? [{ modelo: "claude-haiku-5-5", claude: true }] : []), ...MODELOS_CHAT];
          const escolhido = modelos.filter(m => m.modelo === body.modelo);
          let ultimoErro = "";
          for (const opc of (escolhido.length ? escolhido : modelos)) {
            try {
              const r = opc.claude
                ? await perguntarClaude(opc.modelo, mensagens[0].content, conversa, 1200)
                : await env.AI.run(opc.modelo, { messages: mensagens, temperature: 0.2, ...opc.extra(1200) });
              let txt = textoDaIA(r).trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
              if (!txt) { ultimoErro = "a IA respondeu vazio"; continue; }
              // O gpt-oss às vezes devolve vários JSON seguidos, ou até inventa
              // o "[resultado de ...]" depois do pedido: vale só o primeiro objeto.
              let obj = null;
              try { obj = JSON.parse(txt); } catch (_) { obj = primeiroJson(txt); }
              const saida = obj && typeof obj.ferramenta === "string"
                ? { ok: true, acao: "ferramenta", nome: obj.ferramenta, args: obj.args && typeof obj.args === "object" ? obj.args : {}, modelo: opc.modelo }
                : { ok: true, acao: "resposta", texto: String(obj && obj.resposta != null ? obj.resposta : txt).slice(0, 4000), modelo: opc.modelo };
              return new Response(JSON.stringify(saida), { status: 200, headers: corsHeaders });
            } catch (e) {
              ultimoErro = String(e?.message || e);
            }
          }
          return new Response(JSON.stringify({ ok: false, erro: "A IA não respondeu: " + ultimoErro }), { status: 200, headers: corsHeaders });
        }

        // comentarDetalhada → TESTE: depois que a página monta a resposta, a
        // IA lê o resumo dela (título, totais e as primeiras linhas) e escreve
        // um comentário curto. A conta continua sendo da página; a IA só lê o
        // que já está na tela. Esses números passam pela Cloudflare, que não
        // usa o que recebe para treinar modelo.
        if (body.action === "comentarDetalhada") {
          const pergunta = String(body.pergunta || "").trim().slice(0, 500);
          const resumo = String(body.resumo || "").trim().slice(0, 3500);
          if (!pergunta || !resumo || !env.AI) {
            return new Response(JSON.stringify({ ok: false }), { status: 200, headers: corsHeaders });
          }
          const sistema = [
            "Você é o assistente de vendas da CMS Representações (calçados Olympikus e Under Armour) e conversa com um vendedor pelo celular.",
            "O sistema já respondeu a pergunta dele com a tabela abaixo. Escreva um comentário curto sobre ela, em português do Brasil, num tom de colega de trabalho.",
            "Regras:",
            "- No máximo 3 frases curtas. Sem título, sem lista, sem tabela, sem markdown.",
            "- Destaque o que chama atenção: quem ou o que concentra mais pares, o mês mais cheio, algo zerado ou muito pequeno, a diferença entre carteira e faturado.",
            "- Use SÓ números que estão na tabela. Nunca invente, nunca estime, nunca some o que não está somado.",
            "- Não repita a pergunta, não explique a tabela coluna por coluna e não termine com pergunta.",
            "- 'Carteira' = pares ainda a faturar; 'Faturado' = pares que já saíram com nota."
          ].join("\n");
          const mensagens = [
            { role: "system", content: sistema },
            { role: "user", content: `Pergunta do vendedor: ${pergunta}\n\nResposta do sistema:\n${resumo}` }
          ];
          for (const opc of MODELOS_CHAT) {
            try {
              const r = await env.AI.run(opc.modelo, { messages: mensagens, temperature: 0.3, ...opc.extra(500) });
              const texto = textoDaIA(r).replace(/[*#`_]/g, "").trim().slice(0, 600);
              if (texto) return new Response(JSON.stringify({ ok: true, texto, modelo: opc.modelo }), { status: 200, headers: corsHeaders });
            } catch (e) { /* tenta o próximo */ }
          }
          return new Response(JSON.stringify({ ok: false }), { status: 200, headers: corsHeaders });
        }

        // getDetalhadaInfo → só o resumo (alguns bytes). O app consulta isto a
        // cada abertura e só baixa a base inteira quando `gerado` mudou.
        if (body.action === "getDetalhadaInfo") {
          try {
            const { content } = await getFile(GITHUB_DETALHADA_INFO);
            return new Response(JSON.stringify(content || { gerado: null }),
              { status: 200, headers: corsHeaders });
          } catch (_) {
            // Sem resumo o app apenas baixa a base; não é motivo de erro.
            return new Response(JSON.stringify({ gerado: null }),
              { status: 200, headers: corsHeaders });
          }
        }

        // getDetalhada → a base inteira. Pública, como o resto das leituras.
        if (body.action === "getDetalhada") {
          const res = await streamFile(GITHUB_DETALHADA);
          if (!res) return new Response("null", { status: 200, headers: corsHeaders });
          return new Response(res.body, { status: 200, headers: corsHeaders });
        }

        // saveDetalhada → publica a base.
        // Fora de WRITE_ACTIONS pelo mesmo motivo de savePerformance e saveRfv:
        // quem publica é um script na máquina da CMS e uma tela de navegador, e
        // nenhum dos dois consegue guardar o ADMIN_TOKEN sem expô-lo. A proteção
        // aqui é a validação do payload — recusar lixo é o que importa, porque
        // uma base quebrada apagaria a de todos os vendedores e o erro só
        // apareceria no dia seguinte.
        // PATCH com action:"getInativosDecisoes" → o que já foi decidido
        if (body.action === "getInativosDecisoes") {
          const { content } = await getFile(GITHUB_INATIVOS_DECISOES);
          return new Response(JSON.stringify(content || { itens: {} }), { status: 200, headers: corsHeaders });
        }

        /* PATCH com action:"decidirInativo" + id + estado → guarda a decisão.
           estado: "aguardando" (com proximoLembrete), "devolvido" (o saldo
           voltou para a vitrine) ou "resolvido". A data do lembrete vem da
           tela, que é quem conhece a prev. faturamento do lote. */
        if (body.action === "decidirInativo") {
          const id = String(body.id || "").trim();
          const estado = String(body.estado || "").trim();
          if (!id || !["aguardando", "devolvido", "resolvido"].includes(estado)) {
            return new Response(JSON.stringify({ success: false, error: "Informe id e estado (aguardando, devolvido ou resolvido)." }),
              { status: 400, headers: corsHeaders });
          }
          const { content, sha } = await getFile(GITHUB_INATIVOS_DECISOES);
          const itens = (content && content.itens && typeof content.itens === "object") ? content.itens : {};
          const antes = itens[id] || {};
          itens[id] = {
            estado,
            // Desde quando este pedido está parado: a primeira decisão manda,
            // senão "está parado há 40 dias" vira "há 1 dia" a cada clique.
            desde: antes.desde || new Date().toISOString(),
            proximoLembrete: estado === "aguardando" ? String(body.proximoLembrete || "") : "",
            nota: String(body.nota || antes.nota || ""),
            por: String(body.por || ""),
            em: new Date().toISOString(),
            cliente: String(body.cliente || antes.cliente || "")
          };
          await saveFile(GITHUB_INATIVOS_DECISOES,
            { v: 1, itens, atualizadoEm: new Date().toISOString() },
            sha, `inativos: ${id} ${estado}`, true);
          return new Response(JSON.stringify({ success: true, id, estado, item: itens[id] }),
            { status: 200, headers: corsHeaders });
        }

        /* PATCH com action:"sincronizarInativosNaFila" → tira da fila as linhas
           de cliente inativo, gravando o motivo.

           Por que automático: digitar no EBM um cliente inativo não funciona -
           foi o que travou 51 digitações em 02/12/2026. Deixar a linha na fila
           só faz alguém esbarrar nela. Sair não apaga nada: o "fora da fila" é
           reversível num clique, e o motivo fica escrito.

           Com `simular: true` apenas conta, sem gravar. */
        if (body.action === "sincronizarInativosNaFila") {
          const [desmF, pedF, cadF, libF] = await Promise.all([
            getFile(GITHUB_DESM), getPedidos(),
            getFile(GITHUB_CLIENTES_EBM), getFile(GITHUB_CLIENTES_LIBERADOS)
          ]);
          const desm = desmF.content || {};
          const pedidos = pedF.content || [];
          const MOTIVO = "Fora da fila - Cliente inativo no EBM (automatico)";

          /* A chave da linha e a mesma da tela da fila (_chaveLinhaDesm):
             <id do pedido>||<Nº, ou GCI, ou codigo>||<cor>, dentro de
             "lote:<Nº>". Se mudar la, tem de mudar aqui. */
          const chaveLinha = (p, it) => `${p.id}||${
            String(it.num || "").trim() || String(it.gci || "").trim() || String(it.codigo || "").trim()
          }||${it.cor}`;

          const mexidas = [];
          for (const p of pedidos) {
            if (!p || p.archived) continue;
            const st = String(p.status || "").trim().toLowerCase();
            if (st === "cancelado" || st === "rejeitado") continue;
            const barrado = clienteBarradoPorInativo(p, cadF.content, libF.content);
            if (!barrado) continue;
            for (const it of (p.items || [])) {
              const num = String(it && it.num || "").trim();
              if (!num) continue;                       // sem Nº nao da para casar
              const lote = `lote:${num}`;
              const chave = chaveLinha(p, it);
              /* Qualquer marca ja decide a linha: desmembrada ela JA FOI
                 digitada no EBM - tirar da fila agora nao desfaz nada e so
                 confunde quem olhar depois. Fora da fila, ja saiu. */
              const marca = String((desm[lote] || {})[chave] || "").toLowerCase();
              if (marca === "desmembrado" || marca === "finalizado"
                  || marca.startsWith("fora da fila")) continue;
              mexidas.push({ lote, chave, cliente: barrado.codigo, nome: barrado.nome,
                             pedido: String(p.id || ""), num });
              if (!body.simular) {
                if (!desm[lote]) desm[lote] = {};
                desm[lote][chave] = MOTIVO;
              }
            }
          }
          if (mexidas.length && !body.simular) {
            await saveFile(GITHUB_DESM, desm, desmF.sha,
              `fila: ${mexidas.length} linha(s) fora por cliente inativo`, true);
          }
          return new Response(JSON.stringify({ success: true, total: mexidas.length,
            simulado: !!body.simular, linhas: mexidas }), { status: 200, headers: corsHeaders });
        }

        /* PATCH com action:"devolverLinhasAFila" + pedido:<id> → desfaz o que a
           varredura (ou o Chris) marcou por cliente inativo.

           O caminho de volta. Tirar da fila e automatico, porque digitar no
           EBM um cliente inativo nao funciona; voltar e sempre ato de gente,
           por decisao dele em 04/12/2026 - se o cadastro oscilar num dia, a
           fila nao pode entrar e sair sozinha.

           Apaga SO as marcas de cliente inativo. "Desmembrado", "Finalizado"
           e um "fora da fila" escrito por outro motivo ficam onde estao: nao
           e esta acao que decide sobre eles. */
        if (body.action === "devolverLinhasAFila") {
          const pedido = String(body.pedido || "").trim();
          if (!pedido) {
            return new Response(JSON.stringify({ success: false,
              error: "informe o pedido" }), { status: 400, headers: corsHeaders });
          }
          const { content, sha } = await getFile(GITHUB_DESM);
          const desm = content || {};
          const devolvidas = [];
          for (const lote of Object.keys(desm)) {
            const linhas = desm[lote];
            if (!linhas || typeof linhas !== "object") continue;
            for (const chave of Object.keys(linhas)) {
              // a chave comeca com o id do pedido: <id>||<meio>||<cor>
              if (String(chave).split("||")[0] !== pedido) continue;
              const marca = String(linhas[chave] || "").toLowerCase();
              if (!marca.startsWith("fora da fila") || !marca.includes("inativo")) continue;
              devolvidas.push({ lote, chave, marca: linhas[chave] });
              delete linhas[chave];
            }
            // lote que ficou vazio nao precisa ocupar lugar no arquivo
            if (!Object.keys(linhas).length) delete desm[lote];
          }
          if (devolvidas.length) {
            await saveFile(GITHUB_DESM, desm, sha,
              `fila: ${devolvidas.length} linha(s) de volta (${pedido})`, true);
          }
          return new Response(JSON.stringify({ success: true,
            total: devolvidas.length, linhas: devolvidas }),
            { status: 200, headers: corsHeaders });
        }

        // PATCH com action:"getPedidosBloqueados" → o que a trava recusou (30 dias)
        if (body.action === "getPedidosBloqueados") {
          const { content } = await getFile(GITHUB_PEDIDOS_BLOQUEADOS);
          return new Response(JSON.stringify(content || { pedidos: [], total: 0 }), { status: 200, headers: corsHeaders });
        }

        // PATCH com action:"getClientesLiberados" → as liberações que ainda valem
        if (body.action === "getClientesLiberados") {
          const { content } = await getFile(GITHUB_CLIENTES_LIBERADOS);
          const { content: cad } = await getFile(GITHUB_CLIENTES_EBM);
          const selo = String((cad && cad.atualizadoEm) || "");
          const lista = (content && Array.isArray(content.clientes)) ? content.clientes : [];
          return new Response(JSON.stringify({
            clientes: lista,
            // A tela precisa saber quais ainda valem: a liberação morre quando
            // o robô publica um cadastro novo.
            valendo: lista.filter(l => l && String(l.cadastroEm || "") === selo),
            cadastroEm: selo
          }), { status: 200, headers: corsHeaders });
        }

        /* Guarda a lista de barrados de volta no lugar. Usada pelo descarte e
           pelo reenvio - as duas tiram um pedido de la. */
        async function tirarDosBloqueados(id) {
          const { content, sha } = await getFile(GITHUB_PEDIDOS_BLOQUEADOS);
          const antes = (content && Array.isArray(content.pedidos)) ? content.pedidos : [];
          const alvo = antes.find(p => p && String(p.id || "") === String(id));
          if (!alvo) return { achou: null };
          const fica = antes.filter(p => p && String(p.id || "") !== String(id));
          return { achou: alvo, fica, sha };
        }
        async function gravarBloqueados(fica, sha, msg) {
          await saveFile(GITHUB_PEDIDOS_BLOQUEADOS,
            { v: 1, pedidos: fica, total: fica.length, atualizadoEm: new Date().toISOString() },
            sha, msg, true);
        }

        // PATCH com action:"descartarPedidoBloqueado" + id → tira da lista de barrados
        if (body.action === "descartarPedidoBloqueado") {
          const { achou, fica, sha } = await tirarDosBloqueados(body.id);
          if (!achou) {
            return new Response(JSON.stringify({ success: false, error: "Pedido não está na lista de barrados." }),
              { status: 404, headers: corsHeaders });
          }
          await gravarBloqueados(fica, sha, `barrado descartado: ${body.id}`);
          return new Response(JSON.stringify({ success: true, id: String(body.id), total: fica.length }),
            { status: 200, headers: corsHeaders });
        }

        /* PATCH com action:"reenviarPedidoBloqueado" + id → manda o pedido guardado
           para a fila de verdade. O ponto desta ação: o vendedor não refaz a
           sacola. Mas a trava é checada DE NOVO aqui - liberar o cliente é um
           passo separado, e reenviar sem isso poria dentro justamente o que a
           trava barrou. */
        if (body.action === "reenviarPedidoBloqueado") {
          const { achou, fica, sha } = await tirarDosBloqueados(body.id);
          if (!achou) {
            return new Response(JSON.stringify({ success: false, error: "Pedido não está na lista de barrados." }),
              { status: 404, headers: corsHeaders });
          }
          const [cad, lib] = await Promise.all([
            getFile(GITHUB_CLIENTES_EBM),
            getFile(GITHUB_CLIENTES_LIBERADOS)
          ]);
          const aindaBarrado = clienteBarradoPorInativo(achou, cad.content, lib.content);
          if (aindaBarrado) {
            const quem = aindaBarrado.nome ? `${aindaBarrado.codigo} — ${aindaBarrado.nome}` : aindaBarrado.codigo;
            return new Response(JSON.stringify({
              success: false, clienteInativo: true, cliente: aindaBarrado,
              error: `O cliente ${quem} continua inativo. Libere o cliente antes de reenviar.`
            }), { status: 409, headers: corsHeaders });
          }
          // Sai da lista de barrados e entra na de pedidos, sem o que era só
          // do bloqueio (motivo e data) - o pedido volta a ser um pedido.
          const { motivo, bloqueadoEm, ...limpo } = achou;
          const novo = { ...limpo, updatedAt: new Date().toISOString() };
          let jaExistia = false;
          await comRetry(async () => {
            const { content, sha: shaP } = await getPedidos();
            const list = content || [];
            if (list.some(p => p && p.id === novo.id)) { jaExistia = true; return; }
            list.push(novo);
            await savePedidos(list, shaP, `reenvio do pedido barrado ${novo.id}`);
          });
          await gravarBloqueados(fica, sha, `barrado reenviado: ${novo.id}`);
          return new Response(JSON.stringify({ success: true, id: novo.id, jaExistia }),
            { status: 200, headers: corsHeaders });
        }

        // PATCH com action:"liberarCliente" + codigo → deixa este cliente enviar
        // até o robô publicar o próximo cadastro. Ação de admin (WRITE_ACTIONS).
        if (body.action === "liberarCliente") {
          const cod = String(body.codigo || "").trim();
          if (!cod) {
            return new Response(JSON.stringify({ success: false, error: "Informe o código do cliente." }),
              { status: 400, headers: corsHeaders });
          }
          const { content: cad } = await getFile(GITHUB_CLIENTES_EBM);
          const selo = String((cad && cad.atualizadoEm) || "");
          if (!selo) {
            return new Response(JSON.stringify({ success: false, error: "Sem cadastro publicado para liberar contra." }),
              { status: 409, headers: corsHeaders });
          }
          const { content: atual, sha } = await getFile(GITHUB_CLIENTES_LIBERADOS);
          const antes = (atual && Array.isArray(atual.clientes)) ? atual.clientes : [];
          // Liberação velha não acumula: só a deste cadastro continua na lista.
          const fica = antes.filter(l => l && String(l.cadastroEm || "") === selo
                                      && String(l.codigo || "").trim() !== cod);
          fica.push({
            codigo: cod,
            nome: String(body.nome || "").trim(),
            por: String(body.por || "").trim(),
            em: new Date().toISOString(),
            cadastroEm: selo
          });
          await saveFile(GITHUB_CLIENTES_LIBERADOS,
            { v: 1, clientes: fica, atualizadoEm: new Date().toISOString() },
            sha, `liberado o cliente ${cod} (inativo) por ${body.por || "?"}`, true);
          return new Response(JSON.stringify({ success: true, codigo: cod, cadastroEm: selo, total: fica.length }),
            { status: 200, headers: corsHeaders });
        }

        // PATCH com action:"cancelarLiberacao" + codigo → volta a barrar o cliente
        if (body.action === "cancelarLiberacao") {
          const cod = String(body.codigo || "").trim();
          const { content: atual, sha } = await getFile(GITHUB_CLIENTES_LIBERADOS);
          const antes = (atual && Array.isArray(atual.clientes)) ? atual.clientes : [];
          const fica = antes.filter(l => l && String(l.codigo || "").trim() !== cod);
          await saveFile(GITHUB_CLIENTES_LIBERADOS,
            { v: 1, clientes: fica, atualizadoEm: new Date().toISOString() },
            sha, `liberacao do cliente ${cod} cancelada`, true);
          return new Response(JSON.stringify({ success: true, codigo: cod, total: fica.length }),
            { status: 200, headers: corsHeaders });
        }

        // PATCH com action:"getClientesEbm" → retorna { clientes: { codigo: {...} }, ... }
        if (body.action === "getClientesEbm") {
          const { content } = await getFile(GITHUB_CLIENTES_EBM);
          return new Response(JSON.stringify(content || { clientes: {}, total: 0 }), { status: 200, headers: corsHeaders });
        }

        // PATCH com action:"saveClientesEbm" + cadastro:{ clientes:{codigo:{...}} } → grava data/clientes-ebm.json
        // Publicado uma vez por dia pelo robo CMS_CLIENTES, que le o Relatorio de
        // Agrupamento de Clientes do EBM.
        if (body.action === "saveClientesEbm" && body.cadastro && typeof body.cadastro === "object") {
          const mapa = body.cadastro.clientes;
          if (!mapa || typeof mapa !== "object" || !Object.keys(mapa).length) {
            return new Response(JSON.stringify({
              success: false,
              error: "Cadastro inválido: esperado { clientes: { codigo: {...} } } com pelo menos um cliente."
            }), { status: 400, headers: corsHeaders });
          }

          const { content: atual, sha } = await getFile(GITHUB_CLIENTES_EBM);
          const antes = (atual && atual.clientes) ? Object.keys(atual.clientes).length : 0;
          const agora = Object.keys(mapa).length;

          // Mesma trava do robô, repetida aqui: uma extração pela metade marcaria
          // centenas de clientes como inativos, e as telas acreditariam.
          if (antes > 0 && agora < antes * 0.8) {
            return new Response(JSON.stringify({
              success: false,
              error: `Recusado: ${agora} clientes contra ${antes} no ar (menos de 80% do publicado).`
            }), { status: 409, headers: corsHeaders });
          }

          const inativos = Object.keys(mapa).filter(k => mapa[k] && mapa[k].ativo === false);
          const payload = {
            v: 1,
            clientes: mapa,
            total: agora,
            inativos: inativos.length,
            listaInativos: inativos,
            geradoEm: String(body.cadastro.gerado || ""),
            atualizadoEm: new Date().toISOString(),
            por: String(body.por || "")
          };

          // O aviso de cliente inativo com carteira viaja aqui dentro: o
          // relogio da inatividade e os casos do dia, montados pelo robo.
          // Quem publicar sem eles (robo velho, outra ferramenta) NAO os
          // apaga: perder o relogio custa mais que um dia sem aviso, porque
          // ninguem mais sabe desde quando o cliente esta inativo.
          const relogio = body.cadastro.inativosDesde ?? (atual && atual.inativosDesde);
          const alerta = body.cadastro.alertaCarteira ?? (atual && atual.alertaCarteira);
          const confAlerta = body.cadastro.alertaConferencia ?? (atual && atual.alertaConferencia);
          if (relogio) payload.inativosDesde = relogio;
          if (alerta) payload.alertaCarteira = alerta;
          if (confAlerta) payload.alertaConferencia = String(confAlerta);

          await saveFile(GITHUB_CLIENTES_EBM, payload, sha,
            `clientes EBM: ${agora} (${inativos.length} inativos) por ${payload.por || "?"}`, true);
          return new Response(JSON.stringify({ success: true, total: agora, inativos: inativos.length }), { status: 200, headers: corsHeaders });
        }

        if (body.action === "saveDetalhada" && body.data && typeof body.data === "object") {
          const base = body.data;
          if (!Array.isArray(base.l) || !base.l.length || !base.dic) {
            return new Response(JSON.stringify({
              success: false,
              error: "Base inválida: esperado { dic, l:[...] } com pelo menos uma linha."
            }), { status: 400, headers: corsHeaders });
          }

          const { sha } = await getFile(GITHUB_DETALHADA);
          const payload = { ...base, publicadoEm: new Date().toISOString(), por: String(body.por || "") };
          await saveFile(GITHUB_DETALHADA, payload, sha,
            `detalhada: base por ${payload.por || "?"} (${base.l.length} linhas)`, true);

          // O resumo vai depois da base: se a base falhar, ninguém fica achando
          // que publicou. Resumo velho incomoda menos que base velha.
          const info = {
            gerado: base.gerado || payload.publicadoEm,
            publicadoEm: payload.publicadoEm,
            origem: base.origem || "",
            linhas: base.l.length,
            por: payload.por
          };
          try {
            const { sha: shaInfo } = await getFile(GITHUB_DETALHADA_INFO);
            await saveFile(GITHUB_DETALHADA_INFO, info, shaInfo, "detalhada: resumo");
          } catch (_) { /* o resumo é conveniência, não bloqueia a publicação */ }

          // Nome fantasia por código, para o Catálogo Digital mostrar nos
          // pedidos. ACUMULA: cliente que sai da carteira continua na lista,
          // e um nome que mudou fica com o mais novo. Grava só se mudou algo.
          // Arquivo pequeno (~30 KB) para o app não baixar a base de 3 MB.
          try {
            const pares = Array.isArray(base.dic.cli) ? base.dic.cli : [];
            const { content: atual, sha: shaCli } = await getFile(GITHUB_CLI_FANTASIA);
            const clientes = (atual && atual.clientes && typeof atual.clientes === "object") ? { ...atual.clientes } : {};
            let mudou = !atual;
            for (const par of pares) {
              if (!Array.isArray(par)) continue;
              const cod = String(par[0] ?? "").trim();
              const nome = String(par[1] ?? "").trim();
              if (!cod || !nome || clientes[cod] === nome) continue;
              clientes[cod] = nome;
              mudou = true;
            }
            if (mudou) {
              await saveFile(GITHUB_CLI_FANTASIA, { atualizadoEm: payload.publicadoEm, clientes }, shaCli,
                `clientes: nome fantasia (${Object.keys(clientes).length})`);
            }
          } catch (_) { /* conveniência do catálogo; não bloqueia a publicação */ }

          // Carteira em aberto por cliente, para o aviso de produto duplicado
          // nas telas de repasse (js/carteira.js). Mesma ideia do arquivo de
          // nome fantasia: a tela não pode baixar a base inteira para fazer
          // uma pergunta pequena. Aqui fica o que o cliente tem por faturar e
          // o que saiu para ele nos últimos 90 dias.
          try {
            const JANELA = 90;
            // posição de cada campo na linha compacta da detalhada
            const _CLI = 1, _REF = 5, _COR = 6, _GCI = 7, _PREV = 10, _CART = 11, _FAT = 12, _DFAT = 13;
            const hoje = Number(base.dataDia || 0);
            const dRef = base.dic.ref || [], dCor = base.dic.cor || [], dCli = base.dic.cli || [];
            const refs = [], iRef = new Map(), cores = [], iCor = new Map();
            const idxRef = j => {
              const par = dRef[j] || ["", ""];
              const k = String(par[0] ?? "").trim() + "|" + String(par[1] ?? "").trim();
              let i = iRef.get(k);
              if (i === undefined) { i = refs.length; iRef.set(k, i); refs.push([String(par[0] ?? "").trim(), String(par[1] ?? "").trim()]); }
              return i;
            };
            const idxCor = j => {
              const c = String(dCor[j] ?? "").trim().toUpperCase();
              let i = iCor.get(c);
              if (i === undefined) { i = cores.length; iCor.set(c, i); cores.push(c); }
              return i;
            };
            // Mesma encomenda partida por faixa ou filial vira várias linhas;
            // para quem lê o aviso é uma só, então os pares somam.
            const cart = new Map(), fat = new Map();
            const junta = (destino, cli, ir, ic, gci, dia, pares) => {
              let mapa = destino.get(cli);
              if (!mapa) destino.set(cli, mapa = new Map());
              const k = `${ir}|${ic}|${gci}|${dia}`;
              mapa.set(k, (mapa.get(k) || 0) + pares);
            };
            for (const r of base.l) {
              const par = dCli[r[_CLI]];
              const cli = String((par && par[0]) ?? "").trim();
              if (!cli) continue;
              const pCart = Number(r[_CART] || 0);
              if (pCart > 0) {
                junta(cart, cli, idxRef(r[_REF]), idxCor(r[_COR]), Number(r[_GCI] || 0),
                      Number(r[_PREV] == null ? -1 : r[_PREV]), pCart);
              }
              const pFat = Number(r[_FAT] || 0);
              const dFat = Number(r[_DFAT] == null ? -1 : r[_DFAT]);
              if (pFat > 0 && dFat > 0 && hoje - dFat >= 0 && hoje - dFat <= JANELA) {
                junta(fat, cli, idxRef(r[_REF]), idxCor(r[_COR]), Number(r[_GCI] || 0), dFat, pFat);
              }
            }
            // da mais próxima de faturar para a mais distante: é a ordem em que
            // o vendedor quer ler
            const desdobra = destino => {
              const out = {};
              for (const [cli, mapa] of destino) {
                const linhas = [];
                for (const [k, pares] of mapa) {
                  const [ir, ic, gci, dia] = k.split("|").map(Number);
                  linhas.push([ir, ic, gci, dia, pares]);
                }
                linhas.sort((a, b) => b[3] - a[3]);
                out[cli] = linhas;
              }
              return out;
            };
            const { sha: shaCart } = await getFile(GITHUB_CARTEIRA_ABERTA);
            await saveFile(GITHUB_CARTEIRA_ABERTA, {
              v: 1,
              gerado: base.gerado || payload.publicadoEm,
              origem: base.origem || "",
              dataDia: hoje,
              janela: JANELA,
              ref: refs, cor: cores,
              cart: desdobra(cart), fat: desdobra(fat)
            }, shaCart, `carteira aberta: ${cart.size} clientes`, true);
          } catch (e) {
            // Aviso das telas de repasse; sem ele o repasse continua saindo.
            // Não derruba a publicação da base, que é o que importa aqui.
            console.log("carteira-aberta nao foi gerada:", e && e.message);
          }

          /* Base de clientes: um registro por LOJA, que é o código com que o
             repasse acontece, carregando o líder da rede e, vindo dele, o tier
             e a classificação ABC.

             A ponte loja→líder é o COD. COMER da própria Detalhada; o tier e o
             ABC vêm do resumo que a tela do RFV publica. Medido em 12/11/2026:
             928 lojas, todas com líder, 906 com tier. O que vem do GTM —
             cluster, metas, endereço — é opcional e entra por importação. */
          try {
            const _CLI = 1, _COMER = 15, _PREP = 0;
            /* getFile JÁ devolve o conteúdo convertido em objeto. O
               JSON.parse que estava aqui recebia um objeto, virava a string
               "[object Object]" e estourava — o erro caía no catch mudo abaixo,
               a lista ficava vazia e TODA a base era regravada sem tier, por
               cima da boa. Aconteceu em 14 e 15/11/2026: 928 lojas com 915
               tiers viraram 928 com zero. */
            let lideres = {};
            let rfvFalhou = false;
            try {
              const f = await getFile(GITHUB_RFV_LIDERES);
              lideres = (f.content && f.content.lideres) || {};
              if (!Object.keys(lideres).length) rfvFalhou = true;
            } catch (e) {
              rfvFalhou = true;
              console.log("rfv-lideres nao veio:", e && e.message);
            }
            let doGtm = {};
            try {
              const g = await getFile(GITHUB_CLI_GTM);
              doGtm = (g.content && g.content.lideres) || {};
            } catch (e) { /* o GTM só existe depois de uma importação */ }
            /* O cadastro do EBM responde a única pergunta que nem a Detalhada
               nem o GTM respondem: o cliente está ATIVO. É por ele que entram
               aqui os clientes que o GTM conhece e que nunca compraram — sem
               ele não dá para separar quem está de porta aberta de quem só
               ficou no cadastro. Se não vier, ninguém é acrescentado: a base
               fica como sempre foi, só com quem tem movimento. */
            let doEbm = {};
            try {
              const x = await getFile(GITHUB_CLIENTES_EBM);
              doEbm = (x.content && x.content.clientes) || {};
            } catch (e) { console.log("clientes-ebm nao veio:", e && e.message); }

            /* O GTM é indexado pelo LÍDER, mas nem toda loja chega aqui com o
               líder que ele usa: há porta cadastrada com código próprio no GTM
               (a GLAMOUR 106022, cujo líder no EBM é o 2939017) e há quem só
               case pelo código legado. Procurar pelas quatro chaves ganhou 12
               tiers e 12 clusters, medido em 17/12/2026. */
            const gtmDe = (cod, lider) => {
              const eb = doEbm[cod] || {};
              const chaves = [lider, cod, eb.lider, eb.legado];
              for (const c of chaves) {
                const k = String(c || "").trim();
                if (k && doGtm[k]) return doGtm[k];
              }
              return null;
            };

            const lojas = new Map();
            for (const l of base.l) {
              const c = base.dic.cli[l[_CLI]];
              if (!c) continue;
              const cod = String(c[0]).trim();
              if (!cod) continue;
              const r = lojas.get(cod) || { nome: String(c[1] || "").trim(), lider: "", prep: "" };
              if (!r.lider) {
                const comer = String(base.dic.comer[l[_COMER]] || "").trim();
                if (comer) r.lider = comer;
              }
              if (!r.prep) {
                const prep = String(base.dic.prep[l[_PREP]] || "").trim();
                if (prep) r.prep = prep;
              }
              lojas.set(cod, r);
            }

            const clientes = {};
            let comTier = 0;
            for (const [cod, r] of lojas) {
              const L = lideres[r.lider] || {};
              const G = gtmDe(cod, r.lider) || {};
              /* comTier conta SÓ o tier do RFV, de propósito: é ele que a
                 trava lá embaixo compara para não regravar uma base vazia por
                 cima de uma boa. Contar também o do GTM afrouxaria a trava. */
              if (L.canal) comTier++;
              const reg = {
                nome: r.nome, prep: r.prep, lider: r.lider,
                liderNome: L.nome || "", tier: L.canal || G.tierGtm || "", abc: L.abc || "",
                cidade: L.cidade || G.cidade || "", uf: L.uf || G.uf || "",
              };
              if (G.cluster) reg.cluster = G.cluster;
              if (G.canalLoja) reg.canalLoja = G.canalLoja;
              if (G.metas) reg.metas = G.metas;
              clientes[cod] = reg;
            }

            /* Os que o GTM conhece e a Detalhada não: cliente ATIVO no EBM que
               nunca fez pedido. Até 17/12/2026 eles simplesmente não existiam
               para nós — a base nasce da Detalhada, que só enxerga quem tem
               nota ou carteira. São 85, e a meta de calçado que o GTM já
               atribuiu a eles não aparecia em conta nenhuma.

               Entram marcados com semMovimento: quem ler a base sabe que ali
               não há histórico, e pode deixá-los de fora de qualquer média
               sem precisar cruzar com a Detalhada de novo.

               Só os ATIVOS. Os inativos do GTM ficam de fora porque a porta
               está fechada, e os que nem constam no EBM, porque não há cadastro
               para faturar. */
            let semMov = 0;
            const conhecidos = new Set(Object.keys(clientes));
            for (const [, r] of lojas) if (r.lider) conhecidos.add(String(r.lider));
            for (const [cod, G] of Object.entries(doGtm)) {
              const eb = doEbm[cod];
              if (!eb || !eb.ativo) continue;
              const chaves = [cod, eb.lider, eb.legado]
                .map(c => String(c || "").trim()).filter(Boolean);
              if (chaves.some(k => conhecidos.has(k))) continue;
              clientes[cod] = {
                nome: G.nome || eb.razao || "", 
                // o GTM escreve o nome inteiro do vendedor; a casa usa o primeiro
                prep: String(G.vendedor || "").trim().split(/\s+/)[0] || "",
                lider: cod, liderNome: G.nome || "",
                tier: G.tierGtm || "", abc: "",
                cidade: G.cidade || "", uf: G.uf || "",
                cluster: G.cluster || "", canalLoja: G.canalLoja || "",
                metas: G.metas || {}, semMovimento: true,
              };
              semMov++;
            }
            /* Trava: sem os líderes do RFV a base sai inteira sem tier, e
               gravá-la apagaria o que já estava certo. Nesse caso é melhor
               manter a de ontem — a Detalhada muda pouco de um dia para o
               outro, o tier não muda quase nunca, e uma base sem tier quebra
               a segmentação nas telas que dependem dela. */
            const anterior = await getFile(GITHUB_CLI_RESUMO);
            const tinhaTier = (anterior.content && anterior.content.comTier) || 0;
            if (rfvFalhou && comTier === 0 && tinhaTier > 0) {
              console.log(`clientes-base NAO regravada: o RFV nao veio e a base `
                + `perderia ${tinhaTier} tier(s).`);
            } else {
              await saveFile(GITHUB_CLI_RESUMO, {
                v: 1, gerado: new Date().toISOString(),
                lojas: lojas.size, comTier, semMovimento: semMov, clientes,
              }, anterior.sha,
                `clientes: ${lojas.size} lojas, ${comTier} com tier`
                + (semMov ? `, ${semMov} ativos sem movimento` : ""), true);
            }
          } catch (e) {
            console.log("clientes-base nao foi gerada:", e && e.message);
          }

          return new Response(JSON.stringify({ success: true, ...info }),
            { status: 200, headers: corsHeaders });
        }

        // ── GRADE DA CARTEIRA CORRE ───────────────────────────────────────
        // getGradeCorreInfo — só o resumo. O app pergunta a cada abertura e
        // só baixa a planilha quando `gerado` mudou.
        if (body.action === "getGradeCorreInfo") {
          try {
            const { content } = await getFile(GITHUB_GRADE_CORRE_INFO);
            return new Response(JSON.stringify(content || { gerado: null }),
              { status: 200, headers: corsHeaders });
          } catch (_) {
            // Sem resumo o app apenas baixa; não é motivo de erro.
            return new Response(JSON.stringify({ gerado: null }),
              { status: 200, headers: corsHeaders });
          }
        }

        // getGradeCorre — a planilha inteira. Pública, como as demais leituras.
        if (body.action === "getGradeCorre") {
          try {
            const { content } = await getFile(GITHUB_GRADE_CORRE);
            return new Response(JSON.stringify(content || null),
              { status: 200, headers: corsHeaders });
          } catch (_) {
            // Ainda não importaram nenhuma: o app trata `null` como "sem grade".
            return new Response(JSON.stringify(null),
              { status: 200, headers: corsHeaders });
          }
        }

        // saveGradeCorre — publica a planilha importada.
        // Fora de WRITE_ACTIONS pelo mesmo motivo de saveDetalhada: quem
        // publica é uma tela de navegador, que não consegue guardar o
        // ADMIN_TOKEN sem expô-lo. A proteção aqui é a validação do payload —
        // recusar lixo é o que importa, porque uma planilha quebrada apagaria
        // a grade de todo mundo e o erro só apareceria depois.
        if (body.action === "saveGradeCorre" && body.data && typeof body.data === "object") {
          const g = body.data;
          if (!Array.isArray(g.cab) || !g.cab.length || !Array.isArray(g.l) || !g.l.length) {
            return new Response(JSON.stringify({
              success: false,
              error: "Grade inválida: esperado { cab:[...], l:[[...]] } com pelo menos uma linha."
            }), { status: 400, headers: corsHeaders });
          }
          // Toda linha tem de ter a largura do cabeçalho. Sem isto, uma
          // planilha com coluna a mais ou a menos entraria e a leitura por
          // índice traria o campo errado, silenciosamente.
          const largura = g.cab.length;
          const torta = g.l.findIndex(l => !Array.isArray(l) || l.length !== largura);
          if (torta !== -1) {
            return new Response(JSON.stringify({
              success: false,
              error: `Grade inválida: a linha ${torta + 1} tem largura diferente do cabeçalho (${largura}).`
            }), { status: 400, headers: corsHeaders });
          }

          const { sha } = await getFile(GITHUB_GRADE_CORRE);
          const payload = { ...g, publicadoEm: new Date().toISOString(), por: String(body.por || "") };
          await saveFile(GITHUB_GRADE_CORRE, payload, sha,
            `grade corre: ${g.l.length} linhas por ${payload.por || "?"}`, true);

          // O resumo vai depois: se a planilha falhar, ninguém fica achando
          // que publicou.
          const info = {
            gerado: g.gerado || payload.publicadoEm,
            publicadoEm: payload.publicadoEm,
            origem: g.origem || "",
            linhas: g.l.length,
            por: payload.por
          };
          try {
            const { sha: shaInfo } = await getFile(GITHUB_GRADE_CORRE_INFO);
            await saveFile(GITHUB_GRADE_CORRE_INFO, info, shaInfo, "grade corre: resumo");
          } catch (_) { /* o resumo é conveniência, não bloqueia a publicação */ }

          return new Response(JSON.stringify({ success: true, ...info }),
            { status: 200, headers: corsHeaders });
        }

        // ── GRADE POR FAMÍLIA ─────────────────────────────────────────────
        // As três de cima ficam como estão: a versão publicada da Detalhada
        // ainda as chama, e renomear derrubaria a grade de quem não recarregou.
        // Estas atendem as duas famílias pelo campo `familia`, e aceitam tanto
        // o formato antigo ({cab,l}, uma aba) quanto o novo ({blocos:[...]}),
        // porque a planilha geral vem com quatro abas em dois layouts.
        if (body.action === "getGradeInfo" || body.action === "getGrade" ||
            body.action === "saveGrade") {
          const fam = String(body.familia || "corre").toLowerCase();
          const arq = GRADE_ARQ[fam];
          if (!arq) {
            return new Response(JSON.stringify({
              success: false, error: `Família desconhecida: ${fam}` }),
              { status: 400, headers: corsHeaders });
          }

          if (body.action === "getGradeInfo") {
            try {
              const { content } = await getFile(arq.info);
              return new Response(JSON.stringify(content || { gerado: null }),
                { status: 200, headers: corsHeaders });
            } catch (_) {
              return new Response(JSON.stringify({ gerado: null }),
                { status: 200, headers: corsHeaders });
            }
          }

          if (body.action === "getGrade") {
            try {
              const res = await streamFile(arq.base);
              if (!res) return new Response("null", { status: 200, headers: corsHeaders });
              return new Response(res.body, { status: 200, headers: corsHeaders });
            } catch (_) {
              return new Response("null", { status: 200, headers: corsHeaders });
            }
          }

          // saveGrade — mesma proteção da saveGradeCorre: sem token, porque
          // quem publica é uma tela de navegador, e a defesa é recusar lixo.
          // Uma planilha torta entraria calada e daria o tamanho errado a
          // quem for montar a caixa.
          const g = body.data;
          if (!g || typeof g !== "object") {
            return new Response(JSON.stringify({
              success: false, error: "Grade inválida: nada recebido." }),
              { status: 400, headers: corsHeaders });
          }
          const blocos = Array.isArray(g.blocos) ? g.blocos
                       : (Array.isArray(g.cab) && Array.isArray(g.l) ? [{ cab: g.cab, l: g.l }] : null);
          if (!blocos || !blocos.length) {
            return new Response(JSON.stringify({
              success: false,
              error: "Grade inválida: esperado { blocos:[{cab:[...], l:[[...]]}] }." }),
              { status: 400, headers: corsHeaders });
          }
          let total = 0;
          for (let i = 0; i < blocos.length; i++) {
            const b = blocos[i];
            if (!b || !Array.isArray(b.cab) || !b.cab.length || !Array.isArray(b.l) || !b.l.length) {
              return new Response(JSON.stringify({
                success: false,
                error: `Grade inválida: o bloco ${i + 1} está sem cabeçalho ou sem linha.` }),
                { status: 400, headers: corsHeaders });
            }
            const largura = b.cab.length;
            const torta = b.l.findIndex(l => !Array.isArray(l) || l.length !== largura);
            if (torta !== -1) {
              return new Response(JSON.stringify({
                success: false,
                error: `Grade inválida: no bloco ${i + 1} (${b.aba || "?"}), a linha ${torta + 1} ` +
                       `tem largura diferente do cabeçalho (${largura}).` }),
                { status: 400, headers: corsHeaders });
            }
            total += b.l.length;
          }

          const { sha } = await getFile(arq.base);
          const payload = { ...g, blocos, publicadoEm: new Date().toISOString(),
                            familia: fam, por: String(body.por || "") };
          await saveFile(arq.base, payload, sha,
            `grade ${fam}: ${total} linhas por ${payload.por || "?"}`, true);

          const info = {
            gerado: g.gerado || payload.publicadoEm,
            publicadoEm: payload.publicadoEm,
            origem: g.origem || "",
            familia: fam,
            abas: blocos.map(b => b.aba || ""),
            linhas: total,
            por: payload.por
          };
          try {
            const { sha: shaInfo } = await getFile(arq.info);
            await saveFile(arq.info, info, shaInfo, `grade ${fam}: resumo`);
          } catch (_) { /* o resumo é conveniência, não bloqueia a publicação */ }

          return new Response(JSON.stringify({ success: true, ...info }),
            { status: 200, headers: corsHeaders });
        }

        // ── PAINEL DE TV ──────────────────────────────────────────────────
        // getTvRegistry — o registro de encomendas conhecidas. Quem publica
        // precisa dele para saber o que é novidade desde a última vez.
        if (body.action === "getTvRegistry") {
          try {
            const { content } = await getFile(GITHUB_TV_REG);
            const reg = (content && Array.isArray(content.seen))
              ? { seen: content.seen, log: Array.isArray(content.log) ? content.log : [] }
              : { seen: [], log: [] };
            return new Response(JSON.stringify(reg), { status: 200, headers: corsHeaders });
          } catch (_) {
            // Sem registro ainda: quem publica trata como primeiro dia.
            return new Response(JSON.stringify({ seen: [], log: [] }),
              { status: 200, headers: corsHeaders });
          }
        }

        // saveTv — grava os dois arquivos numa chamada só.
        // Fora de WRITE_ACTIONS pelo mesmo motivo do saveDetalhada: quem
        // publica é o script diário, que não guarda o ADMIN_TOKEN. A defesa
        // aqui é a validação do payload.
        if (body.action === "saveTv" && body.data && typeof body.data === "object") {
          const d = body.data;
          if (!d.generatedAt || !d.carteira || !d.mes) {
            return new Response(JSON.stringify({
              success: false,
              error: "tv_data inválido: esperado { generatedAt, carteira, mes, ... }."
            }), { status: 400, headers: corsHeaders });
          }
          const reg = body.registro;
          if (reg !== undefined && !(reg && Array.isArray(reg.seen))) {
            return new Response(JSON.stringify({
              success: false,
              error: "registro inválido: esperado { seen: [...], log: [...] }."
            }), { status: 400, headers: corsHeaders });
          }

          // A ORDEM importa. Os dados vão primeiro; o registro depois.
          //
          // Se o registro subisse antes e os dados falhassem, as encomendas
          // já ficariam marcadas como conhecidas e a novidade nunca seria
          // mostrada — perdida em silêncio. Na ordem inversa, uma falha faz
          // a mesma novidade aparecer de novo amanhã. Repetir incomoda;
          // perder, não dá para recuperar.
          const { sha } = await getFile(GITHUB_TV_DATA);
          const payload = { ...d, publicadoEm: new Date().toISOString(), por: String(body.por || "") };
          await saveFile(GITHUB_TV_DATA, payload, sha,
            `tv: dados por ${payload.por || "?"}`);

          let registroOk = true;
          if (reg) {
            try {
              const { sha: shaReg } = await getFile(GITHUB_TV_REG);
              await saveFile(GITHUB_TV_REG, reg, shaReg,
                `tv: registro (${reg.seen.length} encomendas) por ${payload.por || "?"}`, true);
            } catch (e) {
              registroOk = false;
            }
          }

          return new Response(JSON.stringify({
            success: true,
            publicadoEm: payload.publicadoEm,
            registro: registroOk ? "gravado" : "falhou — a novidade repete amanhã",
            conhecidas: reg ? reg.seen.length : null,
          }), { status: 200, headers: corsHeaders });
        }

        if (body.action === "uploadImagem" && body.nome && body.base64) {
          const nome = body.nomeArquivo || body.nome; // nome final do arquivo ex: "43242437_PTO_PT.jpg"
          // Disponibilidades sempre guardou imagem no MESMO repositório dos dados
          // (env.GITHUB_REPO, ex: apps-oly), na pasta "Catalogo" — configuração original.
          const url = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/Catalogo/${nome}`;
          const existing = await fetch(url, { headers: githubHeaders });
          const sha = existing.ok ? (await existing.json()).sha : undefined;
          const uploadBody = {
            message: `disponibilidades: upload imagem — ${nome}`,
            content: body.base64,
            branch: env.GITHUB_BRANCH || "main"
          };
          if (sha) uploadBody.sha = sha;
          const res = await fetch(url, {
            method: "PUT",
            headers: { ...githubHeaders, "Content-Type": "application/json" },
            body: JSON.stringify(uploadBody)
          });
          if (!res.ok) throw new Error(`Upload imagem falhou (${res.status}) em ${url}: ${await res.text()}`);
          return new Response(JSON.stringify({ success: true, arquivo: nome }), { status: 200, headers: corsHeaders });
        }

        // PATCH com action:"getImagensHistorico" → retorna mapa artigo|cor → imagem
        if (body.action === "getImagensHistorico") {
          const { content } = await getFile(GITHUB_IMG_HIST);
          return new Response(JSON.stringify(content && typeof content === 'object' ? content : {}), { status: 200, headers: corsHeaders });
        }

        // PATCH com action:"saveImagensHistorico" e data:{} → salva mapa imagens
        if (body.action === "saveImagensHistorico" && body.data !== undefined) {
          const { content, sha } = await getFile(GITHUB_IMG_HIST);
          const merged = { ...(content || {}), ...body.data };
          await saveFile(GITHUB_IMG_HIST, merged, sha, "update historico imagens disponibilidades");
          return new Response(JSON.stringify({ success: true }), { status: 200, headers: corsHeaders });
        }

        // PATCH com action:"getDisponibilidades" → retorna disponibilidades.json
        if (body.action === "getDisponibilidades") {
          const { content } = await getFile(GITHUB_DISPONIB);
          return new Response(JSON.stringify(Array.isArray(content) ? content : []), { status: 200, headers: corsHeaders });
        }

        // PATCH com action:"saveDisponibilidades" e data:[] → salva disponibilidades.json completo
        if (body.action === "saveDisponibilidades" && body.data !== undefined) {
          const { sha } = await getFile(GITHUB_DISPONIB);
          await saveFile(GITHUB_DISPONIB, Array.isArray(body.data) ? body.data : [], sha, "update disponibilidades");
          await carimbar("disponibilidades");
          return new Response(JSON.stringify({ success: true }), { status: 200, headers: corsHeaders });
        }

        // PATCH com action:"getOcultosDisp" → retorna ocultos_disponibilidades.json
        if (body.action === "getOcultosDisp") {
          const { content } = await getFile(GITHUB_OCULTOS_DISP);
          return new Response(JSON.stringify(Array.isArray(content) ? content : []), { status: 200, headers: corsHeaders });
        }

        // PATCH com action:"saveOcultosDisp" e data:[] → salva ocultos_disponibilidades.json
        if (body.action === "saveOcultosDisp" && body.data !== undefined) {
          const { sha } = await getFile(GITHUB_OCULTOS_DISP);
          await saveFile(GITHUB_OCULTOS_DISP, Array.isArray(body.data) ? body.data : [], sha, "update ocultos disponibilidades");
          return new Response(JSON.stringify({ success: true }), { status: 200, headers: corsHeaders });
        }

        // PATCH action:"getDispoInfo" → quando o catálogo foi atualizado.
        // Não existe timestamp dentro do disponibilidades.json, então usamos a
        // data do último commit do arquivo — que é exatamente quando o admin
        // gravou. Público (a vitrine mostra no cabeçalho).
        if (body.action === "getDispoInfo") {
          try {
            const url = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}` +
                        `/commits?path=data/disponibilidades.json&per_page=1`;
            const res = await fetch(url, { headers: githubHeaders });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const lista = await res.json();
            const c = Array.isArray(lista) && lista[0] ? lista[0] : null;
            return new Response(JSON.stringify({
              success: true,
              atualizadoEm: c ? (c.commit?.committer?.date || c.commit?.author?.date || null) : null,
              mensagem: c ? (c.commit?.message || "") : ""
            }), { status: 200, headers: corsHeaders });
          } catch (e) {
            // Sem data não é erro fatal: a vitrine só não mostra o selo
            return new Response(JSON.stringify({ success: false, atualizadoEm: null }),
              { status: 200, headers: corsHeaders });
          }
        }

        // ── EXCLUSIVOS DE CANAL (DTC / ML) ────────────────────────────────
        // getExclusivos → mapa { "ARTIGO|COR": "DTC"|"ML"|"DTC+ML" }. Público:
        // a vitrine e o admin precisam ler para não exibir esses produtos.
        if (body.action === "getExclusivos") {
          const { content } = await getFile(GITHUB_EXCLUSIVOS);
          const mapa = (content && typeof content === "object" && !Array.isArray(content)) ? content : {};
          return new Response(JSON.stringify(mapa), { status: 200, headers: corsHeaders });
        }

        // saveExclusivos → grava o mapa COMPLETO (write, exige admin).
        // Substitui em vez de mesclar: é assim que a remoção funciona — o admin
        // manda a lista final, e o que não está nela deixa de ser exclusivo.
        if (body.action === "saveExclusivos" && body.data !== undefined) {
          const entrada = (body.data && typeof body.data === "object" && !Array.isArray(body.data)) ? body.data : {};
          const canaisOk = new Set(["DTC", "ML", "DTC+ML"]);
          const limpo = {};
          for (const [chave, canal] of Object.entries(entrada)) {
            // chave precisa ser "ARTIGO|COR" e o canal precisa ser conhecido,
            // senão um erro no front viraria lixo permanente no arquivo
            if (!/^[^|]+\|[^|]+$/.test(String(chave))) continue;
            const c = String(canal || "").toUpperCase().trim();
            if (!canaisOk.has(c)) continue;
            limpo[String(chave).toUpperCase()] = c;
          }
          const { sha } = await getFile(GITHUB_EXCLUSIVOS);
          await saveFile(GITHUB_EXCLUSIVOS, limpo, sha, `exclusivos de canal (${Object.keys(limpo).length})`);
          return new Response(JSON.stringify({ success: true, total: Object.keys(limpo).length }),
            { status: 200, headers: corsHeaders });
        }

        // PATCH com action:"getTabelaEspecial" → retorna tabela_especial.json
        if (body.action === "getTabelaEspecial") {
          const { content } = await getFile(GITHUB_TABELA_ESP);
          return new Response(JSON.stringify(content && typeof content === "object" ? content : {}), { status: 200, headers: corsHeaders });
        }

        // PATCH com action:"saveTabelaEspecial" e data:{} → salva tabela_especial.json
        if (body.action === "saveTabelaEspecial" && body.data !== undefined) {
          const { sha } = await getFile(GITHUB_TABELA_ESP);
          await saveFile(GITHUB_TABELA_ESP, (body.data && typeof body.data === "object") ? body.data : {}, sha, "update tabela especial");
          return new Response(JSON.stringify({ success: true }), { status: 200, headers: corsHeaders });
        }

        // ─────────────────────────────────────────────────────────────────────
        // VITRINE COMPARTILHADA — links vendedor↔cliente
        // Estrutura de cada link em links_compartilhados.json:
        //   { codigo: { vendedor, vendedorNome, cliente, marca, produtos:[],
        //               criadoEm, expiraEm, status, resposta:{}, respondidoEm } }
        // Estas actions NÃO entram em WRITE_ACTIONS: o cliente precisa gravar
        // sua resposta sem token (igual savePedidoHistorico dos vendedores).
        // ─────────────────────────────────────────────────────────────────────
        const VL_48H = 48 * 60 * 60 * 1000;
        // Validade escolhida pelo vendedor. Repasse nao oscila como
        // disponibilidade, entao um link de 15 dias faz sentido la e nao aqui —
        // quem decide e quem gera. Lista fechada: horas livres deixariam alguem
        // criar um link eterno por engano.
        const VL_OPCOES = { 24: 24, 48: 48, 168: 168, 360: 360 };
        function validadeMs(horas) {
          const h = VL_OPCOES[Number(horas)];
          return h ? h * 60 * 60 * 1000 : VL_48H;   // sem escolha, segue 48h
        }
        function gerarCodigoLink() {
          const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
          let s = "";
          for (let i = 0; i < 6; i++) s += chars[Math.floor(Math.random() * chars.length)];
          return s;
        }

        // criarLink — vendedor gera um link com produtos selecionados
        if (body.action === "criarLink" && body.data) {
          const { content } = await getFile(GITHUB_LINKS);
          const links = (content && typeof content === "object") ? content : {};
          let codigo = gerarCodigoLink();
          let guard = 0;
          while (links[codigo] && guard < 20) { codigo = gerarCodigoLink(); guard++; }
          const agora = Date.now();
          links[codigo] = {
            vendedor:     String(body.data.vendedor || ""),
            vendedorNome: String(body.data.vendedorNome || ""),
            cliente:      String(body.data.cliente || ""),
            // O nome vem da carteira do vendedor; a pagina do cliente nao tem
            // essa base, e precisa dele para nomear o PDF que ela emite.
            clienteNome:  String(body.data.clienteNome || ""),
            marca:        String(body.data.marca || ""),
            // De que app saiu o link (vitrine, catalogo): o Catálogo lista só os dele, em qualquer aparelho.
            origem:       String(body.data.origem || ""),
            produtos:     Array.isArray(body.data.produtos) ? body.data.produtos : [],
            criadoEm:     agora,
            validadeHoras: Number(VL_OPCOES[Number(body.data.validadeHoras)] || 48),
            expiraEm:     agora + validadeMs(body.data.validadeHoras),
            status:       "aguardando",
            resposta:     null,
            respondidoEm: null
          };
          const { sha } = await getFile(GITHUB_LINKS);
          await saveFile(GITHUB_LINKS, links, sha, "novo link compartilhado");
          return new Response(JSON.stringify({ success: true, codigo }), { status: 200, headers: corsHeaders });
        }

        // getLink — cliente carrega os produtos de um link
        if (body.action === "getLink" && body.codigo) {
          const { content } = await getFile(GITHUB_LINKS);
          const links = (content && typeof content === "object") ? content : {};
          const link = links[body.codigo];
          if (!link) {
            return new Response(JSON.stringify({ success: false, erro: "nao_encontrado" }), { status: 200, headers: corsHeaders });
          }
          const expirado = Date.now() > Number(link.expiraEm || 0);
          return new Response(JSON.stringify({ success: true, link, expirado }), { status: 200, headers: corsHeaders });
        }

        // salvarResposta — cliente grava sua seleção (pode reenviar)
        if (body.action === "salvarResposta" && body.codigo && body.data) {
          const { content } = await getFile(GITHUB_LINKS);
          const links = (content && typeof content === "object") ? content : {};
          const link = links[body.codigo];
          if (!link) {
            return new Response(JSON.stringify({ success: false, erro: "nao_encontrado" }), { status: 200, headers: corsHeaders });
          }
          if (Date.now() > Number(link.expiraEm || 0)) {
            return new Response(JSON.stringify({ success: false, erro: "expirado" }), { status: 200, headers: corsHeaders });
          }
          link.resposta     = body.data.resposta || {};
          link.respondidoEm = Date.now();
          link.status       = "respondido";
          const { sha } = await getFile(GITHUB_LINKS);
          await saveFile(GITHUB_LINKS, links, sha, "resposta do cliente");
          return new Response(JSON.stringify({ success: true }), { status: 200, headers: corsHeaders });
        }

        // getLinksVendedor — lista os links de um vendedor (por código)
        if (body.action === "getLinksVendedor" && body.vendedor) {
          const { content } = await getFile(GITHUB_LINKS);
          const links = (content && typeof content === "object") ? content : {};
          const agora = Date.now();
          const meus = [];
          for (const [codigo, l] of Object.entries(links)) {
            if (String(l.vendedor) !== String(body.vendedor)) continue;
            meus.push({
              codigo,
              cliente:      l.cliente,
              clienteNome:  l.clienteNome || "",
              origem:       l.origem || "",
              marca:        l.marca,
              qtdProdutos:  Array.isArray(l.produtos) ? l.produtos.length : 0,
              criadoEm:     l.criadoEm,
              expiraEm:     l.expiraEm,
              expirado:     agora > Number(l.expiraEm || 0),
              status:       l.status,
              respondidoEm: l.respondidoEm,
              concluidoEm:  l.concluidoEm || null,
              qtdResposta:  (l.resposta && l.resposta.itens) ? l.resposta.itens.length : 0
            });
          }
          meus.sort((a, b) => Number(b.criadoEm) - Number(a.criadoEm));
          return new Response(JSON.stringify({ success: true, links: meus }), { status: 200, headers: corsHeaders });
        }

        // getLinkCompleto — vendedor abre 1 link com a resposta completa
        if (body.action === "getLinkCompleto" && body.codigo) {
          const { content } = await getFile(GITHUB_LINKS);
          const links = (content && typeof content === "object") ? content : {};
          const link = links[body.codigo];
          if (!link) {
            return new Response(JSON.stringify({ success: false, erro: "nao_encontrado" }), { status: 200, headers: corsHeaders });
          }
          return new Response(JSON.stringify({ success: true, link }), { status: 200, headers: corsHeaders });
        }

        // reativarLink — vendedor dá +48h num link expirado
        if (body.action === "reativarLink" && body.codigo) {
          const { content } = await getFile(GITHUB_LINKS);
          const links = (content && typeof content === "object") ? content : {};
          const link = links[body.codigo];
          if (!link) {
            return new Response(JSON.stringify({ success: false, erro: "nao_encontrado" }), { status: 200, headers: corsHeaders });
          }
          const horas = Number(body.validadeHoras || link.validadeHoras || 48);
          link.validadeHoras = Number(VL_OPCOES[horas] || 48);
          link.expiraEm = Date.now() + validadeMs(horas);
          if (link.status === "expirado") link.status = "aguardando";
          const { sha } = await getFile(GITHUB_LINKS);
          await saveFile(GITHUB_LINKS, links, sha, `reativar link +${link.validadeHoras}h`);
          return new Response(JSON.stringify({ success: true, expiraEm: link.expiraEm }), { status: 200, headers: corsHeaders });
        }

        // apagarLinks — apaga 1 ou mais links pelo código
        if (body.action === "apagarLinks" && Array.isArray(body.codigos)) {
          const { content, sha } = await getFile(GITHUB_LINKS);
          const links = (content && typeof content === "object") ? content : {};
          let apagados = 0;
          for (const cod of body.codigos) {
            if (links[cod]) { delete links[cod]; apagados++; }
          }
          await saveFile(GITHUB_LINKS, links, sha, `apagar ${apagados} link(s)`);
          return new Response(JSON.stringify({ success: true, apagados }), { status: 200, headers: corsHeaders });
        }

        // marcarLinkConcluido — vendedor marca como pedido gerado (status: concluido)
        if (body.action === "marcarLinkConcluido" && body.codigo) {
          const { content, sha } = await getFile(GITHUB_LINKS);
          const links = (content && typeof content === "object") ? content : {};
          const link = links[body.codigo];
          if (!link) {
            return new Response(JSON.stringify({ success: false, erro: "nao_encontrado" }), { status: 200, headers: corsHeaders });
          }
          link.status = "concluido";
          link.concluidoEm = Date.now();
          await saveFile(GITHUB_LINKS, links, sha, "marcar link como concluido");
          return new Response(JSON.stringify({ success: true }), { status: 200, headers: corsHeaders });
        }

        // ── CLIENTES (consulta por vendedor) ────────────────────────────────
        // getClientes — retorna { vendedor, clientes:[] } de 1 vendedor
        if (body.action === "getClientes" && body.vendedor) {
          const codVend = String(body.vendedor).replace(/[^\w-]/g, "");
          const url = `${GITHUB_CLIENTES_BASE}/${codVend}.json`;
          try {
            const { content } = await getFile(url);
            return new Response(JSON.stringify({
              success: true,
              vendedor: codVend,
              clientes: Array.isArray(content) ? content : (content?.clientes || [])
            }), { status: 200, headers: corsHeaders });
          } catch (e) {
            return new Response(JSON.stringify({ success: true, vendedor: codVend, clientes: [] }), { status: 200, headers: corsHeaders });
          }
        }

        // saveClientes — admin sobe lista de clientes do vendedor
        // Espera: { action:"saveClientes", vendedor:"114611", data:[...] }
        if (body.action === "saveClientes" && body.vendedor && Array.isArray(body.data)) {
          const codVend = String(body.vendedor).replace(/[^\w-]/g, "");
          const url = `${GITHUB_CLIENTES_BASE}/${codVend}.json`;
          let sha = null;
          try { ({ sha } = await getFile(url)); } catch (_) { /* arquivo novo */ }
          await saveFile(url, body.data, sha, `clientes ${codVend} (${body.data.length})`);
          return new Response(JSON.stringify({ success: true, total: body.data.length }), { status: 200, headers: corsHeaders });
        }

        // listClientesVendedores — lista códigos de vendedores com base salva
        if (body.action === "listClientesVendedores") {
          try {
            const r = await fetch(GITHUB_CLIENTES_BASE, { headers: githubHeaders });
            if (!r.ok) {
              return new Response(JSON.stringify({ success: true, vendedores: [] }), { status: 200, headers: corsHeaders });
            }
            const arr = await r.json();
            const vendedores = (Array.isArray(arr) ? arr : [])
              .filter(f => f.name && f.name.endsWith(".json"))
              .map(f => ({ codigo: f.name.replace(/\.json$/, ""), size: f.size }));
            return new Response(JSON.stringify({ success: true, vendedores }), { status: 200, headers: corsHeaders });
          } catch (e) {
            return new Response(JSON.stringify({ success: true, vendedores: [] }), { status: 200, headers: corsHeaders });
          }
        }

        // ── DESEJOS (watchlist de produtos por vendedor) ────────────────────
        // getDesejos — retorna lista de chaves favoritadas do vendedor
        if (body.action === "getDesejos" && body.vendedor) {
          const codVend = String(body.vendedor).replace(/[^\w-]/g, "");
          const url = `${GITHUB_DESEJOS_BASE}/${codVend}.json`;
          try {
            const { content } = await getFile(url);
            return new Response(JSON.stringify({
              success: true,
              vendedor: codVend,
              desejos: Array.isArray(content) ? content : (content?.desejos || [])
            }), { status: 200, headers: corsHeaders });
          } catch (e) {
            return new Response(JSON.stringify({ success: true, vendedor: codVend, desejos: [] }), { status: 200, headers: corsHeaders });
          }
        }

        // saveDesejos — vendedor salva sua lista de favoritos (sem token, vendedor identifica via UI)
        // Espera: { action:"saveDesejos", vendedor:"114611", data:["ARTIGO|COR", ...] }
        if (body.action === "saveDesejos" && body.vendedor && Array.isArray(body.data)) {
          const codVend = String(body.vendedor).replace(/[^\w-]/g, "");
          // Limita: máx 100 desejos por vendedor + chave válida
          const limpa = body.data
            .filter(k => typeof k === "string" && /^[\w-]+\|[\w-]+$/.test(k))
            .slice(0, 100);
          const url = `${GITHUB_DESEJOS_BASE}/${codVend}.json`;
          let sha = null;
          try { ({ sha } = await getFile(url)); } catch (_) { /* novo */ }
          await saveFile(url, limpa, sha, `desejos ${codVend} (${limpa.length})`);
          return new Response(JSON.stringify({ success: true, total: limpa.length }), { status: 200, headers: corsHeaders });
        }

        // ── STATUS DA VITRINE (pausada / ativa) ─────────────────────────────
        // getStatusVitrine — público (vitrine consulta a cada carregamento)
        if (body.action === "getStatusVitrine") {
          try {
            const { content } = await getFile(GITHUB_VITRINE_STATUS);
            const pausada = !!(content && content.pausada);
            return new Response(JSON.stringify({
              success: true,
              pausada,
              pausadoEm: content?.pausadoEm || null,
              motivo: content?.motivo || ''
            }), { status: 200, headers: corsHeaders });
          } catch (e) {
            return new Response(JSON.stringify({ success: true, pausada: false }), { status: 200, headers: corsHeaders });
          }
        }

        // setStatusVitrine — admin pausa/despausa
        // Espera: { action:"setStatusVitrine", pausada:true|false, motivo:"opcional" }
        if (body.action === "setStatusVitrine" && typeof body.pausada === "boolean") {
          let sha = null;
          try { ({ sha } = await getFile(GITHUB_VITRINE_STATUS)); } catch (_) { /* arquivo novo */ }
          const novo = {
            pausada: body.pausada,
            pausadoEm: body.pausada ? Date.now() : null,
            motivo: String(body.motivo || '')
          };
          await saveFile(GITHUB_VITRINE_STATUS, novo, sha, body.pausada ? "vitrine pausada" : "vitrine ativada");
          return new Response(JSON.stringify({ success: true, ...novo }), { status: 200, headers: corsHeaders });
        }

        // PATCH com action:"getOcultos" → retorna lista de ocultos
        if (body.action === "getOcultos") {
          const { content } = await getFile(GITHUB_OCULTOS);
          return new Response(JSON.stringify(Array.isArray(content) ? content : []), { status: 200, headers: corsHeaders });
        }

        // PATCH com action:"saveOcultos" e data:[] → salva lista de ocultos
        if (body.action === "saveOcultos" && body.data !== undefined) {
          const { sha } = await getFile(GITHUB_OCULTOS);
          await saveFile(GITHUB_OCULTOS, Array.isArray(body.data) ? body.data : [], sha, "update ocultos");
          return new Response(JSON.stringify({ success: true }), { status: 200, headers: corsHeaders });
        }

        // PATCH com action:"getPedidoHistorico" e comissionista → retorna array de pedidos
        if (body.action === "getPedidoHistorico" && body.comissionista) {
          const safeId = String(body.comissionista).replace(/[^a-zA-Z0-9_-]/g, "");
          if (!safeId) return new Response(JSON.stringify([]), { status: 200, headers: corsHeaders });
          const url = `${GITHUB_CAT_HIST_BASE}/${safeId}.json`;
          try {
            const { content } = await getFile(url);
            return new Response(JSON.stringify(Array.isArray(content) ? content : []), { status: 200, headers: corsHeaders });
          } catch (_) {
            // Arquivo ainda não existe — retorna lista vazia
            return new Response(JSON.stringify([]), { status: 200, headers: corsHeaders });
          }
        }

        // PATCH com action:"savePedidoHistorico" + comissionista + pedido → adiciona ao histórico
        if (body.action === "savePedidoHistorico" && body.comissionista && body.pedido) {
          const safeId = String(body.comissionista).replace(/[^a-zA-Z0-9_-]/g, "");
          if (!safeId) {
            return new Response(JSON.stringify({ success: false, error: "Comissionista inválido" }), { status: 400, headers: corsHeaders });
          }
          const url = `${GITHUB_CAT_HIST_BASE}/${safeId}.json`;
          let lista = [];
          let sha = null;
          let arquivoExiste = false;
          // Tenta ler o arquivo atual.
          try {
            const r = await getFile(url);
            if (r.sha) {
              // Arquivo EXISTE
              arquivoExiste = true;
              sha = r.sha;
              lista = Array.isArray(r.content) ? r.content : [];
            }
            // r.sha null = arquivo realmente não existe (404) → primeiro pedido, lista vazia ok
          } catch (err) {
            // ⚠️ A leitura FALHOU mas o arquivo pode existir.
            // NUNCA sobrescrever com lista vazia — isso apagaria todo o histórico.
            // Aborta o save e devolve erro pro app tentar de novo.
            return new Response(JSON.stringify({
              success: false,
              error: "Não foi possível ler o histórico atual. Pedido NÃO salvo (proteção contra perda de dados). Tente novamente.",
              detail: String(err && err.message || err)
            }), { status: 503, headers: corsHeaders });
          }
          // Backup ANTES de sobrescrever (snapshot do dia)
          if (arquivoExiste && lista.length > 0) {
            try {
              const backupUrl = `${GITHUB_CAT_HIST_BASE.replace('/contents/data/', '/contents/data/backups/')}/${safeId}_backup_${new Date().toISOString().slice(0,10)}.json`;
              const existingBk = await fetch(backupUrl, { headers: githubHeaders });
              if (existingBk.status === 404) {
                // Cria backup do dia (1x por dia por comissionista)
                const bkContent = btoa(unescape(encodeURIComponent(JSON.stringify(lista))));
                await fetch(backupUrl, {
                  method: "PUT",
                  headers: { ...githubHeaders, "Content-Type": "application/json" },
                  body: JSON.stringify({
                    message: `backup historico - ${safeId}`,
                    content: bkContent,
                    branch: env.GITHUB_BRANCH
                  })
                });
              }
            } catch (_) { /* backup não bloqueia o save principal */ }
          }
          // Adiciona o pedido novo no topo
          lista.unshift(body.pedido);
          // Limita a 1000 pedidos por comissionista (evita arquivo gigante)
          if (lista.length > 1000) lista = lista.slice(0, 1000);
          await saveFile(url, lista, sha, `historico catalogo - ${safeId}`);
          return new Response(JSON.stringify({ success: true, total: lista.length }), { status: 200, headers: corsHeaders });
        }

        // PATCH com action:"clearPedidosHistorico" + comissionista → apaga todos os pedidos finalizados
        // Exige X-Admin-Token (validado no início pra ações de escrita).
        // Faz backup manual antes de sobrescrever (histórico não está na lista de arquivos com backup automático).
        if (body.action === "clearPedidosHistorico" && body.comissionista) {
          const safeId = String(body.comissionista).replace(/[^a-zA-Z0-9_-]/g, "");
          if (!safeId) {
            return new Response(JSON.stringify({ success: false, error: "Comissionista inválido" }), { status: 400, headers: corsHeaders });
          }
          const url = `${GITHUB_CAT_HIST_BASE}/${safeId}.json`;
          let sha = null;
          let listaAtual = [];
          try {
            const r = await getFile(url);
            sha = r.sha || null;
            listaAtual = Array.isArray(r.content) ? r.content : [];
          } catch (_) {
            // Arquivo já não existe — nada a limpar
            return new Response(JSON.stringify({ success: true, cleared: 0, message: "Sem histórico para limpar" }), { status: 200, headers: corsHeaders });
          }
          if (!sha || listaAtual.length === 0) {
            return new Response(JSON.stringify({ success: true, cleared: 0, message: "Sem histórico para limpar" }), { status: 200, headers: corsHeaders });
          }
          const totalAntes = listaAtual.length;
          // Backup manual: salva snapshot antes de limpar (independente do backup diário).
          // Nome do backup carrega data + hora + total pra facilitar rastreio.
          try {
            const now = new Date();
            const stamp = now.toISOString().replace(/[:.]/g, "-").slice(0, 19);
            const backupUrl = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/data/backups/catalogo-historico/${safeId}_pre-clear_${stamp}_${totalAntes}itens.json`;
            await saveFile(backupUrl, listaAtual, null, `backup pre-clear historico ${safeId} (${totalAntes} pedidos)`);
          } catch (bkErr) {
            // Se o backup falhar, NÃO limpa (segurança).
            return new Response(JSON.stringify({
              success: false,
              error: "Falha ao criar backup antes de limpar. Nada foi apagado.",
              detail: String(bkErr && bkErr.message || bkErr)
            }), { status: 500, headers: corsHeaders });
          }
          // Só depois do backup confirmado é que limpa o arquivo original (sobrescreve com []).
          await saveFile(url, [], sha, `clear historico catalogo - ${safeId} (${totalAntes} pedidos removidos)`);
          return new Response(JSON.stringify({ success: true, cleared: totalAntes }), { status: 200, headers: corsHeaders });
        }

        /* PATCH action:"deletePedidosHistorico" + comissionista + ids[] → apaga
           SÓ os pedidos escolhidos. Nasceu para substituir o "Limpar tudo", que
           levava o histórico inteiro num clique. Mesmo cuidado do irmão acima:
           backup primeiro, e se o backup falhar nada é apagado. */
        if (body.action === "deletePedidosHistorico" && body.comissionista && Array.isArray(body.ids)) {
          const safeId = String(body.comissionista).replace(/[^a-zA-Z0-9_-]/g, "");
          if (!safeId) {
            return new Response(JSON.stringify({ success: false, error: "Comissionista inválido" }), { status: 400, headers: corsHeaders });
          }
          const alvos = new Set(body.ids.map(x => String(x)));
          if (!alvos.size) {
            return new Response(JSON.stringify({ success: false, error: "Nenhum pedido informado" }), { status: 400, headers: corsHeaders });
          }
          const url = `${GITHUB_CAT_HIST_BASE}/${safeId}.json`;
          let sha = null;
          let listaAtual = [];
          try {
            const r = await getFile(url);
            sha = r.sha || null;
            listaAtual = Array.isArray(r.content) ? r.content : [];
          } catch (_) {
            return new Response(JSON.stringify({ success: false, error: "Histórico não encontrado" }), { status: 404, headers: corsHeaders });
          }
          const restantes = listaAtual.filter(p => !alvos.has(String(p && p.id)));
          const removidos = listaAtual.length - restantes.length;
          if (removidos === 0) {
            // Nada casou: devolve sem gravar, para não criar backup à toa nem
            // reescrever o arquivo com o mesmo conteúdo.
            return new Response(JSON.stringify({ success: true, removed: 0, remaining: listaAtual.length }), { status: 200, headers: corsHeaders });
          }
          // O backup guarda só o que vai sair — é o que serve para repor.
          try {
            const saindo = listaAtual.filter(p => alvos.has(String(p && p.id)));
            const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
            const backupUrl = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/data/backups/catalogo-historico/${safeId}_apagados_${stamp}_${removidos}itens.json`;
            await saveFile(backupUrl, saindo, null, `backup de ${removidos} pedido(s) apagado(s) - ${safeId}`);
          } catch (bkErr) {
            return new Response(JSON.stringify({
              success: false,
              error: "Falha ao criar backup. Nada foi apagado.",
              detail: String(bkErr && bkErr.message || bkErr)
            }), { status: 500, headers: corsHeaders });
          }
          await saveFile(url, restantes, sha, `apaga ${removidos} pedido(s) do historico - ${safeId}`);
          return new Response(JSON.stringify({ success: true, removed: removidos, remaining: restantes.length }), { status: 200, headers: corsHeaders });
        }

        // ── RASCUNHOS DE PEDIDO ──────────────────────────────────────────
        // getRascunhos + comissionista → retorna array de rascunhos
        if (body.action === "getRascunhos" && body.comissionista) {
          const safeId = String(body.comissionista).replace(/[^a-zA-Z0-9_-]/g, "");
          if (!safeId) return new Response(JSON.stringify([]), { status: 200, headers: corsHeaders });
          const url = `${GITHUB_CAT_RASC_BASE}/${safeId}.json`;
          try {
            const { content } = await getFile(url);
            return new Response(JSON.stringify(Array.isArray(content) ? content : []), { status: 200, headers: corsHeaders });
          } catch (err) {
            // Erro de leitura — NÃO devolve vazio como se não houvesse rascunho
            return new Response(JSON.stringify({ success: false, error: "Falha ao ler rascunhos. Tente novamente." }), { status: 503, headers: corsHeaders });
          }
        }

        // saveRascunho + comissionista + rascunho → cria OU atualiza (por id)
        if (body.action === "saveRascunho" && body.comissionista && body.rascunho) {
          const safeId = String(body.comissionista).replace(/[^a-zA-Z0-9_-]/g, "");
          if (!safeId) {
            return new Response(JSON.stringify({ success: false, error: "Comissionista inválido" }), { status: 400, headers: corsHeaders });
          }
          const url = `${GITHUB_CAT_RASC_BASE}/${safeId}.json`;
          let lista = [];
          let sha = null;
          let arquivoExiste = false;
          try {
            const r = await getFile(url);
            if (r.sha) {
              arquivoExiste = true;
              sha = r.sha;
              lista = Array.isArray(r.content) ? r.content : [];
            }
          } catch (err) {
            // Proteção: não sobrescrever com lista vazia se a leitura falhar
            return new Response(JSON.stringify({
              success: false,
              error: "Não foi possível ler os rascunhos atuais. Rascunho NÃO salvo. Tente novamente.",
              detail: String(err && err.message || err)
            }), { status: 503, headers: corsHeaders });
          }
          // Atualiza se já existe (mesmo id), senão adiciona no topo
          const rid = String(body.rascunho.id || "");
          const idx = lista.findIndex(x => String(x.id) === rid);
          if (idx >= 0) {
            lista[idx] = body.rascunho;
          } else {
            lista.unshift(body.rascunho);
          }
          if (lista.length > 200) lista = lista.slice(0, 200);
          await saveFile(url, lista, sha, `rascunhos catalogo - ${safeId}`);
          return new Response(JSON.stringify({ success: true, total: lista.length }), { status: 200, headers: corsHeaders });
        }

        // deleteRascunho + comissionista + id → remove um rascunho
        if (body.action === "deleteRascunho" && body.comissionista && body.id) {
          const safeId = String(body.comissionista).replace(/[^a-zA-Z0-9_-]/g, "");
          if (!safeId) {
            return new Response(JSON.stringify({ success: false, error: "Comissionista inválido" }), { status: 400, headers: corsHeaders });
          }
          const url = `${GITHUB_CAT_RASC_BASE}/${safeId}.json`;
          let lista = [];
          let sha = null;
          try {
            const r = await getFile(url);
            if (!r.sha) {
              // Arquivo não existe — nada a apagar
              return new Response(JSON.stringify({ success: true, total: 0 }), { status: 200, headers: corsHeaders });
            }
            sha = r.sha;
            lista = Array.isArray(r.content) ? r.content : [];
          } catch (err) {
            return new Response(JSON.stringify({
              success: false,
              error: "Não foi possível ler os rascunhos. Exclusão não realizada.",
              detail: String(err && err.message || err)
            }), { status: 503, headers: corsHeaders });
          }
          const rid = String(body.id);
          const nova = lista.filter(x => String(x.id) !== rid);
          await saveFile(url, nova, sha, `rascunhos catalogo - ${safeId} (remover)`);
          return new Response(JSON.stringify({ success: true, total: nova.length }), { status: 200, headers: corsHeaders });
        }

        // PATCH com action:"saveCategoryImage" + categoria + base64 → upload imagem categoria
        if (body.action === "saveCategoryImage" && body.categoria && body.base64) {
          // Sanitiza nome: aceita apenas letras, números e &
          const safeCat = String(body.categoria).replace(/[^a-zA-Z0-9&]/g, "");
          if(!safeCat){
            return new Response(JSON.stringify({ success: false, error: "Categoria inválida" }), { status: 400, headers: corsHeaders });
          }
          // Marca: "ua" salva em subpasta; demais (oly/ausente) na raiz de categorias
          const marca = String(body.marca || "oly").toLowerCase();
          const subPasta = (marca === "ua") ? "/ua" : "";
          // Sempre salva como PNG (front-end converte antes)
          const url = `${GITHUB_CAT_IMG_BASE}${subPasta}/${safeCat}.png`;
          // Verifica se já existe (pra obter o sha)
          const existing = await fetch(url, { headers: githubHeaders });
          const sha = existing.ok ? (await existing.json()).sha : undefined;
          const uploadBody = {
            message: `imagem categoria: ${safeCat}`,
            content: body.base64,
            branch: env.GITHUB_BRANCH
          };
          if(sha) uploadBody.sha = sha;
          const res = await fetch(url, {
            method: "PUT",
            headers: { ...githubHeaders, "Content-Type": "application/json" },
            body: JSON.stringify(uploadBody)
          });
          if(!res.ok) throw new Error(`Upload categoria falhou (${res.status}): ${await res.text()}`);
          return new Response(JSON.stringify({ success: true, categoria: safeCat }), { status: 200, headers: corsHeaders });
        }


        // PATCH com action:"saveHeroImage" + slot (1-3) + base64 → foto do banner
        // da tela inicial do Catálogo Digital. Foto, e não ícone: vai em JPG, que
        // o app já comprime (em PNG ficaria de 3 a 5 vezes mais pesada).
        // Olympikus em hero/heroN.jpg; Under Armour em hero/ua/heroN.jpg.
        if (body.action === "saveHeroImage" && body.base64) {
          const slot = Number(body.slot);
          if (![1, 2, 3].includes(slot)) {
            return new Response(JSON.stringify({ success: false, error: "Posição inválida (1 a 3)" }), { status: 400, headers: corsHeaders });
          }
          // ~2 MB de base64 é folga para um JPG de 1400px; acima disso não é o que o app manda
          if (String(body.base64).length > 2_800_000) {
            return new Response(JSON.stringify({ success: false, error: "Imagem grande demais" }), { status: 413, headers: corsHeaders });
          }
          const marca = String(body.marca || "oly").toLowerCase();
          const subPasta = (marca === "ua") ? "/ua" : "";
          const url = `${GITHUB_HERO_IMG_BASE}${subPasta}/hero${slot}.jpg`;
          const existing = await fetch(url, { headers: githubHeaders });
          const sha = existing.ok ? (await existing.json()).sha : undefined;
          const uploadBody = {
            message: `banner catalogo: ${marca} foto ${slot}`,
            content: body.base64,
            branch: env.GITHUB_BRANCH
          };
          if (sha) uploadBody.sha = sha;
          const res = await fetch(url, {
            method: "PUT",
            headers: { ...githubHeaders, "Content-Type": "application/json" },
            body: JSON.stringify(uploadBody)
          });
          if (!res.ok) throw new Error(`Upload banner falhou (${res.status}): ${await res.text()}`);
          return new Response(JSON.stringify({ success: true, slot, marca }), { status: 200, headers: corsHeaders });
        }

        // PATCH action:"getPerformance" → retorna a planilha (base64). Público (leitura).
        if (body.action === "getPerformance") {
          try {
            const { content } = await getFile(GITHUB_PERFORMANCE);
            const data = (content && typeof content === "object") ? content : { name: "", b64: "" };
            return new Response(JSON.stringify(data), { status: 200, headers: corsHeaders });
          } catch (_) {
            return new Response(JSON.stringify({ name: "", b64: "" }), { status: 200, headers: corsHeaders });
          }
        }

        // PATCH action:"savePerformance" + data:{key,ano,sem,name,b64} → grava 1 período (sem senha)
        if (body.action === "savePerformance" && body.data && body.data.b64) {
          const { content, sha } = await getFile(GITHUB_PERFORMANCE);
          let periods = {};
          if (content && typeof content === "object") {
            if (content.periods && typeof content.periods === "object") {
              periods = content.periods;
            } else if (content.b64) {
              const lk = (content.ano ? String(content.ano) : "2025") + "-ALL";
              periods[lk] = { ano: String(content.ano || "2025"), sem: "ALL", name: content.name || "planilha.xlsx", b64: content.b64, updatedAt: content.updatedAt || new Date().toISOString() };
            }
          }
          const ano = String(body.data.ano || "");
          const sem = ["ALL", "S1", "S2"].includes(body.data.sem) ? body.data.sem : "ALL";
          const key = String(body.data.key || (ano + "-" + sem));
          periods[key] = { ano, sem, name: String(body.data.name || "planilha.xlsx"), b64: String(body.data.b64), updatedAt: new Date().toISOString() };
          await saveFile(GITHUB_PERFORMANCE, { periods }, sha, "update performance " + key);
          return new Response(JSON.stringify({ success: true, key }), { status: 200, headers: corsHeaders });
        }

        // PATCH action:"getRfv" → retorna os dados publicados do RFV. Público (leitura).
        if (body.action === "getRfv") {
          try {
            const res = await streamFile(GITHUB_RFV);
            if (!res) return new Response("{}", { status: 200, headers: corsHeaders });
            return new Response(res.body, { status: 200, headers: corsHeaders });
          } catch (_) {
            return new Response("{}", { status: 200, headers: corsHeaders });
          }
        }

        /* PATCH action:"saveClientesGtm" → guarda o que só o GTM tem (cluster,
           3YP, rua/shopping, endereço e metas por categoria), por líder. Tier e
           score não entram aqui: esses vêm do RFV e se atualizam sozinhos. O
           arquivo é lido na hora de montar a base de clientes e sobrevive às
           gerações automáticas. */
        if (body.action === "saveClientesGtm" && body.data && typeof body.data === "object") {
          const lideres = body.data.lideres;
          if (!lideres || typeof lideres !== "object") {
            return new Response(JSON.stringify({ success: false, error: "sem lideres" }), { status: 400, headers: corsHeaders });
          }
          const { sha } = await getFile(GITHUB_CLI_GTM);
          const payload = { v: 1, gerado: new Date().toISOString(), lideres };
          await saveFile(GITHUB_CLI_GTM, payload, sha, `gtm: ${Object.keys(lideres).length} lideres`, true);
          return new Response(JSON.stringify({ success: true, lideres: Object.keys(lideres).length, gerado: payload.gerado }), { status: 200, headers: corsHeaders });
        }

        // PATCH action:"saveRfv" + data:{...} → grava os dados do RFV (sem senha, como o performance).
        // O objeto 'data' é gravado como está (o front decide o formato: arquivos crus, dataset processado, etc.)
        if (body.action === "saveRfv" && body.data && typeof body.data === "object") {
          const { sha } = await getFile(GITHUB_RFV);
          const payload = { ...body.data, updatedAt: new Date().toISOString() };
          await saveFile(GITHUB_RFV, payload, sha, "update rfv");
          // O resumo por líder vira arquivo próprio: 30 KB em vez dos 5 MB das
          // planilhas, e é dele que a base de clientes tira tier e score. Falhar
          // aqui não pode derrubar a publicação do RFV.
          if (body.data.lideres && typeof body.data.lideres === "object") {
            try {
              const { sha: shaL } = await getFile(GITHUB_RFV_LIDERES);
              await saveFile(GITHUB_RFV_LIDERES,
                { v: 1, gerado: payload.updatedAt, lideres: body.data.lideres },
                shaL, `rfv: ${Object.keys(body.data.lideres).length} líderes`, true);
            } catch (e) { console.log("rfv-lideres não foi gravado:", e && e.message); }
          }
          return new Response(JSON.stringify({ success: true, updatedAt: payload.updatedAt }), { status: 200, headers: corsHeaders });
        }
        // ── ESTOQUE VIRTUAL · MATRIZ ESPORTES ──────────────────────────────────

        // PATCH action:"getMatrizEstoque" → retorna lojas + pendentes. Público (leitura).
        if (body.action === "getMatrizEstoque") {
          const { content } = await getFile(GITHUB_MATRIZ);
          const data = (content && typeof content === "object") ? content : { lojas: [], pendentes: [] };
          return new Response(JSON.stringify({ success: true, data }), { status: 200, headers: corsHeaders });
        }

        // PATCH action:"saveMatrizLoja" + token + marcas:{...} → a própria loja salva o estoque/venda
        // dos itens já cadastrados. Aberto (o token na URL já identifica a loja).
        if (body.action === "saveMatrizLoja" && body.token && body.marcas && typeof body.marcas === "object") {
          const { content, sha } = await getFile(GITHUB_MATRIZ);
          const data = (content && typeof content === "object") ? content : { lojas: [], pendentes: [] };
          const loja = (data.lojas || []).find(l => l.token === body.token);
          if (!loja) return new Response(JSON.stringify({ success: false, error: "Loja não encontrada." }), { status: 404, headers: corsHeaders });
          loja.marcas = body.marcas;
          loja.ultimaAtualizacaoLoja = new Date().toISOString();
          await saveFile(GITHUB_MATRIZ, data, sha, `matriz: estoque atualizado — ${loja.nome}`);
          return new Response(JSON.stringify({ success: true, updatedAt: loja.ultimaAtualizacaoLoja }), { status: 200, headers: corsHeaders });
        }

        // PATCH action:"addMatrizPendente" + token + artigo/descricao/cor → loja reporta produto fora
        // da lista cadastrada. Fica pendente até o admin cadastrar corretamente. Aberto.
        if (body.action === "addMatrizPendente" && body.token) {
          const { content, sha } = await getFile(GITHUB_MATRIZ);
          const data = (content && typeof content === "object") ? content : { lojas: [], pendentes: [] };
          const loja = (data.lojas || []).find(l => l.token === body.token);
          if (!loja) return new Response(JSON.stringify({ success: false, error: "Loja não encontrada." }), { status: 404, headers: corsHeaders });
          const pendente = {
            id: `pend_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
            tipo: "novo",
            lojaCodigo: loja.codigo,
            lojaNome: loja.nome,
            marca: String(body.marca || ""),
            artigo: String(body.artigo || ""),
            descricao: String(body.descricao || ""),
            cor: String(body.cor || ""),
            estoqueAtual: Number(body.estoqueAtual) || 0,
            venda: Number(body.venda) || 0,
            status: "pendente",
            criadoEm: new Date().toISOString()
          };
          data.pendentes = data.pendentes || [];
          data.pendentes.push(pendente);
          await saveFile(GITHUB_MATRIZ, data, sha, `matriz: pendente — ${loja.nome} — ${pendente.artigo}/${pendente.cor}`);
          return new Response(JSON.stringify({ success: true, id: pendente.id }), { status: 200, headers: corsHeaders });
        }

        // PATCH action:"flagMatrizRemocao" + token + marca + itemId → loja sinaliza que um produto
        // já cadastrado NÃO existe na loja. Fica pendente até o admin excluir do catálogo. Aberto.
        if (body.action === "flagMatrizRemocao" && body.token && body.marca && body.itemId) {
          const { content, sha } = await getFile(GITHUB_MATRIZ);
          const data = (content && typeof content === "object") ? content : { lojas: [], pendentes: [] };
          const loja = (data.lojas || []).find(l => l.token === body.token);
          if (!loja) return new Response(JSON.stringify({ success: false, error: "Loja não encontrada." }), { status: 404, headers: corsHeaders });
          const item = (loja.marcas[body.marca] || []).find(i => i.id === body.itemId);
          if (!item) return new Response(JSON.stringify({ success: false, error: "Item não encontrado." }), { status: 404, headers: corsHeaders });
          // Evita duplicar sinalização do mesmo item
          const jaSinalizado = (data.pendentes || []).some(p => p.tipo === "remocao" && p.itemId === body.itemId && p.lojaCodigo === loja.codigo && p.status === "pendente");
          if (jaSinalizado) return new Response(JSON.stringify({ success: true, duplicate: true }), { status: 200, headers: corsHeaders });
          const pendente = {
            id: `pend_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
            tipo: "remocao",
            lojaCodigo: loja.codigo,
            lojaNome: loja.nome,
            marca: String(body.marca),
            itemId: String(body.itemId),
            artigo: item.artigo,
            descricao: item.descricao,
            cor: item.cor,
            status: "pendente",
            criadoEm: new Date().toISOString()
          };
          data.pendentes = data.pendentes || [];
          data.pendentes.push(pendente);
          await saveFile(GITHUB_MATRIZ, data, sha, `matriz: sinalizado para remoção — ${loja.nome} — ${item.artigo}/${item.cor}`);
          return new Response(JSON.stringify({ success: true, id: pendente.id }), { status: 200, headers: corsHeaders });
        }

        // PATCH action:"cancelarMatrizRemocao" + token + itemId -> a propria loja desfaz uma
        // sinalizacao de "nao existe" ainda pendente (se errou ao marcar). Aberto.
        if (body.action === "cancelarMatrizRemocao" && body.token && body.itemId) {
          const { content, sha } = await getFile(GITHUB_MATRIZ);
          const data = (content && typeof content === "object") ? content : { lojas: [], pendentes: [] };
          const loja = (data.lojas || []).find(l => l.token === body.token);
          if (!loja) return new Response(JSON.stringify({ success: false, error: "Loja nao encontrada." }), { status: 404, headers: corsHeaders });
          const idx = (data.pendentes || []).findIndex(p => p.tipo === "remocao" && p.itemId === body.itemId && p.lojaCodigo === loja.codigo && p.status === "pendente");
          if (idx === -1) return new Response(JSON.stringify({ success: true, notFound: true }), { status: 200, headers: corsHeaders });
          data.pendentes.splice(idx, 1);
          await saveFile(GITHUB_MATRIZ, data, sha, `matriz: sinalizacao cancelada - ${loja.nome} - ${body.itemId}`);
          return new Response(JSON.stringify({ success: true }), { status: 200, headers: corsHeaders });
        }

        // PATCH action:"resolverMatrizPendente" + id + status → admin marca um pendente como
        // aprovado/rejeitado. Se for tipo "remocao" e aprovado, o item sai de fato do catálogo
        // da loja. Se for tipo "novo" e aprovado, fica só marcado (o cadastro real é manual). Exige admin.
        if (body.action === "resolverMatrizPendente" && body.id) {
          const { content, sha } = await getFile(GITHUB_MATRIZ);
          const data = (content && typeof content === "object") ? content : { lojas: [], pendentes: [] };
          const idx = (data.pendentes || []).findIndex(p => p.id === body.id);
          if (idx === -1) return new Response(JSON.stringify({ success: false, error: "Pendente não encontrado." }), { status: 404, headers: corsHeaders });
          const pendente = data.pendentes[idx];
          const novoStatus = ["aprovado", "rejeitado"].includes(body.status) ? body.status : "resolvido";
          pendente.status = novoStatus;
          pendente.resolvidoEm = new Date().toISOString();

          if (pendente.tipo === "remocao" && novoStatus === "aprovado") {
            const loja = (data.lojas || []).find(l => l.codigo === pendente.lojaCodigo);
            if (loja && Array.isArray(loja.marcas[pendente.marca])) {
              loja.marcas[pendente.marca] = loja.marcas[pendente.marca].filter(i => i.id !== pendente.itemId);
            }
          }

          if ((pendente.tipo === "novo" || !pendente.tipo) && novoStatus === "aprovado") {
            const loja = (data.lojas || []).find(l => l.codigo === pendente.lojaCodigo);
            if (loja) {
              if (!loja.marcas[pendente.marca]) loja.marcas[pendente.marca] = [];
              const novoId = `${pendente.artigo}|${pendente.cor}`;
              const jaExiste = loja.marcas[pendente.marca].some(i => i.id === novoId);
              if (!jaExiste) {
                loja.marcas[pendente.marca].push({
                  id: novoId,
                  artigo: pendente.artigo,
                  descricao: pendente.descricao,
                  cor: pendente.cor,
                  estoqueAtual: Number(pendente.estoqueAtual) || 0,
                  venda: Number(pendente.venda) || 0,
                  preposto: null
                });
              }
            }
          }

          await saveFile(GITHUB_MATRIZ, data, sha, `matriz: pendente resolvido — ${body.id}`);
          return new Response(JSON.stringify({ success: true }), { status: 200, headers: corsHeaders });
        }

        // PATCH action:"cadastrarMatrizItem" + lojaCodigo + marca + artigo + cor (+ descricao,
        // estoqueAtual, venda, pendenteId) → admin cadastra na loja um produto escolhido na base
        // de produtos. Com pendenteId, o aviso "novo produto" daquela loja fica resolvido junto —
        // e o que entra é o produto da base, não o que a loja digitou. Exige admin.
        if (body.action === "cadastrarMatrizItem" && body.lojaCodigo && body.marca && body.artigo && body.cor) {
          const { content, sha } = await getFile(GITHUB_MATRIZ);
          const data = (content && typeof content === "object") ? content : { lojas: [], pendentes: [] };
          const loja = (data.lojas || []).find(l => String(l.codigo) === String(body.lojaCodigo));
          if (!loja) return new Response(JSON.stringify({ success: false, error: "Loja não encontrada." }), { status: 404, headers: corsHeaders });
          const marca = String(body.marca);
          const artigo = String(body.artigo).trim();
          const cor = String(body.cor).trim();
          loja.marcas = loja.marcas || {};
          if (!Array.isArray(loja.marcas[marca])) loja.marcas[marca] = [];
          const id = `${artigo}|${cor}`;
          // O mesmo produto em outra lista da loja também conta como já cadastrado.
          const duplicado = Object.values(loja.marcas).some(lista => Array.isArray(lista) && lista.some(i => i.id === id));
          if (!duplicado) {
            loja.marcas[marca].push({
              id, artigo, cor,
              descricao: String(body.descricao || "").trim() || artigo,
              estoqueAtual: Math.max(0, Number(body.estoqueAtual) || 0),
              venda: Math.max(0, Number(body.venda) || 0),
              preposto: null
            });
          }
          if (body.pendenteId) {
            const pend = (data.pendentes || []).find(p => p.id === body.pendenteId);
            if (pend && pend.status === "pendente") {
              pend.status = "aprovado";
              pend.resolvidoEm = new Date().toISOString();
              pend.cadastradoComo = { marca, artigo, cor, descricao: String(body.descricao || "").trim() };
            }
          }
          await saveFile(GITHUB_MATRIZ, data, sha,
            `matriz: cadastro pela base — ${loja.nome} — ${artigo}/${cor}${duplicado ? " (já existia)" : ""}`);
          return new Response(JSON.stringify({ success: true, duplicado }), { status: 200, headers: corsHeaders });
        }

        // PATCH action:"deleteMatrizItens" + lojaCodigo + marca + itemIds:[...] → admin remove um ou
        // mais itens do catálogo de uma loja diretamente (exclusão manual, sem passar por pendente).
        if (body.action === "deleteMatrizItens" && body.lojaCodigo && body.marca && Array.isArray(body.itemIds) && body.itemIds.length) {
          const { content, sha } = await getFile(GITHUB_MATRIZ);
          const data = (content && typeof content === "object") ? content : { lojas: [], pendentes: [] };
          const loja = (data.lojas || []).find(l => String(l.codigo) === String(body.lojaCodigo));
          if (!loja) return new Response(JSON.stringify({ success: false, error: "Loja não encontrada." }), { status: 404, headers: corsHeaders });
          if (!Array.isArray(loja.marcas[body.marca])) return new Response(JSON.stringify({ success: false, error: "Marca não encontrada." }), { status: 404, headers: corsHeaders });
          const idsSet = new Set(body.itemIds.map(String));
          const antes = loja.marcas[body.marca].length;
          loja.marcas[body.marca] = loja.marcas[body.marca].filter(i => !idsSet.has(String(i.id)));
          const removidos = antes - loja.marcas[body.marca].length;
          await saveFile(GITHUB_MATRIZ, data, sha, `matriz: exclusão manual — ${loja.nome} — ${removidos} item(ns)`);
          return new Response(JSON.stringify({ success: true, removidos }), { status: 200, headers: corsHeaders });
        }

        // PATCH action:"uploadMatrizImagem" + nomeArquivo + base64 → admin envia a foto de um produto
        // sem imagem. Salva no repositório de imagens, na pasta imagens_olympikus, com o nome padrão
        // ARTIGO_COR.jpg (mesma convenção usada pelas imagens já existentes). Usa a Git Data API
        // (mesmo mecanismo confiável do saveFile) em vez da Contents API simples.
        if (body.action === "uploadMatrizImagem" && body.nomeArquivo && body.base64) {
          const nome = String(body.nomeArquivo);
          const owner = env.GITHUB_OWNER;
          const branch = env.GITHUB_BRANCH || "main";
          const blobSha = await gitCreateBlobFromBase64(owner, GITHUB_IMG_REPO, body.base64);
          await gitCommitBlob(owner, GITHUB_IMG_REPO, branch, `imagens_olympikus/${nome}`, blobSha, `matriz: upload imagem — ${nome}`);
          return new Response(JSON.stringify({ success: true, arquivo: nome }), { status: 200, headers: corsHeaders });
        }

        // PATCH action:"limparHistoricoMatriz" → admin apaga permanentemente as pendências já
        // resolvidas (aprovadas/rejeitadas), mantendo só as que ainda estão em aberto.
        if (body.action === "limparHistoricoMatriz") {
          const { content, sha } = await getFile(GITHUB_MATRIZ);
          const data = (content && typeof content === "object") ? content : { lojas: [], pendentes: [] };
          const antes = (data.pendentes || []).length;
          data.pendentes = (data.pendentes || []).filter(p => p.status === "pendente");
          const removidos = antes - data.pendentes.length;
          await saveFile(GITHUB_MATRIZ, data, sha, `matriz: histórico de pendências limpo (${removidos} removida(s))`);
          return new Response(JSON.stringify({ success: true, removidos }), { status: 200, headers: corsHeaders });
        }

        // ── TRADE SQUASH: diagnóstico do login ────────────────────────────
        // Rode uma vez após o deploy, para provar que o login funciona sem
        // navegador antes de disparar o lote inteiro.
        if (body.action === "tsDiagnostico") {
          const tenant = TS_TENANTS[String(body.marca || "oly")] || TS_TENANTS.oly;
          globalThis.__TS_ULTIMO_FORM = null;
          try {
            const s = await tsSessao(tenant, true);
            const amostra = await tsBuscar(s, String(body.artigo || ""), String(body.cor || ""));
            return new Response(JSON.stringify({
              success: true,
              tenant,
              formulario: globalThis.__TS_ULTIMO_FORM,
              cookies: s.cookie.split(";").length,
              amostraEncontrada: amostra.length,
              primeiroSku: amostra[0] ? amostra[0].sku : null
            }), { status: 200, headers: corsHeaders });
          } catch (e) {
            // Devolve o que foi detectado no formulário mesmo quando falha —
            // é isso que diz SE os campos foram achados e com quais nomes.
            return new Response(JSON.stringify({
              success: false,
              tenant,
              error: String((e && e.message) || e),
              formulario: globalThis.__TS_ULTIMO_FORM
            }), { status: 200, headers: corsHeaders });
          }
        }

        // ── TRADE SQUASH: ficha técnica de um produto ─────────────────────
        // Diagnóstico: mostra o que dá para ler na página do produto
        // (composição, origem, peso, tecnologias). Com "textos:true" devolve
        // também as primeiras linhas da página, para ajustar os rótulos.
        if (body.action === "tsFicha") {
          const marcaKey = String(body.marca || "oly").toLowerCase();
          const tenant = TS_TENANTS[marcaKey];
          if (!tenant) {
            return new Response(JSON.stringify({ success: false, error: "Marca inválida." }),
              { status: 400, headers: corsHeaders });
          }
          const artigo = String(body.artigo || "").trim();
          const cor    = String(body.cor || "").trim();
          try {
            const sessao = await tsSessao(tenant, !!body.relogar);
            const achados = await tsBuscar(sessao, artigo, cor);
            if (!achados.length) {
              return new Response(JSON.stringify({
                success: false, tenant, artigo, cor,
                error: "Nenhum SKU casou com artigo + cor."
              }), { status: 200, headers: corsHeaders });
            }
            const redirect = achados[0].redirect || "";
            if (!redirect) {
              return new Response(JSON.stringify({
                success: false, tenant, artigo, cor, sku: achados[0].sku,
                error: "SKU sem link de detalhe."
              }), { status: 200, headers: corsHeaders });
            }
            const res = await fetch(TS_BASE + redirect, {
              headers: {
                "User-Agent": TS_UA_HEADER,
                Accept: "text/html,*/*",
                Referer: sessao.showcase,
                Cookie: sessao.cookie
              }
            });
            const html = await res.text();
            const lida = tsFichaDoHtml(html);
            return new Response(JSON.stringify({
              success: res.ok,
              tenant, artigo, cor,
              sku: achados[0].sku,
              url: TS_BASE + redirect,
              status: res.status,
              tamanhoHtml: html.length,
              ficha: lida.ficha,
              atributos: lida.atributos,
              textos: body.textos ? lida.textos.slice(0, 200) : undefined
            }), { status: 200, headers: corsHeaders });
          } catch (e) {
            return new Response(JSON.stringify({
              success: false, tenant, artigo, cor,
              error: String((e && e.message) || e)
            }), { status: 200, headers: corsHeaders });
          }
        }

        // ── TRADE SQUASH: ficha técnica em lote ───────────────────────────
        // Espera: { action:"tsFichas", marca:"oly"|"ua",
        //           itens:[{artigo, cor}] }  — até 8 por chamada, como as
        // imagens: cada item custa subrequisições e o plano tem teto.
        // Grava em data/fichas.json, chave "ARTIGO|COR".
        if (body.action === "tsFichas" && Array.isArray(body.itens)) {
          const TS_MAX_FICHAS = 8;
          // aceita {artigo} ou {artigo, cor}: a cor é ignorada
          const soArtigos = [];
          const vistosArt = new Set();
          for (const it of body.itens) {
            const a = String((it && it.artigo) || "").trim();
            if (!a || vistosArt.has(a.toUpperCase())) continue;
            vistosArt.add(a.toUpperCase());
            soArtigos.push({ artigo: a });
          }
          const marcaKey = String(body.marca || "oly").toLowerCase();
          const tenant = TS_TENANTS[marcaKey];
          if (!tenant) {
            return new Response(JSON.stringify({ success: false, error: "Marca inválida." }),
              { status: 400, headers: corsHeaders });
          }
          const itens = soArtigos.slice(0, TS_MAX_FICHAS);

          let sessao;
          try {
            sessao = await tsSessao(tenant, !!body.relogar);
          } catch (e) {
            return new Response(JSON.stringify({
              success: false,
              error: "Falha no login do Trade Squash: " + String((e && e.message) || e)
            }), { status: 200, headers: corsHeaders });
          }

          const { content, sha } = await getFile(GITHUB_FICHAS);
          const fichas = (content && typeof content === "object" && !Array.isArray(content))
            ? content : {};
          const resultados = [];
          let gravou = 0;

          for (const it of itens) {
            const artigo = String((it && it.artigo) || "").trim();
            if (!artigo) {
              resultados.push({ artigo, status: "erro", motivo: "Artigo vazio" });
              continue;
            }
            try {
              // sem cor: a primeira cor do artigo já traz a ficha inteira
              const achados = await tsBuscar(sessao, artigo, "");
              if (!achados.length) {
                resultados.push({ artigo, status: "nao_encontrado",
                                  motivo: "Artigo não encontrado no catálogo" });
                continue;
              }
              const redirect = achados[0].redirect || "";
              if (!redirect) {
                resultados.push({ artigo, status: "nao_encontrado",
                                  motivo: "SKU sem link de detalhe" });
                continue;
              }
              const res = await fetch(TS_BASE + redirect, {
                headers: {
                  "User-Agent": TS_UA_HEADER,
                  Accept: "text/html,*/*",
                  Referer: sessao.showcase,
                  Cookie: sessao.cookie
                }
              });
              if (res.status === 401 || res.status === 403) throw new Error("SESSAO_EXPIRADA");
              if (!res.ok) {
                resultados.push({ artigo, status: "erro", motivo: `Página HTTP ${res.status}` });
                continue;
              }
              const { ficha } = tsFichaDoHtml(await res.text());
              // Sem nenhum campo util, nao adianta gravar uma casca vazia
              const temAlgo = ficha.composicao || ficha.origem || ficha.descricao ||
                              ficha.tecnologias.length || ficha.grade;
              if (!temAlgo) {
                resultados.push({ artigo, status: "nao_encontrado",
                                  motivo: "Página sem atributos reconhecidos" });
                continue;
              }
              ficha.marca = marcaKey;
              ficha.sku = achados[0].sku || "";
              ficha.lidoEm = new Date().toISOString();
              const chave = tsChaveFicha(artigo);
              fichas[chave] = ficha;
              // limpa as fichas antigas, que eram gravadas por artigo+cor
              for (const k of Object.keys(fichas)) {
                if (k !== chave && k.startsWith(chave + "|")) delete fichas[k];
              }
              gravou++;
              resultados.push({ artigo, status: "ok",
                                composicao: ficha.composicao, origem: ficha.origem });
            } catch (e) {
              const msg = String((e && e.message) || e);
              resultados.push({ artigo, status: "erro", motivo: msg });
              if (msg === "SESSAO_EXPIRADA") break;
            }
          }

          if (gravou) {
            await saveFile(GITHUB_FICHAS, fichas, sha,
                           `fichas: ${gravou} ficha(s) do Trade Squash`);
          }
          return new Response(JSON.stringify({ success: true, gravou, resultados }),
            { status: 200, headers: corsHeaders });
        }

        // ── CATÁLOGO UA: diagnóstico de leitura ───────────────────────────
        // Mostra em que coleção o produto está e o que dá para ler na página.
        // Com "textos:true" devolve as linhas da página, para eu ajustar os
        // rótulos antes de ligar a busca em lote.
        if (body.action === "uacFicha") {
          const artigo = String(body.artigo || "").trim();
          const cor    = String(body.cor || "").trim();
          try {
            const sessao = await uacSessao(!!body.relogar);

            // Espelho de uma página qualquer do catálogo, já logado: é assim
            // que eu descubro como a lista e o produto são montados sem
            // precisar de um deploy a cada tentativa.
            if (body.caminho) {
              const alvo = String(body.caminho).startsWith("http")
                ? String(body.caminho)
                : UAC_BASE + (String(body.caminho).startsWith("/") ? body.caminho : "/" + body.caminho);
              const r = await fetch(alvo, {
                headers: {
                  "User-Agent": TS_UA_HEADER,
                  Accept: body.json ? "application/json, text/plain, */*" : "text/html,*/*",
                  "Accept-Language": "pt-BR,pt;q=0.9",
                  "X-Requested-With": body.json ? "XMLHttpRequest" : undefined,
                  Cookie: sessao.cookie,
                  Referer: UAC_LISTA
                },
                redirect: "follow"
              });
              const corpo = await r.text();
              const links = [...new Set([...corpo.matchAll(/href="([^"]+)"/gi)]
                .map(m => m[1]).filter(h => /colecoes|produto|catalog|api/i.test(h)))].slice(0, 40);
              const scripts = [...new Set([...corpo.matchAll(/(?:fetch|axios\.get|url)\s*[:(]\s*["'`]([^"'`]+)["'`]/gi)]
                .map(m => m[1]).filter(u => /\//.test(u)))].slice(0, 40);
              // procura no HTML cru: é onde os dados ficam quando a página
              // monta tudo em JavaScript
              let achados;
              if (body.procurar) {
                achados = [];
                const volta = Number(body.antes || 120);
                const adiante = Number(body.depois || 600);
                try {
                  const re = new RegExp(body.procurar, body.flags || "gi");
                  let m, n = 0;
                  while ((m = re.exec(corpo)) !== null && n < Number(body.max || 6)) {
                    achados.push(corpo.slice(Math.max(0, m.index - volta), m.index + adiante));
                    n++;
                    if (m.index === re.lastIndex) re.lastIndex++;
                  }
                } catch (e) { achados = ["regex inválida: " + String(e && e.message)]; }
              }
              return new Response(JSON.stringify({
                success: r.ok, url: r.url, status: r.status, tamanho: corpo.length,
                links, scripts, achados,
                textos: body.semTextos ? undefined : tsTextos(corpo).slice(0, 120),
                trecho: body.trecho
                  ? corpo.slice(Number(body.de || 0), Number(body.de || 0) + Number(body.quanto || 4000))
                  : undefined
              }), { status: 200, headers: corsHeaders });
            }

            if (body.soLogin) {
              const indice = body.indice ? await uacIndice(sessao, !!body.relogar) : null;
              return new Response(JSON.stringify({
                success: true, colecoes: sessao.colecoes, statusPost: sessao.statusPost,
                cookies: sessao.cookie.split(";").length,
                artigosNoIndice: indice ? Object.keys(indice).length : undefined,
                amostra: indice ? Object.entries(indice).slice(0, 5) : undefined
              }), { status: 200, headers: corsHeaders });
            }
            const { url, html, slug, tentativas } = await uacPaginaProduto(sessao, artigo, cor);
            if (!html) {
              return new Response(JSON.stringify({
                success: false, artigo, cor, colecoes: sessao.colecoes, tentativas,
                error: "Produto não encontrado em nenhuma coleção."
              }), { status: 200, headers: corsHeaders });
            }
            const lida = uacFichaDoHtml(html, artigo);
            return new Response(JSON.stringify({
              success: true, artigo, cor, colecao: slug, url,
              tamanhoHtml: html.length,
              ficha: lida.ficha,
              textos: body.textos ? lida.textos.slice(0, 250) : undefined
            }), { status: 200, headers: corsHeaders });
          } catch (e) {
            return new Response(JSON.stringify({
              success: false, artigo, cor, error: String((e && e.message) || e)
            }), { status: 200, headers: corsHeaders });
          }
        }

        // ── CATÁLOGO UA: ficha em lote ────────────────────────────────────
        // Espera: { action:"uacFichas", itens:[{artigo, cor}] } — a cor serve
        // só para montar o endereço da página; a ficha vale para o artigo.
        if (body.action === "uacFichas" && Array.isArray(body.itens)) {
          const UAC_MAX = 8;
          const itens = body.itens.slice(0, UAC_MAX);
          let sessao;
          try {
            sessao = await uacSessao(!!body.relogar);
          } catch (e) {
            return new Response(JSON.stringify({
              success: false,
              error: "Falha no login do catálogo UA: " + String((e && e.message) || e)
            }), { status: 200, headers: corsHeaders });
          }

          const { content, sha } = await getFile(GITHUB_FICHAS);
          const fichas = (content && typeof content === "object" && !Array.isArray(content))
            ? content : {};
          const resultados = [];
          let gravou = 0;

          for (const it of itens) {
            const artigo = String((it && it.artigo) || "").trim();
            const cor    = String((it && it.cor) || "").trim();
            if (!artigo) {
              resultados.push({ artigo, status: "erro", motivo: "Artigo vazio" });
              continue;
            }
            try {
              const { html, slug, secao } = await uacPaginaProduto(sessao, artigo, cor);
              if (!html) {
                // Fora das coleções de hoje: o Trade Squash guarda as antigas,
                // então vale tentar por lá antes de desistir do artigo.
                const daReserva = await tsFichaDeArtigo("under-armour", artigo);
                if (daReserva) {
                  const chaveR = tsChaveFicha(artigo);
                  fichas[chaveR] = daReserva;
                  for (const k of Object.keys(fichas)) {
                    if (k !== chaveR && k.startsWith(chaveR + "|")) delete fichas[k];
                  }
                  gravou++;
                  resultados.push({ artigo, status: "ok", colecao: "trade-squash",
                                    composicao: daReserva.composicao, origem: daReserva.origem,
                                    tecnologias: (daReserva.tecnologias || []).length });
                  continue;
                }
                resultados.push({ artigo, status: "nao_encontrado",
                                  motivo: "Fora das coleções de hoje e sem ficha no Trade Squash" });
                continue;
              }
              const { ficha } = uacFichaDoHtml(html, artigo);
              if (!ficha.composicao && !ficha.origem && !ficha.descricao && !ficha.tecnologias.length) {
                resultados.push({ artigo, status: "nao_encontrado",
                                  motivo: "Página sem os campos da ficha" });
                continue;
              }
              ficha.marca = "ua";
              ficha.colecao = slug;
              ficha.secao = secao;
              ficha.lidoEm = new Date().toISOString();
              const chave = tsChaveFicha(artigo);
              fichas[chave] = ficha;
              for (const k of Object.keys(fichas)) {
                if (k !== chave && k.startsWith(chave + "|")) delete fichas[k];
              }
              gravou++;
              resultados.push({ artigo, status: "ok", colecao: slug,
                                composicao: ficha.composicao, origem: ficha.origem,
                                tecnologias: ficha.tecnologias.length });
            } catch (e) {
              resultados.push({ artigo, status: "erro", motivo: String((e && e.message) || e) });
            }
          }

          if (gravou) {
            await saveFile(GITHUB_FICHAS, fichas, sha,
                           `fichas: ${gravou} ficha(s) do catálogo UA`);
          }
          return new Response(JSON.stringify({ success: true, gravou, resultados }),
            { status: 200, headers: corsHeaders });
        }

        // ── TRADE SQUASH: espelho cru da tela de login ────────────────────
        // Só para depurar: mostra os campos que o site está renderizando hoje,
        // sem tentar logar. Nenhuma credencial é enviada.
        if (body.action === "tsInspecionarLogin") {
          try {
            const r = await fetch(`${TS_BASE}/session/new`, {
              headers: { "User-Agent": TS_UA_HEADER, "Accept-Language": "pt-BR,pt;q=0.9" }
            });
            const html = await r.text();
            const f = tsFormLogin(html);
            if (!f) {
              return new Response(JSON.stringify({
                success: false, status: r.status, tamanhoHtml: html.length,
                error: "Nenhum <form> com campo de senha na página."
              }), { status: 200, headers: corsHeaders });
            }
            const campos = [...f.corpo.matchAll(/<input\b[^>]*>/gi)].map(m => ({
              name: tsAttr(m[0], "name"),
              type: (tsAttr(m[0], "type") || "text").toLowerCase(),
              value: tsAttr(m[0], "type").toLowerCase() === "hidden"
                ? (tsAttr(m[0], "value") ? "(preenchido)" : "(vazio)")
                : tsAttr(m[0], "value")
            })).filter(c => c.name);
            return new Response(JSON.stringify({
              success: true,
              status: r.status,
              action: tsAttr(f.tag, "action"),
              method: tsAttr(f.tag, "method"),
              campos
            }), { status: 200, headers: corsHeaders });
          } catch (e) {
            return new Response(JSON.stringify({
              success: false, error: String((e && e.message) || e)
            }), { status: 200, headers: corsHeaders });
          }
        }

        // ── TRADE SQUASH: busca e sobe as imagens de um LOTE ──────────────
        // Espera: { action:"tsBuscarImagens", marca:"oly"|"ua",
        //           itens:[{artigo, cor, descricao}] }
        // Devolve: { success, resultados:[{artigo, cor, status, nome, motivo}] }
        //   status: "ok" | "duplicada" | "nao_encontrado" | "erro"
        //
        // O admin agrupa os itens por ARTIGO ao montar o lote — assim todas as
        // cores de um artigo chegam juntas e a deduplicação funciona.
        // Cada item custa ~5 subrequisições; o teto do plano free é 50.
        if (body.action === "tsBuscarImagens" && Array.isArray(body.itens)) {
          const TS_MAX_ITENS_LOTE = 8;
          const marcaKey = String(body.marca || "oly").toLowerCase();
          const tenant = TS_TENANTS[marcaKey];
          if (!tenant) {
            return new Response(JSON.stringify({ success: false, error: "Marca inválida." }),
              { status: 400, headers: corsHeaders });
          }
          const itens = body.itens.slice(0, TS_MAX_ITENS_LOTE);

          let sessao;
          try {
            sessao = await tsSessao(tenant, !!body.relogar);
          } catch (e) {
            return new Response(JSON.stringify({
              success: false,
              error: "Falha no login do Trade Squash: " + String((e && e.message) || e)
            }), { status: 200, headers: corsHeaders });
          }

          const owner  = env.GITHUB_OWNER;
          const branch = env.GITHUB_BRANCH || "main";
          const vistosUrl  = new Map(); // artigo → Map(url → cor)
          const vistosHash = new Map(); // artigo → Map(hash → cor)
          const resultados = [];

          for (const it of itens) {
            const artigo = String((it && it.artigo) || "").trim();
            const cor    = String((it && it.cor) || "").trim();
            if (!artigo || !cor) {
              resultados.push({ artigo, cor, status: "erro", motivo: "Artigo ou cor vazio" });
              continue;
            }
            try {
              const matches = await tsBuscar(sessao, artigo, cor);
              if (!matches.length) {
                resultados.push({ artigo, cor, status: "nao_encontrado",
                                  motivo: "Nenhum SKU casou com artigo + cor" });
                continue;
              }
              const redirect = matches[0].redirect || "";
              if (!redirect) {
                resultados.push({ artigo, cor, status: "nao_encontrado",
                                  motivo: "SKU sem link de detalhe" });
                continue;
              }
              const urlImg = await tsUrlImagem(sessao, redirect, artigo);
              if (!urlImg) {
                resultados.push({ artigo, cor, status: "nao_encontrado",
                                  motivo: "Nenhuma imagem do CDN na página do produto" });
                continue;
              }

              // Duplicata por URL — a segunda cor não chega a ser baixada
              if (!vistosUrl.has(artigo)) vistosUrl.set(artigo, new Map());
              const porUrl = vistosUrl.get(artigo);
              if (porUrl.has(urlImg)) {
                resultados.push({ artigo, cor, status: "duplicada",
                                  motivo: `Mesma imagem da cor ${porUrl.get(urlImg)}` });
                continue;
              }

              const imgRes = await fetch(urlImg, {
                headers: { "User-Agent": TS_UA_HEADER, Referer: sessao.showcase }
              });
              if (!imgRes.ok) {
                resultados.push({ artigo, cor, status: "erro", motivo: `Download HTTP ${imgRes.status}` });
                continue;
              }
              const tipo = imgRes.headers.get("Content-Type") || "";
              if (!/image/i.test(tipo)) {
                resultados.push({ artigo, cor, status: "erro", motivo: `Não é imagem (${tipo})` });
                continue;
              }
              const buf = await imgRes.arrayBuffer();
              if (buf.byteLength < 2048) {
                resultados.push({ artigo, cor, status: "erro", motivo: "Imagem menor que 2 KB (suspeita)" });
                continue;
              }

              // Duplicata por conteúdo
              const hash = await tsHash(buf);
              if (!vistosHash.has(artigo)) vistosHash.set(artigo, new Map());
              const porHash = vistosHash.get(artigo);
              if (porHash.has(hash)) {
                resultados.push({ artigo, cor, status: "duplicada",
                                  motivo: `Conteúdo idêntico ao da cor ${porHash.get(hash)}` });
                continue;
              }

              // Sobe para Catalogo/ com o nome que o painel espera.
              // Usa a Git Data API (mesma do saveFile), sem limite prático de tamanho.
              const nome = tsNomeArquivo(artigo, cor);
              const blobSha = await gitCreateBlobFromBase64(owner, env.GITHUB_REPO, tsBase64(buf));
              await gitCommitBlob(owner, env.GITHUB_REPO, branch, `Catalogo/${nome}`, blobSha,
                                  `disponibilidades: imagem automática — ${nome}`);

              porUrl.set(urlImg, cor);
              porHash.set(hash, cor);
              resultados.push({ artigo, cor, status: "ok", nome });

            } catch (e) {
              const msg = String((e && e.message) || e);
              if (msg === "SESSAO_EXPIRADA") {
                globalThis.__TS_SESSAO = null;
                return new Response(JSON.stringify({
                  success: false, sessaoExpirada: true,
                  error: "Sessão do Trade Squash expirou. Repita o lote.",
                  resultados
                }), { status: 200, headers: corsHeaders });
              }
              resultados.push({ artigo, cor, status: "erro", motivo: msg });
            }
          }

          // Atualiza o histórico de imagens de uma vez só (1 commit por lote)
          const novas = {};
          for (const r of resultados) {
            if (r.status === "ok") novas[`${r.artigo}|${r.cor}`] = r.nome.replace(/\.jpg$/i, "");
          }
          if (Object.keys(novas).length) {
            try {
              const { content, sha } = await getFile(GITHUB_IMG_HIST);
              await saveFile(GITHUB_IMG_HIST, { ...(content || {}), ...novas }, sha,
                             "historico imagens (busca automatica)");
            } catch (_) { /* não invalida as imagens já enviadas */ }
          }

          return new Response(JSON.stringify({ success: true, resultados }),
            { status: 200, headers: corsHeaders });
        }

        return new Response(JSON.stringify({ success: false, error: "PATCH: action inválida." }), { status: 400, headers: corsHeaders });
      }

      return new Response(JSON.stringify({ error: "Not found" }), { status: 404, headers: corsHeaders });

    } catch (error) {
      return new Response(JSON.stringify({ success: false, error: error.message || "Erro interno" }), { status: 500, headers: corsHeaders });
    }
  },

  // Despertador (18/12/2026): o agendamento do GitHub atrasava o aviso das 07h40 para a tarde.
  // A Cloudflare dispara na hora certa e manda o GitHub rodar o workflow (disparo manual não entra
  // na fila). O horário fica nos Cron Triggers do painel; o horário do próprio workflow é a reserva.
  async scheduled(event, env, ctx) {
    const PELO_HORARIO = {
      "0 11 * * *": ["nexo-meta-produtiva.yml"],   // 08h00 em Brasília
    };
    const fluxos = PELO_HORARIO[event.cron] || [];
    const dono = String(env.GITHUB_OWNER || "").trim(), repo = String(env.GITHUB_REPO || "").trim();
    for (const fluxo of fluxos) {
      const r = await fetch(`https://api.github.com/repos/${dono}/${repo}/actions/workflows/${fluxo}/dispatches`, {
        method: "POST",
        headers: { Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: "application/vnd.github+json",
                   "User-Agent": "repasse-worker", "Content-Type": "application/json" },
        body: JSON.stringify({ ref: "main" }),
      });
      console.log(`despertador ${event.cron} → ${fluxo}: HTTP ${r.status}${r.ok ? "" : " " + (await r.text()).slice(0, 200)}`);
    }
  }
};
// Senha dos avisos (08/12/2026): o segredo NOTIF_TOKEN do Cloudflare. O ADMIN_TOKEN também
// vale quando existir; hoje ele não está configurado (o worker roda no "modo legado" para as
// gravações do admin) e, sem senha nenhuma, aviso para todo mundo nunca sai.
function tokenDosAvisos(env, request) {
  const dado = request.headers.get("X-Admin-Token") || "";
  if (!dado) return false;
  return [env.NOTIF_TOKEN, env.ADMIN_TOKEN].some(t => t && dado === t);
}
// ── notificações (Web Push com VAPID) ─────────────────────────────────────
// A chave pública vai no Nexo (assistente/index.html, VAPID_PUBLICA) e aqui;
// a privada é o segredo VAPID_PRIVATE do Cloudflare, em JWK.
const VAPID_PUBLICA = "BCJ0cjPSTWWB1D2W0K7e7Qovv6OaHUD_5Dp8hoFoQFYgePcCW7Q0WAVkTBPYzHtWcT2KOItxLNZNtIiA5ZR5yiY";
const VAPID_ASSUNTO = "https://cms-representacoes.github.io/apps-oly/";
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

async function notifId(endpoint) {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(endpoint));
  return [...new Uint8Array(h)].slice(0, 16).map(b => b.toString(16).padStart(2, "0")).join("");
}

async function vapidCabecalho(env, endpoint) {
  const jwk = JSON.parse(env.VAPID_PRIVATE);
  const chave = await crypto.subtle.importKey("jwk", { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, d: jwk.d },
    { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const enc = o => b64u(new TextEncoder().encode(JSON.stringify(o)));
  const cab = enc({ typ: "JWT", alg: "ES256" });
  const corpo = enc({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: VAPID_ASSUNTO });
  const assinatura = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, chave, new TextEncoder().encode(cab + "." + corpo));
  return `vapid t=${cab}.${corpo}.${b64u(assinatura)}, k=${VAPID_PUBLICA}`;
}

// Põe a mensagem na fila de cada aparelho da pessoa e acorda o aparelho (push vazio).
// Aparelho que o serviço de push diz que não existe mais (404/410) sai da lista.
async function enviarNotif(env, codigo, msg) {
  // O vendedor desligou esse aviso nas configurações do Nexo (o de teste sempre passa): não vai nem
  // para o celular nem para o chat.
  const etiqueta = String(msg.tag || "");
  if (etiqueta && etiqueta !== "teste") {
    const pr = (await env.SACOLAS.get(`notif:prefs:${codigo}`, { type: "json" })) || {};
    if (Array.isArray(pr.off) && pr.off.includes(etiqueta)) return { enviados: 0, falhas: 0, desligado: true };
  }
  // O aviso também fica no chat do Nexo, como caixa de entrada: chega mesmo para quem não ativou as
  // notificações no celular (09/12/2026). O de teste não entra.
  let chat = false;
  if (etiqueta && etiqueta !== "teste") { try { chat = await avisoNoChat(env, codigo, msg); } catch (e) {} }
  if (!env.VAPID_PRIVATE) return { enviados: 0, falhas: 0, chat, erro: "Falta o segredo VAPID_PRIVATE no Cloudflare." };
  const chave = `notif:subs:${codigo}`;
  const subs = (await env.SACOLAS.get(chave, { type: "json" })) || [];
  if (!subs.length) return { enviados: 0, falhas: 0, chat, erro: "Nenhum aparelho com notificação ativada." };
  const m = { titulo: String(msg.titulo || "Nexo").slice(0, 80), texto: String(msg.texto || "").slice(0, 900), url: String(msg.url || "./assistente/?agente=1").slice(0, 300), tag: String(msg.tag || "").slice(0, 40), em: new Date().toISOString() };
  let enviados = 0, falhas = 0; const vivos = [];
  for (const s of subs) {
    const kf = "notif:fila:" + await notifId(s.endpoint);
    const fila = (await env.SACOLAS.get(kf, { type: "json" })) || [];
    fila.push(m);
    await env.SACOLAS.put(kf, JSON.stringify(fila.slice(-10)), { expirationTtl: 60 * 60 * 48 });
    try {
      const r = await fetch(s.endpoint, { method: "POST", headers: { TTL: "86400", Urgency: "high", Authorization: await vapidCabecalho(env, s.endpoint) } });
      if (r.status === 404 || r.status === 410) { falhas++; continue; }
      if (r.ok) enviados++; else falhas++;
    } catch (e) { falhas++; }
    vivos.push(s);
  }
  if (vivos.length !== subs.length) await env.SACOLAS.put(chave, JSON.stringify(vivos));
  return { enviados, falhas, chat, aparelhos: vivos.length };
}

// O balão do aviso no histórico do Nexo (nexo:conversa:<código>, o mesmo do addConversaNexo): o texto
// da notificação, "Ver detalhes" (faz a pergunta do aviso) e o atalho da tela (09/12/2026).
const AVISO_ATALHO = {
  "showroom":       ["Ver no Showroom", "https://cms-representacoes.github.io/apps-oly/vitrine/"],
  "alerta-produto": ["Ver no Showroom", "https://cms-representacoes.github.io/apps-oly/vitrine/"],
  "carteira-dia":   ["Abrir a Detalhada", "https://cms-representacoes.github.io/apps-oly-v2/detalhada/"],
  "clientes-ebm":   ["Ver clientes", "https://cms-representacoes.github.io/apps-oly/clientes/"],
};
async function avisoNoChat(env, codigo, msg) {
  if (!env.SACOLAS || !/^[0-9A-Za-z_-]{1,32}$/.test(String(codigo))) return false;
  const esc = s => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const tag = String(msg.tag || "").slice(0, 40);
  let pergunta = "";
  try { pergunta = new URL(String(msg.url || ""), "https://x/").searchParams.get("pergunta") || ""; } catch (e) {}
  const at = AVISO_ATALHO[tag];
  const html = `<div class="aviso-nx" data-tag="${esc(tag)}"><div class="aviso-cab">🔔 Aviso</div>`
    + `<div class="aviso-tit">${esc(String(msg.titulo || "Nexo").slice(0, 120))}</div>`
    + `<div class="aviso-txt">${esc(String(msg.texto || "").slice(0, 900)).replace(/\n/g, "<br>")}</div>`
    + `<div class="aviso-bts">${pergunta ? `<button type="button" class="aviso-bt" data-opcao="${esc(pergunta.slice(0, 200))}">Ver detalhes</button>` : ""}`
    + `${at ? `<a class="aviso-bt sec" href="${at[1]}" target="_blank" rel="noopener">${at[0]}</a>` : ""}</div></div>`;
  const chave = `nexo:conversa:${codigo}`;
  const TTL = 60 * 60 * 24 * 30, corte = Date.now() - TTL * 1000;
  const g = (await env.SACOLAS.get(chave, { type: "json" })) || {};
  const itens = (Array.isArray(g.itens) ? g.itens : []).filter(x => Date.parse(x.em) >= corte);
  const em = new Date().toISOString();
  itens.push({ id: ("av" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)).slice(0, 40), em, quem: "ia", html });
  const novo = { itens, msgs: Array.isArray(g.msgs) ? g.msgs : [] };
  let valor = JSON.stringify(novo);
  while (valor.length > 4e6 && novo.itens.length > 2) { novo.itens.splice(0, 2); valor = JSON.stringify(novo); }
  await env.SACOLAS.put(chave, valor, { expirationTtl: TTL });
  return true;
}
