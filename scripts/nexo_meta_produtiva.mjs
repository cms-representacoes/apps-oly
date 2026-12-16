/* Aviso "ranking da meta produtiva dos tênis" (16/12/2026).

   Pedido dele: todo dia, o ranking dos TÊNIS com mais meta produtiva e produção do artigo,
   "levando a produção do artigo como mais importante". Roda na automação do GitHub
   (.github/workflows/nexo-meta-produtiva.yml), de manhã, depois da importação das 05h30.

   A conta, por ARTIGO (o modelo):
     · produção do artigo = coluna T. ART (o.metaArtigo.total). É o mesmo número para todas as
       cores, então entra UMA vez por artigo e nunca se soma entre cores;
     · meta da cor = coluna T. COR (o.metaProdutiva), somada entre as cores do artigo (cada cor
       é um bolo próprio, aí somar é certo);
     · ordem: primeiro a produção do artigo, e a meta das cores só desempata (ou ordena quem
       não tem produção do artigo, que vem depois de todos que têm);
     · tudo em múltiplo de 12, para baixo: a regra dele é não mostrar número que não monta
       grade de 12. O que não chega a 12 sai.
   Só tênis: meia vem como ACESSORIO na base e é separada pelo nome. O Showroom é montado com
   o MESMO js/disponivel.js da tela, visão da CMS — a meta não muda de vendedor para vendedor.
   Vai para todos os vendedores e o escritório; só recebe quem ligou o aviso no Nexo.

   Uso:  node scripts/nexo_meta_produtiva.mjs             (avisa; precisa de ADMIN_TOKEN)
         node scripts/nexo_meta_produtiva.mjs --simular   (só mostra o aviso) */
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WORKER = 'https://repasse-worker-cms.marcosrep-cms.workers.dev/';
const NEXO = 'https://cms-representacoes.github.io/apps-oly-v2/nexo/';
const PERGUNTA = 'quais tênis têm mais meta produtiva?';
const TAG = 'meta-produtiva';
const PARA = ['114611', '109839', '1333497', '25471', '25745', '4322318', '25846', '3616654'];   // vendedores + CMS e DEV
const GRADE = 12, LINHAS = 8;
const simular = process.argv.includes('--simular');

const DADOS = process.env.DADOS || path.join(RAIZ, 'data');
const ler = n => { try { return JSON.parse(fs.readFileSync(path.join(DADOS, n), 'utf8')); } catch (e) { return null; } };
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

const emGrades = v => Math.floor((Number(v) || 0) / GRADE) * GRADE;
const ehTenis = o => String(o.categoria || '').toUpperCase() === 'TENIS' && !/\bMEIAS?\b/i.test(o.nome || '');
const porArt = new Map();
for (const o of mapa.values()) {
  if (!ehTenis(o)) continue;
  const x = porArt.get(o.artigo) || { nome: String(o.nome || o.artigo).trim().toUpperCase(), artigo: 0, cor: 0, cores: 0, desde: '' };
  if (o.metaArtigo) { x.artigo = Math.max(x.artigo, Number(o.metaArtigo.total) || 0); x.desde = x.desde || (o.metaArtigo.janelas[0] || {}).rot || ''; }
  if (Number(o.metaProdutiva) > 0) { x.cor += Number(o.metaProdutiva); x.cores++; }
  porArt.set(o.artigo, x);
}
const lista = [...porArt.values()].map(x => ({ ...x, artigo: emGrades(x.artigo), cor: emGrades(x.cor) }))
  .filter(x => x.artigo >= GRADE || x.cor >= GRADE)
  .sort((a, b) => b.artigo - a.artigo || b.cor - a.cor || a.nome.localeCompare(b.nome, 'pt-BR'));
if (!lista.length) { console.log('Nenhum tênis com meta produtiva hoje: sem aviso.'); process.exit(0); }

// ── o texto: um tênis por linha (o Android mostra ~10 linhas com o aviso aberto) ──
const fmt = n => Number(n || 0).toLocaleString('pt-BR');
const linha = (x, i) => `${i + 1}. ${x.nome} — ` + [x.artigo ? `artigo ${fmt(x.artigo)}` : '', x.cor ? `cores ${fmt(x.cor)}` : ''].filter(Boolean).join(' · ');
const titulo = 'Meta produtiva: tênis com mais produção';
const resto = lista.length - LINHAS;
const texto = '🏭 Produção do artigo primeiro, em pares\n' + lista.slice(0, LINHAS).map(linha).join('\n') + (resto > 0 ? `\n+ ${resto} outro${resto > 1 ? 's' : ''}` : '');
console.log(`${lista.length} tênis com meta produtiva.\n${titulo}\n${texto}`);
if (simular) process.exit(0);

const token = process.env.ADMIN_TOKEN;
if (!token) throw new Error('Falta ADMIN_TOKEN (segredo da automação).');
const r = await fetch(WORKER, { method: 'PATCH', headers: { 'Content-Type': 'application/json', 'X-Admin-Token': token },
  body: JSON.stringify({ action: 'enviarNotif', para: PARA, titulo, texto, tag: TAG, url: NEXO + '?pergunta=' + encodeURIComponent(PERGUNTA) }) });
const j = await r.json().catch(() => ({}));
console.log(r.status, JSON.stringify(j.resultado || j.error || ''));
