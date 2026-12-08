/* ═══ CLIENTES SEM COMPRA ═══════════════════════════════════════════════
   O vendedor diz, pelo celular, por que cada cliente do código dele não
   comprou no semestre. Projeto da gestão comercial (Léo), rodada 1:

   - o lote vem pronto em data/sem-compra/lote.json (scripts/
     montar_lote_sem_compra.py), já sem quem comprou por outra loja do grupo
     ou tem pedido no Repasses;
   - cada resposta é uma linha nova em data/sem-compra/respostas.json, com
     data, hora e quem respondeu. Nada se edita nem se apaga: vale a mais
     recente de cada cliente (líder × marca);
   - o vendedor vê só o que é dele; a CMS e o DEV veem todos;
   - mora no Portal: o botão é o da fila de botões de baixo, e o alerta
     aparece toda vez que o Portal abre (ou alguém entra), enquanto faltar
     resposta. Não trava nada: "Lembrar depois" fecha;
   - no ambiente local (localhost) lê os arquivos da pasta e guarda as
     respostas só neste aparelho, para testar sem gravar no GitHub.
     ?semcompra=worker força o Worker de verdade.

   Uso: SemCompra.entrar({ worker, dados, sessao, souCms, meuCodigo,
                           fab, abertura, aoMudar }) a cada login;
        SemCompra.sair() no logout.
   fab = o botão do Portal (com um <span class="n"> para o número);
   abertura = id da animação de entrada, para o alerta esperar por ela;
   aoMudar = chamado quando o botão aparece ou some (a fila se remede). */
