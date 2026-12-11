// Testes das contas do "fazer pedido" do Nexo (js/pedido-novo.js). Rodar: node --test testes/
import test from 'node:test'; import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const P = createRequire(import.meta.url)('../js/pedido-novo.js');
const d = s => new Date(s + 'T12:00:00');

// ---- Task 1: vocabulário e datas
test('grade 37-42 123321', () => assert.deepEqual(P.lerGrade('do 37-42', '123321'), { tam: { 37: 1, 38: 2, 39: 3, 40: 3, 41: 2, 42: 1 }, soma: 12 }));
test('grade 37 ao 42 com 5 dígitos é erro', () => assert.ok(P.lerGrade('37 ao 42', '12332').erro));
test('caixas', () => { assert.deepEqual(P.lerCaixas('01 cx'), { caixas: 1, porCaixa: 12 }); assert.deepEqual(P.lerCaixas('1cx de 6'), { caixas: 1, porCaixa: 6 }); assert.deepEqual(P.lerCaixas('2 cxs'), { caixas: 2, porCaixa: 12 }); });
test('prazo', () => { assert.deepEqual(P.lerPrazo('56/3'), { prazoMedio: 56, parcelas: 3 }); assert.deepEqual(P.lerPrazo('28/56/84'), { prazoMedio: 56, parcelas: 3 }); });
test('campanha', () => { assert.equal(P.campanhaDe('OLY', '+56'), 'CO693'); assert.equal(P.campanhaDe('UA', '+28'), 'CO684'); assert.equal(P.campanhaDe('OLY', ''), ''); });
test('próximo dia útil pula fim de semana e feriado', () => { assert.equal(P.fmtBr(P.proximoDiaUtil(d('2026-12-11'))), '14/12/2026'); assert.equal(P.fmtBr(P.proximoDiaUtil(d('2026-12-31'))), '04/01/2027'); });
test('quinzena vira o ano em dezembro', () => { assert.equal(P.fmtBr(P.dataDaQuinzena('2Q_JAN', d('2026-12-10'))), '18/01/2027'); assert.equal(P.fmtBr(P.dataDaQuinzena('1Q_MAR', d('2026-12-10'))), '01/03/2027'); });

// ---- Task 2: catálogo de calçados e casamento produto/cor
const PRODS = [
  { codigo: '43395156', produto: 'MARTE', cor: 'PT/DRD', categoria: 'FTW', marca: 'Olympikus', genero: 'Masculino' },
  { codigo: '43395156', produto: 'MARTE', cor: 'PTRLEO', categoria: 'FTW', marca: 'Olympikus', genero: 'Masculino' },
  { codigo: '43400001', produto: 'COSMO', cor: 'PTO/BG', categoria: 'FTW', marca: 'Olympikus', genero: 'Feminino' },
  { codigo: '43400001', produto: 'COSMO', cor: 'BCO/AZ', categoria: 'FTW', marca: 'Olympikus', genero: 'Feminino' },
  { codigo: 'OIMSA1', produto: 'CAMISETA', cor: 'PTO', categoria: 'V&A', marca: 'Olympikus' },
];
const CAT = P.montarCatalogo(PRODS, []);
test('cor única por prefixo', () => assert.equal(P.casarProduto('cosmo', 'pto', CAT).ok.cor, 'PTO/BG'));
test('preto ambíguo pergunta', () => assert.equal(P.casarProduto('marte', 'PRETO', CAT).opcoes.length, 2));
test('barra ausente', () => assert.equal(P.casarProduto('MARTE', 'PT DRD', CAT).ok.cor, 'PT/DRD'));
test('nome com erro sugere', () => { const r = P.casarProduto('marrte', 'pt drd', CAT); assert.ok(r.nenhum); assert.equal(r.parecidos[0], 'MARTE'); });
test('vestuário fica fora do catálogo', () => assert.ok(CAT.every(i => i.produto !== 'CAMISETA')));
test('disponibilidade ganha do cadastro', () => assert.equal(P.montarCatalogo([{ codigo: '1', produto: 'X', cor: 'A', categoria: 'FTW', marca: 'Olympikus' }],
  [{ artigo: '1', descricao: 'X NOVO', cor: 'A', categoriaProduto: 'TENIS', marca: 'OLY' }])[0].produto, 'X NOVO'));
test('cor sem nada parecido devolve as cores do produto', () => { const r = P.casarProduto('marte', 'verde', CAT); assert.ok(r.opcoes && r.opcoes.length === 2); assert.ok(r.semCor); });

