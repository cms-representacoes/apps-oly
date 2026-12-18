// A grade que a planilha do robô leva (admin/dispo.html). Rodar: node --test testes/
//
// Chinelo e vestuário têm grade conjugada ("33/34") ou de letra ("PP"), e
// até 18/12/2026 o layout da planilha só tinha os tamanhos 28..48: tudo que
// não fosse número era descartado em silêncio e o arquivo saía com QTD
// PARES preenchido e as colunas de tamanho vazias. O robô então pulava a
// linha sem avisar. Foi o Chris quem viu, exportando chinelos.
//
// O teste lê o código de dentro do HTML em vez de copiá-lo: duas cópias da
// mesma regra divergem.
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const HTML = readFileSync(join(RAIZ, 'admin', 'dispo.html'), 'utf8');

/** Recorta do HTML um `const NOME = ...;` ou uma `function NOME(...){...}`. */
function recorta(nome, tipo){
  const re = tipo === 'fn'
    ? new RegExp(`\\nfunction ${nome}\\s*\\(`)
    : new RegExp(`\\nconst ${nome}\\s*=`);
  const i = HTML.search(re);
  assert.ok(i > 0, `não achei ${nome} em admin/dispo.html`);
  // vai até o fecha-chave/ponto-e-vírgula do mesmo nível
  let j = i + 1, nivel = 0, viu = false;
  for(; j < HTML.length; j++){
    const c = HTML[j];
    if(c === '{' || c === '[' || c === '('){ nivel++; viu = true; }
    else if(c === '}' || c === ']' || c === ')'){ nivel--; }
    if(viu && nivel === 0 && (c === ';' || c === '}')) break;
  }
  return HTML.slice(i, j + 1);
}

// Na mesma ordem em que o arquivo declara: COLS_TAM depende de TAMS_ROBO.
// `linhasDaPlanilhaRobo` lê a sigla do desmembramento da tela; no teste ela
// é fixa, porque o que está sob prova é a grade.
const opcional = (nome, tipo) => { try { return recorta(nome, tipo); } catch { return ''; } };
const fonte = [
  'const siglaDesm = () => "CL";',
  recorta('TAMS_ROBO'),
  opcional('TAMS_PAR'),
  opcional('COLS_TAM'),
  opcional('tamForaDoLayout', 'fn'),
  recorta('COLUNAS_ROBO'),
  recorta('linhasDaPlanilhaRobo', 'fn'),
  'return { TAMS_ROBO, COLUNAS_ROBO, linhasDaPlanilhaRobo,'
  + ' COLS_TAM: typeof COLS_TAM === "undefined" ? TAMS_ROBO : COLS_TAM,'
  + ' tamForaDoLayout: typeof tamForaDoLayout === "undefined" ? null : tamForaDoLayout };',
].join('\n');
const D = new Function(fonte)();

/** Monta o pacote mínimo que `linhasDaPlanilhaRobo` espera. */
const pacote = (grade, pares) => ({ pedidos: [{ ebm:'13966893', gci:'', lotes:['611'],
  clientes: [{ cod:'18529', nome:'TALENTUS', vendedor:'CMS', prazo:'Z31 - 35/63/91 D',
    campanha:'', linhas: [{ num:'7', codigo:'54827630', produto:'OLYMPIKUS/921',
      cor:'PTO_BC', grade, pares, caixas:1, porCaixa:pares, dataEntrega:'30/06/2027',
      chaveCms:'x' }] }] }] });

const g = ps => ps.map(([size, qty]) => ({ size, qty }));
/** Pares que chegaram às colunas de tamanho da planilha. */
const naPlanilha = (L, cols) => cols.reduce((s, c) => s + Number(L[c] || 0), 0);

test('calçado numerado leva a grade inteira', () => {
  const grade = g([['37',2],['38',4],['39',4],['40',6],['41',4],['42',2],['43',2]]);
  const [L] = D.linhasDaPlanilhaRobo(pacote(grade, 24));
  assert.equal(naPlanilha(L, D.COLS_TAM), 24);
  assert.equal(L['40'], 6);
});

