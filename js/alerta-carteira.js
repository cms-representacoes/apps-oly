/* ═══ CLIENTE INATIVO COM PEDIDO PARA FATURAR ═══════════════════════════
   O vendedor abre o Portal e descobre, com antecedência, que um cliente
   dele caiu no EBM tendo pedido que ainda vai faturar. Cliente inativo
   não fatura: hoje o escritório descobre isso quando o faturamento
   falha, tarde demais. Este aviso existe para comprar tempo.

   Desenho aprovado em 05/12/2026:
     docs/2026-12-05-alerta-inativo-com-carteira-design.md

   - os casos vêm PRONTOS do robô CMS_CLIENTES (data/clientes-ebm.json,
     chave alertaCarteira), separados por vendedor: a tela não cruza
     nada. Cruzar no navegador custaria 2,7 MB por vendedor por sessão;
   - cada vez que o vendedor vê, e cada "já estou resolvendo", é uma
     linha nova no servidor. Nada se edita nem se apaga;
   - volta de 7 em 7 dias; de 2 em 2 quando o faturamento estiver a 15
     dias ou menos. O relógio é por CLIENTE, não por vendedor;
   - a CMS e o DEV não recebem o aviso de abertura: acompanham pelo
     painel de inativos, onde o escritório já decide o que fazer;
   - no ambiente local (localhost/127.0.0.1) lê o arquivo da pasta e
     guarda os registros só neste aparelho, para testar sem gravar;
   - NÃO trava o Portal e nunca impede um pedido. Ele avisa.

   Uso: AlertaCarteira.entrar({ worker, dados, sessao, souCms,
                                meuCodigo, abertura }) a cada login;
        AlertaCarteira.sair() no logout;
        AlertaCarteira.pronto() devolve uma Promise que resolve quando o
        aviso fechou (ou na hora, se não havia o que mostrar) — é por
        ela que a enquete de clientes sem compra espera a vez. */