(function(){
  'use strict';

  const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
  const CHAVE_LOCAL = 'cms.semcompra.local';
  // respostas que saíram do aparelho e o servidor ainda não confirmou
  const CHAVE_FILA = 'cms.semcompra.fila';
  const S = {
    o:null, local:false, lote:null, resp:[], previa:false, ativo:false, alertou:null,
    vend:'', motivo:'', filtro:'pend', busca:'', atual:null, escolha:null, salvando:false,
    agora:new Set(),  // respondidos nesta visita: ficam no lugar, verdes, até trocar de filtro
  };
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g,
    c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const nf = n => Number(n || 0).toLocaleString('pt-BR');
  const dd = n => String(n).padStart(2, '0');
  const diaMes = d => dd(d.getDate()) + '/' + dd(d.getMonth() + 1);
  const chave = (l, m) => l + '|' + m;
  // "JORGE LUIZ DAS NEVES BEZERRA" → "Jorge"; siglas (CMS) ficam
  const primeiro = n => {
    const inteiro = String(n || '').trim();
    if(inteiro.length <= 4 && inteiro === inteiro.toUpperCase()) return inteiro;
    const t = inteiro.split(/\s+/)[0] || '';
    return t.charAt(0).toUpperCase() + t.slice(1).toLowerCase();
  };
  const nomeCurto = n => {
    const t = String(n || '').trim();
    if(!t) return '';
    if(t.length <= 4 && t === t.toUpperCase()) return t;
    return t.split(/\s+/).map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
  };

  /* ── dados ─────────────────────────────────────────────────────── */
  async function comPrazo(promessa, ms){
    let t;
    try{
      return await Promise.race([promessa,
        new Promise((_, rej) => { t = setTimeout(() => rej(new Error('demorou demais')), ms); })]);
    }finally{ clearTimeout(t); }
  }
  async function arquivo(nome){
    const r = await fetch(S.o.dados + 'sem-compra/' + nome, { cache:'no-cache' });
    if(!r.ok) throw new Error(nome + ' (' + r.status + ')');
    return r.json();
  }
  function respostasLocais(){
    try{ const v = JSON.parse(localStorage.getItem(CHAVE_LOCAL) || '[]'); return Array.isArray(v) ? v : []; }
    catch(_){ return []; }
  }
  /* ── fila de envio ──────────────────────────────────────────────
     Gravar no GitHub leva uns 5 s. A tela não espera: a resposta entra na
     lista na hora (com o círculo girando) e vai para o servidor por trás.
     Até ele confirmar, fica guardada no aparelho — se a internet cair ou
     o vendedor fechar o app, ela é reenviada na próxima abertura. */
  function filaLer(){
    try{ const v = JSON.parse(localStorage.getItem(CHAVE_FILA) || '[]'); return Array.isArray(v) ? v : []; }
    catch(_){ return []; }
  }
  function filaGravar(f){ try{ localStorage.setItem(CHAVE_FILA, JSON.stringify(f)); }catch(_){} }
  const quemSou = () => String((S.o && S.o.sessao && S.o.sessao.nome) || '').trim();
  const minhaFila = () => filaLer().filter(x => x && x.prov && x.corpo &&
    x.corpo.respondido_por === quemSou() && (!S.lote || x.corpo.lote_id === S.lote.id));
  const _enviando = new Set(), _semRede = new Set();

  async function enviar(id){
    if(_enviando.has(id)) return;
    const item = filaLer().find(x => x.prov && x.prov.id_origem === id);
    if(!item) return;
    _enviando.add(id);
    const tirarDaFila = () => filaGravar(filaLer().filter(x => !(x.prov && x.prov.id_origem === id)));
    const trocar = nova => {
      const i = S.resp.findIndex(r => r.id_origem === id);
      if(i < 0) return;
      if(nova) S.resp[i] = nova; else S.resp.splice(i, 1);
    };
    try{
      const r = await comPrazo(fetch(S.o.worker, { method:'PATCH',
        headers:{ 'Content-Type':'application/json' }, body:JSON.stringify(item.corpo) }), 25000);
      let j = null; try{ j = await r.json(); }catch(_){}
      if(r.ok && j && j.success && j.resposta){
        tirarDaFila(); trocar(j.resposta); _semRede.delete(id);
      }else if(r.status === 400){
        // o servidor recusou (lote fechou, cliente saiu…): não adianta insistir
        tirarDaFila(); trocar(null); _semRede.delete(id);
        toast('Não deu para salvar ' + esc(item.prov.f || 'o cliente') + ': ' + esc((j && j.error) || 'recusado') + '.');
      }else throw new Error('HTTP ' + r.status);
    }catch(_){
      // sem rede ou servidor instável: tenta de novo daqui a pouco
      _semRede.add(id);
      setTimeout(() => enviar(id), 15000);
    }finally{
      _enviando.delete(id);
      if(S.ativo) pintarTudo();
    }
  }
  function reenviarFila(){
    if(S.local || !S.ativo) return;
    for(const x of minhaFila()) enviar(x.prov.id_origem);
  }

  async function carregar(){
    let lote = null, resp = [];
    if(!S.local){
      try{
        const r = await comPrazo(fetch(S.o.worker, { method:'PATCH',
          headers:{ 'Content-Type':'application/json' },
          body: JSON.stringify({ action:'getSemCompra' }) }), 8000);
        if(!r.ok) throw new Error('HTTP ' + r.status);
        const j = await r.json();
        lote = j.lote; resp = j.respostas || [];
      }catch(_){ lote = null; }
    }
    if(!lote){
      // plano B (e o caminho do ambiente local): os arquivos publicados
      try{ lote = await arquivo('lote.json'); }catch(_){ lote = null; }
      try{ resp = await arquivo('respostas.json'); }catch(_){ resp = []; }
    }
    if(S.local) resp = (resp || []).concat(respostasLocais());
    else{
      // o que ainda está a caminho continua aparecendo, com o círculo girando
      const ja = new Set((resp || []).map(r => r.id_origem));
      resp = (resp || []).concat(minhaFila().map(x => x.prov).filter(p => !ja.has(p.id_origem)));
    }
    S.repassados = lote ? await repassados(lote) : new Set();
    S.lote = lote && Array.isArray(lote.clientes) ? lote : null;
    S.resp = (resp || []).filter(r => S.lote && r.lote_id === S.lote.id);
    // Lote ainda não lançado: só a CMS (e o ambiente local) enxergam, como prévia.
    S.previa = !!S.lote && !S.lote.lancadoEm;
  }

  /* Quem entrou no Repasses depois que o lote foi montado sai sozinho:
     pedido não cancelado, criado desde o início do semestre, em qualquer
     loja do grupo do líder. Lê o pedidos.json publicado (o navegador só
     baixa de novo quando ele muda); se não vier, ninguém sai. */
  async function repassados(lote){
    const fora = new Set();
    const m = /^([12])S(\d\d)$/.exec(lote.periodo || '');
    if(!m) return fora;
    const inicio = `20${m[2]}-${m[1] === '1' ? '01' : '07'}-01`;
    const liderDe = new Map();
    for(const c of lote.clientes){
      liderDe.set(c.l, c.l);
      for(const g of (c.g || [])) liderDe.set(String(g), c.l);
    }
    try{
      const r = await comPrazo(fetch(S.o.dados + 'pedidos.json', { cache:'no-cache' }), 15000);
      if(!r.ok) return fora;
      const pedidos = await r.json();
      for(const p of (Array.isArray(pedidos) ? pedidos : [])){
        if(!p || p.status === 'Cancelado') continue;
        if(String(p.createdAt || '') < inicio) continue;
        const l = liderDe.get(String(p.clienteCodigo || '').trim());
        if(l) fora.add(l);
      }
    }catch(_){ /* sem a lista, a tela fica como o lote veio */ }
    return fora;
  }

  /* ── regras ────────────────────────────────────────────────────── */
  function podeVer(){
    if(!S.lote) return false;
    if(S.o.souCms || S.local) return true;
    return !!S.lote.lancadoEm;
  }
  // o vendedor vê só o que é dele; a CMS e o DEV veem todos (ou um, se escolherem)
  function meus(){
    if(!podeVer()) return [];
    const cs = S.repassados && S.repassados.size
      ? S.lote.clientes.filter(c => !S.repassados.has(c.l)) : S.lote.clientes;
    if(S.o.souCms) return S.vend ? cs.filter(c => c.v === S.vend) : cs;
    return cs.filter(c => c.v === S.o.meuCodigo);
  }
  // "Inativos" (só CMS e DEV): a mesma tela, só com quem está inativo no EBM
  const soInativos = () => S.o.souCms && S.filtro === 'inat';
  function base(){
    const l = meus();
    return soInativos() ? l.filter(c => c.ebm === 'inativo') : l;
  }
  function historico(c){
    return S.resp.filter(r => r.lider_cod === c.l && r.marca === c.m)
      .sort((a, b) => String(b.respondido_em).localeCompare(String(a.respondido_em)));
  }
  let _ult = null;
  function ultimaDe(c){
    if(!_ult){
      _ult = new Map();
      for(const r of S.resp){
        const k = chave(r.lider_cod, r.marca), u = _ult.get(k);
        if(!u || String(r.respondido_em) > String(u.respondido_em)) _ult.set(k, r);
      }
    }
    return _ult.get(chave(c.l, c.m)) || null;
  }
  const motivo = k => (S.lote.motivos || []).find(m => m.chave === k) || { rotulo:k, chave:k };
  function prazo(){
    if(S.lote.prazoEm) return new Date(S.lote.prazoEm);
    // prévia: conta como se o lote fosse lançado hoje, só para ver a tela
    const d = new Date(); d.setDate(d.getDate() + 3); d.setHours(23, 59, 59, 0);
    return d;
  }
  function textoPrazo(){
    const p = prazo();
    const quando = DIAS[p.getDay()] + ', ' + diaMes(p);
    if(Date.now() > p.getTime()) return { t:'Prazo encerrado ' + quando + ' · ainda dá para responder', cls:'venc' };
    return { t:'Responder até ' + quando, cls:'' };
  }

  /* ── montagem da tela ──────────────────────────────────────────── */
  function montarDom(){
    document.body.insertAdjacentHTML('beforeend', `
<div class="scp-bg" id="scpBg" hidden>
  <aside class="scp-gav" role="dialog" aria-modal="true" aria-labelledby="scpTit">
    <div class="scp-topo">
      <div class="scp-l1">
        <div class="t"><h2 id="scpTit">Clientes sem compra</h2><span class="scp-prazo" id="scpPrazo"></span></div>
        <div class="scp-f">
          <button type="button" class="scp-chip-mot" id="scpMot" hidden></button>
          <input id="scpBusca" type="search" placeholder="cliente, código ou cidade" autocomplete="off" aria-label="Buscar cliente">
          <div class="scp-pilulas" role="group" aria-label="Mostrar">
            <button type="button" data-f="pend" aria-pressed="true"><span id="scpRp">Para responder</span><span class="q" id="scpQp"></span></button>
            <button type="button" data-f="feito" aria-pressed="false">Respondidos<span class="q" id="scpQf"></span></button>
            <button type="button" data-f="todos" aria-pressed="false">Todos<span class="q" id="scpQt"></span></button>
            <button type="button" data-f="inat" aria-pressed="false" id="scpPInat" class="inat" hidden>Inativos<span class="q" id="scpQi"></span></button>
          </div>
        </div>
        <div class="scp-exp" id="scpExp" hidden>
          <button type="button" class="scp-arq pdf" data-exp="pdf" aria-label="Exportar em PDF o que está na tela">
            <svg viewBox="0 0 32 32" aria-hidden="true"><path class="folha" d="M8 2.5h11l7.5 7.5v18a1.5 1.5 0 0 1-1.5 1.5H8A1.5 1.5 0 0 1 6.5 28V4A1.5 1.5 0 0 1 8 2.5z"/>
              <path class="dobra" d="M19 2.5V9a1 1 0 0 0 1 1h6.5"/><rect class="faixa" x="2" y="15" width="21" height="10" rx="2"/>
              <text x="12.5" y="22.6" text-anchor="middle">PDF</text></svg><i class="giro" aria-hidden="true"></i></button>
          <button type="button" class="scp-arq xls" data-exp="xlsx" aria-label="Exportar em Excel (xlsx) o que está na tela">
            <svg viewBox="0 0 32 32" aria-hidden="true"><path class="folha" d="M8 2.5h11l7.5 7.5v18a1.5 1.5 0 0 1-1.5 1.5H8A1.5 1.5 0 0 1 6.5 28V4A1.5 1.5 0 0 1 8 2.5z"/>
              <path class="dobra" d="M19 2.5V9a1 1 0 0 0 1 1h6.5"/><rect class="faixa" x="2" y="15" width="21" height="10" rx="2"/>
              <text x="12.5" y="22.6" text-anchor="middle">XLS</text></svg><i class="giro" aria-hidden="true"></i></button>
        </div>
        <button type="button" class="scp-x" id="scpFechar" aria-label="Fechar">&#10005;</button>
      </div>
      <div class="scp-prog" aria-hidden="true"><i id="scpBarra"></i></div>
      <div class="scp-prog-t"><span><b id="scpFeitos">0</b> de <b id="scpTotal">0</b> respondidos</span><span id="scpFaltam"></span></div>
      <div class="scp-vends" id="scpVends" role="group" aria-label="Vendedor" hidden></div>
    </div>
    <div class="scp-lista" id="scpLista"></div>
    <button type="button" class="scp-limpar" id="scpLimpar" aria-label="Limpar filtros" hidden>
      <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2.2"
        stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M13 3H2l8 9.46V19l4 2v-8.54l.9-1.05"/><path d="m22 3-5 5"/><path d="m17 3 5 5"/></svg>
    </button>
  </aside>
</div>

<div class="scp-folha-bg" id="scpFolhaBg" hidden>
  <section class="scp-folha" role="dialog" aria-modal="true" aria-labelledby="scpFNome">
    <div class="scp-alca"></div>
    <div class="scp-fcartao" id="scpFCartao"></div>
    <div class="scp-fform">
    <div class="scp-pergunta">Por que este cliente não comprou?</div>
    <div class="scp-ops" id="scpOps" role="group" aria-label="Motivo"></div>
    <label class="scp-obs-r" for="scpObs">Observação <span id="scpObsReq">(opcional)</span></label>
    <textarea id="scpObs" maxlength="600"
      placeholder="Conte o que houve com este cliente (ex.: virou padaria; dono viajou; volta em março)"></textarea>
    <div class="scp-aviso" id="scpAviso" role="status" aria-live="polite"></div>
    <div class="scp-acoes">
      <button type="button" class="scp-bt sec" id="scpVoltar">Voltar</button>
      <button type="button" class="scp-bt pri" id="scpSalvar" disabled>Salvar</button>
    </div>
    </div>
    <div class="scp-hist" id="scpHist"></div>
  </section>
</div>

<div class="scp-alerta-bg" id="scpAlerta" hidden>
  <div class="scp-alerta" role="alertdialog" aria-modal="true" aria-labelledby="scpATit" aria-describedby="scpATxt">
    <div class="num" id="scpANum">0</div>
    <h3 id="scpATit">clientes esperando sua resposta</h3>
    <span class="scp-prazo" id="scpAPrazo"></span>
    <p id="scpATxt">São clientes do seu código que não compraram neste semestre. É rápido: toque no cliente e escolha o motivo.</p>
    <button type="button" class="scp-bt pri" id="scpAIr">Responder agora</button>
    <button type="button" class="scp-bt sec" id="scpADepois">Lembrar depois</button>
  </div>
</div>
<div class="scp-toast" id="scpToast" role="status" aria-live="polite"></div>`);

    $('scpFechar').onclick = fecharLista;
    $('scpBg').addEventListener('click', e => { if(e.target === e.currentTarget) fecharLista(); });
    $('scpLista').addEventListener('click', e => {
      // a barra de um motivo filtra a lista; tocar de novo tira o filtro
      const m = e.target.closest('[data-mot]');
      if(m){
        // dentro de "Inativos" o motivo filtra sem sair dos inativos
        const fica = soInativos();
        if(S.motivo === m.dataset.mot){ S.motivo = ''; if(!fica) marcarFiltro('todos'); }
        else { S.motivo = m.dataset.mot; if(!fica) marcarFiltro('feito'); }
        pintarLista();
        return;
      }
      // CMS e DEV só conferem: a linha deles não abre a resposta
      const b = e.target.closest('.scp-card:not(.so)');
      if(b) abrirFolha(b.dataset.l, b.dataset.m);
    });
    $('scpLimpar').onclick = limparFiltros;
    $('scpExp').addEventListener('click', e => { const b = e.target.closest('[data-exp]'); if(b) exportar(b.dataset.exp, b); });
    $('scpBusca').addEventListener('input', e => { S.busca = norm(e.target.value.trim()); pintarLista(); });
    $('scpVends').addEventListener('click', e => {
      const v = e.target.closest('[data-vend]');
      if(!v) return;
      S.vend = v.dataset.vend; S.motivo = '';
      marcarFiltro(S.filtro);
      pintarTudo();
      $('scpLista').scrollTop = 0;
    });
    $('scpMot').onclick = () => { S.motivo = ''; pintarTudo(); };
    document.querySelectorAll('.scp-pilulas button').forEach(b => b.onclick = () => {
      marcarFiltro(b.dataset.f);
      pintarTudo();
      $('scpLista').scrollTop = 0;
    });
    $('scpOps').addEventListener('click', e => {
      const b = e.target.closest('.scp-op');
      if(!b) return;
      S.escolha = b.dataset.k;
      conferirFolha();
      if(motivo(S.escolha).exige_obs) $('scpObs').focus();
    });
    $('scpObs').addEventListener('input', conferirFolha);
    $('scpVoltar').onclick = fecharFolha;
    $('scpFolhaBg').addEventListener('click', e => { if(e.target === e.currentTarget) fecharFolha(); });
    $('scpSalvar').onclick = salvar;
    $('scpAIr').onclick = () => { fecharAlerta(); abrirLista(); };
    $('scpADepois').onclick = () => { fecharAlerta(); toast('Combinado: lembramos na próxima vez que você abrir.'); };
    // Esc fecha a camada de cima, uma de cada vez
    document.addEventListener('keydown', e => {
      if(e.key !== 'Escape') return;
      if(!$('scpAlerta').hidden){ fecharAlerta(); }
      else if(!$('scpFolhaBg').hidden){ fecharFolha(); }
      else if(!$('scpBg').hidden){ fecharLista(); }
      else return;
      e.stopImmediatePropagation();
    }, true);
  }

  function travar(){
    const algum = !$('scpBg').hidden || !$('scpFolhaBg').hidden || !$('scpAlerta').hidden;
    document.documentElement.classList.toggle('scp-trava', algum);
  }

  /* ── pintura ───────────────────────────────────────────────────── */
  function pintarFab(){
    const fab = S.o && S.o.fab;
    if(!fab) return;
    const lista = S.ativo ? meus() : [];
    const antes = fab.hidden;
    fab.hidden = !lista.length;
    if(antes !== fab.hidden && S.o.aoMudar) S.o.aoMudar();
    if(!lista.length) return;
    const falta = lista.filter(c => !ultimaDe(c)).length;
    const n = fab.querySelector('.n');
    if(n){ n.hidden = !falta; n.textContent = falta > 99 ? '99+' : String(falta); }
    fab.setAttribute('aria-label', falta
      ? `Clientes sem compra: ${falta} esperando resposta`
      : 'Clientes sem compra: todos respondidos');
    fab.title = falta ? `Clientes sem compra · ${falta} para responder` : 'Clientes sem compra · tudo respondido';
  }

  function pintarCabecalho(){
    const todos = meus();
    const lista = base();
    const total = lista.length;
    const feitos = lista.filter(c => ultimaDe(c)).length;
    $('scpTit').textContent = 'Clientes sem compra ' + (S.lote.periodo || '');
    const p = textoPrazo();
    const pz = $('scpPrazo');
    pz.className = 'scp-prazo ' + (S.previa ? 'previa' : p.cls);
    pz.textContent = S.previa ? 'Prévia · o lote ainda não foi lançado' : p.t;
    $('scpTotal').textContent = nf(total);
    $('scpFeitos').textContent = nf(feitos);
    $('scpBarra').style.width = total ? (100 * feitos / total) + '%' : '0';
    $('scpFaltam').textContent = !total ? '' : feitos === total ? 'Tudo respondido ✓' : `faltam ${nf(total - feitos)}`;
    $('scpRp').textContent = S.o.souCms ? 'Aguardando' : 'Para responder';
    // CMS e DEV: Respondidos vem antes de Aguardando; o vendedor segue com Para responder primeiro
    const pend = document.querySelector('.scp-pilulas [data-f="pend"]'), feito = document.querySelector('.scp-pilulas [data-f="feito"]');
    if(S.o.souCms ? pend.nextElementSibling === feito : feito.nextElementSibling === pend)
      pend.parentNode.insertBefore(S.o.souCms ? feito : pend, S.o.souCms ? pend : feito);
    const feitosTodos = todos.filter(c => ultimaDe(c)).length;
    $('scpQp').textContent = nf(todos.length - feitosTodos);
    $('scpQf').textContent = nf(feitosTodos);
    $('scpQt').textContent = nf(todos.length);
    $('scpPInat').hidden = !S.o.souCms;
    $('scpExp').hidden = false;   // todos exportam o que estão vendo
    $('scpQi').textContent = nf(todos.filter(c => c.ebm === 'inativo').length);
  }

  // CMS e DEV: um botão por vendedor, com quanto já respondeu
  function pintarVendedores(){
    const box = $('scpVends');
    box.hidden = !S.o.souCms;
    if(!S.o.souCms) return;
    const vs = S.lote.vendedores || {};
    const vivos = S.lote.clientes.filter(c => !(S.repassados && S.repassados.has(c.l)));
    const g = { '': { total:0, feitos:0 } };
    for(const c of vivos){
      const x = g[c.v] = g[c.v] || { total:0, feitos:0 };
      if(soInativos() && c.ebm !== 'inativo') continue;  // o vendedor fica, com 0/0
      const f = ultimaDe(c) ? 1 : 0;
      x.total++; x.feitos += f; g[''].total++; g[''].feitos += f;
    }
    const ops = [''].concat(Object.keys(g).filter(v => v)
      .sort((a, b) => String(vs[a] || a).localeCompare(String(vs[b] || b))));
    box.innerHTML = ops.map(v => {
      const nome = v ? primeiro(vs[v] || v) : 'Todos';
      const { total, feitos } = g[v];
      const pct = total ? Math.round(100 * feitos / total) : 0;
      return `<button type="button" data-vend="${esc(v)}" aria-pressed="${v === S.vend}"
          aria-label="${esc(nome)}: ${feitos} de ${total} respondidos">
        <b>${esc(nome)}</b><span>${nf(feitos)}/${nf(total)}</span>
        <i class="trilho" aria-hidden="true"><i style="width:${pct}%"></i></i></button>`;
    }).join('');
  }

  // o gráfico por motivo em cima da lista: CMS e DEV veem o de quem está
  // escolhido; o vendedor vê o dos clientes dele
  function graficoMotivos(){
    const pct = (a, b) => b ? Math.round(100 * a / b) : 0;
    const feitos = base().filter(c => ultimaDe(c));
    const mots = (S.lote.motivos || []).filter(m => m.ativo !== false);
    const porMot = {};
    for(const c of feitos){ const k = ultimaDe(c).motivo; porMot[k] = (porMot[k] || 0) + 1; }
    const maior = Math.max(1, ...mots.map(m => porMot[m.chave] || 0));
    const quem = !S.o.souCms ? 'seus clientes'
      : (S.vend ? primeiro((S.lote.vendedores || {})[S.vend] || S.vend) : 'todos os vendedores') + (soInativos() ? ' · só inativos' : '');
    const barras = mots.map(m => {
      const n = porMot[m.chave] || 0;
      const dica = `${m.rotulo}: ${nf(n)} cliente${n === 1 ? '' : 's'} · ${pct(n, feitos.length)}% dos respondidos`;
      return `<button type="button" class="scp-barra${S.motivo === m.chave ? ' on' : ''}" data-mot="${esc(m.chave)}"
          title="${esc(dica)}" aria-label="${esc(dica)}. Ver estes clientes" aria-pressed="${S.motivo === m.chave}">
        <span class="rot">${esc(m.rotulo)}</span>
        <span class="trilho"><i style="width:${n ? Math.max(2, 100 * n / maior) : 0}%"></i></span>
        <span class="val"><b>${nf(n)}</b> · ${pct(n, feitos.length)}%</span></button>`;
    }).join('');
    return `<section class="scp-bloco scp-graf"><h3>Por motivo <span>${esc(quem)} · ${nf(feitos.length)} respondido${feitos.length === 1 ? '' : 's'} · toque num motivo para ver os clientes</span></h3>
      ${feitos.length ? barras : '<p class="scp-nada">Nenhuma resposta ainda.</p>'}</section>`;
  }

  function linhaResumo(c){
    const sems = S.lote.semestres || [];
    const faixa = c.fx === '12+'
      ? '<span class="scp-faixa f12">sem compra há +12 meses</span>'
      : '<span class="scp-faixa">sem compra no semestre</span>';
    const ult = c.fx !== '12+' && c.ult
      ? `<span class="scp-ult">Última compra: <b>${esc(c.ult[0])}</b> · ${nf(c.ult[1])} pares</span>` : '';
    // o status do cadastro é informação da casa: só a CMS e o DEV veem
    const ina = c.ebm === 'inativo' && S.o.souCms ? '<span class="scp-inativo">Inativo no EBM</span>' : '';
    const caixas = sems.map((s, i) =>
      `<span class="scp-sem${s === S.lote.periodo ? ' atual' : ''}"><small>${esc(s)}</small><b>${nf((c.p || [])[i])}</b></span>`).join('');
    return `<div class="scp-linha"><span>${esc(c.c)}</span>${faixa}${ina}${ult}</div>
      <div class="scp-sems" aria-label="Pares por semestre">${caixas}</div>`;
  }
  function cabecaCartao(c, tagNome){
    const vend = S.o.souCms && !S.vend
      ? `<span class="scp-vend">${esc(primeiro((S.lote.vendedores || {})[c.v] || c.v))}</span>` : '';
    const marca = `<span class="scp-marca${c.m === 'UA' ? ' ua' : ''}">${c.m === 'UA' ? 'UA' : 'OLY'}</span>`;
    return `<div class="scp-c1"><div><${tagNome} class="scp-fant"${tagNome === 'h3' ? ' id="scpFNome"' : ''}>${esc(c.f)}</${tagNome}>
      <div class="scp-razao">${c.r ? esc(c.r) + ' · ' : ''}cód. ${esc(c.l)}</div></div>
      <div class="scp-tags">${vend}${marca}</div></div>`;
  }

  // Uma linha por cliente: no computador vira tabela (com cabeçalho); no
  // celular, a mesma linha em dois andares.
  function linhaCliente(c, r, st){
    const vend = S.o.souCms && !S.vend
      ? `<span class="scp-vend">${esc(primeiro((S.lote.vendedores || {})[c.v] || c.v))}</span>` : '';
    const marca = `<span class="scp-marca${c.m === 'UA' ? ' ua' : ''}">${c.m === 'UA' ? 'UA' : 'OLY'}</span>`;
    const faixa = c.fx === '12+'
      ? '<span class="scp-faixa f12">+12 meses</span>'
      : '<span class="scp-faixa">no semestre</span>';
    const ina = c.ebm === 'inativo' && S.o.souCms ? '<span class="scp-inativo">Inativo no EBM</span>' : '';
    const ult = c.fx !== '12+' && c.ult ? `<small class="ult">última: ${esc(c.ult[0])} · ${nf(c.ult[1])} pares</small>` : '';
    const sems = (S.lote.semestres || []).map((x, i) =>
      `<span class="${x === S.lote.periodo ? 'atual' : ''}" title="${esc(x)}"><small>${esc(x)}</small>${nf((c.p || [])[i])}</span>`).join('');
    const tag = S.o.souCms ? 'div' : 'button type="button"';
    return `<${tag} class="scp-card scp-row${r ? ' ok' : ''}${S.o.souCms ? ' so' : ''}" data-l="${esc(c.l)}" data-m="${esc(c.m)}">
      <span class="c-cli"><span class="nm"><b class="scp-fant">${esc(c.f)}</b>${marca}${vend}</span>
        <small class="scp-razao">${c.r ? esc(c.r) + ' · ' : ''}cód. ${esc(c.l)}</small></span>
      <span class="c-cid">${esc(c.c)}</span>
      <span class="c-fx">${faixa}${ina}${ult}</span>
      <span class="c-sem" aria-label="Pares por semestre">${sems}</span>
      <span class="c-st scp-st">${st}</span></${S.o.souCms ? 'div' : 'button'}>`;
  }

  /* Limpar filtros: o botão laranja só aparece quando há algo filtrado;
     volta para a tela como ela abre (CMS/DEV: Respondidos · vendedor: Para responder) */
  const filtroInicial = () => S.o.souCms ? 'feito' : 'pend';
  function temFiltro(){
    return !!(S.busca || S.motivo || S.vend || S.filtro !== filtroInicial());
  }
  function limparFiltros(){
    S.busca = ''; S.motivo = ''; S.vend = '';
    $('scpBusca').value = '';
    marcarFiltro(filtroInicial());
    pintarTudo();
    $('scpLista').scrollTop = 0;
    $('scpFechar').focus();
  }

  // o que está na tela, já filtrado e na ordem da lista (também é o que se exporta)
  function visiveis(){
    const b = S.busca;
    return base().filter(c => {
      const r = ultimaDe(c);
      if(S.filtro === 'pend' && r && !S.agora.has(chave(c.l, c.m))) return false;
      if(S.filtro === 'feito' && !r) return false;
      if(S.motivo && (!r || r.motivo !== S.motivo)) return false;
      return !b || norm(c.f + ' ' + c.r + ' ' + c.l + ' ' + c.c).includes(b);
    }).sort(S.o.souCms
      // quem confere vê primeiro o que já chegou, o mais recente no topo
      ? (x, y) => {
          const a = ultimaDe(x), b = ultimaDe(y);
          if(a && b) return String(b.respondido_em).localeCompare(String(a.respondido_em)) || x.f.localeCompare(y.f);
          return (b ? 1 : 0) - (a ? 1 : 0) || x.f.localeCompare(y.f);
        }
      : (x, y) => x.f.localeCompare(y.f));
  }

  function pintarLista(){
    $('scpLimpar').hidden = !temFiltro();
    const b = S.busca;
    const vis = visiveis();
    const chip = $('scpMot');
    chip.hidden = !S.motivo;
    if(S.motivo){
      chip.innerHTML = `Motivo: <b>${esc(motivo(S.motivo).rotulo)}</b> <span aria-hidden="true">✕</span>`;
      chip.setAttribute('aria-label', `Tirar o filtro do motivo ${motivo(S.motivo).rotulo}`);
    }
    const el = $('scpLista');
    const graf = graficoMotivos();
    if(!vis.length){
      el.innerHTML = graf + (S.motivo && !b
        ? `<div class="scp-vazio"><b>Nenhum cliente com “${esc(motivo(S.motivo).rotulo)}”</b>Tire o filtro do motivo para ver os outros.</div>`
        : b
        ? `<div class="scp-vazio"><b>Nenhum cliente com “${esc($('scpBusca').value.trim())}”</b>Confira o nome ou o código.</div>`
        : soInativos()
          ? '<div class="scp-vazio"><b>Nenhum cliente inativo aqui.</b>Escolha outro vendedor ou volte para “Todos”.</div>'
        : S.filtro === 'pend'
          ? '<div class="scp-vazio"><b>Nenhum cliente para responder.</b>Obrigado! Tudo o que você respondeu está em “Respondidos”.</div>'
          : '<div class="scp-vazio"><b>Nada aqui ainda.</b>As respostas aparecem aqui assim que forem salvas.</div>');
      return;
    }
    el.innerHTML = vis.map(c => {
      const r = ultimaDe(c);
      const n = r ? historico(c).length : 0;
      const st = r
        ? (String(r.id_origem).startsWith('prov-')
            ? (_semRede.has(r.id_origem)
                ? '<span class="feito env erro">Sem conexão · tentando de novo</span>'
                : '<span class="feito env"><i class="giro" aria-hidden="true"></i>Salvando…</span>')
            : `<span class="feito"><span aria-hidden="true">✓ </span>Respondido</span>`)
          + `<span class="mot" data-m="${esc(r.motivo)}">${esc(motivo(r.motivo).rotulo)}</span>${r.observacao ? `<span class="obs" title="${esc(r.observacao)}">${esc(r.observacao)}</span>` : ''}${n > 1 ? `<span class="nh">${n} respostas</span>` : ''}`
        : S.o.souCms ? '<span class="agu">Aguardando</span>' : '<span class="pend">Responder →</span>';
      return linhaCliente(c, r, st);
    }).join('');
    el.insertAdjacentHTML('afterbegin', graf + `<div class="scp-cab" aria-hidden="true"><span>Cliente</span><span>Cidade</span>
      <span>Situação</span><span class="sems">${(S.lote.semestres || []).map(x => `<span>${esc(x)}</span>`).join('')}</span><span>Resposta</span></div>`);
  }

  function pintarTudo(){
    _ult = null;
    pintarFab();
    if(!$('scpBg').hidden){ pintarVendedores(); pintarCabecalho(); pintarLista(); }
  }

  function marcarFiltro(f){
    S.filtro = f;
    S.agora.clear();
    document.querySelectorAll('.scp-pilulas button').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.f === f)));
  }
  /* ── abrir e fechar ───────────────────────────────────────────── */
  let _voltaFoco = null;
  function abrirLista(){
    if(!podeVer()) return;
    S.agora.clear();
    _voltaFoco = document.activeElement;
    // CMS e DEV conferem: a tela sempre abre nos respondidos
    if(S.o.souCms){ S.motivo = ''; marcarFiltro('feito'); } else marcarFiltro(S.filtro);
    pintarVendedores();
    pintarCabecalho();
    pintarLista();
    $('scpLista').scrollTop = 0;
    $('scpBg').hidden = false;
    travar();
    $('scpFechar').focus();
  }
  function fecharLista(){
    $('scpBg').hidden = true;
    travar();
    if(_voltaFoco && _voltaFoco.focus) try{ _voltaFoco.focus(); }catch(_){}
  }

  function abrirFolha(l, m){
    const c = S.lote.clientes.find(x => x.l === l && x.m === m);
    if(!c) return;
    S.atual = c;
    const r = ultimaDe(c);
    S.escolha = r ? r.motivo : null;
    $('scpFCartao').innerHTML = cabecaCartao(c, 'h3') + linhaResumo(c);
    $('scpOps').innerHTML = (S.lote.motivos || []).filter(x => x.ativo !== false).map(x =>
      `<button type="button" class="scp-op" data-k="${esc(x.chave)}" aria-pressed="${x.chave === S.escolha}">${esc(x.rotulo)}<small>${esc(x.dica || '')}</small></button>`).join('');
    $('scpObs').value = r ? (r.observacao || '') : '';
    pintarHistorico(c);
    conferirFolha();
    $('scpFolhaBg').hidden = false;
    $('scpFolhaBg').querySelector('.scp-folha').scrollTop = 0;
    travar();
    $('scpVoltar').focus();
  }
  function fecharFolha(){
    if(S.salvando) return;
    $('scpFolhaBg').hidden = true;
    const c = S.atual;
    S.atual = null;
    travar();
    // devolve o foco ao cartão de onde saiu, se ele ainda estiver na lista
    if(c){
      const b = $('scpLista').querySelector(`.scp-card[data-l="${CSS.escape(c.l)}"][data-m="${CSS.escape(c.m)}"]`);
      if(b) b.focus(); else $('scpFechar').focus();
    }
  }
  function pintarHistorico(c){
    const h = historico(c);
    const fmt = iso => {
      const d = new Date(iso);
      return diaMes(d) + '/' + d.getFullYear() + ' ' + dd(d.getHours()) + ':' + dd(d.getMinutes());
    };
    $('scpHist').innerHTML = h.length
      ? `<h4>Histórico deste cliente (${h.length})</h4><ol>` + h.map((x, i) =>
          `<li><b>${esc(motivo(x.motivo).rotulo)}</b>${x.observacao ? ' · ' + esc(x.observacao) : ''}${i === 0 ? '<span class="vale">vale esta</span>' : ''}
           <br><span class="q">${fmt(x.respondido_em)} · ${esc(nomeCurto(x.respondido_por))}</span></li>`).join('') + '</ol>'
      : '<h4>Histórico deste cliente</h4><ol><li class="q">Nenhuma resposta ainda. Tudo o que você responder fica guardado com a data.</li></ol>';
  }
  function conferirFolha(){
    document.querySelectorAll('#scpOps .scp-op').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.k === S.escolha)));
    const m = S.escolha ? motivo(S.escolha) : null;
    const obs = $('scpObs').value.trim();
    $('scpObsReq').textContent = m && m.exige_obs ? '(obrigatória)' : '(opcional)';
    let ok = !!m, msg = '', erro = false;
    if(m && m.exige_obs && !obs){ ok = false; msg = 'Escreva o motivo na observação.'; erro = true; }
    // repetir a mesma resposta só criaria uma linha igual no histórico
    const r = S.atual && ultimaDe(S.atual);
    if(ok && r && r.motivo === S.escolha && (r.observacao || '') === obs){
      ok = false; msg = 'Esta já é a resposta que vale. Mude o motivo ou a observação para registrar outra.';
    }
    if(!m) msg = 'Escolha um motivo.';
    $('scpSalvar').disabled = !ok || S.salvando;
    $('scpAviso').textContent = msg;
    $('scpAviso').className = 'scp-aviso' + (erro ? ' erro' : '');
  }

  /* ── salvar ─────────────────────────────────────────────────────── */
  function salvar(){
    const c = S.atual;
    if(!c || $('scpSalvar').disabled) return;
    const corpo = {
      action:'responderSemCompra', lote_id:S.lote.id, lider_cod:c.l, marca:c.m,
      motivo:S.escolha, observacao:$('scpObs').value.trim(), respondido_por: quemSou(),
    };
    if(!S.local && !corpo.respondido_por){
      $('scpAviso').textContent = 'Sua sessão expirou. Entre no Portal de novo para responder.';
      $('scpAviso').className = 'scp-aviso erro';
      return;
    }
    const linha = {
      id_origem: (S.local ? '' : 'prov-') + (crypto.randomUUID ? crypto.randomUUID() : String(Date.now())),
      lote_id:corpo.lote_id, vendedor_cod:c.v, respondido_por:corpo.respondido_por || 'teste',
      lider_cod:c.l, porta_cod:null, marca:c.m, motivo:corpo.motivo,
      observacao:corpo.observacao || null, respondido_em:new Date().toISOString(),
    };
    if(S.local){
      const l = respostasLocais(); l.push(linha);
      localStorage.setItem(CHAVE_LOCAL, JSON.stringify(l));
    }else{
      linha.f = c.f;  // só para a mensagem, se o servidor recusar
      const f = filaLer(); f.push({ corpo, prov:linha }); filaGravar(f);
    }
    // a tela não espera o servidor: fecha, pinta e segue
    S.resp.push(linha);
    S.agora.add(chave(c.l, c.m));
    fecharFolha();
    pintarTudo();
    const falta = meus().filter(x => !ultimaDe(x)).length;
    toast(falta ? `Anotado. Faltam <b>${nf(falta)}</b>.` : '<b>Pronto!</b> Todos respondidos. Obrigado.');
    if(!S.local) enviar(linha.id_origem);
  }

  /* ── exportar (CMS e DEV) ─────────────────────────────────────────
     Sai exatamente o que está na tela: vendedor, Inativos, motivo, pílula e
     busca valem. As bibliotecas só baixam no primeiro clique. */
  const _libs = {};
  function carregarLib(url){
    return _libs[url] = _libs[url] || new Promise((ok, erro) => {
      const sc = document.createElement('script');
      sc.src = url; sc.onload = ok;
      sc.onerror = () => { delete _libs[url]; erro(new Error('não carregou a biblioteca')); };
      document.head.appendChild(sc);
    });
  }
  const dataHora = iso => {
    if(!iso) return '';
    const d = new Date(iso);
    return diaMes(d) + '/' + d.getFullYear() + ' ' + dd(d.getHours()) + ':' + dd(d.getMinutes());
  };
  // o vendedor exporta só os clientes dele: o arquivo leva o nome dele
  const euVendedor = () => nomeCurto((S.lote.vendedores || {})[S.o.meuCodigo] || quemSou() || 'vendedor');
  function descreverFiltros(){
    const vs = S.lote.vendedores || {};
    const f = [!S.o.souCms ? euVendedor() : S.vend ? nomeCurto(vs[S.vend] || S.vend) : 'Todos os vendedores'];
    f.push({ feito:'Respondidos', pend:S.o.souCms ? 'Aguardando' : 'Para responder', todos:'Todos', inat:'Só inativos' }[S.filtro] || S.filtro);
    if(S.motivo) f.push('Motivo: ' + motivo(S.motivo).rotulo);
    if(S.busca) f.push('Busca: “' + $('scpBusca').value.trim() + '”');
    return f.join(' · ');
  }
  function linhasExport(){
    const vs = S.lote.vendedores || {}, sems = S.lote.semestres || [];
    return visiveis().map(c => {
      const r = ultimaDe(c), h = historico(c);
      const o = {
        'Vendedor': nomeCurto(vs[c.v] || c.v), 'Cód. vendedor': c.v,
        'Cliente': c.f, 'Razão social': c.r || c.f, 'Cód. líder': c.l, 'Marca': c.m === 'UA' ? 'UA' : 'OLY',
        'Cidade/UF': c.c, 'Situação': c.fx === '12+' ? 'Sem compra há +12 meses' : 'Sem compra no semestre',
        // o status do cadastro no EBM é informação da casa: só CMS e DEV
        ...(S.o.souCms ? { 'Status EBM': { ativo:'Ativo', inativo:'Inativo', fora:'Fora do cadastro' }[c.ebm] || '' } : {}),
      };
      sems.forEach((x, i) => { o['Pares ' + x] = Number((c.p || [])[i] || 0); });
      Object.assign(o, {
        'Última compra': c.ult ? c.ult[0] + ' · ' + c.ult[1] + ' pares' : '',
        'Respondido': r ? 'Sim' : 'Não',
        'Motivo': r ? motivo(r.motivo).rotulo : '',
        'Observação': r ? (r.observacao || '') : '',
        'Respondido por': r ? nomeCurto(r.respondido_por) : '',
        'Respondido em': r ? dataHora(r.respondido_em) : '',
        'Nº de respostas': h.length,
        'Outros códigos do grupo': (c.g || []).join(', '),
      });
      return o;
    });
  }
  function baixar(blob, nome){
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = nome;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  function nomeArquivo(ext){
    const vs = S.lote.vendedores || {};
    const partes = ['clientes-sem-compra', S.lote.id || S.lote.periodo,
      !S.o.souCms ? primeiro(vs[S.o.meuCodigo] || quemSou() || 'vendedor') : S.vend ? primeiro(vs[S.vend] || S.vend) : 'todos', { feito:'respondidos', pend:'aguardando', todos:'geral', inat:'inativos' }[S.filtro]];
    if(S.motivo) partes.push(S.motivo);
    const d = new Date();
    partes.push(d.getFullYear() + '-' + dd(d.getMonth() + 1) + '-' + dd(d.getDate()));
    return norm(partes.join('_')).replace(/[^a-z0-9_.-]+/g, '-') + '.' + ext;
  }

  async function exportarXlsx(linhas){
    await carregarLib('https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js');
    const wb = new ExcelJS.Workbook();
    wb.creator = 'CMS PASS';
    const cab = { font:{ bold:true, color:{ argb:'FFFFFFFF' } }, fill:{ type:'pattern', pattern:'solid', fgColor:{ argb:'FF1F2A44' } },
      alignment:{ vertical:'middle', wrapText:true } };
    // aba 1: um cliente por linha, com a resposta que vale
    const ws = wb.addWorksheet('Clientes', { views:[{ state:'frozen', ySplit:1 }] });
    const cols = linhas.length ? Object.keys(linhas[0]) : ['Cliente'];
    ws.columns = cols.map(k => ({ header:k, key:k,
      width:{ 'Cliente':30, 'Razão social':34, 'Observação':48, 'Situação':24, 'Outros códigos do grupo':26, 'Cidade/UF':24 }[k] || Math.max(11, k.length + 3) }));
    linhas.forEach(l => ws.addRow(l));
    ws.getRow(1).eachCell(c => Object.assign(c, cab));
    ws.getRow(1).height = 30;
    ws.autoFilter = { from:{ row:1, column:1 }, to:{ row:1, column:cols.length } };
    // aba 2: o histórico inteiro desses clientes (toda resposta, não só a que vale)
    const hs = wb.addWorksheet('Histórico', { views:[{ state:'frozen', ySplit:1 }] });
    hs.columns = [['Cliente',30],['Cód. líder',11],['Marca',8],['Vendedor',16],['Motivo',16],['Observação',48],
      ['Respondido por',18],['Respondido em',17],['Vale?',8]].map(([k, w]) => ({ header:k, key:k, width:w }));
    const vs = S.lote.vendedores || {};
    for(const c of visiveis()){
      historico(c).forEach((r, i) => hs.addRow({ 'Cliente':c.f, 'Cód. líder':c.l, 'Marca':c.m === 'UA' ? 'UA' : 'OLY',
        'Vendedor':nomeCurto(vs[c.v] || c.v), 'Motivo':motivo(r.motivo).rotulo, 'Observação':r.observacao || '',
        'Respondido por':nomeCurto(r.respondido_por), 'Respondido em':dataHora(r.respondido_em), 'Vale?':i === 0 ? 'Sim' : 'Não' }));
    }
    hs.getRow(1).eachCell(c => Object.assign(c, cab));
    hs.getRow(1).height = 24;
    // aba 3: como foi gerado
    const info = wb.addWorksheet('Sobre');
    info.columns = [{ width:22 }, { width:70 }];
    [['Lote', S.lote.id || ''], ['Período', S.lote.periodo || ''], ['Prazo', dataHora(S.lote.prazoEm)],
     ['Filtros da tela', descreverFiltros()], ['Clientes exportados', linhas.length],
     ['Respondidos', linhas.filter(l => l['Respondido'] === 'Sim').length], ['Gerado em', dataHora(new Date().toISOString())],
     ['Motivos', (S.lote.motivos || []).map(m => m.rotulo + (m.dica ? ' (' + m.dica + ')' : '')).join('; ')]]
      .forEach(([a, b]) => { const r = info.addRow([a, b]); r.getCell(1).font = { bold:true }; r.getCell(2).alignment = { wrapText:true }; });
    const buf = await wb.xlsx.writeBuffer();
    baixar(new Blob([buf], { type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), nomeArquivo('xlsx'));
  }

  async function exportarPdf(linhas){
    await carregarLib('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js');
    await carregarLib('https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js');
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation:'landscape', unit:'mm', format:'a4' });
    const W = doc.internal.pageSize.getWidth();
    const feitos = linhas.filter(l => l['Respondido'] === 'Sim');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.setTextColor(20, 24, 33);
    doc.text('Clientes sem compra ' + (S.lote.periodo || '') + ' · resultados', 12, 14);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(95, 102, 115);
    doc.text(descreverFiltros() + '   |   ' + feitos.length + ' de ' + linhas.length + ' respondidos   |   gerado em ' +
      dataHora(new Date().toISOString()), 12, 20);
    // resumo por motivo, na cor de cada um (a mesma da tela)
    const cor = { fechou:[214,69,69], inad:[176,138,0], estoque:[59,111,216], reativar:[22,153,138], outro:[124,133,148] };
    let x = 12;
    for(const m of (S.lote.motivos || []).filter(m => m.ativo !== false)){
      const n = feitos.filter(l => l['Motivo'] === m.rotulo).length;
      const t = m.rotulo + ': ' + n;
      doc.setFillColor(...(cor[m.chave] || cor.outro)); doc.roundedRect(x, 23.5, 2.6, 2.6, .6, .6, 'F');
      doc.setTextColor(20, 24, 33); doc.text(t, x + 4, 25.8);
      x += doc.getTextWidth(t) + 10;
    }
    const sems = S.lote.semestres || [];
    const ebm = S.o.souCms ? 1 : 0;   // coluna EBM só para CMS e DEV
    const head = [['Cliente', 'Vendedor', 'Marca', 'Cidade/UF', 'Situação', ...(ebm ? ['EBM'] : []), ...sems, 'Motivo', 'Observação', 'Respondido em']];
    const body = linhas.map(l => [l['Cliente'] + '\ncód. ' + l['Cód. líder'], l['Vendedor'], l['Marca'], l['Cidade/UF'],
      l['Situação'].replace('Sem compra ', ''), ...(ebm ? [l['Status EBM']] : []), ...sems.map(s => l['Pares ' + s]),
      l['Respondido'] === 'Sim' ? l['Motivo'] : 'Aguardando', l['Observação'], l['Respondido em']]);
    const iMot = 5 + ebm + sems.length;
    const chaveDe = Object.fromEntries((S.lote.motivos || []).map(m => [m.rotulo, m.chave]));
    doc.autoTable({ head, body, startY:30, margin:{ left:12, right:12 }, theme:'grid',
      styles:{ fontSize:7.6, cellPadding:1.6, textColor:[30, 35, 45], lineColor:[226, 229, 235], lineWidth:.15, valign:'middle' },
      headStyles:{ fillColor:[31, 42, 68], textColor:255, fontStyle:'bold' },
      alternateRowStyles:{ fillColor:[248, 249, 251] },
      columnStyles:{ 0:{ cellWidth:46 }, [iMot]:{ fontStyle:'bold', cellWidth:24 }, [iMot + 1]:{ cellWidth:58 } },
      didParseCell: d => {
        if(d.section !== 'body' || d.column.index !== iMot) return;
        const k = chaveDe[d.cell.raw];
        d.cell.styles.textColor = k ? cor[k] : [140, 146, 158];
        if(!k) d.cell.styles.fontStyle = 'normal';
      },
      didDrawPage: () => {
        doc.setFontSize(8); doc.setTextColor(140, 146, 158);
        doc.text('CMS PASS · lote ' + (S.lote.id || ''), 12, doc.internal.pageSize.getHeight() - 6);
        doc.text('página ' + doc.internal.getNumberOfPages(), W - 12, doc.internal.pageSize.getHeight() - 6, { align:'right' });
      } });
    doc.save(nomeArquivo('pdf'));
  }

  let _exportando = false;
  async function exportar(tipo, bt){
    if(_exportando) return;
    const linhas = linhasExport();
    if(!linhas.length){ toast('Nada para exportar com estes filtros.'); return; }
    _exportando = true;
    bt.classList.add('ocupado'); bt.setAttribute('aria-busy', 'true');
    try{
      if(tipo === 'pdf') await exportarPdf(linhas); else await exportarXlsx(linhas);
      toast(`<b>${tipo === 'pdf' ? 'PDF' : 'Planilha'}</b> pronto · ${nf(linhas.length)} cliente${linhas.length === 1 ? '' : 's'}.`);
    }catch(e){
      toast('Não deu para exportar: ' + esc(e && e.message ? e.message : e) + '. Tente de novo.');
    }finally{
      _exportando = false;
      bt.classList.remove('ocupado'); bt.removeAttribute('aria-busy');
    }
  }

  /* ── alerta de entrada ─────────────────────────────────────────── */
  function quandoAberturaSair(fn){
    const sp = S.o.abertura ? document.getElementById(S.o.abertura) : null;
    if(!sp || sp.hidden) return setTimeout(fn, 400);
    const ob = new MutationObserver(() => { if(sp.hidden){ ob.disconnect(); setTimeout(fn, 300); } });
    ob.observe(sp, { attributes:true, attributeFilter:['hidden'] });
  }
  function talvezAlertar(){
    // só para quem responde: a CMS acompanha pelo botão, sem alerta
    if(!S.ativo || S.o.souCms || !podeVer()) return;
    // uma vez por pessoa a cada abertura do Portal
    if(S.alertou === S.o.meuCodigo) return;
    S.alertou = S.o.meuCodigo;
    const falta = meus().filter(c => !ultimaDe(c)).length;
    if(!falta) return;
    $('scpANum').textContent = nf(falta);
    $('scpATit').textContent = falta === 1 ? 'cliente esperando sua resposta' : 'clientes esperando sua resposta';
    const p = textoPrazo();
    $('scpAPrazo').className = 'scp-prazo ' + (S.previa ? 'previa' : p.cls);
    $('scpAPrazo').textContent = S.previa ? 'Prévia · o lote ainda não foi lançado' : p.t;
    $('scpAlerta').hidden = false;
    travar();
    $('scpAIr').focus();
  }
  function fecharAlerta(){ $('scpAlerta').hidden = true; travar(); }

  let _toastT = null;
  function toast(html){
    const t = $('scpToast');
    t.innerHTML = html;
    t.classList.add('on');
    clearTimeout(_toastT);
    _toastT = setTimeout(() => t.classList.remove('on'), 2600);
  }

  /* ── entrada ───────────────────────────────────────────────────── */
  let _montado = false, _carregou = null;
  async function entrar(o){
    const anterior = S.o && S.o.meuCodigo;
    S.o = o || {};
    S.ativo = true;
    if(anterior !== S.o.meuCodigo){ S.vend = ''; S.busca = ''; S.motivo = ''; S.filtro = S.o.souCms ? 'feito' : 'pend'; }
    if(!_montado){
      _montado = true;
      const h = location.hostname;
      S.local = (h === 'localhost' || h === '127.0.0.1' || h === '') &&
                !/[?&]semcompra=worker\b/.test(location.search);
      montarDom();
      if(S.o.fab) S.o.fab.addEventListener('click', e => { e.preventDefault(); abrirLista(); releituraCms(); });
      // o app volta do segundo plano sem recarregar: relê as respostas
      // (outro aparelho, ou a CMS respondendo pelo vendedor)
      let ultimaLeitura = Date.now();
      document.addEventListener('visibilitychange', async () => {
        if(document.hidden || S.salvando || !S.ativo || Date.now() - ultimaLeitura < 60000) return;
        ultimaLeitura = Date.now();
        await carregar();
        pintarTudo();
      });
      window.addEventListener('online', reenviarFila);
      _carregou = carregar();
    }
    await _carregou;
    if(!S.ativo) return;
    pintarTudo();
    // Um aviso de cada vez: quem chamou pode pedir para esperar outro
    // (hoje o de cliente inativo com carteira, que tem prazo). Falha ou
    // demora na espera nao pode engolir a enquete.
    quandoAberturaSair(() => {
      let esperar = null;
      try{ esperar = typeof S.o.esperar === 'function' ? S.o.esperar() : null; }catch(_){}
      Promise.resolve(esperar).then(talvezAlertar, talvezAlertar);
    });
    reenviarFila();  // o que ficou pendente da última vez
  }
  /* CMS e DEV: cada vez que abrem a tela, as respostas são lidas de novo.
     A tela abre na hora com o que já tem e se repinta quando a leitura chega. */
  let _relendo = false;
  async function releituraCms(){
    if(!S.o.souCms || _relendo || S.salvando) return;
    _relendo = true;
    try{ await carregar(); }catch(_){ /* fica com o que já tinha */ }
    finally{ _relendo = false; }
    if(S.ativo) pintarTudo();
  }
  function sair(){
    S.ativo = false;
    if(!_montado) return;
    $('scpAlerta').hidden = true; $('scpFolhaBg').hidden = true; $('scpBg').hidden = true;
    S.salvando = false; S.atual = null;
    travar();
    pintarFab();
  }

  window.SemCompra = { entrar, sair };
})();