// ---- Task 3: o que falta, data imediata e linhas do EBM
const PED = { comissionista: '114611', clientes: [{ codigo: '15392' }, { codigo: '108766' }], prazo: { prazoMedio: 56, parcelas: 3 }, campanha: '+56',
  itens: [{ artigo: '43395156', produto: 'MARTE', cor: 'PT/DRD', marca: 'OLY', faixa: '37-42', comp: '123321', caixas: 2, porCaixa: 12, data: '2027-01-18', imediato: false, tabela: '' }] };
const col = n => P.CABECALHO_EBM.indexOf(n);
test('nada falta', () => assert.equal(P.faltando(PED), null));
test('falta prazo', () => assert.equal(P.faltando({ ...PED, prazo: null }).campo, 'prazo'));
test('falta comissionista primeiro', () => assert.equal(P.faltando({ ...PED, comissionista: '', prazo: null }).campo, 'comissionista'));
test('caixa de 6 com grade de 12 pede a grade', () => assert.equal(P.faltando({ ...PED, itens: [{ ...PED.itens[0], porCaixa: 6 }] }).campo, 'grade'));
test('falta data quando não é imediato', () => assert.equal(P.faltando({ ...PED, itens: [{ ...PED.itens[0], data: '' }] }).campo, 'data'));
test('linhas: 2 clientes, total = grade × caixas', () => {
  const { aoa } = P.linhasEbm(PED), r = aoa[1];
  assert.equal(aoa[0].length, 64); assert.equal(aoa.length, 3); assert.equal(r[col('Nº')], 1); assert.equal(aoa[2][col('Nº')], 2);
  assert.equal(r[col('40')], 6); assert.equal(r[col('Total')], 24); assert.equal(r[col('Tabela de Preço')], 'OL032');
  assert.equal(r[col('Campanha')], 'CO693'); assert.equal(r[col('Data Firme')], 'N'); assert.equal(r[col('Forma de Embalar')], 'M');
  assert.equal(r[col('Data de Faturamento')], '18/01/2027'); assert.equal(r[col('Quantidade de Caixas')], 2);
  assert.equal(r[col('Prazo Médio')], 56); assert.equal(r[col('Número de Parcelas')], 3); assert.equal(r[col('Comissionista')], '114611'); assert.equal(r[col('Cliente')], '15392'); });
test('OLY e UA do mesmo cliente viram dois Nº', () => {
  const p = { ...PED, clientes: [{ codigo: '15392' }], itens: [PED.itens[0], { ...PED.itens[0], artigo: '3026', marca: 'UA' }] };
  const { aoa } = P.linhasEbm(p); assert.deepEqual(aoa.slice(1).map(r => r[col('Nº')]), [1, 2]);
  assert.equal(aoa[2][col('Tabela de Preço')], 'UA040'); assert.equal(aoa[2][col('Campanha')], 'CO690'); });
test('promocional substitui a tabela', () => assert.equal(P.linhasEbm({ ...PED, itens: [{ ...PED.itens[0], tabela: 'E4867' }] }).aoa[1][col('Tabela de Preço')], 'E4867'));
test('um tamanho só embala S', () => assert.equal(P.linhasEbm({ ...PED, itens: [{ ...PED.itens[0], faixa: '40-40', comp: '6', porCaixa: 6, caixas: 1 }] }).aoa[1][col('Forma de Embalar')], 'S'));
test('imediato com estoque', () => assert.equal(P.dataImediata({ pronta: { total: 50 } }, 24, d('2026-12-10')).data, '2026-12-11'));
test('imediato pela produção', () => assert.equal(P.dataImediata({ quinzenas: { '2Q_DEZ': 10, '2Q_JAN': 900 } }, 24, d('2026-12-10')).data, '2027-01-18'));
test('sem disponibilidade avisa e segue', () => { const r = P.dataImediata(null, 24, d('2026-12-10')); assert.equal(r.origem, 'sem'); assert.match(r.aviso, /24 pares/); assert.equal(r.data, '2026-12-11'); });
test('data pedida antes da produção avisa', () => { const disp = { quinzenas: { '2Q_FEV': 900 } };
  assert.match(P.confereData(disp, 24, '2027-01-18', d('2026-12-10')), /fev/i); assert.equal(P.confereData(disp, 24, '2027-03-01', d('2026-12-10')), ''); });

// ---- Revisão final (10/12/2026)
test('prazo com campanha não vira parcela', () => { assert.deepEqual(P.lerPrazo('28/56/84 +56'), { prazoMedio: 56, parcelas: 3 }); assert.deepEqual(P.lerPrazo('56/3 +56'), { prazoMedio: 56, parcelas: 3 }); });
test('tamanho fora de 28–48 é erro', () => assert.ok(P.lerGrade('26-31', '123321').erro));

