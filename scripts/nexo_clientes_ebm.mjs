/* Aviso "cliente inativo / voltou a ficar ativo no EBM" (08/12/2026).

   Roda na automação do GitHub (.github/workflows/nexo-clientes-ebm.yml) a cada gravação de
   data/clientes-ebm.json (o robô CMS_CLIENTES publica todo dia às 6h). Compara a versão
   gravada com a anterior: quem tinha "ativo" e passou a inativo, e quem voltou a ativo.

   Para quem vai (decidido com ele em 08/12/2026: TODO cliente que mudou, com ou sem carteira):
     · o vendedor dono do cliente, só os clientes dele. Dono = a lista do vendedor
       (data/clientes/<código>.json) ou a carteira do aviso de inativos (alertaCarteira);
     · a CMS e o DEV: o resumo de todos (inclusive cliente sem dono conhecido).
   Mais de 60 mudanças de uma vez não é mudança, é arquivo estranho: não avisa ninguém.

   Uso:  node scripts/nexo_clientes_ebm.mjs [--sha <commit>]             (avisa; precisa de ADMIN_TOKEN)
         node scripts/nexo_clientes_ebm.mjs --de <commit> --para <commit> --simular   (só mostra) */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ARQ = 'data/clientes-ebm.json';
const WORKER = 'https://repasse-worker-cms.marcosrep-cms.workers.dev/';
const NEXO = 'https://cms-representacoes.github.io/apps-oly-v2/nexo/';
const PERGUNTA = 'o que mudou nos meus clientes no EBM?';
const ESCRITORIO = ['25846', '3616654'];          // CMS e DEV: recebem o resumo de todos
const MAX_MUDANCAS = 60;
const args = process.argv.slice(2);
const arg = n => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : ''; };
const simular = args.includes('--simular');

// As versões vêm do GitHub (histórico do arquivo), e não do clone: o repositório grava dezenas de
// vezes por dia e um clone raso não alcança a gravação anterior.
const REPO = 'cms-representacoes/apps-oly';
const gh = { 'User-Agent': 'cms-nexo', ...(process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}) };
let de = arg('--de'), para = arg('--para');
if (!para) {
  const r = await fetch(`https://api.github.com/repos/${REPO}/commits?path=${encodeURIComponent(ARQ)}&sha=${arg('--sha') || 'main'}&per_page=2`, { headers: gh });
  if (!r.ok) throw new Error('GitHub respondeu ' + r.status);
  [para, de] = (await r.json()).map(c => c.sha);
}
if (!para || !de) { console.log('Sem versão anterior para comparar.'); process.exit(0); }
const versao = async sha => { const r = await fetch(`https://raw.githubusercontent.com/${REPO}/${sha}/${ARQ}`); if (!r.ok) throw new Error('arquivo ' + r.status); return r.json(); };
const [ant, atu] = await Promise.all([versao(de), versao(para)]);
const cA = ant.clientes || {}, cB = atu.clientes || {};

const mudancas = [];
for (const [cod, b] of Object.entries(cB)) {
  const a = cA[cod];
  if (!a || typeof a.ativo !== 'boolean' || typeof b.ativo !== 'boolean' || a.ativo === b.ativo) continue;
  mudancas.push({ cod, ativo: b.ativo, razao: String(b.razao || a.razao || '').trim(), lider: b.lider || '' });
}
console.log(`Comparando ${de.slice(0, 8)} → ${para.slice(0, 8)}: ${mudancas.length} cliente(s) mudaram.`);
if (!mudancas.length) process.exit(0);
if (mudancas.length > MAX_MUDANCAS) { console.log(`Mais de ${MAX_MUDANCAS} mudanças de uma vez: arquivo estranho, ninguém é avisado.`); process.exit(0); }

