/* ====================================================================
   Aviso de versao nova  —  modulo compartilhado do admin
   --------------------------------------------------------------------
   As telas do admin ficam abertas dias seguidos. O service worker do
   Portal nao guarda cache, entao quem recarrega ja pega a versao nova -
   o problema e que ninguem recarrega. Este modulo avisa.

   Como funciona: ao abrir, le data/versao.json e guarda aquela versao
   como "a minha". Rele de 2 em 2 minutos e toda vez que a aba volta ao
   foco (esse segundo gatilho e o que pega o caso real: a tela fica
   minimizada o dia inteiro e volta). Diferente da que abriu, sobe o
   aviso com o que mudou.

   Ele nunca recarrega sozinho e nunca trava a tela: derrubar alguem no
   meio de um cancelamento e pior do que ficar um dia atras. Quem clica
   em Atualizar e a pessoa.

   Como usar, numa linha no <head>:

     <script src="../js/versao.js?v=1"></script>

   e, quando a tela terminar de montar:

     Versao.instalar();                      // padroes abaixo
     Versao.instalar({ arquivo:'../data/versao.json', intervalo:120000 });

   O CSS vem junto: o modulo injeta js/versao.css sozinho, pelo caminho
   do proprio script. As telas nao precisam linkar nada.
   ==================================================================== */