test('chinelo leva a grade nas colunas conjugadas', () => {
  const grade = g([['33/34',2],['35/36',4],['37/38',4],['39/40',4],['41/42',2],['43/44',2]]);
  const [L] = D.linhasDaPlanilhaRobo(pacote(grade, 18));
  assert.equal(naPlanilha(L, D.COLS_TAM), 18, 'a grade do chinelo sumiu da planilha');
  assert.equal(L['37/38'], 4);
  assert.equal(L['28'], '', 'chinelo não pode cair em coluna de tamanho numérico');
});

test('vestuário leva a grade nas colunas de letra', () => {
  const grade = g([['PP',1],['P',2],['M',3],['G',2],['GG',1]]);
  const [L] = D.linhasDaPlanilhaRobo(pacote(grade, 9));
  assert.equal(naPlanilha(L, D.COLS_TAM), 9, 'a grade do vestuário sumiu da planilha');
  assert.equal(L['M'], 3);
});

test('vestuário pareado (33/38 e 39/44) também leva', () => {
  const grade = g([['33/38',6],['39/44',6]]);
  const [L] = D.linhasDaPlanilhaRobo(pacote(grade, 12));
  assert.equal(naPlanilha(L, D.COLS_TAM), 12);
});

test('toda coluna de tamanho existe no cabeçalho da planilha', () => {
  for(const t of D.COLS_TAM)
    assert.ok(D.COLUNAS_ROBO.includes(t), `a coluna ${t} não está em COLUNAS_ROBO`);
});

test('o cabeçalho é o que o robô monta para o EBM', () => {
  // CMS_DESMEMBRA.py, COLS_EBM: 28..48 e depois as conjugadas e as letras.
  const esperado = [...Array.from({ length:21 }, (_, i) => String(28 + i)),
    '33/34','35/36','37/38','39/40','41/42','43/44',
    'PP','P','M','G','GG','U','33/38','39/44'];
  assert.deepEqual(D.COLS_TAM, esperado);
});

test('tamanho fora do layout do EBM é travado, não descartado', () => {
  // 2GG, G1..G3, 45/46, P/M, 38REG: existem na nossa base e não têm coluna
  // no EBM. Ordem dele em 18/12/2026: travar com aviso, nunca deixar passar.
  assert.ok(D.tamForaDoLayout, 'falta a função que acha o tamanho sem coluna');
  assert.deepEqual(D.tamForaDoLayout(g([['PP',1],['2GG',2]])), ['2GG']);
  assert.deepEqual(D.tamForaDoLayout(g([['45/46',4]])), ['45/46']);
  assert.deepEqual(D.tamForaDoLayout(g([['P/M',1],['M/G',2]])), ['P/M','M/G']);
  assert.deepEqual(D.tamForaDoLayout(g([['37/38',4]])), []);
  assert.deepEqual(D.tamForaDoLayout(g([['40',6]])), []);
  // tamanho zerado não atrapalha: não vai pares nenhum nele
  assert.deepEqual(D.tamForaDoLayout(g([['2GG',0],['M',3]])), []);
});

// Este último é teste de LIGAÇÃO, não de comportamento: a montagem do
// pacote depende de meia tela (getItemUnits, _desmCaixas, os pedidos vivos
// do lote) e recortá-la sairia mais caro que o que prova. Ele garante que
// a função testada acima está de fato ligada na conferência e que o aviso
// é do tipo que trava o botão (`t:'erro'`, lido por temErro na linha 3773).
test('a trava está ligada na conferência do pacote', () => {
  const i = HTML.indexOf('tamForaDoLayout(item.grade');
  assert.ok(i > 0, 'tamForaDoLayout não é chamada na montagem do pacote');
  const trecho = HTML.slice(i, i + 420);
  assert.match(trecho, /t:\s*'erro'/, 'o aviso precisa ser erro, para travar o botão');
});