// ---- O que a IA esquecer, o texto completa (11/12/2026)
test('lê os campos direto do texto do Marte', () => assert.deepEqual(P.lerDoTexto('faz um pedido de Marte preto pro 18529, do 37-42, 123321, 1cx, 56/3 +56, imediato'),
  { faixa: '37-42', comp: '123321', caixas: { caixas: 1, porCaixa: 12 }, imediato: true, data: '', prazo: { prazoMedio: 56, parcelas: 3 }, campanha: '+56', produto: 'Marte preto' }));
test('lista de códigos não vira composição', () => { const r = P.lerDoTexto('15392\n108766\n13186\n10641\n01 cx de cosmo pto\n37 ao 42'); assert.equal(r.comp, ''); assert.equal(r.faixa, '37-42'); assert.deepEqual(r.caixas, { caixas: 1, porCaixa: 12 }); });
test('data dd/mm não vira prazo', () => { const r = P.lerDoTexto('marte 37-42 123321 1cx pra 20/01, 28/56/84'); assert.equal(r.data, '20/01'); assert.deepEqual(r.prazo, { prazoMedio: 56, parcelas: 3 }); });
test('data com ano é data', () => assert.equal(P.lerDoTexto('pra 20/01/2027').data, '20/01/2027'));
test('cor grudada no nome ("cosmo pto")', () => assert.equal(P.casarProduto('cosmo pto', '', CAT).ok.cor, 'PTO/BG'));
test('produto lido do texto', () => {
  assert.equal(P.lerDoTexto('faz um pedido de Marte preto pro 18529, do 37-42, 123321').produto, 'Marte preto');
  assert.equal(P.lerDoTexto('15392\n108766\n01 cx de cosmo pto\n37 ao 42').produto, 'cosmo pto');
  assert.equal(P.lerDoTexto('faz um pedido de Veloz 4 preto pros 21209 1948498').produto, 'Veloz 4 preto'); });

// ---- Prazo do cliente pelo histórico da grade (11/12)
const GRADE = [{ aba: 'OLY FTW EM ABERTO', cab: ['Marca', 'Cliente', 'Cond. Pag', 'Prazo', 'Qtd Parc.', 'Dt Registro'], l: [
  ['OLY', '18529', '28/56/84', 56, '3', '11/11/2026'],
  ['OLY', '18529', '35/63/91', 63, '3', '22/06/2026'],
  ['UA', '18529', '', 28, '1', '01/12/2026'],
  ['OLY', '999', '', 0, '', '01/12/2026'],
] }, { aba: 'UA FTW EM ABERTO', cab: ['Cliente', 'Prazo', 'Qtd Parc.', 'Dt Registro'], l: [['777', 91, '2', '05/12/2026']] }];
test('histórico: último pedido da mesma marca', () => {
  const I = P.indicePrazos(GRADE);
  assert.deepEqual(P.prazoDoCliente(I, '18529', ['OLY']), { prazoMedio: 56, parcelas: 3, cond: '28/56/84', data: '2026-11-11', marca: 'OLY' });
  assert.equal(P.prazoDoCliente(I, '18529', ['UA']).prazoMedio, 28);
});
test('histórico: sem a marca, vale o mais recente de qualquer uma', () => assert.equal(P.prazoDoCliente(P.indicePrazos(GRADE), '18529', ['XX']).prazoMedio, 28));
test('histórico: prazo zero não conta e marca sai da aba', () => {
  const I = P.indicePrazos(GRADE);
  assert.equal(P.prazoDoCliente(I, '999', ['OLY']), null);
  assert.equal(P.prazoDoCliente(I, '777', ['UA']).marca, 'UA');
  assert.equal(P.prazoDoCliente(I, '123', ['OLY']), null);
});
test('falta prazo só dos clientes sem histórico', () => {
  const p = { ...PED, prazo: null, clientes: [{ codigo: '18529', prazo: { prazoMedio: 56, parcelas: 3 } }, { codigo: '70408' }, { codigo: '60437' }] };
  const f = P.faltando(p); assert.equal(f.campo, 'prazo'); assert.deepEqual(f.clientes, ['70408', '60437']);
  assert.match(f.pergunta, /70408, 60437/);
});
test('todos com prazo do histórico: nada falta', () => assert.equal(P.faltando({ ...PED, prazo: null, clientes: [{ codigo: '1', prazo: { prazoMedio: 56, parcelas: 3 } }] }), null));
test('prazo dito no texto vale para todos', () => {
  const p = { ...PED, prazo: { prazoMedio: 35, parcelas: 2 }, clientes: [{ codigo: '1', prazo: { prazoMedio: 56, parcelas: 3 } }] };
  assert.equal(P.linhasEbm(p).aoa[1][col('Prazo Médio')], 35);
});
test('linha do EBM usa o prazo de cada cliente', () => {
  const p = { ...PED, prazo: null, clientes: [{ codigo: '1', prazo: { prazoMedio: 56, parcelas: 3 } }, { codigo: '2', prazo: { prazoMedio: 91, parcelas: 2 } }] };
  const a = P.linhasEbm(p).aoa; assert.deepEqual(a.slice(1).map(r => [r[col('Prazo Médio')], r[col('Número de Parcelas')]]), [[56, 3], [91, 2]]);
});

