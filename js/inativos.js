/* ====================================================================
   Clientes inativos com pedido parado  —  painel compartilhado
   --------------------------------------------------------------------
   Mora aqui, e não dentro de uma tela, porque ele aparece em duas: na
   DISPO (admin/dispo.html) e na fila de Desmembramentos
   (admin/dispo_consulta.html). Antes era código repetido; um ajuste
   pedido numa tela esquecia a outra.

   Quem diz quem está inativo é o cadastro do EBM, publicado uma vez por
   dia pelo robô CMS_CLIENTES. A etiqueta é CALCULADA na hora, nunca
   gravada no pedido: cliente que volta a ser ativo perde a marca
   sozinho, e não sobra resíduo para alguém limpar depois.

   Como usar:

     <script src="../js/inativos.js?v=1"></script>
     ...
     Inativos.instalar({
       worker: WORKER_URL,          // obrigatório
       token:  () => _tokenAdmin(), // opcional
       pedidos: () => STATE.orders, // os pedidos que a tela já carregou
       prevFat: num => ...,         // data de faturamento por Nº do lote
       saldo: num => ...,           // pares parados no lote, por Nº
       toast:  (msg, tipo) => ..., // opcional (cai em window.showToast)
       aoMudar: () => renderTable() // repintar a tela depois de uma ação
     });

   O botão fica no HTML da tela (id="btnBarrados", com um
   id="btnBarradosRot" dentro), para cada tela escolher onde ele entra na
   barra. O módulo só o encontra, pinta e abre.
   ==================================================================== */
