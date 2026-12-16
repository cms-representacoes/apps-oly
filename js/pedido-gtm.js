/* ============================================================================
   PEDIDO DO GTM PELO NEXO — as contas (16/12/2026)
   ----------------------------------------------------------------------------
   O vendedor pede pela conversa ("gera um pedido do lote 494") e o Nexo grava
   o MESMO pedido que o Showroom grava em enviarRepasse (vitrine/index.html):
   mesmo formato, mesmos status, as mesmas conferências antes de enviar —
   saldo do lote na hora (vale quem pedir primeiro), cota do rateio, um prazo
   por cliente, produto duplicado no mês. O pedido cai no Repasses, na aba
   GTM - 1S27 (ou Repasses, se o lote for de repasse comum): quem separa é a
   coleção do lote.

   Aqui só tem conta e leitura de texto, sem tela: o Nexo (assistente/index.html)
   pergunta, mostra o resumo e envia. As listas de prazo e campanha são cópia
   das do Showroom (PRAZOS / CAMPANHAS) — mudou lá, muda aqui.
   Testes: node --test testes/
   ========================================================================== */
(function (raiz) {
  'use strict';

  const PRAZOS = ['Z01 - A VISTA','Z02 - 14 D','Z03 - 21 D','Z04 - 28 D','Z05 - 35 D','Z06 - 42 D',
    'Z07 - 49 D','Z08 - 56 D','Z09 - 63 D','Z10 - 70 D','Z11 - 77 D','Z12 - 84 D','Z13 - 91 D',
    'Z14 - 98 D','Z15 - 105 D','Z16 - 112 D','Z17 - 119 D','Z18 - 21/49 D','Z19 - 28/56 D',
    'Z20 - 35/63 D','Z21 - 42/70 D','Z22 - 49/77 D','Z23 - 56/84 D','Z24 - 63/91 D','Z25 - 70/98 D',
    'Z26 - 77/105 D','Z27 - 84/112 D','Z28 - 91/119 D','Z29 - 21/49/77 D','Z30 - 28/56/84 D',
    'Z31 - 35/63/91 D','Z32 - 42/70/98 D','Z33 - 49/77/105 D','Z34 - 56/84/112 D','Z35 - 63/91/119 D'];
  const CAMPANHAS = ['CO692 +28DD OLY','CO693 +56DD OLY','CO684 +28DD UA','CO690 +56DD UA'];
  // Os prazos que mais saem, para os botões (a lista inteira não cabe na tela do celular).
  const PRAZOS_BOTAO = ['Z01 - A VISTA', 'Z04 - 28 D', 'Z08 - 56 D', 'Z19 - 28/56 D', 'Z30 - 28/56/84 D'];

  const sem = s => String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const NUM_PALAVRA = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10,
    onze: 11, doze: 12, treze: 13, quatorze: 14, catorze: 14, quinze: 15, vinte: 20 };
  // "dois" → 2, "2" → 2; o resto, null.
  const numero = p => /^\d+$/.test(p) ? Number(p) : (NUM_PALAVRA[sem(p)] || null);

  // A marca do lote pelo código: a Under Armour tem 7 dígitos (igual ao js/disponivel.js).
  const marcaDoCodigo = c => /^\d{7}$/.test(String(c || '').trim()) ? 'UA' : 'OLY';
  const diasDoPrazo = p => (/ - (.+?) D$/.exec(p) || [])[1] || '';

  /* O prazo dito do jeito que ele fala: "Z04", "28 dias", "28/56/84", "28, 56 e 84", "56/3"
     (médio 56 em 3 parcelas), "à vista". A campanha ("+56") sai antes: não é prazo. */
  function prazoDoTexto(txt) {
    let t = sem(txt);
    if (!t.trim()) return null;
    const z = /\bz\s*0?(\d{1,2})\b/.exec(t);
    if (z) return PRAZOS.find(p => Number(p.slice(1, 3)) === Number(z[1])) || null;
    if (/\b(a\s+vista|avista)\b/.test(t)) return PRAZOS[0];
    t = t.replace(/\+\s*\d+\s*(dd|dias?)?/g, ' ').replace(/\bcampanha\s+(de\s+)?\d+/g, ' ').replace(/\bco\s*\d{3}\b/g, ' ');
    // "56/3": médio 56 em 3 parcelas (como no fazer pedido).
    const mp = /\b(\d{2,3})\s*\/\s*([2-4])\b(?!\d)/.exec(t);
    if (mp) {
      const medio = Number(mp[1]), n = Number(mp[2]);
      const achou = PRAZOS.find(p => { const d = diasDoPrazo(p).split('/').map(Number); return d.length === n && d.reduce((a, b) => a + b, 0) / n === medio; });
      if (achou) return achou;
    }
    const dias = (t.match(/\b\d{2,3}\b/g) || []).map(Number).filter(n => n >= 14 && n <= 119 && n % 7 === 0);
    if (!dias.length) return null;
    return PRAZOS.find(p => diasDoPrazo(p) === dias.join('/')) || null;
  }

  /* A campanha: "sem campanha"/"nenhuma" → '' ; "CO693" → a da lista; "+56", "campanha de 56" → a da marca.
     Não achou: undefined (a pergunta continua). */
  function campanhaDoTexto(txt, marca) {
    const t = sem(txt);
    if (/\b(sem|nenhuma|nao\s+tem|nao\s+tenho|sem\s+nada)\b/.test(t) && !/\+\s*\d/.test(t)) return '';
    const co = /\bco\s*(\d{3})\b/.exec(t);
    if (co) return CAMPANHAS.find(c => c.startsWith('CO' + co[1])) || undefined;
    const dd = /\+\s*(28|56)\b/.exec(t) || /\bcampanha\s+(?:de\s+)?(?:\+\s*)?(28|56)\b/.exec(t) || /\b(28|56)\s*(?:dd|dias?)?\s+de\s+campanha\b/.exec(t);
    if (dd) return CAMPANHAS.find(c => c.includes('+' + dd[1]) && c.endsWith(marca === 'UA' ? ' UA' : ' OLY'));
    return undefined;
  }
  const campanhasDaMarca = marca => CAMPANHAS.filter(c => c.endsWith(marca === 'UA' ? ' UA' : ' OLY'));

  /* Quantas caixas: "2", "duas", "3 caixas", "todas", "o lote inteiro". Acima do que cabe = o que cabe. */
  function caixasDoTexto(txt, max) {
    const t = sem(txt).trim();
    if (/\b(todas?|tudo|inteiro|o\s+lote\s+todo|todo\s+o\s+lote)\b/.test(t)) return max;
    const m = /^(?:quero\s+|manda\s+|pode\s+ser\s+|sao\s+|e\s+)?(\d{1,3}|[a-z]+)(?:\s*(?:cx|cxs|caixas?))?\s*[.!]?$/.exec(t) || /\b(\d{1,3}|[a-z]+)\s*(?:cx|cxs|caixas?)\b/.exec(t);
    const n = m && numero(m[1]);
    return n && n > 0 ? Math.min(n, max || n) : null;
  }

  /* Os lotes da frase: "pedido do lote 494", "lotes 494 e 496", "2 caixas do lote 494 e o 496".
     [{ num, caixas|null }] — caixas só quando vêm coladas no lote. */
  function lotesDoTexto(txt) {
    const t = sem(txt);
    const NUMQ = '(\\d{1,3}|um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez)';
    // Só vale o número colado em "lote(s)" e a sequência dele ("lotes 494, 496 e o 498"): o código do
    // cliente e os dias do prazo, na mesma frase, não são lote.
    const item = `(\\d{2,5})(?![\\d/])(?:\\s+com\\s+${NUMQ}\\s*(?:cx|cxs|caixas?))?`;
    const re = new RegExp(`(?:${NUMQ}\\s*(?:cx|cxs|caixas?)\\s+(?:do|no|dos|nos)\\s+)?\\blotes?\\s+(?:n[ºo°.]?\\s*)?${item}((?:\\s*(?:,|\\be\\b)\\s*(?:o\\s+)?${item})*)`, 'g');
    const out = [], vistos = new Set();
    const poe = (num, cx) => { if (!vistos.has(num)) { vistos.add(num); out.push({ num, caixas: (cx && numero(cx)) || null }); } };
    let m;
    while ((m = re.exec(t))) {
      poe(m[2], m[1] || m[3]);
      const resto = m[4] || '';
      const r2 = new RegExp(item, 'g'); let k;
      while ((k = r2.exec(resto))) poe(k[1], k[2]);
    }
    return out;
  }

  // Algumas planilhas chegam com Código e Produto trocados (igual ao js/disponivel.js): [código, nome].
  const desinv = row => { const c = String(row.codigo || '').trim(), p = String(row.produto || '').trim(); return c && p && !/^\d+$/.test(c) && /^\d+$/.test(p) ? [p, c] : [c, p]; };
  // Pares de uma caixa = soma da grade da linha da DISPO (12 na Olympikus, 6 em parte da UA).
  const paresDaCaixa = grade => Object.values(grade || {}).reduce((s, v) => s + (Number(v) > 0 ? Number(v) : 0), 0) || 12;

  /* ── conferências (as mesmas do enviarRepasse) ───────────────────────── */
  const RESERVA = new Set(['PENDENTE', 'EM ANALISE', 'APROVADO', 'ATENDIDO PARCIALMENTE']);
  const up = s => sem(s).toUpperCase().trim();
  const reservaSaldo = p => p && !p.archived && RESERVA.has(up(p.status || 'Pendente'));
  const unidadesDoItem = it => Number(it.totalUnits) || (it.mode === 'boxed' ? Number(it.amount || 0) * Number(it.packSize || 12) : Number(it.amount || 0));
  const mesAnoDaData = v => {
    const t = String(v == null ? '' : v).trim();
    let m = /^(\d{4})-(\d{2})/.exec(t); if (m) return m[1] + '-' + m[2];
    m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(t); if (m) return m[3] + '-' + m[2];
    return '';
  };

  /* Quantas caixas cabem em cada item agora: saldo do lote menos o que os pedidos vivos seguram; com rateio,
     a cota do vendedor é teto (para a CMS é só aviso: vira "furo"). O Nº é a chave; se o lote daquele Nº
     agora é outro produto, esgotou. */
  function conferirSaldo(itens, { dispo, pedidos, rateio, preposto, cms }) {
    const porNum = new Map((dispo || []).map(r => [String(r.num || '').trim(), r]));
    const reservado = new Map(), doVendedor = new Map();
    for (const p of pedidos || []) {
      if (!reservaSaldo(p)) continue;
      const dele = String(p.preposto && p.preposto.codigo || '').trim() === String(preposto);
      for (const it of p.items || []) {
        const num = String(it && it.num || '').trim(); if (!num) continue;
        const u = unidadesDoItem(it);
        reservado.set(num, (reservado.get(num) || 0) + u);
        if (dele) doVendedor.set(num, (doVendedor.get(num) || 0) + u);
      }
    }
    return itens.map(it => {
      const row = porNum.get(String(it.num));
      const mesmo = row && desinv(row)[0] === String(it.codigo || '').trim();
      const pack = it.pack || paresDaCaixa(row && row.grade);
      let livre = mesmo ? Math.max(0, Number(row.saldo || 0) - (reservado.get(String(it.num)) || 0)) : 0;
      let porCota = false, furo = null;
      const cota = rateio && typeof rateio === 'object' ? rateio[String(it.num)] : null;
      if (mesmo && cota && typeof cota === 'object') {
        const teto = Math.max(0, Number(cota[preposto] || 0) - (doVendedor.get(String(it.num)) || 0));
        if (teto < livre) {
          if (cms) { if (it.caixas * pack > teto) furo = Math.floor(teto / pack); }
          else { livre = teto; porCota = true; }
        }
      }
      return { num: it.num, row, cabe: Math.floor(livre / pack), pack, porCota, furo };
    });
  }

  // O desmembramento já feito tira o pedido da conta do prazo (igual ao Showroom).
  const DESM_PRONTA = new Set(['DESMEMBRADO', 'FINALIZADO']);
  const chaveLinhaDesm = (p, it) => `${p.id}||${String(it && it.num || '').trim() || String(it && it.gci || '').trim() || String(it && it.codigo || '').trim()}||${(it && it.cor) || ''}`;
  function porDesmembrar(p, marcas) {
    const itens = (p && p.items) || [];
    if (!itens.length) return true;
    return itens.some(it => { const lote = (marcas || {})[`lote:${String(it && it.num || '').trim()}`]; return !DESM_PRONTA.has(up((lote && lote[chaveLinhaDesm(p, it)]) || '')); });
  }
  // Os pedidos do cliente que ainda mandam no prazo, do mais antigo para o mais novo (de qualquer vendedor).
  function pedidosQueMandamNoPrazo(pedidos, marcas, cliente) {
    const c = String(cliente || '').trim();
    return (pedidos || []).filter(p => {
      if (!p || p.archived || String(p.clienteCodigo || '').trim() !== c) return false;
      const st = up(p.status || 'Pendente');
      if (st.startsWith('CANCEL') || st.startsWith('REJEIT')) return false;
      return porDesmembrar(p, marcas);
    }).sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
  }
  const difereNoPrazo = (p, prazo, campanha) => up(p && p.prazo) !== up(prazo) || up(p && p.campanha) !== up(campanha);

  /* O mesmo artigo+cor para o mesmo cliente em outro pedido de repasse/GTM: no MESMO mês é duplicidade;
     em outro mês é só informação. */
  function duplicatas(pedidos, cliente, linhas) {
    const quer = new Map();
    for (const l of linhas) { const k = `${up(l.codigo)}|${up(l.cor)}`; if (!quer.has(k)) quer.set(k, new Set()); const m = mesAnoDaData(l.data); if (m) quer.get(k).add(m); }
    const iguais = [], outros = [];
    for (const p of pedidos || []) {
      if (up(p && p.clienteCodigo) !== up(cliente) || String(p.status || '') === 'Cancelado') continue;
      for (const it of p.items || []) {
        const meses = quer.get(`${up(it.codigo)}|${up(it.cor)}`);
        if (!meses) continue;
        const mes = mesAnoDaData(it.prevFaturamento);
        (mes && meses.has(mes) ? iguais : outros).push({ pedido: p.id, status: p.status || 'Pendente', produto: it.produto || it.codigo, cor: it.cor, mes });
      }
    }
    return { iguais, outros };
  }

  function idPedido(d = new Date()) {
    const z = n => String(n).padStart(2, '0');
    return `PED-${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}-${100 + Math.floor(Math.random() * 900)}`;
  }

  /* O pedido no formato do Repasses — campo a campo como o enviarRepasse do Showroom.
     linhas: [{ row (linha da DISPO), caixas, pack }] */
  function montarPedido({ linhas, cliente, clienteNome, preposto, prepostoNome, prazo, campanha, observacoes, isDuplicate, avisoCarteira, avisoCarteiraInfo, agora }) {
    const quando = (agora || new Date()).toISOString();
    const items = linhas.map(({ row, caixas, pack }) => {
      const [cod, nome] = desinv(row);
      return {
        codigo: cod, produto: nome || cod, cor: String(row.cor || '').trim().toUpperCase(),
        num: String(row.num || '').trim(), gci: String(row.gci || '').trim(), ebm: String(row.ebm || '').trim(),
        amount: caixas, mode: 'boxed', packSize: pack, totalUnits: caixas * pack,
        grade: Object.entries(row.grade || {}).filter(([, q]) => Number(q) > 0).map(([size, qty]) => ({ size, qty: Number(qty) })),
        prevFaturamento: String(row.dataEntrega || '').trim(),
        colecao: String(row.colecao || '').trim().toUpperCase(),
      };
    });
    return {
      id: idPedido(agora || new Date()), createdAt: quando, updatedAt: quando, status: 'Pendente', archived: false,
      isDuplicate: !!isDuplicate, avisoCarteira: !!avisoCarteira, avisoCarteiraInfo: avisoCarteira ? (avisoCarteiraInfo || null) : null,
      preposto: { codigo: String(preposto), nome: prepostoNome || '' },
      clienteCodigo: String(cliente), clienteNome: clienteNome || '',
      prazo, campanha: campanha || '', observacoes: observacoes || '',
      totals: { packs: items.reduce((a, i) => a + i.amount, 0), units: items.reduce((a, i) => a + i.totalUnits, 0) },
      items,
    };
  }

  raiz.PEDIDO_GTM = { PRAZOS, CAMPANHAS, PRAZOS_BOTAO, marcaDoCodigo, prazoDoTexto, campanhaDoTexto, campanhasDaMarca, caixasDoTexto, lotesDoTexto,
    paresDaCaixa, desinv, conferirSaldo, pedidosQueMandamNoPrazo, difereNoPrazo, duplicatas, montarPedido, mesAnoDaData, idPedido };
  if (typeof module !== 'undefined' && module.exports) module.exports = raiz.PEDIDO_GTM;
})(typeof window !== 'undefined' ? window : globalThis);