// ---- Ajustes por cliente e grade sem faixa (11/12, teste dele)
const CLIS = [{ codigo: '18529', nome: 'TALENTUS' }, { codigo: '70408', nome: 'ACAILANDIA MAGAZINE LTDA' }, { codigo: '60437', nome: 'MATRIZ ESPORTE' }];
test('ajuste: "talentus tem campanha +56 dias" é só da Talentus', () => assert.deepEqual(P.ajusteDoTexto('talentus tem campanha +56 dias', CLIS), { clientes: ['18529'], campanha: '+56' }));
test('ajuste: código e prazo', () => assert.deepEqual(P.ajusteDoTexto('o 70408 é prazo 28/56/84', CLIS), { clientes: ['70408'], prazo: { prazoMedio: 56, parcelas: 3 } }));
test('ajuste: sem cliente vale para todos', () => assert.deepEqual(P.ajusteDoTexto('campanha +28 pra todos', CLIS), { clientes: null, campanha: '+28' }));
test('ajuste: sem campanha', () => assert.deepEqual(P.ajusteDoTexto('matriz sem campanha', CLIS), { clientes: ['60437'], campanha: '' }));
test('ajuste: palavra genérica do nome não casa', () => assert.equal(P.ajusteDoTexto('magazine tem campanha +56', CLIS).clientes, null));
test('ajuste: pergunta não é ajuste', () => { assert.equal(P.ajusteDoTexto('qual o prazo médio da Degraus', CLIS), null); assert.equal(P.ajusteDoTexto('boletos do 18529', CLIS), null); });
test('campanha do cliente passa por cima da geral', () => {
  const p = { ...PED, campanha: '+28', clientes: [{ codigo: '1', campanha: '+56' }, { codigo: '2' }, { codigo: '3', campanha: '' }] };
  assert.deepEqual(P.linhasEbm(p).aoa.slice(1).map(r => r[col('Campanha')]), ['CO693', 'CO692', '']);
});
test('prazo dado para o cliente passa por cima do geral', () => {
  const p = { ...PED, prazo: { prazoMedio: 35, parcelas: 2 }, clientes: [{ codigo: '1', prazo: { prazoMedio: 91, parcelas: 3, origem: 'cliente' } }, { codigo: '2', prazo: { prazoMedio: 56, parcelas: 3, origem: 'historico' } }] };
  assert.deepEqual(P.linhasEbm(p).aoa.slice(1).map(r => r[col('Prazo Médio')]), [91, 35]);
});
test('grade sem faixa pergunta os números', () => {
  const f = P.faltando({ ...PED, itens: [{ ...PED.itens[0], faixa: '', comp: '123321' }] });
  assert.equal(f.campo, 'grade'); assert.match(f.pergunta, /De que número a que número/);
});

// ---- Mês dito por extenso (11/12, "fevereiro de 2027" não era lido)
const H = d('2026-12-11'), iso = x => x && P.fmtIso(x);
test('mês: "fevereiro de 2027" = 01/02/2027 (dia útil)', () => assert.equal(iso(P.mesDoTexto('fevereiro de 2027', true, H)), '2027-02-01'));
test('mês: "fevereiro" sem ano = o próximo', () => assert.equal(iso(P.mesDoTexto('fevereiro', true, H)), '2027-02-01'));
test('mês: abreviado e com barra', () => { assert.equal(iso(P.mesDoTexto('fev/27', true, H)), '2027-02-01'); assert.equal(iso(P.mesDoTexto('fev 2027', true, H)), '2027-02-01'); assert.equal(iso(P.mesDoTexto('02/2027', true, H)), '2027-02-01'); });
test('mês: dia por extenso', () => assert.equal(iso(P.mesDoTexto('15 de fevereiro de 2027', true, H)), '2027-02-15'));
test('mês: segunda quinzena / meados = dia 16', () => { assert.equal(iso(P.mesDoTexto('2a quinzena de fevereiro', true, H)), '2027-02-16'); assert.equal(iso(P.mesDoTexto('meados de marco', true, H)), '2027-03-16'); });
test('mês: "para fevereiro", "inicio de fevereiro"', () => { assert.equal(iso(P.mesDoTexto('para fevereiro', true, H)), '2027-02-01'); assert.equal(iso(P.mesDoTexto('inicio de fevereiro de 2027', true, H)), '2027-02-01'); });
test('mês: dezembro de 2026 já passou o dia 1 = o mínimo vem de fora', () => assert.equal(iso(P.mesDoTexto('dezembro de 2026', true, H)), '2026-12-01'));
test('mês: estrito recusa frase com mais coisa', () => { assert.equal(P.mesDoTexto('qual a carteira de fevereiro', true, H), null); assert.equal(P.mesDoTexto('30 de fevereiro', true, H), null); });
test('mês: solto acha no meio da frase', () => assert.equal(iso(P.mesDoTexto('pedido do marte para fevereiro de 2027, 1cx', false, H)), '2027-02-01'));
test('mês: "dez caixas" solto não é dezembro', () => assert.equal(P.mesDoTexto('quero dez caixas do marte', false, H), null));
test('mês: "dez" como resposta é dezembro', () => assert.equal(iso(P.mesDoTexto('dez', true, H)), '2026-12-01'));

