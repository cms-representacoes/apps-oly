/* Aviso "entrou no Showroom" (08/12/2026).

   Roda na automação do GitHub (.github/workflows/nexo-showroom.yml) depois que a
   DISPO ou as disponibilidades mudam. Monta o Showroom com o MESMO js/disponivel.js
   da tela (visão da CMS), compara com a "foto" guardada no worker e, se entrou
   coisa nova, manda um aviso só, para todo mundo que ligou as notificações no Nexo.

   O que conta como novidade (combinado com ele em 08/12/2026):
     · lote novo na aba Repasse (repasse de todo dia; GTM - 1S27 e lote rateado ficam fora);
     · produto/cor nova na aba Estoque;
     · produto/cor nova na aba Oportunidades;
     · mudança de saldo de quem já estava NÃO conta.
   Quem some e volta em até 3 dias não é novidade (importação pela metade não vira aviso).

   Uso:  node scripts/nexo_showroom.mjs            (lê e grava no worker; precisa de ADMIN_TOKEN)
         node scripts/nexo_showroom.mjs --simular [snap.json] [--saida snap.json]   (não envia; mostra o aviso) */
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WORKER = 'https://repasse-worker-cms.marcosrep-cms.workers.dev/';
const NEXO = 'https://cms-representacoes.github.io/apps-oly-v2/nexo/';
const DIAS_MEMORIA = 3;
const args = process.argv.slice(2);
const simular = args.includes('--simular');

const DADOS = process.env.DADOS || path.join(RAIZ, 'data');   // DADOS=<pasta> só para testar com dados de outro dia
const ler = n => { try { return JSON.parse(fs.readFileSync(path.join(DADOS, n), 'utf8')); } catch (e) { return null; } };

// O js/disponivel.js é feito para o navegador (window.DISPONIVEL): roda numa caixa com um "window".
const caixa = { window: {} };
vm.createContext(caixa);
vm.runInContext(fs.readFileSync(path.join(RAIZ, 'js', 'disponivel.js'), 'utf8'), caixa);
const D = caixa.window.DISPONIVEL;

const dispo = ler('dispo.json'), disponib = ler('disponibilidades.json');
if (!Array.isArray(dispo) || !Array.isArray(disponib)) { console.log('Sem dispo.json ou disponibilidades.json: nada a fazer.'); process.exit(0); }
const mapa = D.montar({
  dispo, disponib, produtos: ler('produtos.json') || [], pedidos: ler('pedidos.json') || [],
  oculto: D.bloqueiosDe({ ocultos: ler('ocultos.json'), ocultosDisp: ler('ocultos_disponibilidades.json'), exclusivos: ler('exclusivos.json'), rateio: ler('rateio.json') }),
  souCms: true, meu: '',
});

// O que está na tela agora, por aba. Chave: rep:<Nº do lote>, est:<artigo|cor>, op:<artigo|cor>.
const atual = new Map();
for (const o of mapa.values()) {
  const base = { k: o.k, artigo: o.artigo, cor: o.cor, nome: o.nome || o.artigo, marca: o.marca };
  if (o.repasse) for (const l of o.repasse.lotes) {
    if (l.colecao || l.rateado) continue;
    atual.set('rep:' + l.num, { ...base, aba: 'repasse', num: l.num, pares: l.saldo, entrega: l.data });
  }
  if (o.foraDeLinha && (o.pronta || o.meta)) {
    const pares = o.pronta ? o.pronta.total : (o.meta.quinzenas || []).reduce((n, q) => n + q.v, 0);
    atual.set('op:' + o.k, { ...base, aba: 'oportunidade', pares });
  } else if (o.pronta && !(o.colecoes || []).length) {
    atual.set('est:' + o.k, { ...base, aba: 'estoque', pares: o.pronta.total });
  }
}

