/* Aviso "o que entrou e faturou na sua carteira" (08/12/2026).

   Roda na automação do GitHub (.github/workflows/nexo-carteira-dia.yml) quando a base da
   Detalhada é publicada (data/detalhada.json, todo dia de manhã). A base traz o registro do
   mês (campo `mov`, o mesmo do relatório Entradas e saídas): aqui ela é comparada com a
   publicação anterior e o que é NOVO vira o aviso:
     · entrou  = evento de entrada novo;
     · faturou = saída que ficou "Faturou" agora (nova, ou "A confirmar" que a nota confirmou).
       "A confirmar", "Transferido" e "Repassada" ficam fora: não é faturamento.
   De manhã, sobre o dia anterior (decisão dele em 08/12/2026: a base da manhã já traz o dia
   fechado). Tênis e chinelo em pares; vestuário e acessórios em peças.
   Cada vendedor recebe só a carteira dele; CMS e DEV, o resumo de todos com a conta por vendedor.

   Uso:  node scripts/nexo_carteira_dia.mjs [--sha <commit>]             (avisa; precisa de ADMIN_TOKEN)
         node scripts/nexo_carteira_dia.mjs --de <commit> --para <commit> --simular   (só mostra) */
const REPO = 'cms-representacoes/apps-oly';
const ARQ = 'data/detalhada.json';
const WORKER = 'https://repasse-worker-cms.marcosrep-cms.workers.dev/';
const NEXO = 'https://cms-representacoes.github.io/apps-oly-v2/nexo/';
const PERGUNTA = 'o que entrou e faturou na minha carteira?';
const ESCRITORIO = ['25846', '3616654'];          // CMS e DEV
const CODIGO = { JORGE: '114611', MARIANA: '109839', RAFAEL: '1333497', WILLAME: '25471', LEANDRO: '25745', CHRISTIAN: '4322318' };
const MAX_EVENTOS = 3000;                         // mais que isso de uma vez não é um dia: é base estranha
const args = process.argv.slice(2);
const arg = n => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : ''; };
const simular = args.includes('--simular');

const gh = { 'User-Agent': 'cms-nexo', ...(process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}) };
let de = arg('--de'), para = arg('--para');
if (!para) {
  const r = await fetch(`https://api.github.com/repos/${REPO}/commits?path=${encodeURIComponent(ARQ)}&sha=${arg('--sha') || 'main'}&per_page=2`, { headers: gh });
  if (!r.ok) throw new Error('GitHub respondeu ' + r.status);
  [para, de] = (await r.json()).map(c => c.sha);
}
if (!para || !de) { console.log('Sem publicação anterior para comparar.'); process.exit(0); }
const versao = async sha => { const r = await fetch(`https://raw.githubusercontent.com/${REPO}/${sha}/${ARQ}`); if (!r.ok) throw new Error('arquivo ' + r.status); return r.json(); };
const [A, B] = await Promise.all([versao(de), versao(para)]);
const mA = A.mov || {}, mB = B.mov || {};
if (!Array.isArray(mB.ev)) { console.log('A base nova veio sem o registro do mês.'); process.exit(0); }

// Cada evento vira texto (o dicionário muda de uma publicação para outra).
const ler = m => (m.ev || []).map(e => {
  const [dia, tipo, gci, iRef, iCor, iCli, iPrep, , iFaixa, , qt, motivo] = e, d = m.dic;
  const ref = d.ref[iRef] || ['', ''], cli = d.cli[iCli] || ['', ''];
  return { dia, tipo, gci, ref: String(ref[0]), refNome: String(ref[1] || ref[0]), cor: String(d.cor[iCor] || ''), cli: String(cli[0]), cliNome: String(cli[1] || cli[0]),
    prep: String(d.prep[iPrep] || ''), faixa: String(d.faixa[iFaixa] || ''), qt: Number(qt) || 0, motivo: motivo || '' };
});
const chave = e => [e.dia, e.tipo, e.gci, e.ref, e.cor, e.cli].join('|');
const antes = new Map(mA.mes === mB.mes ? ler(mA).map(e => [chave(e), e]) : []);
const novos = [];
for (const e of ler(mB)) {
  const a = antes.get(chave(e));
  if (e.tipo === 'e' && !a) novos.push({ ...e, m: 'ent' });
  else if (e.tipo === 's' && e.motivo === 'fat' && (!a || a.motivo !== 'fat')) novos.push({ ...e, m: 'fat' });
}
console.log(`Comparando ${de.slice(0, 8)} → ${para.slice(0, 8)}: ${novos.length} evento(s) novos (entrou ou faturou).`);
if (!novos.length) process.exit(0);
if (novos.length > MAX_EVENTOS) { console.log(`Mais de ${MAX_EVENTOS} eventos de uma vez: base estranha, ninguém é avisado.`); process.exit(0); }