// ---- Formas de dizer o mês (11/12, segunda rodada)
for (const [frase, esp] of [
  ['02-fev', '2027-02-01'], ['02/fev', '2027-02-01'], ['fev', '2027-02-01'], ['mês 02', '2027-02-01'], ['mes 2 de 2027', '2027-02-01'],
  ['1q fev', '2027-02-01'], ['2q fev', '2027-02-16'], ['2Q_FEV', '2027-02-16'], ['segunda quinzena de fevereiro', '2027-02-16'],
  ['2 de fevereiro', '2027-02-02'], ['20-fev', '2027-02-20'], ['fim de fev', '2027-02-25'],
]) test(`mês estrito: "${frase}"`, () => assert.equal(iso(P.mesDoTexto(frase, true, H)), esp));
for (const [frase, esp] of [
  ['faz um pedido de fluir para os clientes 21511, 11948, 63095 e 68621, todos do 37-43 grade 1232211 pra fevereiro', '2027-02-01'],
  ['pedido de marte pro 18529 37-42 123321 pra fev', '2027-02-01'],
  ['pedido de marte pro 18529 37-42 123321 entrega 02-fev', '2027-02-01'],
  ['pedido de marte pro 18529 37-42 123321 mês 03', '2027-03-01'],
  ['pedido de marte pro 18529, 2q mar', '2027-03-16'],
]) test(`mês na frase: "${frase.slice(-30)}"`, () => assert.equal(iso(P.mesDoTexto(frase, false, H)), esp));
for (const frase of ['pedido de marte preto pro 18529', 'quero dez caixas', 'set de meias', 'o cliente marcos de jan']) test(`não é mês: "${frase}"`, () => assert.equal(P.mesDoTexto(frase, false, H), null));
test('lerDoTexto pega o mês da frase', () => assert.equal(P.lerDoTexto('faz um pedido de fluir para os clientes 21511, 11948 do 37-43 grade 1232211 pra fevereiro').data, '01/02/2027'.replace('2027', String(new Date().getMonth() >= 1 ? 2027 : 2026))));