(function(){
  'use strict';

  const CHAVE_LOCAL = 'cms.alertacarteira.local';   // registros deste aparelho
  const CHAVE_FILA = 'cms.alertacarteira.fila';     // o que o servidor ainda não confirmou
  const PASSO_LONGE = 7;      // dias entre um aviso e outro
  const PASSO_PERTO = 2;      // quando o faturamento está chegando
  const PERTO_DO_FAT = 15;    // "perto" é isto, em dias
  const TETO_DA_ESPERA = 12000;  // a enquete nunca espera mais que isto

  const S = {
    o: null, local: false, ativo: false, casos: [], reg: [],
    // casos = tudo que veio do servidor; mostrando = o que entrou NESTE
    // aviso (os que estao na vez da cadencia). S.atual e indice de
    // MOSTRANDO: ler o cartao pela outra lista abria outro cliente.
    mostrando: [], alertou: null, atual: null, montado: false,
    perdeuAVez: false
  };

  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g,
    c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  const nf = n => Number(n || 0).toLocaleString('pt-BR');
  const dd = n => String(n).padStart(2, '0');

  /* ── datas ──────────────────────────────────────────────────────────
     Tudo em data local, nunca em UTC: "faltam 15 dias" errado por causa
     de fuso faria o aviso mudar de cadência no dia errado. */
  function doIso(iso){
    const p = String(iso || '').slice(0, 10).split('-');
    if(p.length !== 3) return null;
    const d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
    return isNaN(d.getTime()) ? null : d;
  }
  const hoje = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); };
  const emDias = (a, b) => Math.round((b - a) / 86400000);
  /* O dia (local) em que um registro foi feito. Tem de ser o dia, nao o
     instante: "visto ha 7 dias as 23:59" sao sete dias, mesmo que o
     relogio marque 6 x 24h e meia - senao o aviso volta um dia tarde,
     e o tarde dele e justamente o dia do faturamento. */
  function diaLocal(iso){
    const d = new Date(iso);
    return isNaN(d.getTime()) ? null
      : new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }
  const diaMesDe = d => d ? dd(d.getDate()) + '/' + dd(d.getMonth() + 1) : '';
  function dataBr(iso){
    const d = doIso(iso);
    return d ? dd(d.getDate()) + '/' + dd(d.getMonth() + 1) + '/' + d.getFullYear() : '';
  }
  function diaMes(iso){
    const d = doIso(iso);
    return d ? dd(d.getDate()) + '/' + dd(d.getMonth() + 1) : '';
  }
  const mesAno = iso => {
    const d = doIso(iso);
    if(!d) return '';
    const m = ['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'];
    return m[d.getMonth()] + '/' + String(d.getFullYear()).slice(2);
  };

  /* ── dados ─────────────────────────────────────────────────────────── */
  async function comPrazo(promessa, ms){
    let t;
    try{
      return await Promise.race([promessa,
        new Promise((_, rej) => { t = setTimeout(() => rej(new Error('demorou demais')), ms); })]);
    }finally{ clearTimeout(t); }
  }
  function registrosLocais(){
    try{ const v = JSON.parse(localStorage.getItem(CHAVE_LOCAL) || '[]'); return Array.isArray(v) ? v : []; }
    catch(_){ return []; }
  }
  function gravarLocais(l){ try{ localStorage.setItem(CHAVE_LOCAL, JSON.stringify(l.slice(-400))); }catch(_){} }
  function filaLer(){
    try{ const v = JSON.parse(localStorage.getItem(CHAVE_FILA) || '[]'); return Array.isArray(v) ? v : []; }
    catch(_){ return []; }
  }
  function filaGravar(f){ try{ localStorage.setItem(CHAVE_FILA, JSON.stringify(f.slice(-200))); }catch(_){} }

  async function carregar(){
    let casos = [], reg = [];
    if(S.local){
      try{
        const r = await fetch(S.o.dados + 'clientes-ebm.json', { cache:'no-cache' });
        if(r.ok){
          const j = await r.json();
          const a = (j && j.alertaCarteira) || {};
          const porVend = a.porVendedor || {};
          casos = (porVend[String(S.o.meuCodigo)] || []).slice();
        }
      }catch(_){ /* sem o arquivo o aviso simplesmente não aparece */ }
      reg = registrosLocais();
    }else{
      try{
        const r = await comPrazo(fetch(S.o.worker, { method:'PATCH',
          headers:{ 'Content-Type':'application/json' },
          body: JSON.stringify({ action:'getAlertaCarteira',
                                 vendedor: String(S.o.meuCodigo || '') }) }), 8000);
        if(r.ok){
          const j = await r.json();
          casos = Array.isArray(j.casos) ? j.casos : [];
          reg = Array.isArray(j.registros) ? j.registros : [];
        }
      }catch(_){ /* sem rede, o aviso não aparece — nunca trava o Portal */ }
      // o que este aparelho registrou e o servidor ainda não confirmou
      reg = reg.concat(registrosLocais().filter(
        x => !reg.some(y => y && y.id_origem === x.id_origem)));
    }
    // semente nunca chega aqui, mas se chegar não vira aviso
    S.casos = casos.filter(c => c && c.cod && !c.semente);
    S.reg = reg;
  }

  /* ── a cadência ────────────────────────────────────────────────────── */
  function ultimoRegistro(cod){
    let achado = null;
    for(const r of S.reg){
      if(!r || String(r.cliente_cod) !== String(cod)) continue;
      if(!achado || String(r.registrado_em) > String(achado.registrado_em)) achado = r;
    }
    return achado;
  }
  function diasDoProximo(c){
    const d = doIso(c && c.prox && c.prox.data);
    return d ? emDias(hoje(), d) : null;
  }
  function passoDe(c){
    const dias = diasDoProximo(c);
    return (dias !== null && dias <= PERTO_DO_FAT) ? PASSO_PERTO : PASSO_LONGE;
  }
  /* Quem já disse "estou resolvendo" ganha 7 dias de silêncio mesmo na
     janela de 2 — sem isso o botão não serviria para nada justamente
     quando mais aperta. */
  function devido(c){
    const r = ultimoRegistro(c.cod);
    if(!r || !r.registrado_em) return true;
    const quando = diaLocal(r.registrado_em);
    if(!quando) return true;
    const passados = emDias(quando, hoje());
    const passo = r.acao === 'resolvendo' ? PASSO_LONGE : passoDe(c);
    return passados >= passo;
  }
  function devidos(){ return S.casos.filter(devido); }

  /* ── o que o vendedor lê ───────────────────────────────────────────── */
  function idade(c){
    const d = doIso(c.desde);
    if(!d){
      const v = diaMes(c.vistoEm);
      return v ? 'Visto inativo em <b>' + v + '</b>' : 'Cliente inativo no EBM';
    }
    const n = emDias(d, hoje());
    if(n <= 0) return 'Ficou inativo <b>hoje</b>';
    if(n === 1) return 'Inativo <b>desde ontem</b>';
    return 'Inativo há <b>' + n + ' dias</b>';
  }
  function jaViu(c){
    const r = ultimoRegistro(c.cod);
    return r ? diaMesDe(diaLocal(r.registrado_em)) : '';
  }
  function prazoDoProximo(c){
    const dias = diasDoProximo(c);
    if(dias === null) return '';
    if(dias < 0) return '(venceu há ' + (-dias) + ' dias)';
    if(dias === 0) return '(é hoje)';
    if(dias === 1) return '(amanhã)';
    return '(em ' + dias + ' dias)';
  }
  function fontes(c){
    const p = (c && c.pares) || {};
    const t = [];
    if(p.ebm) t.push(nf(p.ebm) + ' no EBM');
    if(p.gtm) t.push(nf(p.gtm) + ' do GTM');
    if(p.repasse) t.push(nf(p.repasse) + ' de repasse');
    return t.length > 1 ? t.join(' · ') : '';
  }

  function cartaoDe(c){
    const visto = jaViu(c);
    const entregas = (c.entregas || []).filter(e => e && e.pares > 0).slice(1, 7);
    const resumo = entregas.length
      ? (c.entregas.length + ' entregas · '
         + entregas.map(e => '<span>' + mesAno(e.data) + ' ' + nf(e.pares) + '</span>').join(' · '))
      : '';
    return ''
      + '<span class="ac-selo">● ' + (visto ? 'continua inativo' : 'cliente inativo') + '</span>'
      + '<h3 id="acTit">' + esc(c.nome || c.cod) + '</h3>'
      + '<p class="ac-quando">' + idade(c) + ' · código ' + esc(c.cod)
      + (visto ? ' · você viu este aviso em ' + visto : '') + '</p>'
      + '<div class="ac-cart">'
      +   '<div class="ac-l1"><span class="ac-n">' + nf(c.total) + '</span>'
      +     '<span class="ac-r">pares ' + (visto ? 'parados' : 'em carteira') + '</span></div>'
      +   (c.prox ? '<div class="ac-prox">Próximo faturamento: <b>'
      +     dataBr(c.prox.data) + '</b>' + (c.prox.pares ? ' · ' + nf(c.prox.pares) + ' pares' : '')
      +     ' <span class="ac-dias">' + prazoDoProximo(c) + '</span></div>' : '')
      +   (fontes(c) ? '<div class="ac-fontes">' + fontes(c) + '</div>' : '')
      +   (resumo ? '<div class="ac-entregas">' + resumo + '</div>' : '')
      + '</div>'
      + '<p class="ac-reta">Enquanto estiver inativo, <b>esse pedido não fatura</b>. '
      + 'Dá tempo de resolver — fale com o cliente e avise o escritório.</p>';
  }

  function listaDe(lista){
    return ''
      + '<div class="ac-num">' + nf(lista.length) + '</div>'
      + '<h3 id="acTit" class="ac-centro">clientes inativos com pedido para faturar</h3>'
      + '<p class="ac-quando ac-centro">Nenhum deles fatura enquanto estiver assim</p>'
      + '<div class="ac-lista">'
      + lista.map((c, i) => ''
        + '<button type="button" class="ac-cli" data-i="' + i + '">'
        +   '<span class="ac-ic">!</span>'
        +   '<span class="ac-tx"><span class="ac-nm">' + esc(c.nome || c.cod) + '</span>'
        +     '<span class="ac-de">' + idade(c).replace(/<\/?b>/g, '')
        +       (c.prox ? ' · fatura ' + diaMes(c.prox.data) : '') + '</span></span>'
        +   '<span class="ac-pr"><b>' + nf(c.total) + '</b><span>pares</span></span>'
        + '</button>').join('')
      + '</div>';
  }

  function recadoDe(c){
    const quem = String((S.o && S.o.sessao && S.o.sessao.nome) || '').trim();
    return 'Cliente inativo com pedido para faturar\n\n'
      + (c.nome || c.cod) + ' (código ' + c.cod + ')\n'
      + nf(c.total) + ' pares em carteira\n'
      + (c.prox ? 'Próximo faturamento: ' + dataBr(c.prox.data)
                  + (c.prox.pares ? ' (' + nf(c.prox.pares) + ' pares)' : '') + '\n' : '')
      + (c.desde ? 'Inativo desde ' + dataBr(c.desde) + '\n' : '')
      + '\nEnquanto o cliente estiver inativo no EBM, esse pedido não fatura.\n'
      + 'Pode verificar o que falta para reativar?'
      + (quem ? '\n\n— ' + quem : '');
  }

  /* ── o registro ────────────────────────────────────────────────────── */
  function novoId(){
    try{ if(crypto && crypto.randomUUID) return crypto.randomUUID(); }catch(_){}
    return 'r' + Date.now() + Math.random().toString(16).slice(2, 8);
  }
  /* O registro entra no aparelho PRIMEIRO e vai para o servidor depois:
     se a gravação falhar, o relógio já andou e o vendedor não é cobrado
     duas vezes pelo mesmo aviso. A fila reenvia na próxima abertura. */
  function registrar(c, acao){
    const linha = {
      id_origem: novoId(), cliente_cod: String(c.cod),
      cliente_nome: c.nome || '', vendedor_cod: String(S.o.meuCodigo || ''),
      respondido_por: String((S.o.sessao && S.o.sessao.nome) || '').trim(),
      acao: acao, registrado_em: new Date().toISOString(), prov: true
    };
    const locais = registrosLocais(); locais.push(linha); gravarLocais(locais);
    S.reg = S.reg.concat([linha]);
    if(S.local) return;
    const fila = filaLer();
    fila.push({ id: linha.id_origem, corpo: {
      action: 'responderAlertaCarteira', cliente_cod: linha.cliente_cod,
      acao: acao, respondido_por: linha.respondido_por } });
    filaGravar(fila);
    drenar();
  }
  /* A fila sai UMA LINHA POR VEZ. Em paralelo, três avisos vistos no
     mesmo login viram três gravações simultâneas no mesmo arquivo do
     GitHub: elas brigam pelo mesmo SHA e a última apaga as outras duas.
     O vendedor veria o aviso de novo amanhã por uma linha perdida. */
  let _drenando = false, _reDrenar = null;
  async function drenar(){
    if(S.local || _drenando) return;
    _drenando = true;
    try{
      for(;;){
        const fila = filaLer();
        if(!fila.length) return;
        const item = fila[0];
        try{
          const r = await comPrazo(fetch(S.o.worker, { method:'PATCH',
            headers:{ 'Content-Type':'application/json' },
            body: JSON.stringify(item.corpo) }), 20000);
          // 400 = o servidor recusou de verdade (cliente saiu do aviso):
          // insistir não resolve, e o registro local já segurou o relógio
          if(!(r.ok || r.status === 400)) throw new Error('HTTP ' + r.status);
        }catch(_){
          clearTimeout(_reDrenar);
          _reDrenar = setTimeout(drenar, 20000);
          return;
        }
        filaGravar(filaLer().filter(x => x && x.id !== item.id));
      }
    }finally{ _drenando = false; }
  }
  function reenviarFila(){
    if(S.local || !S.ativo) return;
    drenar();
  }

  /* ── a tela ────────────────────────────────────────────────────────── */
  function montarDom(){
    const d = document.createElement('div');
    d.innerHTML = ''
      + '<div class="ac-bg" id="acAlerta" hidden>'
      +   '<div class="ac-carta" role="alertdialog" aria-modal="true" aria-labelledby="acTit">'
      +     '<div id="acCorpo"></div>'
      +     '<button type="button" class="ac-bt pri" id="acCopiar">Copiar recado para o escritório</button>'
      +     '<button type="button" class="ac-bt pri" id="acIr" hidden>Ver um por um</button>'
      +     '<button type="button" class="ac-bt sec" id="acResolvendo" hidden>Já estou resolvendo</button>'
      +     '<button type="button" class="ac-bt sec" id="acVoltar" hidden>‹ Voltar para a lista</button>'
      +     '<button type="button" class="ac-bt sec" id="acDepois">Lembrar depois</button>'
      +   '</div>'
      + '</div>'
      + '<div class="ac-toast" id="acToast" role="status" aria-live="polite"></div>';
    while(d.firstChild) document.body.appendChild(d.firstChild);

    $('acDepois').onclick = () => fechar('Combinado: lembramos daqui a alguns dias.');
    $('acIr').onclick = () => { S.atual = 0; pintar(); };
    $('acVoltar').onclick = () => { S.atual = null; pintar(); };
    $('acResolvendo').onclick = () => {
      const c = naTela();
      if(c) registrar(c, 'resolvendo');
      fechar('Anotado. Este cliente para de aparecer por uma semana.');
    };
    $('acCopiar').onclick = () => {
      const c = naTela();
      if(!c) return;
      const txt = recadoDe(c);
      const ok = () => toast('Recado copiado. Mande para o escritório.');
      const ruim = () => toast('Não deu para copiar aqui.');
      try{
        if(navigator.clipboard && navigator.clipboard.writeText){
          navigator.clipboard.writeText(txt).then(ok, ruim);
        }else ruim();
      }catch(_){ ruim(); }
    };
    document.addEventListener('keydown', e => {
      if(e.key === 'Escape' && !$('acAlerta').hidden) fechar('');
    });
    $('acAlerta').addEventListener('click', e => {
      const b = e.target.closest && e.target.closest('.ac-cli');
      if(b){ S.atual = Number(b.getAttribute('data-i')) || 0; pintar(); }
    });
  }

  /* O cliente que está na tela agora - um só, ou o escolhido na lista. */
  function naTela(){
    const lista = S.mostrando || [];
    return (S.atual !== null && lista[S.atual]) || null;
  }
  function pintar(){
    const lista = S.mostrando || [];
    const um = naTela();
    $('acCorpo').innerHTML = um ? cartaoDe(um) : listaDe(lista);
    const voltando = um ? !!jaViu(um) : false;
    $('acCopiar').hidden = !um;
    $('acIr').hidden = !!um;
    $('acResolvendo').hidden = !(um && voltando);
    // de um cartão aberto a partir da lista sempre se volta para ela
    $('acVoltar').hidden = !(um && lista.length > 1);
    $('acDepois').hidden = !!(um && voltando);
  }

  let _soltar = null, _espera = null, _tetoT = null;
  /* O teto existe para a enquete nunca ficar presa se a carga ou a
     abertura travar. Ele cobre SÓ esse trecho: com o aviso já aberto,
     quem solta a enquete é o fechamento do aviso - senão a enquete abre
     em cima dele e o vendedor lê duas coisas ao mesmo tempo. E se o teto
     estourou antes do aviso aparecer, o aviso perdeu a vez: fica para o
     próximo login, sem gastar a cadência. */
  function novaEspera(){
    _espera = new Promise(r => { _soltar = r; });
    S.perdeuAVez = false;
    clearTimeout(_tetoT);
    _tetoT = setTimeout(() => { S.perdeuAVez = true; soltar(); }, TETO_DA_ESPERA);
  }
  function soltar(){
    clearTimeout(_tetoT);
    if(_soltar){ const f = _soltar; _soltar = null; f(); }
  }
  function pronto(){ return _espera || Promise.resolve(); }

  function travar(aberto){
    document.body.style.overflow = aberto ? 'hidden' : '';
  }
  function fechar(msg){
    $('acAlerta').hidden = true;
    travar(false);
    if(msg) toast(msg);
    soltar();
  }

  let _toastT = null;
  function toast(html){
    const t = $('acToast');
    if(!t) return;
    t.innerHTML = html;
    t.classList.add('on');
    clearTimeout(_toastT);
    _toastT = setTimeout(() => t.classList.remove('on'), 2600);
  }

  /* ── abertura ──────────────────────────────────────────────────────── */
  function quandoAberturaSair(fn){
    const sp = S.o.abertura ? document.getElementById(S.o.abertura) : null;
    if(!sp || sp.hidden) return setTimeout(fn, 400);
    const ob = new MutationObserver(() => { if(sp.hidden){ ob.disconnect(); setTimeout(fn, 300); } });
    ob.observe(sp, { attributes:true, attributeFilter:['hidden'] });
  }
  function talvezAlertar(){
    // a CMS e o DEV acompanham pelo painel de inativos: sem aviso de abertura
    if(!S.ativo || S.o.souCms){ return soltar(); }
    if(S.alertou === S.o.meuCodigo){ return soltar(); }
    if(S.perdeuAVez){ return soltar(); }
    const lista = devidos();
    if(!lista.length){ return soltar(); }
    clearTimeout(_tetoT);
    S.alertou = S.o.meuCodigo;
    S.mostrando = lista;
    S.atual = lista.length === 1 ? 0 : null;
    // ver o aviso já é um registro: é ele que faz o relógio andar
    for(const c of lista) registrar(c, 'visto');
    pintar();
    $('acAlerta').hidden = false;
    travar(true);
    try{ $('acDepois').focus(); }catch(_){}
  }

  let _carregou = null;
  async function entrar(o){
    S.o = o || {};
    S.ativo = true;
    S.atual = null;
    S.mostrando = [];
    novaEspera();
    if(!S.montado){
      S.montado = true;
      const h = location.hostname;
      S.local = (h === 'localhost' || h === '127.0.0.1' || h === '')
                && !/[?&]alertacarteira=worker\b/.test(location.search);
      montarDom();
      window.addEventListener('online', reenviarFila);
    }
    S.alertou = null;
    try{
      _carregou = carregar();
      await _carregou;
    }catch(_){ S.casos = []; }
    if(!S.ativo) return soltar();
    quandoAberturaSair(talvezAlertar);
    reenviarFila();
  }
  function sair(){
    S.ativo = false;
    S.casos = []; S.mostrando = []; S.atual = null; S.alertou = null;
    if(S.montado){ $('acAlerta').hidden = true; travar(false); }
    soltar();
  }

  window.AlertaCarteira = { entrar, sair, pronto };
})();
