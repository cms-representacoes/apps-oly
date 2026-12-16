// Testes das contas do pedido do GTM pelo Nexo (js/pedido-gtm.js). Rodar: node --test testes/
import test from 'node:test'; import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const G = createRequire(import.meta.url)('../js/pedido-gtm.js');

test('prazo falado', () => {
  assert.equal(G.prazoDoTexto('Z04'), 'Z04 - 28 D');
  assert.equal(G.prazoDoTexto('z 8'), 'Z08 - 56 D');
  assert.equal(G.prazoDoTexto('28 dias'), 'Z04 - 28 D');
  assert.equal(G.prazoDoTexto('28/56/84'), 'Z30 - 28/56/84 D');
  assert.equal(G.prazoDoTexto('28, 56 e 84'), 'Z30 - 28/56/84 D');
  assert.equal(G.prazoDoTexto('56/3'), 'Z30 - 28/56/84 D');
  assert.equal(G.prazoDoTexto('à vista'), 'Z01 - A VISTA');
  assert.equal(G.prazoDoTexto('28/56 com +56'), 'Z19 - 28/56 D');
  assert.equal(G.prazoDoTexto('sem campanha'), null);
  assert.equal(G.prazoDoTexto('30 dias'), null);
});
test('campanha falada', () => {
  assert.equal(G.campanhaDoTexto('sem campanha', 'OLY'), '');
  assert.equal(G.campanhaDoTexto('nenhuma', 'OLY'), '');
  assert.equal(G.campanhaDoTexto('+56', 'OLY'), 'CO693 +56DD OLY');
  assert.equal(G.campanhaDoTexto('+28', 'UA'), 'CO684 +28DD UA');
  assert.equal(G.campanhaDoTexto('campanha de 56', 'UA'), 'CO690 +56DD UA');
  assert.equal(G.campanhaDoTexto('CO692', 'OLY'), 'CO692 +28DD OLY');
  assert.equal(G.campanhaDoTexto('28 dias', 'OLY'), undefined);
});
test('caixas faladas', () => {
  assert.equal(G.caixasDoTexto('2', 6), 2);
  assert.equal(G.caixasDoTexto('duas', 6), 2);
  assert.equal(G.caixasDoTexto('3 caixas', 6), 3);
  assert.equal(G.caixasDoTexto('todas', 6), 6);
  assert.equal(G.caixasDoTexto('o lote inteiro', 6), 6);
  assert.equal(G.caixasDoTexto('10', 6), 6);
  assert.equal(G.caixasDoTexto('qual a grade?', 6), null);
});
test('lotes da frase', () => {
  assert.deepEqual(G.lotesDoTexto('gera um pedido do lote 494'), [{ num: '494', caixas: null }]);
  assert.deepEqual(G.lotesDoTexto('pedido dos lotes 494 e 496'), [{ num: '494', caixas: null }, { num: '496', caixas: null }]);
  assert.deepEqual(G.lotesDoTexto('2 caixas do lote 494'), [{ num: '494', caixas: 2 }]);
  assert.deepEqual(G.lotesDoTexto('lote 494 com 3 caixas e o 496'), [{ num: '494', caixas: 3 }, { num: '496', caixas: null }]);
  assert.deepEqual(G.lotesDoTexto('pedido do elevado'), []);
  assert.deepEqual(G.lotesDoTexto('quero 1 caixa do lote 712 para o jorge, cliente 58568, prazo 28/56/84 sem campanha'), [{ num: '712', caixas: 1 }]);
  assert.deepEqual(G.lotesDoTexto('lotes 710, 711 e o 713'), [{ num: '710', caixas: null }, { num: '711', caixas: null }, { num: '713', caixas: null }]);
  assert.deepEqual(G.lotesDoTexto('gera um pedido do lote 710 pro 18529'), [{ num: '710', caixas: null }]);
});
const row = { num: '494', codigo: '43353470', produto: 'ELEVADO', cor: 'ALGDNA', saldo: 72, colecao: '1S27', dataEntrega: '30/01/2027', gci: '123', ebm: '', grade: { 34: 1, 35: 2, 36: 3, 37: 3, 38: 2, 39: 1, 40: null } };
test('saldo: desconta os pedidos vivos', () => {
  const pedidos = [{ status: 'Pendente', preposto: { codigo: '1' }, items: [{ num: '494', mode: 'boxed', amount: 2, packSize: 12 }] },
                   { status: 'Cancelado', items: [{ num: '494', mode: 'boxed', amount: 4, packSize: 12 }] }];
  const [r] = G.conferirSaldo([{ num: '494', codigo: '43353470', caixas: 5 }], { dispo: [row], pedidos, rateio: {}, preposto: '114611' });
  assert.equal(r.cabe, 4); assert.equal(r.pack, 12);
});
test('saldo: lote virou outro produto = esgotou', () => {
  const [r] = G.conferirSaldo([{ num: '494', codigo: '99999999', caixas: 1 }], { dispo: [row], pedidos: [], rateio: {}, preposto: '1' });
  assert.equal(r.cabe, 0);
});
test('saldo: cota do rateio é teto do vendedor e aviso da CMS', () => {
  const rateio = { 494: { 114611: 24 } };
  assert.equal(G.conferirSaldo([{ num: '494', codigo: '43353470', caixas: 5 }], { dispo: [row], pedidos: [], rateio, preposto: '114611' })[0].cabe, 2);
  const cms = G.conferirSaldo([{ num: '494', codigo: '43353470', caixas: 5 }], { dispo: [row], pedidos: [], rateio, preposto: '114611', cms: true })[0];
  assert.equal(cms.cabe, 6); assert.equal(cms.furo, 2);
});
test('prazo único: pedido em aberto que manda', () => {
  const pedidos = [{ id: 'A', clienteCodigo: '18529', status: 'Aprovado', createdAt: '2026-12-01', prazo: 'Z08 - 56 D', campanha: '', items: [{ num: '9' }] },
                   { id: 'B', clienteCodigo: '18529', status: 'Cancelado', createdAt: '2026-11-01', items: [] }];
  const ant = G.pedidosQueMandamNoPrazo(pedidos, {}, '18529');
  assert.deepEqual(ant.map(p => p.id), ['A']);
  assert.equal(G.difereNoPrazo(ant[0], 'Z08 - 56 D', ''), false);
  assert.equal(G.difereNoPrazo(ant[0], 'Z04 - 28 D', ''), true);
  // desmembrado inteiro sai da conta
  assert.equal(G.pedidosQueMandamNoPrazo(pedidos, { 'lote:9': { 'A||9||': 'Desmembrado' } }, '18529').length, 0);
});
test('duplicata: mesmo mês x outro mês', () => {
  const pedidos = [{ id: 'P1', clienteCodigo: '18529', status: 'Pendente', items: [{ codigo: '43353470', cor: 'ALGDNA', prevFaturamento: '30/01/2027' }] },
                   { id: 'P2', clienteCodigo: '18529', status: 'Pendente', items: [{ codigo: '43353470', cor: 'ALGDNA', prevFaturamento: '28/02/2027' }] }];
  const d = G.duplicatas(pedidos, '18529', [{ codigo: '43353470', cor: 'ALGDNA', data: '30/01/2027' }]);
  assert.deepEqual(d.iguais.map(x => x.pedido), ['P1']); assert.deepEqual(d.outros.map(x => x.pedido), ['P2']);
});
test('pedido no formato do Repasses', () => {
  const p = G.montarPedido({ linhas: [{ row, caixas: 2, pack: 12 }], cliente: '18529', clienteNome: 'TALENTUS', preposto: '114611', prepostoNome: 'JORGE',
    prazo: 'Z08 - 56 D', campanha: 'CO693 +56DD OLY', observacoes: 'Pedido feito pelo Nexo', agora: new Date('2026-12-16T15:00:00') });
  assert.equal(p.status, 'Pendente'); assert.match(p.id, /^PED-20261216\d{6}-\d{3}$/);
  assert.deepEqual(p.totals, { packs: 2, units: 24 });
  const it = p.items[0];
  assert.equal(it.num, '494'); assert.equal(it.colecao, '1S27'); assert.equal(it.mode, 'boxed'); assert.equal(it.prevFaturamento, '30/01/2027');
  assert.deepEqual(it.grade.map(g => g.size), ['34', '35', '36', '37', '38', '39']);
  assert.equal(p.observacoes, 'Pedido feito pelo Nexo'); assert.equal(p.preposto.codigo, '114611');
});