// ---- Vários produtos numa mensagem (11/12): o que a IA pôs no geral ou esqueceu, cada item completa.
const FRASE9 = 'faz um pedido pro cliente 17381 ATALHO PTO/PT 2CX DE 12 PARES 37-42 GRADE 123321 AMBAR PRETO 1CX DE 12 PARES 34-39 GRADE 123321 VOA 3 GRT/PT 1CX DE 12 PARES 37-42 GRADE 123321 TUDO PRA 12/12/2026 COMISSIONISTA JORGE';
test('vários itens: composição e data gerais da IA vão para cada item', () => {
  const r = P.completarItens([{ produto: 'ATALHO PTO/PT', caixas: 2, pares_por_caixa: 12, faixa: '37-42' }, { produto: 'AMBAR PRETO', caixas: 1, faixa: '34-39' }],
    '', { grade: '123321', previsao: '2026-12-12' });
  assert.equal(r[0].comp, '123321'); assert.equal(r[1].comp, '123321');
  assert.equal(r[0].data, '12/12/2026'); assert.equal(r[1].data, '12/12/2026');
  assert.equal(r[0].caixas, '2cx de 12');
});
test('vários itens: sem nada geral, o texto completa composição pela faixa e a data única', () => {
  const r = P.completarItens([{ produto: 'ATALHO PTO/PT', caixas: 2, faixa: '37-42' }, { produto: 'AMBAR PRETO', caixas: 1, faixa: '34-39' }], FRASE9, {});
  assert.equal(r[0].comp, '123321'); assert.equal(r[1].comp, '123321');
  assert.equal(r[0].data, '12/12/2026'); assert.equal(r[1].data, '12/12/2026');
});
test('vários itens: composição diferente por faixa não se mistura', () => {
  const r = P.completarItens([{ produto: 'A', faixa: '37-42' }, { produto: 'B', faixa: '34-39' }], 'A 37-42 grade 123321 e B 34-39 grade 122211', {});
  assert.equal(r[0].comp, '123321'); assert.equal(r[1].comp, '122211');
});
test('vários itens: mesma faixa com duas composições fica para perguntar', () => {
  const r = P.completarItens([{ produto: 'A', faixa: '37-42' }, { produto: 'B', faixa: '37-42' }], 'A 37-42 123321 e B 37-42 122211', {});
  assert.equal(r[0].comp, undefined); assert.equal(r[1].comp, undefined);
});
test('vários itens: duas datas no texto não viram de ninguém', () => {
  const r = P.completarItens([{ produto: 'A' }, { produto: 'B' }], 'A pra 12/12/2026 e B pra 20/01/2027', {});
  assert.equal(r[0].data, undefined); assert.equal(r[1].data, undefined);
});
test('vários itens: "tudo imediato" vale para todos; o que o item já tem fica', () => {
  const r = P.completarItens([{ produto: 'A' }, { produto: 'B', data: '20/01/2027' }], 'A e B, tudo imediato', {});
  assert.equal(r[0].imediato, true); assert.equal(r[1].data, '20/01/2027'); assert.ok(!r[1].imediato);
});
test('vários itens: faixa em "tamanhos" e composição em "grade" do item', () => {
  const r = P.completarItens([{ produto: 'A', caixas: 2, pares_por_caixa: 12, tamanhos: '37-42', grade: '123321' }], '', { previsao: '2026-12-12' });
  assert.equal(r[0].faixa, '37-42'); assert.equal(r[0].comp, '123321'); assert.equal(r[0].data, '12/12/2026');
});

// ---- Cor (11/12): o EBM escreve com "/"; a disponibilidade traz "_". Errinho de uma letra se corrige sozinho.
const CAT_VOA = P.montarCatalogo(
  [{ codigo: '43263432', produto: 'VOA 3', cor: 'PTO/PT', categoria: 'FTW', marca: 'Olympikus' }, { codigo: '43263432', produto: 'VOA 3', cor: 'CHB/PT', categoria: 'FTW', marca: 'Olympikus' }],
  [{ artigo: '43263432', descricao: 'VOA 3', cor: 'GFT_PT', categoriaProduto: 'TENIS', marca: 'OLY' }, { artigo: '43263432', descricao: 'VOA 3', cor: 'PTO_PT', categoriaProduto: 'TENIS', marca: 'OLY' },
   { artigo: '43263432', descricao: 'VOA 3', cor: 'PTO_CH', categoriaProduto: 'TENIS', marca: 'OLY' }]);
test('cor da disponibilidade sai com "/" e não duplica', () => {
  assert.deepEqual(CAT_VOA.map(i => i.cor).sort(), ['CHB/PT', 'GFT/PT', 'PTO/CH', 'PTO/PT']);
});
test('cor escrita com "_" ou "/" casa igual', () => {
  assert.equal(P.casarProduto('VOA 3', 'GFT_PT', CAT_VOA).ok.cor, 'GFT/PT');
  assert.equal(P.casarProduto('VOA 3', 'GFT/PT', CAT_VOA).ok.cor, 'GFT/PT');
});
test('cor com uma letra errada vira a certa, marcada como corrigida', () => {
  const r = P.casarProduto('VOA 3', 'GRT/PT', CAT_VOA);
  assert.equal(r.ok.cor, 'GFT/PT'); assert.equal(r.corrigida, 'GRT/PT');
});
test('errinho que bate com duas cores continua perguntando', () => {
  const r = P.casarProduto('VOA 3', 'PTO/CT', CAT_VOA);   // PTO/CH e PTO/PT estão a uma letra
  assert.ok(r.opcoes && !r.ok);
});
const CAT_CORES = P.montarCatalogo([], ['GFTGRE', 'STLART', 'PTO_PT', 'PTO_CH', 'BCO_AZ', 'ARENIT'].map(c => ({ artigo: '1', descricao: 'SOMA 2', cor: c, categoriaProduto: 'TENIS', marca: 'OLY' })));
test('barra a mais ou a menos não importa', () => {
  assert.equal(P.casarProduto('SOMA 2', 'GFT/GRE', CAT_CORES).ok.cor, 'GFTGRE');
  assert.equal(P.casarProduto('SOMA 2', 'STL ART', CAT_CORES).ok.cor, 'STLART');
  assert.equal(P.casarProduto('SOMA 2', 'PTOPT', CAT_CORES).ok.cor, 'PTO/PT');
});
test('cor por extenso em partes: preto/preto, branco com azul', () => {
  assert.equal(P.casarProduto('SOMA 2', 'PRETO/PRETO', CAT_CORES).ok.cor, 'PTO/PT');
  assert.equal(P.casarProduto('SOMA 2', 'branco azul', CAT_CORES).ok.cor, 'BCO/AZ');
});
test('cor com o nome colado ao produto também é corrigida e lembra o que foi escrito', () => {
  const r = P.casarProduto('SOMA 2 GFT/GRF', '', CAT_CORES);
  assert.equal(r.ok.cor, 'GFTGRE'); assert.equal(r.corrigida, 'GFT/GRF');
});
test('sem certeza: pergunta com as mais parecidas primeiro', () => {
  const r = P.casarProduto('SOMA 2', 'PTO/XX', CAT_CORES);
  assert.ok(!r.ok); assert.deepEqual(r.opcoes.slice(0, 2).map(i => i.cor).sort(), ['PTO/CH', 'PTO/PT']);
  assert.equal(r.sugerida, null);   // empate: não recomenda nenhuma
  assert.equal(P.casarProduto('SOMA 2', 'GFX/GRX', CAT_CORES).sugerida.cor, 'GFTGRE');
});