window.Inativos = (function(){
  'use strict';

  /* ── configuração ────────────────────────────────────────────────── */
  var CFG = {
    worker: '', token: null, pedidos: null, prevFat: null, saldo: null,
    marcas: null, toast: null, aoMudar: null
  };

  /* Quantos dias antes do faturamento a cobrança passa a ser diária.
     Dele, em 04/12/2026: "quando chegar perto da data de faturamento,
     ele fica lembrando a cada 24 horas". */
  var PERTO_DO_FAT = 45;
  var PASSO_LONGE = 7;      // dias entre um lembrete e outro, longe da data

  var _cadCli = null;          // { codigo: { ativo, razao } }
  var _libValendo = new Set(); // liberados pelo escritório, valendo hoje
  var _barrados = [];          // pedidos que a trava recusou (nunca entraram)
  var _decisoes = {};          // { idDoPedido: { estado, proximoLembrete } }
  var _pedidosLocal = [];      // só quando a tela não passa pedidos()
  /* Quem o Portal avisou: o aviso de cliente inativo com pedido para
     faturar (js/alerta-carteira.js). Aqui e so acompanhamento - o
     escritorio ve quem foi avisado e quem disse que esta resolvendo.
     Nao muda nenhuma regra desta tela. */
  var _avisados = { casos: [], registros: [], conferencia: '' };
  var _marcasLocal = null;     // o mesmo, para as marcas da fila

  /* ── utilidades ──────────────────────────────────────────────────── */
  var $ = function(id){ return document.getElementById(id); };

  function safeHtml(s){
    return String(s == null ? '' : s).replace(/[&<>"']/g, function(c){
      return { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c];
    });
  }

  function aviso(msg, tipo){
    if(typeof CFG.toast === 'function') return CFG.toast(msg, tipo);
    if(typeof window.showToast === 'function') return window.showToast(msg, tipo);
    console.log('[inativos]', tipo || 'info', msg);
  }

  function pedidos(){
    if(typeof CFG.pedidos === 'function'){
      var p = CFG.pedidos();
      return Array.isArray(p) ? p : [];
    }
    return _pedidosLocal;
  }

  /* As marcas da fila de desmembramento: { "lote:522": { chave: marca } }.
     As duas telas ja tem esse mapa carregado; se nenhuma passar, o modulo
     busca ele mesmo em carregar(). */
  function marcas(){
    if(typeof CFG.marcas === 'function'){
      var m = CFG.marcas();
      if(m && typeof m === 'object') return m;
    }
    return _marcasLocal || {};
  }

  var _hojeISO = function(){ return new Date().toISOString().slice(0, 10); };

  function _dataBr(d){
    if(!d) return '—';
    var p = String(d).split('-');
    return p[2] + '/' + p[1] + '/' + p[0];
  }

  /* As datas circulam em dois formatos por aqui: '2027-01-30' da DISPO e
     '30/01/2027' do que já virou pedido. */
  function _paraISO(v){
    var t = String(v == null ? '' : v).trim().slice(0, 10);
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
    if(m) return t;
    m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(t);
    return m ? (m[3] + '-' + m[2] + '-' + m[1]) : '';
  }

  function _diasAte(iso){
    if(!iso) return null;
    return Math.round((Date.parse(iso + 'T00:00:00')
                       - Date.parse(_hojeISO() + 'T00:00:00')) / 86400000);
  }

  /* ── quem está inativo ───────────────────────────────────────────── */
  var codDoCliente = function(txt){
    return String(txt || '').split('—')[0].trim();
  };

  /* Sem cadastro carregado não se diz nada: a tela em branco é melhor do
     que a tela que chama todo mundo de ativo. */
  function fichaCliente(cod){
    var c = String(cod || '').trim();
    return (_cadCli && c && _cadCli[c]) ? _cadCli[c] : null;
  }

  function clienteInativo(cod){
    var f = fichaCliente(cod);
    return !!f && f.ativo === false;
  }

  function clienteBarrado(cod){
    return clienteInativo(cod) && !_libValendo.has(String(cod).trim());
  }

  function chipCliente(cod){
    if(!clienteInativo(cod)) return '';
    var c = String(cod || '').trim();
    return _libValendo.has(c)
      ? '<span class="chip-liberado" title="Inativo no EBM, liberado pelo escritório até o robô publicar o cadastro de amanhã">liberado hoje</span>'
      : '<span class="chip-inativo" title="Inativo no cadastro da Vulcabras — este cliente não consegue enviar pedido novo">inativo</span>';
  }

  /* ── o servidor ──────────────────────────────────────────────────── */
  async function _patchWorker(corpo){
    var tk = (typeof CFG.token === 'function') ? CFG.token() : CFG.token;
    var cab = { 'Content-Type':'application/json' };
    if(tk) cab['X-Admin-Token'] = tk;
    var r = await fetch(CFG.worker, { method:'PATCH', headers:cab,
                                      body:JSON.stringify(corpo) });
    var j = await r.json().catch(function(){ return null; });
    return { ok:r.ok, status:r.status, j:j };
  }

  /* Vai em paralelo com o resto e não atrasa a tela: sem isto a lista só
     apareceria depois de 235 KB de cadastro. */
  async function carregar(){
    try{
      var r = await Promise.all([
        _patchWorker({ action:'getClientesEbm' }),
        _patchWorker({ action:'getClientesLiberados' }),
        _patchWorker({ action:'getPedidosBloqueados' }),
        _patchWorker({ action:'getInativosDecisoes' }),
        /* So os registros: os casos ja vem dentro do cadastro acima, e
           pedi-los de novo faria o painel baixar 2 MB duas vezes. O
           .catch e' o que importa aqui - este aviso e' acessorio e nao
           pode derrubar a tela de pedidos parados. */
        _patchWorker({ action:'getAlertaCarteira', soRegistros:true })
          .catch(function(){ return { ok:false, status:0, j:null }; })
      ]);
      var cad = r[0], lib = r[1], brd = r[2], dec = r[3], avi = r[4];
      _avisados = {
        casos: _casosDoAlerta(cad.ok && cad.j ? cad.j.alertaCarteira : null),
        registros: (avi && avi.ok && avi.j && Array.isArray(avi.j.registros))
          ? avi.j.registros : [],
        conferencia: (cad.ok && cad.j) ? String(cad.j.alertaConferencia || '') : ''
      };
      /* As marcas da fila: a tela costuma ter; quando nao, busco aqui -
         sem elas a terceira situacao (linha fora, cliente nao mais
         inativo) nao e vista por ninguem. */
      if(typeof CFG.marcas !== 'function'){
        var m = await _patchWorker({ action:'get' });
        _marcasLocal = (m.ok && m.j && typeof m.j === 'object') ? m.j : {};
      }
      _decisoes = (dec.ok && dec.j && dec.j.itens) ? dec.j.itens : {};
      _cadCli = (cad.ok && cad.j && cad.j.clientes) ? cad.j.clientes : null;
      _libValendo = new Set(((lib.ok && lib.j && lib.j.valendo) || [])
        .map(function(l){ return String(l.codigo || '').trim(); })
        .filter(Boolean));
      _barrados = (brd.ok && brd.j && Array.isArray(brd.j.pedidos)) ? brd.j.pedidos : [];
    }catch(e){
      console.log('cadastro de clientes nao veio:', e && e.message);
    }
    pintarBotao();
    return { total: _cadCli ? Object.keys(_cadCli).length : 0,
             barrados: _barrados.length };
  }

  /* ── montar a lista ──────────────────────────────────────────────── */

  /* A data de faturamento NÃO está no pedido: ela mora na DISPO, pelo Nº
     do lote. Vale a mais próxima dos itens — é a primeira que vira
     problema. */
  function prevFatDoPedido(p){
    var datas = [];
    var itens = (p && p.items) || [];
    for(var i = 0; i < itens.length; i++){
      var it = itens[i] || {};
      var num = String(it.num || '').trim();
      var bruto = (typeof CFG.prevFat === 'function' ? CFG.prevFat(num) : '')
        || it.prevFaturamento || it.prevFat || '';
      var d = _paraISO(bruto);
      if(d) datas.push(d);
    }
    return datas.length ? datas.sort()[0] : '';
  }

  /* O próximo lembrete depende de quanto falta para o faturamento: longe,
     de sete em sete dias; perto ou passado, todo dia. */
  function proximoLembrete(prevFat){
    var dias = _diasAte(prevFat);
    var passo = (dias !== null && dias <= PERTO_DO_FAT) ? 1 : PASSO_LONGE;
    var d = new Date();
    d.setDate(d.getDate() + passo);
    return d.toISOString().slice(0, 10);
  }

  function montarItem(p, tipo){
    var cod = String((p.motivo && p.motivo.codigo) || p.clienteCodigo || '').trim();
    var f = fichaCliente(cod) || {};
    var prevFat = prevFatDoPedido(p);
    return {
      tipo: tipo, id: String(p.id || ''), cod: cod,
      nome: String((p.motivo && p.motivo.nome) || f.razao || f.nome
                   || p.clienteNome || '').trim(),
      vendedor: String((p.preposto && p.preposto.nome) || '—'),
      caixas: Number((p.totals || {}).packs || 0),
      pares: Number((p.totals || {}).units || 0),
      quando: String(p.bloqueadoEm || p.createdAt || ''),
      prevFat: prevFat, dias: _diasAte(prevFat),
      decisao: _decisoes[chaveDecisao(tipo, p.id)] || null
    };
  }

  /* A volta e um assunto separado do pedido parado: o mesmo pedido pode ter
     tido uma decisao quando o cliente estava inativo, e agora uma outra
     sobre devolver as linhas. Por isso a chave da volta leva prefixo. */
  function chaveDecisao(tipo, id){
    return (tipo === 'voltar' ? 'volta:' : '') + String(id || '');
  }

  /* Ainda ha pares parados neste pedido? Basta um lote com saldo. Lote
     que ja nao esta na DISPO conta como zero: ele nao existe mais.

     Isto e o que separa o pedido vivo do que so parece vivo. Ate
     08/12/2026 o painel cobrava decisao de qualquer pedido de cliente
     inativo que nao estivesse cancelado, e sobravam casos do 1o
     semestre com os lotes ja fora da DISPO. Nao havia o que liberar nem
     o que devolver: a decisao nao tinha objeto, e a lista virava ruido.

     O saldo e o da DISPO, nunca o "saldo real" da tela de estoque: o
     real desconta pendentes e aprovados, e o pedido do proprio cliente
     inativo esta entre eles - usar o real sumiria justamente com os
     casos que o painel existe para cobrar. */
  function temParesParados(p){
    if(typeof CFG.saldo !== 'function') return true;   // sem saber, nao corta
    var itens = (p && p.items) || [];
    for(var i = 0; i < itens.length; i++){
      var num = String((itens[i] || {}).num || '').trim();
      if(num && Number(CFG.saldo(num) || 0) > 0) return true;
    }
    return false;
  }

  /* Os pedidos de verdade cujo cliente ficou inativo DEPOIS. Diferente
     dos barrados: estes existem, estão na fila e seguram saldo. */
  function paradosInativos(){
    return pedidos().filter(function(p){
      return p && !p.archived
        && String(p.status || '').toLowerCase() !== 'cancelado'
        && clienteInativo(String(p.clienteCodigo || '').trim())
        && temParesParados(p);
    }).map(function(p){ return montarItem(p, 'parado'); });
  }

  /* ── o caminho de volta ──────────────────────────────────────────────
     A linha saiu da fila porque o cliente estava inativo. Se ele deixou de
     estar, a linha nao deveria continuar fora - e ninguem vai lembrar dela
     sozinho: quem olha a fila nao ve o que saiu dela.

     Entao o painel cobra. Voltar continua sendo um clique do Chris (ele
     decide QUANDO o trabalho reentra), mas deixa de depender de memoria.

     Dois casos, e os dois contam: o cliente voltou a ser ATIVO, ou ele
     SUMIU do cadastro - pode ser cliente de outro lider, filial encerrada,
     ou uma extracao que veio diferente. Nos dois, a linha esta fora por um
     motivo que ja nao se sustenta. */
  function voltasPendentes(){
    var mapa = marcas();
    var porPedido = {};
    for(var lote in mapa){
      var linhas = mapa[lote];
      if(!linhas || typeof linhas !== 'object') continue;
      for(var chave in linhas){
        var marca = String(linhas[chave] || '').toLowerCase();
        if(marca.indexOf('fora da fila') !== 0 || marca.indexOf('inativo') < 0) continue;
        var pid = String(chave).split('||')[0];
        if(!pid) continue;
        (porPedido[pid] = porPedido[pid] || []).push({ lote: lote, chave: chave });
      }
    }
    var saida = [];
    var todos = pedidos();
    for(var pid in porPedido){
      var p = null;
      for(var i = 0; i < todos.length; i++){
        if(String(todos[i] && todos[i].id || '') === pid){ p = todos[i]; break; }
      }
      if(!p || p.archived) continue;
      var st = String(p.status || '').trim().toLowerCase();
      if(st === 'cancelado' || st === 'rejeitado') continue;
      var cod = String(p.clienteCodigo || '').trim();
      if(clienteInativo(cod)) continue;          // segue inativo: esta certo fora
      if(!_cadCli) continue;                     // sem cadastro nao se afirma nada
      var it = montarItem(p, 'voltar');
      it.linhas = porPedido[pid].length;
      it.caso = fichaCliente(cod) ? 'ativo' : 'fora do cadastro';
      it.nome = it.nome || String(p.clienteNome || '').trim();
      saida.push(it);
    }
    return saida;
  }

  /* Cobra quando ninguém decidiu ainda, ou quando o lembrete marcado
     chegou. Devolvido e resolvido não cobram — são fim de linha. */
  function cobraDecisao(it){
    if(!it.decisao) return true;
    if(it.decisao.estado !== 'aguardando') return false;
    var prox = String(it.decisao.proximoLembrete || '');
    return !prox || prox <= _hojeISO();
  }

  /* Tudo o que o painel mostra, já na ordem em que ele precisa ser visto:
     primeiro quem cobra decisão, e dentro disso o faturamento mais
     próximo — vencido no topo, que é onde a decisão custa dinheiro. */
  function itens(){
    var brd = DEMO ? [] : _barrados.map(function(p){ return montarItem(p, 'barrado'); });
    var par = DEMO ? _demoItens() : paradosInativos();
    var vol = DEMO ? _demoVoltas() : voltasPendentes();
    return brd.concat(par).concat(vol)
      .filter(function(it){ return !(it.decisao && it.decisao.estado === 'resolvido'); })
      .sort(function(a, b){
        var ca = cobraDecisao(a) ? 0 : 1, cb = cobraDecisao(b) ? 0 : 1;
        if(ca !== cb) return ca - cb;
        var da = a.dias === null ? 99999 : a.dias;
        var db = b.dias === null ? 99999 : b.dias;
        return da - db;
      });
  }

  /* ── demonstração ────────────────────────────────────────────────────
     Ligada por ?inativos=demo no endereço. Dado inventado, nada sai daqui
     para o servidor: existe só para ver a lista com faturamento no FUTURO,
     que é o que a vida real ainda não tem — hoje quase todos os casos já
     venceram. Os produtos e os lotes são reais, do GTM 1S27; os clientes
     são inativos de verdade; as datas são contadas a partir de hoje.
     Some sozinha ao tirar o ?inativos=demo, e pode ser apagada quando não
     servir mais. */
  var DEMO = /[?&]inativos=demo\b/.test(location.search);
  var _demoCache = null;
  var _demoCacheVolta = null;

  function _demoDia(n){
    var d = new Date();
    d.setDate(d.getDate() + n);
    return d.toISOString().slice(0, 10);
  }

  function _demoItens(){
    if(_demoCache) return _demoCache;
    var base = [
      { tipo:'parado', id:'DEMO-1', cod:'71378', nome:'GLOBO CALCADOS LTDA',
        vendedor:'JORGE', caixas:23, pares:276, dias:57,
        produto:'CHALLENGER 6 · AREPET · lote 488', decisao:null },
      { tipo:'parado', id:'DEMO-2', cod:'3103782', nome:'L M DE S MORAES',
        vendedor:'WILLAME', caixas:1, pares:12, dias:18,
        produto:'FLUTUA 2 · PTO/PT · lote 306', decisao:null },
      { tipo:'parado', id:'DEMO-3', cod:'121480', nome:'S ALVES MOITA',
        vendedor:'MARIANA', caixas:3, pares:36, dias:44,
        produto:'INDEX 4 · MRH/VM · lote 1121',
        decisao:{ estado:'aguardando', proximoLembrete:_demoDia(-1) } },
      { tipo:'parado', id:'DEMO-4', cod:'926101', nome:'FREITAS CENTER MODAS LTDA',
        vendedor:'RAFAEL', caixas:4, pares:48, dias:116,
        produto:'AXIS · PTO/PT · lote 617',
        decisao:{ estado:'aguardando', proximoLembrete:_demoDia(5) } },
      { tipo:'barrado', id:'DEMO-5', cod:'2373569', nome:'GABRIELY CARDOSO LTDA - ME',
        vendedor:'CHRISTIAN LUCAS', caixas:2, pares:24, dias:30,
        produto:'CICLO · AMEIXA · lote 592', decisao:null },
      { tipo:'parado', id:'DEMO-6', cod:'16537', nome:'ERASMO CARLOS DOS S.SOARES ME',
        vendedor:'LEANDRO', caixas:1, pares:12, dias:72,
        produto:'MARTE · PRETO · lote 575',
        decisao:{ estado:'devolvido', proximoLembrete:'' } }
    ];
    _demoCacheVolta = [
      { tipo:'voltar', id:'DEMO-V1', cod:'92328', nome:'CALCADOS SANTA LUZIA',
        vendedor:'JORGE', caixas:8, pares:96, dias:40, linhas:8,
        caso:'fora do cadastro',
        produto:'MARTE, ESFERA, ELEVADO e mais 5 lotes', decisao:null },
      { tipo:'voltar', id:'DEMO-V2', cod:'118740', nome:'MODA PASSOS LTDA',
        vendedor:'MARIANA', caixas:2, pares:24, dias:95, linhas:2,
        caso:'ativo', produto:'VENUS 3 · PTO/PT · lote 518',
        decisao:{ estado:'aguardando', proximoLembrete:_demoDia(4) } }
    ].map(function(it){
      var c = Object.assign({}, it);
      c.prevFat = _demoDia(it.dias);
      return c;
    });
    _demoCache = base.map(function(it){
      var c = Object.assign({}, it);
      c.prevFat = _demoDia(it.dias);
      c.quando = _demoDia(-20);
      return c;
    });
    return _demoCache;
  }

  function _demoVoltas(){
    if(!_demoCacheVolta) _demoItens();
    return _demoCacheVolta || [];
  }

  /* ── o botão ─────────────────────────────────────────────────────── */
  function pintarBotao(){
    var b = $('btnBarrados');
    if(!b) return;
    var lista = itens();
    var cobram = lista.filter(cobraDecisao).length;
    b.classList.toggle('tem', lista.length > 0);
    var rot = $('btnBarradosRot');
    /* Só o número e o ícone (pedido dele, 04/12/2026): o botão vive numa
       barra cheia, e a frase inteira empurrava a busca e o período. O que
       precisa de decisão continua dito pela cor. */
    if(rot) rot.textContent = lista.length
      ? lista.length + ' ' + (lista.length === 1 ? 'pedido' : 'pedidos') : '—';
    b.title = lista.length
      ? lista.length + ' parado(s) por cliente inativo'
        + (cobram ? ' · ' + cobram + ' esperando decisão' : '')
      : 'Pedidos parados por cliente inativo';
    /* Com decisão vencida o botão pulsa de vermelho forte: é o lembrete de
       7 em 7 dias (ou de 24 em 24, perto do faturamento) aparecendo onde
       ele passa todo dia. */
    b.style.background = cobram ? '#b91c1c' : '';
    b.style.color = cobram ? '#fff' : '';
    b.style.borderColor = cobram ? '#b91c1c' : '';
  }

  /* ── o painel ────────────────────────────────────────────────────────
     Saídas, e só estas: liberar o cliente (quando o escritório resolveu e
     o cadastro do EBM ainda não sabe), reenviar o pedido guardado (sem o
     vendedor refazer a sacola), devolver o saldo para a vitrine, aguardar
     ou marcar como resolvido. Quem decide é o Chris — a tela não escolhe
     por ele, nem apaga nada sozinha. */
  function abrir(){
    document.querySelectorAll('[data-modal="barrados"]').forEach(function(e){ e.remove(); });
    var fundo = document.createElement('div');
    fundo.setAttribute('data-modal', 'barrados');
    fundo.style.cssText = 'position:fixed;inset:0;z-index:10000;background:rgba(15,23,42,.45);'
      + 'display:flex;align-items:center;justify-content:center;padding:18px';
    fundo.innerHTML = ''
      + '<div class="brd-modal" style="background:var(--card,#fff);border-radius:16px;'
      +             'max-width:720px;width:100%;max-height:86vh;display:flex;'
      +             'flex-direction:column;box-shadow:0 20px 50px rgba(0,0,0,.3)">'
      +   '<div style="padding:18px 20px 10px">'
      +     '<div style="font-size:15px;font-weight:800;color:var(--text,#0f172a)">'
      +       'Clientes inativos com pedido parado</div>'
      +     '<div style="font-size:12px;color:var(--muted,#64748b);line-height:1.45;margin-top:5px">'
      +       'Três casos na mesma lista: o pedido que a trava recusou na hora do envio; '
      +       'o que já estava na casa quando o cliente ficou inativo; e a linha que saiu '
      +       'da fila por cliente inativo e continua fora depois que o cliente deixou de '
      +       'estar. Nada se apaga sozinho — cada um espera a sua decisão. Aguardando, '
      +       'eu cobro de novo em 7 dias; perto do faturamento, todo dia.</div>'
      +   '</div>'
      +   (DEMO ? '<div style="margin:0 20px 8px;padding:8px 11px;border-radius:10px;'
      +     'background:#fef3c7;color:#92400e;border:.5px solid #fde68a;font-size:11.5px;'
      +     'font-weight:700">Demonstração: dados inventados, com faturamento no futuro. '
      +     'Nada aqui mexe em pedido, cliente ou saldo de verdade.</div>' : '')
      +   '<div id="brdLista" style="padding:4px 20px 6px;overflow:auto;display:flex;'
      +        'flex-direction:column;gap:9px"></div>'
      +   '<div style="padding:12px 20px 18px">'
      +     '<button type="button" id="brdFechar" style="width:100%;border-radius:12px;'
      +       'padding:10px;font-size:13px;font-weight:800;cursor:pointer;min-height:42px;'
      +       'border:1px solid var(--linha,#e2e8f0);background:#fff;color:var(--text,#0f172a)">'
      +       'Fechar</button>'
      +   '</div>'
      + '</div>';
    document.body.appendChild(fundo);
    fundo.addEventListener('click', function(e){ if(e.target === fundo) fundo.remove(); });
    fundo.querySelector('#brdFechar').onclick = function(){ fundo.remove(); };
    pintarLista();
  }

  /* ── quem o Portal avisou ────────────────────────────────────────────
     O vendedor recebe o aviso no celular e, se quiser, marca "ja estou
     resolvendo". Cada uma dessas coisas e uma linha no servidor, e e por
     aqui que o escritorio cobra: "a Fit Store foi avisada ao Jorge em
     05/12, ele disse que estava resolvendo em 08/12, e desde entao nada
     mudou". Nao decide nada - so mostra. */
  /* No arquivo o vendedor e' a CHAVE do grupo, nao um campo do caso; e
     quem esta em semDono nao tem vendedor nenhum (preposto sem codigo).
     O painel precisa dos dois: esses sao os que ninguem vai avisar. */
  function _casosDoAlerta(a){
    if(!a || typeof a !== 'object') return [];
    var fora = [];
    var porVend = a.porVendedor || {};
    Object.keys(porVend).forEach(function(v){
      (porVend[v] || []).forEach(function(x){ fora.push(_comDono(x, v)); });
    });
    (a.semDono || []).forEach(function(x){ fora.push(_comDono(x, null)); });
    return fora.filter(function(c){ return c && c.cod; });
  }
  function _comDono(x, v){
    var o = {};
    for(var k in x){ if(Object.prototype.hasOwnProperty.call(x, k)) o[k] = x[k]; }
    o.vendedor_cod = v;
    return o;
  }

  function ultimoRegistroDe(cod, acao){
    var achado = null;
    for(var i = 0; i < _avisados.registros.length; i++){
      var r = _avisados.registros[i];
      if(!r || String(r.cliente_cod) !== String(cod)) continue;
      if(acao && r.acao !== acao) continue;
      if(!achado || String(r.registrado_em) > String(achado.registrado_em)) achado = r;
    }
    return achado;
  }

  function blocoAvisados(){
    /* TODOS os casos, inclusive os que ninguem avisou ainda e os sem
       vendedor: filtrar pelos que tem registro escondia justamente os
       que precisam de alguem do escritorio. */
    var casos = (_avisados.casos || []).filter(function(c){ return c && c.cod; });
    if(!casos.length) return '';
    var nf = function(n){ return Number(n || 0).toLocaleString('pt-BR'); };
    casos.sort(function(a, b){
      return String((a.prox || {}).data || '9') < String((b.prox || {}).data || '9') ? -1 : 1;
    });
    return ''
      + '<div style="margin-top:14px;padding-top:12px;border-top:1px solid var(--linha,#e2e8f0)">'
      +   '<div style="font-size:12.5px;font-weight:800;color:var(--text,#0f172a)">'
      +     'Avisados com carteira</div>'
      +   '<div style="font-size:11.5px;color:var(--muted,#64748b);line-height:1.45;'
      +        'margin:4px 0 9px">O Portal avisou o vendedor de que o cliente ficou '
      +     'inativo tendo pedido para faturar. Aqui so se acompanha: quem viu, quem '
      +     'disse que esta resolvendo, e desde quando.</div>'
      +   (_avisados.conferencia
            ? '<div style="font-size:11px;color:var(--muted,#64748b);'
              + 'margin:-4px 0 9px">Robo: ' + safeHtml(_avisados.conferencia)
              + '</div>' : '')
      + '</div>'
      + casos.map(function(c){
          var visto = ultimoRegistroDe(c.cod, 'visto');
          var resolv = ultimoRegistroDe(c.cod, 'resolvendo');
          var quem = (resolv && resolv.respondido_por)
                  || (visto && visto.respondido_por)
                  || (c.vendedor_cod ? 'vendedor ' + c.vendedor_cod
                                     : 'sem vendedor — so o escritorio ve');
          var estado = resolv
            ? '<span class="chip-liberado">esta resolvendo desde '
              + _dataBr(String(resolv.registrado_em).slice(0, 10)) + '</span>'
            : visto
            ? '<span class="chip-inativo">avisado em '
              + _dataBr(String(visto.registrado_em || '').slice(0, 10))
              + ', sem resposta</span>'
            : '<span class="chip-espera">' + (c.vendedor_cod
                ? 'ainda nao avisado' : 'sem vendedor: ninguem sera avisado')
              + '</span>';
          var prox = (c.prox && c.prox.data)
            ? 'fatura em ' + _dataBr(c.prox.data) : 'sem data de faturamento';
          return '<div class="brd-aviso">'
            + '<div style="font-weight:800;font-size:12.5px;color:var(--text,#0f172a)">'
            +   safeHtml(c.cod) + ' — ' + safeHtml(c.nome || '(sem nome)')
            +   estado + '</div>'
            + '<div style="font-size:11.5px;color:var(--muted,#64748b);margin-top:3px">'
            +   safeHtml(quem) + ' · ' + nf(c.total) + ' pares · ' + prox + '</div>'
            + '</div>';
        }).join('');
  }

  function pintarLista(){
    var alvo = $('brdLista');
    if(!alvo) return;
    var nf = function(n){ return Number(n || 0).toLocaleString('pt-BR'); };
    var lista = itens();
    if(!lista.length){
      alvo.innerHTML = '<div style="font-size:12.5px;color:var(--muted,#64748b);padding:8px 0">'
        + 'Nenhum pedido parado por cliente inativo.</div>' + blocoAvisados();
      return;
    }
    alvo.innerHTML = lista.map(function(it){
      var barrado = clienteBarrado(it.cod);
      var cobra = cobraDecisao(it);
      /* O prazo em palavras: o número de dias sozinho não diz se é urgente. */
      var prazo = it.prevFat === '' ? 'sem data de faturamento no lote'
        : it.dias < 0 ? 'faturamento era ' + _dataBr(it.prevFat) + ' — passou há ' + (-it.dias) + ' dias'
        : it.dias <= PERTO_DO_FAT ? 'fatura em ' + _dataBr(it.prevFat) + ' — faltam ' + it.dias + ' dias'
        : 'fatura em ' + _dataBr(it.prevFat);
      var corPrazo = it.prevFat === '' ? 'var(--muted,#64748b)'
        : it.dias <= PERTO_DO_FAT ? '#b91c1c' : 'var(--muted,#64748b)';
      var dec = it.decisao;
      var estado = !dec ? '<span class="chip-inativo">'
          + (it.tipo === 'voltar' ? 'pode voltar' : 'sem decisão') + '</span>'
        : dec.estado === 'aguardando'
          ? '<span class="' + (cobra ? 'chip-inativo' : 'chip-liberado') + '">'
            + (cobra ? 'cobrando de novo' : 'aguardando até ' + _dataBr(dec.proximoLembrete))
            + '</span>'
        : dec.estado === 'devolvido' ? '<span class="chip-liberado">saldo devolvido</span>' : '';
      return '<div class="brd-item" data-id="' + safeHtml(it.id) + '" data-tipo="' + it.tipo + '"'
        + ' style="' + (cobra ? 'border-color:#fecaca;background:#fef2f2' : '') + '">'
        + '<div style="font-weight:800;font-size:12.5px;color:var(--text,#0f172a)">'
        /* Pedido antigo as vezes veio sem o nome do cliente, e quem saiu do
           cadastro do EBM nao tem de onde buscar. Nesse caso o codigo vale
           por nome, e o vendedor na linha de baixo diz a quem perguntar. */
        +   safeHtml(it.cod || '—')
        +   (it.nome ? ' — ' + safeHtml(it.nome)
                     : ' <span style="font-weight:600;color:var(--muted,#64748b)">'
                       + '(sem nome no cadastro)</span>')
        +   chipCliente(it.cod) + estado + '</div>'
        + '<div style="font-size:11px;color:var(--muted,#64748b);margin-top:3px">'
        +   safeHtml(it.vendedor) + ' · ' + safeHtml(it.id) + ' · ' + nf(it.caixas) + ' '
        +   (it.caixas === 1 ? 'caixa' : 'caixas') + ' · ' + nf(it.pares) + ' pares</div>'
        + (it.produto ? '<div style="font-size:11px;color:var(--text,#0f172a);margin-top:2px">'
            + safeHtml(it.produto) + '</div>' : '')
        + '<div style="font-size:11px;font-weight:700;color:' + corPrazo + ';margin-top:2px">'
        +   prazo + '</div>'
        + '<div style="font-size:10.5px;color:var(--muted,#64748b);margin-top:2px">'
        +   (it.tipo === 'barrado'
              ? 'O vendedor tentou enviar e a trava recusou — este pedido não existe na fila.'
            : it.tipo === 'voltar'
              ? (it.linhas === 1 ? '1 linha deste pedido continua' : it.linhas + ' linhas deste pedido continuam')
                + ' fora da fila por cliente inativo, e o cliente '
                + (it.caso === 'ativo' ? 'voltou a ser ativo.'
                                       : 'não está mais no cadastro do EBM.')
                + ' Enquanto não voltarem, estes pares não são digitados.'
              : 'Pedido já na casa; o cliente ficou inativo depois. As linhas dele saem da fila sozinhas.')
        + '</div>'
        + '<div class="brd-acoes">'
        + (barrado && it.tipo !== 'voltar' ? '<button type="button" data-acao="liberar"'
            + ' title="Deixa este cliente enviar até o robô publicar o cadastro de amanhã"'
            + '>Liberar</button>' : '')
        + (it.tipo === 'voltar'
            ? '<button type="button" data-acao="voltar" class="forte"'
              + ' title="Devolve estas linhas para a fila de desmembramento,'
              + ' do jeito que estavam antes">Voltar para a fila</button>'
          : it.tipo === 'barrado'
            ? '<button type="button" data-acao="reenviar" class="forte"'
              + (barrado ? ' disabled style="opacity:.45;cursor:not-allowed"' : '')
              + ' title="' + (barrado ? 'Libere o cliente antes de reenviar'
                                      : 'Manda este pedido para a fila, sem o vendedor refazer')
              + '">Reenviar</button>'
            : '<button type="button" data-acao="devolver" class="solta"'
              + ' title="Cancela o pedido e devolve os pares para a vitrine">'
              + 'Devolver</button>')
        + '<button type="button" data-acao="aguardar" title="'
        +   (it.dias !== null && it.dias <= PERTO_DO_FAT
              ? 'Perto do faturamento: eu cobro de novo amanhã'
              : 'Eu cobro de novo em 7 dias')
        +   '">Aguardar</button>'
        + '<button type="button" data-acao="resolvido"'
        +   ' title="Sai da lista: o caso foi resolvido por fora">Resolvido</button>'
        + '</div>'
        + '</div>';
    }).join('') + blocoAvisados();
    alvo.querySelectorAll('[data-acao]').forEach(function(b){
      b.onclick = function(){ acao(b); };
    });
  }

  async function acao(botao){
    var item = botao.closest('.brd-item');
    var id = item && item.dataset.id;
    var tipo = item && item.dataset.tipo;
    var qual = botao.dataset.acao;
    if(!id || botao.disabled) return;
    var it = itens().find(function(x){ return x.id === id; });
    if(!it) return;

    /* Devolver o saldo cancela o pedido de alguém: pede o segundo clique,
       no próprio botão. Nada de confirm() do navegador. */
    if((qual === 'devolver' || qual === 'voltar') && botao.dataset.armado !== '1'){
      botao.dataset.armado = '1';
      var antes = botao.textContent;
      botao.textContent = 'Confirmar?';
      setTimeout(function(){
        if(botao.dataset.armado === '1'){
          botao.dataset.armado = ''; botao.textContent = antes;
        }
      }, 4000);
      return;
    }

    var rotulo = botao.textContent;
    botao.disabled = true; botao.textContent = '…';
    var erro = function(e){
      botao.disabled = false; botao.textContent = rotulo;
      aviso('Não deu certo: ' + (e.message || e), 'error');
    };

    /* Demonstração: a decisão acontece só aqui dentro. Nenhum pedido é
       cancelado, nenhum cliente é liberado, nada vai para o servidor. */
    if(DEMO){
      var alvoDemo = _demoItens().concat(_demoVoltas())
        .find(function(x){ return x.id === id; });
      if(alvoDemo){
        if(qual === 'aguardar'){
          var proxDemo = proximoLembrete(alvoDemo.prevFat);
          alvoDemo.decisao = { estado:'aguardando', proximoLembrete:proxDemo };
          aviso('Combinado. Eu cobro de novo em ' + _dataBr(proxDemo) + '. (demonstração)', 'info');
        }else if(qual === 'devolver'){
          alvoDemo.decisao = { estado:'devolvido', proximoLembrete:'' };
          aviso(alvoDemo.pares + ' pares voltariam para a vitrine. (demonstração)', 'success');
        }else if(qual === 'resolvido'){
          alvoDemo.decisao = { estado:'resolvido', proximoLembrete:'' };
          aviso('Marcado como resolvido. (demonstração)', 'info');
        }else if(qual === 'liberar'){
          _libValendo.add(alvoDemo.cod);
          aviso('Cliente ' + alvoDemo.cod + ' liberado. (demonstração)', 'success');
        }else if(qual === 'reenviar'){
          _demoCache = _demoItens().filter(function(x){ return x.id !== id; });
          aviso('Pedido reenviado. (demonstração)', 'success');
        }else if(qual === 'voltar'){
          _demoCacheVolta = _demoVoltas().filter(function(x){ return x.id !== id; });
          aviso(alvoDemo.linhas + ' linhas voltariam para a fila. (demonstração)', 'success');
        }
      }
      botao.disabled = false; botao.textContent = rotulo;
      pintarBotao(); pintarLista();
      return;
    }

    try{
      if(qual === 'liberar'){
        var rl = await _patchWorker({ action:'liberarCliente', codigo:it.cod,
          nome:it.nome, por:'admin' });
        if(!rl.ok || !(rl.j && rl.j.success))
          throw new Error((rl.j && rl.j.error) || ('HTTP ' + rl.status));
        _libValendo.add(it.cod);
        aviso('Cliente ' + it.cod + ' liberado até o robô publicar o cadastro de amanhã.', 'success');

      }else if(qual === 'reenviar'){
        var rr = await _patchWorker({ action:'reenviarPedidoBloqueado', id:id });
        if(!rr.ok || !(rr.j && rr.j.success))
          throw new Error((rr.j && rr.j.error) || ('HTTP ' + rr.status));
        _barrados = _barrados.filter(function(x){ return String(x.id || '') !== id; });
        aviso('Pedido reenviado. Ele já está na fila.', 'success');

      }else if(qual === 'voltar'){
        /* Devolve as linhas para a fila, do jeito que estavam. Nao mexe em
           "Desmembrado" nem em "fora da fila" escrito por outro motivo. */
        var rv = await _patchWorker({ action:'devolverLinhasAFila', pedido:id,
          por:'admin' });
        if(!rv.ok || !(rv.j && rv.j.success))
          throw new Error((rv.j && rv.j.error) || ('HTTP ' + rv.status));
        var n = Number(rv.j.total || 0);
        /* Apaga a marca tambem no mapa que a tela tem em maos, senao o item
           continua na lista ate alguem recarregar a pagina. */
        var mapa = marcas();
        for(var lote in mapa){
          var linhas = mapa[lote];
          if(!linhas || typeof linhas !== 'object') continue;
          for(var chave in linhas){
            if(String(chave).split('||')[0] !== id) continue;
            var mk = String(linhas[chave] || '').toLowerCase();
            if(mk.indexOf('fora da fila') === 0 && mk.indexOf('inativo') >= 0)
              delete linhas[chave];
          }
        }
        delete _decisoes[chaveDecisao('voltar', id)];
        aviso(n + (n === 1 ? ' linha voltou' : ' linhas voltaram') + ' para a fila.',
              'success');

      }else if(qual === 'aguardar'){
        var prox = proximoLembrete(it.prevFat);
        var ra = await _patchWorker({ action:'decidirInativo',
          id: chaveDecisao(it.tipo, id), estado:'aguardando',
          proximoLembrete:prox, cliente:it.cod, por:'admin' });
        if(!ra.ok || !(ra.j && ra.j.success))
          throw new Error((ra.j && ra.j.error) || ('HTTP ' + ra.status));
        _decisoes[chaveDecisao(it.tipo, id)] = ra.j.item;
        aviso('Combinado. Eu cobro de novo em ' + _dataBr(prox) + '.', 'info');

      }else if(qual === 'devolver'){
        /* Devolver o saldo é cancelar o pedido: é o cancelamento que solta
           os pares na vitrine (status fora de RESERVA_STATUS). */
        var marca = 'evt_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
        var ev = {
          id: marca, eventId: marca,
          at: new Date().toISOString(), action:'status_changed',
          label:'Cancelado — cliente inativo', statusTo:'Cancelado',
          clientCode: it.cod,
          notes:'Saldo devolvido à vitrine pelo admin: cliente inativo no EBM.'
        };
        var rp = await fetch(CFG.worker, { method:'PUT',
          headers:{ 'Content-Type':'application/json' },
          body: JSON.stringify({ action:'updateOrders', updates:[
            { id:id, campos:{ status:'Cancelado' }, historyAppend: ev }] }) });
        var jp = await rp.json().catch(function(){ return null; });
        if(!rp.ok || !(jp && jp.success))
          throw new Error((jp && jp.error) || ('HTTP ' + rp.status));
        await _patchWorker({ action:'decidirInativo', id:id, estado:'devolvido',
          cliente:it.cod, por:'admin', nota:'saldo devolvido à vitrine' });
        var alvoPed = pedidos().find(function(p){ return String(p.id || '') === id; });
        if(alvoPed) alvoPed.status = 'Cancelado';
        aviso(it.pares + ' pares voltaram para a vitrine.', 'success');

      }else if(qual === 'resolvido'){
        var rs = await _patchWorker({ action:'decidirInativo',
          id: chaveDecisao(it.tipo, id), estado:'resolvido',
          cliente:it.cod, por:'admin' });
        if(!rs.ok || !(rs.j && rs.j.success))
          throw new Error((rs.j && rs.j.error) || ('HTTP ' + rs.status));
        _decisoes[chaveDecisao(it.tipo, id)] = rs.j.item;
        /* No barrado, resolvido também tira da lista guardada — o registro
           de que ele existiu fica no histórico do arquivo, não na fila do
           dia. */
        if(tipo === 'barrado'){
          await _patchWorker({ action:'descartarPedidoBloqueado', id:id });
          _barrados = _barrados.filter(function(x){ return String(x.id || '') !== id; });
        }
        aviso('Marcado como resolvido.', 'info');
      }
    }catch(e){ return erro(e); }

    pintarBotao();
    pintarLista();
    if(typeof CFG.aoMudar === 'function') CFG.aoMudar();
  }

  /* ── o CSS, uma vez só ───────────────────────────────────────────── */
  var CSS = ''
    + '.chip-inativo,.chip-liberado,.chip-espera{display:inline-flex;align-items:center;gap:4px;'
    +   'margin-left:6px;padding:1px 7px;border-radius:999px;font-size:9.5px;'
    +   'font-weight:800;letter-spacing:.3px;text-transform:uppercase;vertical-align:middle}'
    + '.chip-inativo{background:#fee2e2;color:#b91c1c;border:.5px solid #fecaca}'
    + '.chip-liberado{background:#e2e8f0;color:#475569;border:.5px solid #cbd5e1}'
    + '.chip-espera{background:#fef3c7;color:#b45309;border:.5px solid #fde68a}'
    + '.btn-barrados{display:none;align-items:center;gap:7px;border-radius:999px;'
    +   'border:1px solid #fecaca;background:#fee2e2;color:#b91c1c;padding:7px 13px;'
    +   'font-size:11.5px;font-weight:800;cursor:pointer;min-height:36px;white-space:nowrap}'
    + '.btn-barrados.tem{display:inline-flex}'
    + '.btn-barrados:hover{background:#fecaca}'
    + '.brd-item{border:1px solid var(--linha,#e2e8f0);border-radius:12px;padding:10px 12px}'
    + '.brd-aviso{border:1px solid var(--linha,#e2e8f0);border-radius:12px;'
    +   'padding:9px 12px;background:var(--card,#fff)}'
    + '.brd-acoes{display:flex;gap:7px;margin-top:9px;overflow-x:auto;padding-bottom:2px;'
    +   '-webkit-overflow-scrolling:touch;scrollbar-width:none}'
    + '.brd-acoes::-webkit-scrollbar{display:none}'
    + '.brd-acoes button{flex:1 1 0;min-width:84px;border-radius:999px;padding:6px 10px;'
    +   'font-size:11px;font-weight:800;cursor:pointer;min-height:34px;'
    +   'border:1px solid var(--linha,#e2e8f0);background:#fff;color:var(--text,#0f172a)}'
    + '@media (max-width:560px){.brd-acoes button{flex:0 0 auto}}'
    + '.brd-acoes button.forte{background:#166534;border-color:#166534;color:#fff}'
    + '.brd-acoes button.solta{background:#fff7ed;border-color:#fdba74;color:#c2410c}';

  function injetarCss(){
    if($('cssInativos')) return;
    var st = document.createElement('style');
    st.id = 'cssInativos';
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  /* ── instalar ────────────────────────────────────────────────────── */
  var _instalado = false;

  function instalar(opcoes){
    Object.assign(CFG, opcoes || {});
    injetarCss();
    /* Um clique só, delegado: o botão pode nascer depois, quando a tela
       monta a barra do topo. Instalar duas vezes não cria dois ouvintes. */
    if(!_instalado){
      _instalado = true;
      document.addEventListener('click', function(e){
        if(e.target.closest && e.target.closest('#btnBarrados')){
          e.preventDefault();
          abrir();
        }
      });
    }
    pintarBotao();
    return carregar();
  }

  return {
    instalar: instalar,
    carregar: carregar,
    definirPedidos: function(arr){ _pedidosLocal = Array.isArray(arr) ? arr : []; },
    clienteInativo: clienteInativo,
    clienteBarrado: clienteBarrado,
    chipCliente: chipCliente,
    codDoCliente: codDoCliente,
    pintarBotao: pintarBotao,
    abrir: abrir,
    /* exposta para o teste automatizado tocar os botoes sem navegador */
    acao: acao,
    itens: itens,
    cobraDecisao: cobraDecisao,
    demo: DEMO,
    PERTO_DO_FAT: PERTO_DO_FAT
  };
})();