async function worker(corpo) {
  const token = process.env.ADMIN_TOKEN;
  if (!token) throw new Error('Falta ADMIN_TOKEN (segredo da automação).');
  const r = await fetch(WORKER, { method: 'PATCH', headers: { 'Content-Type': 'application/json', 'X-Admin-Token': token }, body: JSON.stringify({ action: 'notifShowroom', ...corpo }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.success) throw new Error('worker: ' + (j.error || r.status));
  return j;
}

const agora = Date.now(), hoje = new Date(agora).toISOString().slice(0, 10);
let snapAnt;
if (simular) { const f = args[args.indexOf('--simular') + 1]; snapAnt = f && !f.startsWith('--') ? JSON.parse(fs.readFileSync(f, 'utf8')) : null; }
else snapAnt = (await worker({ etapa: 'ler' })).snap;

// A foto nova: o que está agora (visto hoje) + o que sumiu há menos de 3 dias.
const visto = {};
for (const k of atual.keys()) visto[k] = hoje;
const corte = new Date(agora - DIAS_MEMORIA * 86400000).toISOString().slice(0, 10);
for (const [k, d] of Object.entries((snapAnt && snapAnt.visto) || {})) if (!visto[k] && d >= corte) visto[k] = d;
const snap = { em: new Date(agora).toISOString(), visto };

if (!snapAnt) {
  console.log(`Primeira rodada: guardei ${atual.size} itens como ponto de partida, sem aviso.`);
  if (!simular) await worker({ etapa: 'gravar', snap });
  else if (args.includes('--saida')) fs.writeFileSync(args[args.indexOf('--saida') + 1], JSON.stringify(snap));
  process.exit(0);
}

const novos = [...atual.entries()].filter(([k]) => !snapAnt.visto || !snapAnt.visto[k]).map(([, v]) => v);
if (!novos.length) {
  console.log('Nada novo no Showroom.');
  if (!simular) await worker({ etapa: 'gravar', snap });
  process.exit(0);
}

// ── o texto do aviso ──
const fmt = n => Number(n || 0).toLocaleString('pt-BR');
const ROT = { repasse: 'Repasse', estoque: 'Estoque', oportunidade: 'Oportunidades' };
const ICONE = { repasse: '🔁', estoque: '📦', oportunidade: '🏷️' };
const dataCurta = d => { const m = /^(\d{2})\/(\d{2})/.exec(String(d || '')); return m ? `${m[1]}/${m[2]}` : ''; };
const porAba = new Map();
for (const n of novos) {
  if (!porAba.has(n.aba)) porAba.set(n.aba, new Map());
  const g = porAba.get(n.aba), nome = String(n.nome).trim().toUpperCase();
  const x = g.get(nome) || { nome, pares: 0, cores: new Set(), entregas: [] };
  x.pares += n.pares; x.cores.add(n.cor); if (n.entrega) x.entregas.push(n.entrega);
  g.set(nome, x);
}
const produtos = new Set(novos.map(n => String(n.nome).trim().toUpperCase()));
let titulo, texto;
if (produtos.size === 1) {
  const nome = [...produtos][0];
  titulo = `Entrou no Showroom: ${nome}`;
  texto = [...porAba.entries()].map(([aba, g]) => { const x = g.get(nome);
    const ent = x.entregas.length ? x.entregas.sort((a, b) => a.split('/').reverse().join('').localeCompare(b.split('/').reverse().join('')))[0] : '';
    return `${ICONE[aba]} ${ROT[aba]}\n• ${x.cores.size} cor${x.cores.size > 1 ? 'es' : ''} — ${fmt(x.pares)} pares${ent ? `\n• Entrega ${dataCurta(ent)}` : ''}`; }).join('\n');
} else {
  // Um produto por linha, separado por aba (o Android mostra ~10 linhas com o aviso aberto) (09/12/2026).
  titulo = `Entraram ${produtos.size} produtos no Showroom`;
  const abas = ['repasse', 'estoque', 'oportunidade'].filter(a => porAba.has(a));
  const cabe = abas.length === 1 ? 6 : abas.length === 2 ? 3 : 2;
  const vistos = new Set();
  texto = abas.map(aba => {
    const l = [...porAba.get(aba).values()].sort((a, b) => b.pares - a.pares);
    l.slice(0, cabe).forEach(x => vistos.add(x.nome));
    return [`${ICONE[aba]} ${ROT[aba]}`, ...l.slice(0, cabe).map(x => `• ${x.nome} — ${fmt(x.pares)}`)].join('\n');
  }).join('\n');
  const fora = produtos.size - vistos.size;
  texto += (fora ? `\n+ ${fora} outro${fora > 1 ? 's' : ''}` : '');
}
const msg = { titulo, texto, tag: 'showroom', url: NEXO + '?pergunta=' + encodeURIComponent('o que entrou no Showroom?') };
const lote = { itens: novos.map(n => ({ aba: n.aba, k: n.k, artigo: n.artigo, cor: n.cor, nome: n.nome, marca: n.marca, pares: n.pares, num: n.num || '', entrega: n.entrega || '' })) };
console.log(`${novos.length} novidade(s):\n${titulo}\n${texto}`);
if (simular) { if (args.includes('--lote')) fs.writeFileSync(args[args.indexOf('--lote') + 1], JSON.stringify({ ...lote, em: new Date(agora).toISOString() })); process.exit(0); }
const r = await worker({ etapa: 'gravar', snap, lote, msg });
console.log('Enviado:', JSON.stringify(r.envio));