// ---- Itens direto da frase (11/12): quando a IA devolve só o texto, o Nexo separa sozinho.
test('separa vários itens da frase', () => {
  const r = P.itensDoTexto('faz um pedido pro cliente 17381 VOA 3 GRT/PT 1CX DE 12 PARES 37-42 GRADE 123321 SOMA 2 GFT/GRE 1CX DE 12 PARES 37-42 GRADE 123321 AGORA STL/ART 2CX DE 12 PARES 37-42 GRADE 123321 ATALHO PTO/XX 1CX DE 12 PARES 34-39 GRADE 123321 TUDO PRA 12/12/2026 COMISSIONISTA JORGE');
  assert.deepEqual(r.map(x => x.produto), ['VOA 3 GRT/PT', 'SOMA 2 GFT/GRE', 'AGORA STL/ART', 'ATALHO PTO/XX']);
  assert.deepEqual(r.map(x => [x.caixas, x.faixa, x.comp]), [['1cx de 12', '37-42', '123321'], ['1cx de 12', '37-42', '123321'], ['2cx de 12', '37-42', '123321'], ['1cx de 12', '34-39', '123321']]);
});
test('separa itens com vírgula, "e" e sem "de 12 pares"', () => {
  const r = P.itensDoTexto('pedido pros clientes 18529 e 70408: marte preto 2cx 37-42 123321, cosmo pto 1 cx 34-39 grade 122211 e ambar pewter 1cx de 6 34-39 111111 pra fevereiro');
  assert.deepEqual(r.map(x => x.produto), ['marte preto', 'cosmo pto', 'ambar pewter']);
  assert.deepEqual(r.map(x => x.caixas), ['2cx de 12', '1cx de 12', '1cx de 6']);
  assert.deepEqual(r.map(x => x.comp), ['123321', '122211', '111111']);
});
test('um item só ou "cx de produto" não é com ele', () => {
  assert.deepEqual(P.itensDoTexto('faz um pedido de 01 cx de cosmo pto 37 ao 42 pros clientes 18529, 70408'), []);
  assert.deepEqual(P.itensDoTexto('marte preto 2cx 37-42 123321 pro 18529'), []);
});

