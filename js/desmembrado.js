/* ══════════════════════════════════════════════════════════════════════
   O QUE JÁ FOI PARA O EBM
   ----------------------------------------------------------------------
   Uma peça só para as três telas que precisam saber se um pedido já foi
   desmembrado: a vitrine e o Repasses (que barram o pedido de
   cancelamento) e o admin (que avisa antes de cancelar).

   Por que ela existe, em 08/12/2026: os lotes 235, 236, 238, 240 e 52 já
   tinham sido desmembrados no EBM quando a Mariana pediu cancelamento do
   pedido PED-20260901090255-440. O sistema aceitou, o Chris cancelou sem
   perceber, e os pares voltaram ao saldo da DISPO sem existirem — a tela
   passou a oferecer mercadoria que já tinha dono.

   A marca vem do mesmo lugar que o admin da DISPO lê: a ação `get` do
   Worker devolve `{ "lote:<nº>": { "<pedido>||<nº>||<cor>": "Desmembrado" } }`.
   A chave da linha é a MESMA de `desmLineKey` em admin/dispo.html — se
   uma mudar, a outra tem de mudar junto, senão esta peça deixa de ver o
   que está lá.

   "Fora da fila" NÃO conta: o cliente saiu da fila por estar inativo no
   EBM, o serviço continua por fazer, e cancelar ainda é legítimo.
   ══════════════════════════════════════════════════════════════════════ */
(function (global) {
  'use strict';

  var URL_WORKER = 'https://repasse-worker-cms.marcosrep-cms.workers.dev/';

  function texto(v) {
    return String(v == null ? '' : v).trim();
  }

  /* A mesma chave de desmLineKey (admin/dispo.html). O meio é o Nº do
     lote; pedidos antigos não têm Nº e caem no GCI, depois no código. */
  function chaveLinha(order, item) {
    order = order || {};
    item = item || {};
    var meio = texto(item.num) || texto(item.gci) || texto(item.codigo);
    return texto(order.id) + '||' + meio + '||' + texto(item.cor);
  }

  /* Os itens do pedido que JÁ foram digitados no EBM.
     `mapa` é o objeto que o Worker devolve. Devolve uma entrada por
     lote, com o que a mensagem precisa dizer. */
  function itensJaSaidos(order, mapa) {
    var saiu = [];
    if (!order || !mapa) return saiu;
    var itens = order.items || order.itens || [];
    var vistos = {};
    for (var i = 0; i < itens.length; i++) {
      var item = itens[i] || {};
      var num = texto(item.num);
      var marcas = mapa['lote:' + num];
      if (!marcas) continue;
      var marca = String(marcas[chaveLinha(order, item)] || '').toLowerCase();
      // só "desmembrado"/"finalizado" (o nome antigo) travam
      if (marca !== 'desmembrado' && marca !== 'finalizado') continue;
      if (vistos[num]) continue;
      vistos[num] = true;
      saiu.push({
        num: num,
        gci: texto(item.gci),
        produto: texto(item.produto || item.nome || item.descricao),
        cor: texto(item.cor),
        pares: Number(item.totalUnits || item.qty || item.pares || 0)
      });
    }
    return saiu;
  }

  /* A carga é SOB DEMANDA e fica em cache: são ~100 KB, que não se
     cobram de quem só abre a vitrine para olhar. Quem paga é só quem
     clica em cancelar. */
  var _cache = null;
  var _carregando = null;

  function carregar(force) {
    if (_cache && !force) return Promise.resolve(_cache);
    if (_carregando && !force) return _carregando;
    _carregando = fetch(URL_WORKER, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'get' })
    }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (j) {
      _cache = (j && typeof j === 'object') ? j : {};
      _carregando = null;
      return _cache;
    }).catch(function (e) {
      _carregando = null;
      throw e;
    });
    return _carregando;
  }

  /* O atalho das telas: carrega e responde sobre UM pedido.
     Se o Worker não responder, devolve `{ erro: true, itens: [] }` —
     quem chama decide. Barrar por não ter conseguido perguntar seria
     impedir um cancelamento legítimo por causa de rede. */
  function conferir(order) {
    return carregar().then(function (mapa) {
      return { erro: false, itens: itensJaSaidos(order, mapa) };
    }).catch(function (e) {
      console.warn('[desmembrado] não deu para conferir', e);
      return { erro: true, itens: [] };
    });
  }

  /* A frase que as telas mostram. Uma só, para o vendedor e o escritório
     lerem a mesma coisa. */
  function resumo(itens) {
    if (!itens || !itens.length) return '';
    return itens.map(function (x) {
      return 'Nº ' + x.num + ' · ' + (x.produto || '—')
           + ' · ' + (x.cor || '—');
    }).join('\n');
  }

  global.Desmembrado = {
    chaveLinha: chaveLinha,
    itensJaSaidos: itensJaSaidos,
    carregar: carregar,
    conferir: conferir,
    resumo: resumo,
    _limparCache: function () { _cache = null; _carregando = null; }
  };
})(window);