// ── o texto ──
const fmt = n => Number(n || 0).toLocaleString('pt-BR');
const GRUPO = f => /CHINELO/.test(f) ? 'chinelo' : /CONF_|VESTUARIO/.test(f) ? 'vestuario' : /MEIA|ACESSORIO/.test(f) ? 'acessorio' : 'tenis';
const ROT = { tenis: q => `${fmt(q)} pares de tênis`, chinelo: q => `${fmt(q)} pares de chinelo`, vestuario: q => `${fmt(q)} peças de vestuário`, acessorio: q => `${fmt(q)} peças de acessórios` };
const ORDEM = ['tenis', 'chinelo', 'vestuario', 'acessorio'];
const somaPor = l => { const s = {}; for (const e of l) s[GRUPO(e.faixa)] = (s[GRUPO(e.faixa)] || 0) + e.qt; return s; };
const linha = (rot, l) => { if (!l.length) return ''; const s = somaPor(l), n = new Set(l.map(e => e.cli)).size;
  return `${rot}: ${ORDEM.filter(g => s[g]).map(g => ROT[g](s[g])).join(' · ')} (${n} cliente${n > 1 ? 's' : ''})`; };
// Seção com uma linha por grupo (tênis, chinelo...) e a contagem de clientes no cabeçalho (09/12/2026).
const bloco = (rot, l) => { if (!l.length) return ''; const s = somaPor(l), n = new Set(l.map(e => e.cli)).size;
  return [`${rot} (${n} cliente${n > 1 ? 's' : ''})`, ...ORDEM.filter(g => s[g]).map(g => `• ${ROT[g](s[g])}`)].join('\n'); };
const total = l => l.reduce((n, e) => n + e.qt, 0);
const diaMax = Math.max(...novos.map(e => e.dia));
const dataRot = (() => { const d = new Date(diaMax * 86400000); return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}`; })();
function mensagem(l, doEscritorio) {
  const ent = l.filter(e => e.m === 'ent'), fat = l.filter(e => e.m === 'fat');
  const cab = [ent.length ? `entrou ${fmt(total(ent))}` : '', fat.length ? `faturou ${fmt(total(fat))}` : ''].filter(Boolean).join(', ');
  if (doEscritorio) {
    const porV = new Map(); for (const e of l) { const v = e.prep.split(/\s+/)[0] || 'sem vendedor'; const x = porV.get(v) || { e: 0, f: 0 }; x[e.m === 'ent' ? 'e' : 'f'] += e.qt; porV.set(v, x); }
    const vs = [...porV.entries()].sort((a, b) => (b[1].e + b[1].f) - (a[1].e + a[1].f));
    const nomeV = v => v.charAt(0) + v.slice(1).toLowerCase();
    // Um vendedor por linha (09/12/2026).
    return { titulo: `Carteira em ${dataRot}: ${cab}`, texto: vs.slice(0, 7).map(([v, x]) => `• ${nomeV(v)} — ${[x.e ? 'entrou ' + fmt(x.e) : '', x.f ? 'faturou ' + fmt(x.f) : ''].filter(Boolean).join(' / ')}`).join('\n') + (vs.length > 7 ? `\n+ ${vs.length - 7} outro${vs.length - 7 > 1 ? 's' : ''}` : '') };
  }
  return { titulo: `Sua carteira em ${dataRot}: ${cab}`, texto: [bloco('📥 Entrou', ent), bloco('🧾 Faturou', fat)].filter(Boolean).join('\n') };
}

const porVend = new Map();
for (const e of novos) { const cod = CODIGO[e.prep.split(/\s+/)[0]]; if (!cod) continue; if (!porVend.has(cod)) porVend.set(cod, []); porVend.get(cod).push(e); }
const envios = [...porVend.entries()].map(([v, l]) => ({ para: v, ...mensagem(l, false) }));
for (const v of ESCRITORIO) envios.push({ para: v, ...mensagem(novos, true) });
for (const e of envios) console.log(`→ ${e.para}: ${e.titulo}\n   ${e.texto.replace(/\n/g, '\n   ')}`);
if (simular) process.exit(0);

const token = process.env.ADMIN_TOKEN;
if (!token) throw new Error('Falta ADMIN_TOKEN (segredo da automação).');
for (const e of envios) {
  const r = await fetch(WORKER, { method: 'PATCH', headers: { 'Content-Type': 'application/json', 'X-Admin-Token': token },
    body: JSON.stringify({ action: 'enviarNotif', para: [e.para], titulo: e.titulo, texto: e.texto, tag: 'carteira-dia', url: NEXO + '?pergunta=' + encodeURIComponent(PERGUNTA) }) });
  const j = await r.json().catch(() => ({}));
  console.log(e.para, r.status, JSON.stringify(j.resultado || j.error || ''));
}