window.Versao = (function(){
  'use strict';

  var CFG = { arquivo:'../data/versao.json', intervalo:120000 };
  var MINHA = null;          // a versao com que esta tela abriu
  var DOBRADA = true;
  var INSTALADO = false;
  var CSS = null;            // promessa do estilo (ver estilo(), no fim)
  var CHAVE = 'cms_versao_dispensada';

  /* ── leitura ──────────────────────────────────────────────────────
     cache:'no-store' e o ?t= juntos: sem os dois o navegador devolve a
     copia velha e o aviso nunca apareceria. Qualquer erro - rede fora,
     404, HTML no lugar de JSON - devolve null e a tela segue como se
     nada fosse. */
  function ler(){
    var url = CFG.arquivo + (CFG.arquivo.indexOf('?') < 0 ? '?' : '&') + 't=' + Date.now();
    return fetch(url, { cache:'no-store' })
      .then(function(r){ return r.ok ? r.json() : null; })
      .then(function(j){
        return (j && typeof j.versao === 'string' && j.versao.trim()) ? j : null;
      })
      .catch(function(){ return null; });
  }

  /* As versoes entre a que a pessoa tem aberta e a publicada. A dela
     fica de fora: ela ja viu. Nao achando a dela na lista (publicacao
     para tras, lista podada), mostra so a de cima - melhor um aviso
     curto que um despejo de tudo que ja existiu. */
  function novidades(dados){
    var vs = (dados && dados.versoes) || [];
    var fim = -1;
    for(var i = 0; i < vs.length; i++){ if(vs[i] && vs[i].v === MINHA){ fim = i; break; } }
    return fim >= 0 ? vs.slice(0, fim) : vs.slice(0, 1);
  }

  /* ── a caixa ──────────────────────────────────────────────────── */
  function esc(s){
    return String(s == null ? '' : s)
      .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
      .replace(/"/g,'&quot;');
  }

  function montar(){
    if(document.getElementById('cmsVerAviso')) return;
    var cx = document.createElement('div');
    cx.id = 'cmsVerAviso';
    cx.setAttribute('role','dialog');
    cx.setAttribute('aria-modal','true');
    cx.setAttribute('aria-labelledby','cmsVerTit');
    cx.innerHTML =
      '<div class="cmsVerCentro"><div class="cmsVerCx">'
      + '<div class="cmsVerTopo">'
      +   '<div class="cmsVerIcone"><i class="fa-solid fa-arrows-rotate"></i></div>'
      +   '<div style="min-width:0;flex:1">'
      +     '<div class="cmsVerTit" id="cmsVerTit">Tem uma versão nova do admin</div>'
      +     '<div class="cmsVerSelos">'
      +       '<span class="cmsVerSelo" id="cmsVerSeloNova"></span>'
      +       '<span class="cmsVerSelo velha" id="cmsVerSeloVelha"></span>'
      +     '</div>'
      +   '</div>'
      + '</div>'
      + '<div id="cmsVerLista"></div>'
      + '<button type="button" id="cmsVerExpandir" hidden></button>'
      + '<div class="cmsVerBotoes">'
      +   '<button type="button" id="cmsVerDepois" class="cmsVerBt cmsVerBtSec">Depois</button>'
      +   '<button type="button" id="cmsVerAtualizar" class="cmsVerBt cmsVerBtFim">'
      +     '<i class="fa-solid fa-arrows-rotate"></i> Atualizar agora</button>'
      + '</div>'
      + '</div></div>';
    document.body.appendChild(cx);

    document.getElementById('cmsVerDepois').onclick = depois;
    document.getElementById('cmsVerAtualizar').onclick = atualizar;
    document.getElementById('cmsVerExpandir').onclick = function(){
      DOBRADA = !DOBRADA; dobra();
    };
    cx.addEventListener('click', function(e){ if(e.target === cx) depois(); });
    document.addEventListener('keydown', function(e){
      if(e.key === 'Escape' && cx.classList.contains('aberto')) depois();
    });
  }

  function dobra(){
    var lista = document.getElementById('cmsVerLista');
    var bt = document.getElementById('cmsVerExpandir');
    var n = lista.querySelectorAll('li').length;
    lista.classList.toggle('dobrada', DOBRADA);
    bt.innerHTML = DOBRADA
      ? '<i class="fa-solid fa-chevron-down"></i> Ver tudo (' + n + ' novidades)'
      : '<i class="fa-solid fa-chevron-up"></i> Mostrar menos';
  }

  function abrir(nova, lista){
    montar();
    document.getElementById('cmsVerSeloNova').textContent = 'nova ' + nova;
    document.getElementById('cmsVerSeloVelha').textContent = 'você está na ' + (MINHA || '—');
    var alvo = document.getElementById('cmsVerLista');
    alvo.innerHTML = lista.length
      ? lista.map(function(v){
          var itens = (v.itens || []).map(function(t){
            return '<li><i class="fa-solid fa-circle"></i><span>' + esc(t) + '</span></li>';
          }).join('');
          return '<div class="cmsVerBloco"><h4>' + esc(v.v)
               + (v.dia ? ' · ' + esc(v.dia) : '') + '</h4><ul>' + itens + '</ul></div>';
        }).join('')
      : '<div class="cmsVerVazio">Saiu uma versão nova. Desta vez não veio a lista do '
        + 'que mudou — atualize para pegar o que já está publicado.</div>';

    document.getElementById('cmsVerAviso').classList.add('aberto');
    /* O expandir so aparece quando a lista nao cabe: um "ver tudo" que
       nao revela nada e ruido. */
    DOBRADA = alvo.scrollHeight > 168;
    document.getElementById('cmsVerExpandir').hidden = !DOBRADA;
    dobra();
  }

  function fechar(){
    var e = document.getElementById('cmsVerAviso');
    if(e) e.classList.remove('aberto');
  }

  /* Dispensar e por versao: fechado, o aviso so volta quando sair OUTRA
     versao. Fica no localStorage, entao vale para as outras telas do
     admin abertas na mesma maquina. */
  function depois(){
    var nova = (document.getElementById('cmsVerSeloNova') || {}).textContent || '';
    try{ localStorage.setItem(CHAVE, nova.replace(/^nova\s*/,'').trim()); }catch(_){}
    fechar();
  }

  function dispensada(){
    try{ return localStorage.getItem(CHAVE) || ''; }catch(_){ return ''; }
  }

  /* A versao vai na URL para o HTML vir da rede, e nao do cache do
     navegador: sem isso ele clica, nada muda, e o aviso perde a
     confianca na primeira vez. */
  function atualizar(){
    var nova = ((document.getElementById('cmsVerSeloNova') || {}).textContent || '')
      .replace(/^nova\s*/,'').trim();
    var base = location.pathname;
    var q = location.search.replace(/[?&]v=[^&]*/g,'').replace(/^&/,'?');
    if(q && q[0] !== '?') q = '?' + q;
    var url = base + (q ? q + '&' : '?') + 'v=' + encodeURIComponent(nova) + location.hash;
    location.replace(url);
  }

  /* ── o laco ───────────────────────────────────────────────────── */
  function conferir(){
    return ler().then(function(d){
      if(!d) return null;                       // nao deu para ler: fica quieto
      if(!MINHA){ MINHA = d.versao; return null; }   // primeira leitura: e a minha
      if(d.versao === MINHA){ fechar(); return null; }
      if(d.versao === dispensada()) return null;
      /* So depois do CSS: por um instante, na primeira visita, o aviso
         subia sem estilo - caixa sem fundo, texto da tela por tras
         aparecendo no meio. */
      var nova = d.versao, lista = novidades(d);
      return estilo().then(function(){ abrir(nova, lista); return nova; });
    });
  }

  function instalar(cfg){
    if(INSTALADO) return;
    INSTALADO = true;
    cfg = cfg || {};
    if(cfg.arquivo) CFG.arquivo = cfg.arquivo;
    if(cfg.intervalo) CFG.intervalo = cfg.intervalo;
    estilo();
    conferir();
    setInterval(conferir, CFG.intervalo);
    document.addEventListener('visibilitychange', function(){
      if(!document.hidden) conferir();
    });
  }

  /* O CSS mora em js/versao.css, ao lado deste arquivo. Achar o caminho
     pelo proprio script evita duas linhas em cada tela - e evita alguem
     esquecer a segunda numa delas. */
  function estilo(){
    if(CSS) return CSS;
    if(document.getElementById('cmsVerCss')) { CSS = Promise.resolve(); return CSS; }
    var src = '';
    try{
      var s = document.currentScript
        || document.querySelector('script[src*="versao.js"]');
      src = (s && s.src) || '';
    }catch(_){}
    var href = src ? src.replace(/versao\.js.*$/, 'versao.css') : '../js/versao.css';
    var l = document.createElement('link');
    l.id = 'cmsVerCss'; l.rel = 'stylesheet'; l.href = href;
    CSS = new Promise(function(pronto){
      l.onload = pronto;
      l.onerror = pronto;          // sem o enfeite e melhor do que preso
      setTimeout(pronto, 3000);    // rede ruim nao segura o aviso para sempre
    });
    document.head.appendChild(l);
    return CSS;
  }

  return { instalar:instalar, conferir:conferir };
})();