// Donos: a lista de cada vendedor e a carteira do aviso de inativos (de ontem e de hoje).
const donos = new Map(), nomeDe = new Map();
const poe = (cod, vend) => { if (!donos.has(cod)) donos.set(cod, new Set()); donos.get(cod).add(String(vend)); };
const pasta = path.join(RAIZ, 'data', 'clientes');
for (const f of fs.existsSync(pasta) ? fs.readdirSync(pasta) : []) {
  if (!/^\d+\.json$/.test(f)) continue;
  const vend = f.replace('.json', '');
  let lista = []; try { lista = JSON.parse(fs.readFileSync(path.join(pasta, f), 'utf8')); } catch (e) {}
  for (const c of Array.isArray(lista) ? lista : []) { const cod = String(c.codigo || '').trim(); if (!cod) continue; poe(cod, vend); if (c.nome && !nomeDe.has(cod)) nomeDe.set(cod, String(c.nome).trim()); }
}
const carteira = new Map();
for (const v of [ant, atu]) for (const [vend, itens] of Object.entries((v.alertaCarteira && v.alertaCarteira.porVendedor) || {}))
  for (const it of itens || []) { const cod = String(it.cod || '').trim(); poe(cod, vend); carteira.set(cod, it); if (it.nome) nomeDe.set(cod, String(it.nome).trim()); }

// ── o texto ──
const fmt = n => Number(n || 0).toLocaleString('pt-BR');
const dm = iso => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || '')); return m ? `${m[3]}/${m[2]}` : ''; };
const nome = m => nomeDe.get(m.cod) || m.razao || m.cod;
function mensagem(lista, doEscritorio) {
  const ina = lista.filter(m => !m.ativo), vol = lista.filter(m => m.ativo);
  if (lista.length === 1) {
    const m = lista[0], cart = carteira.get(m.cod);
    const linhaCart = cart && cart.total ? `Tem ${fmt(cart.total)} pares na carteira${cart.prox && cart.prox.data ? `; próxima entrega ${dm(cart.prox.data)} (${fmt(cart.prox.pares)} pares)` : ''}.` : '';
    return m.ativo
      ? { titulo: `Cliente ativo de novo: ${nome(m)} (${m.cod})`, texto: ['Já pode faturar e receber pedido.', linhaCart].filter(Boolean).join(' ') }
      : { titulo: `Cliente inativo no EBM: ${nome(m)} (${m.cod})`, texto: [linhaCart, 'Enquanto estiver inativo, o pedido não fatura.'].filter(Boolean).join('\n') };
  }
  // Um cliente por linha, com os pares parados na carteira quando tem (09/12/2026).
  const cabe = ina.length && vol.length ? 3 : 7;
  const item = m => { const c = carteira.get(m.cod); return `• ${nome(m)} (${m.cod})${!m.ativo && c && c.total ? ` — ${fmt(c.total)} pares na carteira` : ''}`; };
  const sec = (rot, l) => l.length ? [rot, ...l.slice(0, cabe).map(item), ...(l.length > cabe ? [`+ ${l.length - cabe} outro${l.length - cabe > 1 ? 's' : ''}`] : [])].join('\n') : '';
  return { titulo: `${lista.length} clientes ${doEscritorio ? '' : 'seus '}mudaram no EBM`.replace('  ', ' '),
    texto: [sec('⛔ Inativos', ina), sec('✅ Voltaram', vol)].filter(Boolean).join('\n') };
}

const envios = [];
const porVend = new Map();
for (const m of mudancas) for (const v of donos.get(m.cod) || []) { if (ESCRITORIO.includes(v)) continue; if (!porVend.has(v)) porVend.set(v, []); porVend.get(v).push(m); }
for (const [v, l] of porVend) envios.push({ para: v, ...mensagem(l, false) });
for (const v of ESCRITORIO) envios.push({ para: v, ...mensagem(mudancas, true) });

for (const e of envios) console.log(`→ ${e.para}: ${e.titulo}\n   ${e.texto.replace(/\n/g, '\n   ')}`);
const semDono = mudancas.filter(m => ![...(donos.get(m.cod) || [])].some(v => !ESCRITORIO.includes(v)));
if (semDono.length) console.log(`Sem vendedor conhecido (só o escritório recebe): ${semDono.map(m => m.cod).join(', ')}`);
if (simular) process.exit(0);

const token = process.env.ADMIN_TOKEN;
if (!token) throw new Error('Falta ADMIN_TOKEN (segredo da automação).');
for (const e of envios) {
  const r = await fetch(WORKER, { method: 'PATCH', headers: { 'Content-Type': 'application/json', 'X-Admin-Token': token },
    body: JSON.stringify({ action: 'enviarNotif', para: [e.para], titulo: e.titulo, texto: e.texto, tag: 'clientes-ebm', url: NEXO + '?pergunta=' + encodeURIComponent(PERGUNTA) }) });
  const j = await r.json().catch(() => ({}));
  console.log(e.para, r.status, JSON.stringify(j.resultado || j.error || ''));
}