// ---- Tabela de preço (11/12): o vendedor troca a tabela de um, de alguns ou de todos.
const ITS = [{ produto: 'VOA 3', cor: 'GFT/PT' }, { produto: 'ATALHO', cor: 'PTO/PT' }, { produto: 'ATALHO', cor: 'CHB/PT' }, { produto: 'AMBAR', cor: 'PRETO' }];
test('tabela: de um produto', () => assert.deepEqual(P.tabelaDoTexto('muda a tabela do VOA 3 para E4867', ITS), { tabela: 'E4867', itens: [0] }));
test('tabela: produto com cor', () => assert.deepEqual(P.tabelaDoTexto('coloca o atalho chb/pt na e4867', ITS), { tabela: 'E4867', itens: [2] }));
test('tabela: nome que vale para várias cores', () => assert.deepEqual(P.tabelaDoTexto('os atalho vão na E4867', ITS), { tabela: 'E4867', itens: [1, 2] }));
test('tabela: todos', () => { assert.deepEqual(P.tabelaDoTexto('coloca tudo na OL032', ITS), { tabela: 'OL032', itens: null }); assert.deepEqual(P.tabelaDoTexto('tabela E4867', ITS), { tabela: 'E4867', itens: null }); });
test('tabela normal', () => { assert.deepEqual(P.tabelaDoTexto('tabela normal', ITS), { tabela: '', itens: null }); assert.deepEqual(P.tabelaDoTexto('o ambar sem promocional', ITS), { tabela: '', itens: [3] }); });
test('tabela: campanha e conversa não são tabela', () => {
  assert.equal(P.tabelaDoTexto('campanha CO693', ITS), null); assert.equal(P.tabelaDoTexto('esses produtos tem tabela promocional?', ITS), null);
  assert.equal(P.tabelaDoTexto('o cliente 17381', ITS), null);
});
test('vigência da tabela x data do item', () => {
  assert.equal(P.vigenciaCobre('dezembro', '14/12/2026'), true);
  assert.equal(P.vigenciaCobre('dezembro', '05/01/2027'), false);
  assert.equal(P.vigenciaCobre('1º TRI 2027', '14/12/2026'), false);
  assert.equal(P.vigenciaCobre('1º TRI 2027', '10/02/2027'), true);
  assert.equal(P.vigenciaCobre('2º tri 2027', '10/02/2027'), false);
  assert.equal(P.vigenciaCobre('janeiro 2027', '20/01/2027'), true);
  assert.equal(P.vigenciaCobre('dez/jan', '20/01/2027'), true);
  assert.equal(P.vigenciaCobre('', '20/01/2027'), null);
  assert.equal(P.vigenciaCobre('campanha especial', '20/01/2027'), null);
});

// ---- Qualquer coluna do EBM (11/12): o vendedor pode mudar o que quiser, no pedido ou num item.
test('coluna pelo nome do jeito que se fala', () => {
  assert.equal(P.colunaEbm('aceita antecipação'), 'Aceita Antecipação?');
  assert.equal(P.colunaEbm('antecipar'), 'Aceita Antecipação?');
  assert.equal(P.colunaEbm('data firme'), 'Data Firme');
  assert.equal(P.colunaEbm('Pedido Mae'), 'Pedido Mãe');
  assert.equal(P.colunaEbm('observacao da nf'), 'Observação da NF');
  assert.equal(P.colunaEbm('ordem de compra'), 'Pedido do Cliente');
  assert.equal(P.colunaEbm('embalagem'), 'Forma de Embalar');
  assert.equal(P.colunaEbm('desconto'), 'Desconto Global');
  assert.equal(P.colunaEbm('Total'), null);            // calculada: não se muda à mão
  assert.equal(P.colunaEbm('38'), null);
  assert.equal(P.colunaEbm('cor do cadarço'), null);
});
test('valor da coluna: sim/não vira S/N, data vira dd/mm/aaaa', () => {
  assert.equal(P.valorColuna('Aceita Antecipação?', 'sim'), 'S');
  assert.equal(P.valorColuna('Data Firme', false), 'N');
  assert.equal(P.valorColuna('Data Firme', 'não'), 'N');
  assert.equal(P.valorColuna('Data Desejada', '2027-01-08'), '08/01/2027');
  assert.equal(P.valorColuna('Data Desejada', '08/01/2027'), '08/01/2027');
  assert.equal(P.valorColuna('Observação do Pedido', '  entregar de manhã '), 'entregar de manhã');
});
test('linhasEbm: coluna do pedido vale para todos, a do item passa por cima', () => {
  const p = { comissionista: '114611', clientes: [{ codigo: '18529' }], prazo: { prazoMedio: 56, parcelas: 3 }, campanha: '',
    colunas: { 'Aceita Antecipação?': 'S', 'Observação do Pedido': 'urgente' },
    itens: [{ artigo: '1', produto: 'A', cor: 'PT', marca: 'OLY', faixa: '37-42', comp: '123321', caixas: 1, porCaixa: 12, data: '2027-01-08' },
            { artigo: '2', produto: 'B', cor: 'PT', marca: 'OLY', faixa: '37-42', comp: '123321', caixas: 1, porCaixa: 12, data: '2027-01-08', colunas: { 'Aceita Antecipação?': 'N', 'Data Firme': 'S' } }] };
  const { aoa } = P.linhasEbm(p), h = aoa[0], col = n => h.indexOf(n);
  assert.deepEqual(aoa.slice(1).map(r => r[col('Aceita Antecipação?')]), ['S', 'N']);
  assert.deepEqual(aoa.slice(1).map(r => r[col('Data Firme')]), ['N', 'S']);
  assert.deepEqual(aoa.slice(1).map(r => r[col('Observação do Pedido')]), ['urgente', 'urgente']);
});
