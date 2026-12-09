/* Alertas de produto do Nexo (08/12/2026).

   O vendedor cria no Nexo um alerta de um produto que está esperando ("criar um alerta").
   Esta conferência roda na mesma automação do aviso do Showroom (.github/workflows/nexo-showroom.yml),
   depois de cada mudança da DISPO ou das disponibilidades: monta o Showroom com o MESMO js/disponivel.js
   da tela, na visão de CADA vendedor (o rateio é por código; oculto e exclusivo valem para todos), e
   avisa quem tem alerta de um produto que acabou de aparecer em qualquer aba (repasse, estoque,
   oportunidades, produção, 1S27).

   "Acabou de aparecer": está no Showroom agora e não estava nos últimos 3 dias (a mesma memória do
   aviso do Showroom: importação pela metade não vira aviso). Continuar lá não repete o aviso.

   Uso:  node scripts/nexo_alertas.mjs                       (lê e grava no worker; precisa de ADMIN_TOKEN)
         node scripts/nexo_alertas.mjs --simular alertas.json  (não grava nem envia; mostra os avisos)
           alertas.json = { "<código>": [ { id, art, cor, nome, ultimaVez } ] } */
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WORKER = 'https://repasse-worker-cms.marcosrep-cms.workers.dev/';
const NEXO = 'https://cms-representacoes.github.io/apps-oly-v2/nexo/';
const PERGUNTA = 'o que chegou dos meus alertas?';
const DIAS_MEMORIA = 3;
const VE_TUDO = ['25846', '3616654'];   // CMS e DEV veem o Showroom inteiro (sem cota de rateio)
const args = process.argv.slice(2);
const simular = args.includes('--simular');

const DADOS = process.env.DADOS || path.join(RAIZ, 'data');
const ler = n => { try { return JSON.parse(fs.readFileSync(path.join(DADOS, n), 'utf8')); } catch (e) { return null; } };
const caixa = { window: {} };
vm.createContext(caixa);
vm.runInContext(fs.readFileSync(path.join(RAIZ, 'js', 'disponivel.js'), 'utf8'), caixa);
const D = caixa.window.DISPONIVEL;

async function worker(corpo) {
  const token = process.env.ADMIN_TOKEN;
  if (!token) throw new Error('Falta ADMIN_TOKEN (segredo da automação).');
  const r = await fetch(WORKER, { method: 'PATCH', headers: { 'Content-Type': 'application/json', 'X-Admin-Token': token }, body: JSON.stringify(corpo) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.success) throw new Error('worker: ' + (j.error || r.status));
  return j;
}

let porVendedor;
if (simular) { const f = args[args.indexOf('--simular') + 1]; porVendedor = f && !f.startsWith('--') ? JSON.parse(fs.readFileSync(f, 'utf8')) : {}; }
else porVendedor = (await worker({ action: 'alertasProduto', op: 'todos' })).porVendedor || {};
const codigos = Object.keys(porVendedor);
if (!codigos.length) { console.log('Nenhum alerta ativo.'); process.exit(0); }

const dispo = ler('dispo.json'), disponib = ler('disponibilidades.json');
if (!Array.isArray(dispo) || !Array.isArray(disponib)) { console.log('Sem dispo.json ou disponibilidades.json: nada a fazer.'); process.exit(0); }
const comuns = {
  dispo, disponib, produtos: ler('produtos.json') || [], pedidos: ler('pedidos.json') || [],
  oculto: D.bloqueiosDe({ ocultos: ler('ocultos.json'), ocultosDisp: ler('ocultos_disponibilidades.json'), exclusivos: ler('exclusivos.json'), rateio: ler('rateio.json') }),
};

const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toUpperCase();
const corK = s => norm(s).replace(/[^A-Z0-9]/g, '');
const fmt = n => Number(n || 0).toLocaleString('pt-BR');
const dataCurta = d => { const m = /^(\d{2})\/(\d{2})/.exec(String(d || '')); return m ? `${m[1]}/${m[2]}` : ''; };
const hoje = new Date().toISOString().slice(0, 10);
const corte = new Date(Date.now() - DIAS_MEMORIA * 86400000).toISOString().slice(0, 10);

// Onde o produto está, na visão do vendedor: uma linha por aba.
function onde(lista) {
  const rep = lista.filter(o => o.repasse), est = lista.filter(o => o.pronta && !o.foraDeLinha), op = lista.filter(o => o.foraDeLinha && (o.pronta || o.meta)),
    prod = lista.filter(o => o.meta && !o.foraDeLinha);
  const soma = (l, f) => l.reduce((n, o) => n + f(o), 0), linhas = [];
  if (rep.length) {
    const lotes = rep.flatMap(o => o.repasse.lotes), datas = lotes.map(l => l.data).filter(Boolean).sort((a, b) => a.split('/').reverse().join('').localeCompare(b.split('/').reverse().join('')));
    const bolsao = lotes.some(l => l.colecao);
    linhas.push(`${bolsao && lotes.every(l => l.colecao) ? 'Bolsão 1S27' : 'Repasse'} · ${fmt(soma(lotes, l => l.saldo))} pares${datas[0] ? ' · entrega ' + dataCurta(datas[0]) : ''}`);
  }
  if (est.length) linhas.push(`Estoque · ${fmt(soma(est, o => o.pronta.total))} pares`);
  if (op.length) linhas.push(`Oportunidades · ${fmt(soma(op, o => o.pronta ? o.pronta.total : o.meta.quinzenas.reduce((n, q) => n + q.v, 0)))} pares`);
  if (prod.length) linhas.push(`Produção · ${fmt(soma(prod, o => o.meta.quinzenas.reduce((n, q) => n + q.v, 0)))} pares`);
  return linhas;
}

const mudancas = {}, envios = [];
const cacheVisao = new Map();
for (const cod of codigos) {
  const ve = VE_TUDO.includes(cod), chaveVisao = ve ? '*' : cod;
  if (!cacheVisao.has(chaveVisao)) {
    const mapa = D.montar({ ...comuns, souCms: ve, meu: cod });
    cacheVisao.set(chaveVisao, [...mapa.values()].filter(o => o.pronta || o.repasse || o.meta));
  }
  const L = cacheVisao.get(chaveVisao), chegaram = [];
  for (const a of porVendedor[cod] || []) {
    const achados = L.filter(o => norm(o.artigo) === norm(a.art) && (!a.cor || corK(o.cor) === corK(a.cor)));
    if (!achados.length) continue;
    const m = { id: a.id, ultimaVez: hoje };
    // Novo de verdade: não estava no Showroom nos últimos 3 dias (ou nunca foi visto desde que o alerta nasceu).
    if (!a.ultimaVez || a.ultimaVez < corte) {
      const linhas = onde(achados), cores = [...new Set(achados.map(o => o.cor))];
      const nome = `${String(achados[0].nome || a.nome).trim().toUpperCase()}${a.cor ? ' ' + a.cor : cores.length === 1 ? ' ' + cores[0] : ''}`;
      m.avisadoEm = new Date().toISOString(); m.onde = linhas.join(' | ');
      chegaram.push({ nome, linhas, cores: a.cor ? 1 : cores.length });
    }
    if (a.ultimaVez !== hoje || m.avisadoEm) (mudancas[cod] = mudancas[cod] || []).push(m);
  }
  if (!chegaram.length) continue;
  let titulo, texto;
  if (chegaram.length === 1) {
    const c = chegaram[0];
    titulo = `Chegou o que você esperava: ${c.nome}`;
    texto = c.linhas.map(l => `• ${l}`).join('\n') + (c.cores > 1 ? `\n• ${c.cores} cores` : '');
  } else {
    // Um produto por linha (09/12/2026).
    titulo = `Chegaram ${chegaram.length} produtos que você esperava`;
    texto = chegaram.slice(0, 7).map(c => `• ${c.nome} — ${c.linhas[0]}`).join('\n') + (chegaram.length > 7 ? `\n+ ${chegaram.length - 7} outro${chegaram.length - 7 > 1 ? 's' : ''}` : '');
  }
  envios.push({ para: cod, titulo, texto });
}

for (const e of envios) console.log(`→ ${e.para}: ${e.titulo}\n   ${e.texto.replace(/\n/g, '\n   ')}`);
if (!envios.length) console.log('Nenhum alerta disparou.');
if (simular) { console.log('Mudanças (não gravadas):', JSON.stringify(mudancas)); process.exit(0); }

// Grava antes de avisar: se o envio falhar, o mesmo produto não dispara duas vezes.
if (Object.keys(mudancas).length) await worker({ action: 'alertasProduto', op: 'marcar', mudancas });
for (const e of envios) {
  const r = await worker({ action: 'enviarNotif', para: [e.para], titulo: e.titulo, texto: e.texto, tag: 'alerta-produto', url: NEXO + '?pergunta=' + encodeURIComponent(PERGUNTA) }).catch(err => ({ resultado: String(err.message || err) }));
  console.log(e.para, JSON.stringify(r.resultado || ''));
}
