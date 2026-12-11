/* PDF do pedido no modelo do Nexo (11/12/2026), num lugar só.
   Usado pelo Showroom (vitrine, botão PDF de Meus pedidos) e pelo Nexo (pdf_pedido).
   O papel imita o do EBM: cabeçalho em duas faixas e uma linha por produto com a foto
   embaixo da cor, grade, faixa, data, tamanhos, preço de venda, custo e custo total.
   Custo: 1) a tabela promocional do pedido; 2) a coluna do prazo médio no Catálogo
   Digital; 3) venda ÷ 2, com *. Precisa de jsPDF e XLSX já carregados.

   gerar(pedidos, d) devolve o jsPDF; d traz o que muda de uma tela para a outra:
     cliente(cod)    -> { nome, cnpj, cidade, estado }
     produto(art, corChave) -> { pdv, nome, campanhas:[{codigoTabela, custo}] } | null
     foto(o)         -> Promise<{ url, w, h }> (já sem a borda branca) | null
     passo(k, n)     opcional, progresso; origem: 'Showroom' | 'Nexo' (rodapé). */
(function(){
// Custo por prazo do Catálogo Digital (apps-oly-v2): Produtos.xlsx e produtos_ua.xlsx têm, por artigo+cor,
// as colunas AV, 14D, 21D … 119D. A coluna sai do prazo médio como o catálogo escolhe (getColunaPrazo:
// a exata ou a mais próxima). Lido uma vez por sessão.
const PRAZO_COLS = ['AV', '14D', '21D', '28D', '35D', '42D', '49D', '56D', '63D', '70D', '77D', '84D', '91D', '98D', '105D', '112D', '119D'];
let _custoPrazo = null;
async function custosPorPrazo(){
  if(_custoPrazo) return _custoPrazo;
  const m = new Map(), ck = c => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  for(const arq of ['Produtos.xlsx', 'produtos_ua.xlsx']){
    try{
      const r = await fetch('https://cms-representacoes.github.io/apps-oly-v2/' + arq, { cache:'no-cache' });
      if(!r.ok) continue;
      const wb = XLSX.read(await r.arrayBuffer(), { type:'array' });
      for(const aba of wb.SheetNames) for(const l of XLSX.utils.sheet_to_json(wb.Sheets[aba], { defval:'' })){
        const v = {}; for(const k in l) v[String(k).trim().toUpperCase()] = l[k];
        const art = String(v['CODIGO'] ?? '').trim().replace(/\.0$/, ''); if(!art) continue;
        const pz = {}; let tem = false;
        for(const c of PRAZO_COLS){ const n = Number(String(v[c] ?? '').replace(',', '.')); if(n > 0){ pz[c] = n; tem = true; } }
        const venda = Number(String(v['PREÇO'] ?? v['PRECO'] ?? '').replace(',', '.')) || 0;
        if(venda) pz.venda = venda;   // preço de venda do catálogo: vale quando o Showroom não tem o produto
        if(!tem && !venda) continue;
        m.set(art + '|' + ck(v['COR']), pz);
        if(!m.has(art)) m.set(art, pz);   // o preço é do artigo: cor que não estiver na planilha usa o do artigo
      }
    }catch(_){ /* sem catálogo, o custo cai no venda ÷ 2 */ }
  }
  return (_custoPrazo = m);
}
function colunaDoPrazo(dias){
  const d = Number(dias); if(!(d >= 0)) return '';
  const lista = PRAZO_COLS.map(c => [c, c === 'AV' ? 0 : parseInt(c, 10)]);
  return lista.reduce((a, b) => Math.abs(b[1] - d) < Math.abs(a[1] - d) ? b : a)[0];
}

function partesPrazo(p){
  if(!p) return { medio:'', parcelas:'' };
  if(/A\s*VISTA/i.test(p)) return { medio:0, parcelas:1 };
  const m = String(p).match(/-\s*([0-9/]+)\s*D\b/i);
  if(!m) return { medio:'', parcelas:'' };
  const dias = m[1].split('/').map(Number).filter(n => !isNaN(n));
  if(!dias.length) return { medio:'', parcelas:'' };
  return { medio:Math.round(dias.reduce((a, b) => a + b, 0) / dias.length), parcelas:dias.length };
}
function nomeCurto(n){
  const t = String(n || '').trim();
  if(!t) return '';
  if(t.length <= 4 && t === t.toUpperCase()) return t;
  return t.split(/\s+/).map(w => w[0].toUpperCase() + w.slice(1).toLowerCase()).join(' ');
}
const dataBR = iso => { const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : String(iso || ''); };

// O pedido do Repasses (worker, pedidos.json) no formato que o papel lê.
function deRepasse(p){
  const itens = (p.items || p.itens || []).map(it => {
    const grade = {};
    for(const g of (it.grade || [])){
      const t = String(g.size || g.tamanho || '').trim(), q = Number(g.qty || g.quantidade || 0);
      if(t && q) grade[t] = q * Math.max(1, Number(it.amount || 1));
    }
    return { artigo:String(it.codigo || it.referencia || '').trim().toUpperCase(), nome:it.produto || it.descricao || '',
      cor:String(it.cor || '').trim().toUpperCase(), origem:'repasse', prevFat:it.prevFaturamento || '',
      colecao:String(it.colecao || '').trim(), caixas:Number(it.amount || 0), total:Number(it.totalUnits || 0),
      gradeSaida:grade, dataDesejada:'' };
  });
  return { id:'rep-' + String(p.id || ''), criadoEm:p.createdAt || p.criadoEm || '', tipo:'repasse', status:p.status || 'Pendente',
    marca:'oly', marcaNome:'Olympikus', comissionista:String(p.preposto && p.preposto.codigo || ''),
    comissionistaNome:String(p.preposto && p.preposto.nome || ''), cliente:String(p.clienteCodigo || ''),
    clienteNome:String(p.clienteNome || ''), prazo:p.prazo || '', campanha:p.campanha || '', tabelaPreco:'',
    itens, totalPares:itens.reduce((a, i) => a + Number(i.total || 0), 0) };
}

// Foto para o papel a partir de uma lista de endereços (o primeiro que abrir), com o
// branco em volta cortado: as fotos do banco vêm quadradas com o calçado pequeno no meio.
function carregaImg(url){
  return new Promise(ok => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => ok(i); i.onerror = () => ok(null); i.src = url; });
}
async function fotoSemBorda(urls){
  for(const u of urls){
    const img = await carregaImg(u); if(!img || !img.naturalWidth) continue;
    try{
      const k = Math.min(1, 900 / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.round(img.naturalWidth * k), h = Math.round(img.naturalHeight * k);
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const cx = c.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, w, h); cx.drawImage(img, 0, 0, w, h);
      const px = cx.getImageData(0, 0, w, h).data;
      let x0 = w, y0 = h, x1 = -1, y1 = -1;
      for(let y = 0; y < h; y++) for(let x = 0; x < w; x++){
        const i = (y * w + x) * 4;
        if(px[i] < 235 || px[i + 1] < 235 || px[i + 2] < 235){ if(x < x0) x0 = x; if(x > x1) x1 = x; if(y < y0) y0 = y; if(y > y1) y1 = y; }
      }
      if(x1 < x0) return { url:c.toDataURL('image/jpeg', 0.85), w, h };
      const m = Math.round(Math.max(x1 - x0, y1 - y0) * 0.04);
      x0 = Math.max(0, x0 - m); y0 = Math.max(0, y0 - m); x1 = Math.min(w - 1, x1 + m); y1 = Math.min(h - 1, y1 + m);
      const cw = x1 - x0 + 1, ch = y1 - y0 + 1, o = document.createElement('canvas'); o.width = cw; o.height = ch;
      o.getContext('2d').drawImage(c, x0, y0, cw, ch, 0, 0, cw, ch);
      return { url:o.toDataURL('image/jpeg', 0.85), w:cw, h:ch };
    }catch(_){ /* imagem de outro domínio sem CORS: tenta a próxima */ }
  }
  return null;
}

async function gerar(pedidos, d){
  const tabPrazo = await custosPorPrazo();
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation:'landscape', unit:'mm', format:'a4', compress:true });
  const W = 297, ML = 5.5, MR = 291.5, agora = new Date();
  const T = (txt, x, y, o = {}) => { doc.setFont('helvetica', o.b ? 'bold' : 'normal'); doc.setFontSize(o.s || 7.5);
    doc.text(String(txt == null ? '' : txt), x, y, o.r ? { align:'right' } : o.c ? { align:'center' } : undefined); };
  const L = (x1, y1, x2, y2, w = 0.2) => { doc.setLineWidth(w); doc.line(x1, y1, x2, y2); };
  const ck = c => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const prod = { get: k => { const [a, c] = k.split('|'); return d.produto(a, c) || null; } };
  const ordTam = (a, b) => { const na = parseFloat(a), nb = parseFloat(b), L2 = ['PP','P','M','G','GG','U'];
    return !isNaN(na) && !isNaN(nb) ? na - nb : (L2.indexOf(a) - L2.indexOf(b)) || String(a).localeCompare(String(b)); };
  const dinheiro = v => v ? Number(v).toLocaleString('pt-BR', { minimumFractionDigits:2, maximumFractionDigits:2 }) : '';
  let estimado = false; const colsUsadas = new Set();

  for(let k = 0; k < pedidos.length; k++){
    const p = pedidos[k];
    if(k) doc.addPage();
    const cli = d.cliente(p.cliente) || {};
    // As opções do EBM ficam guardadas como "N: Não", "3: Total Artigo/Cor": no papel, como o EBM escreve.
    const e0 = p.ebm || {}, cod1 = v => String(v || '').split(':')[0].trim();
    const e = { antec:cod1(e0.antec), firme:cod1(e0.firme), mae:cod1(e0.mae), embalar:cod1(e0.embalar), entrega:String(e0.entrega || '').replace(/\s*:\s*/, ' - ') };
    const pz = partesPrazo(p.prazo || '');
    const colPz = pz.medio !== '' ? colunaDoPrazo(pz.medio) : '';
    const especial = [p.tabelaPreco, p.campanha].map(x => String(x || '').trim().toUpperCase()).find(x => /^[A-Z]\d{4}$/.test(x)) || '';
    const tipo = (p.itens || []).some(i => i.colecao) ? 'GTM ' + [...new Set(p.itens.map(i => i.colecao).filter(Boolean))].join('/')
      : p.tipo === 'repasse' ? 'Repasse' : [...new Set((p.itens || []).map(i => i.origem === 'producao' ? 'Produção' : 'Estoque'))].join('/');
    const camp = String(p.campanha || '').trim();

    T('VULCANOR', ML, 7); T(`${agora.toLocaleDateString('pt-BR')} ${agora.toLocaleTimeString('pt-BR')}`, MR, 7, { r:true });
    T('Pedido', W / 2, 14, { b:true, s:15, c:true });
    L(ML, 21.5, MR, 21.5, 0.5);
    const faixas = [22.6, 30.9, 39.8];
    doc.setLineWidth(0.2); doc.rect(ML, faixas[0], MR - ML, faixas[2] - faixas[0]); L(ML, faixas[1], MR, faixas[1]);
    [[[5.5, 'Cliente (Código - Razão Social)', `${p.cliente || ''} - ${p.clienteNome || cli.nome || ''}`.slice(0, 48)], [90, 'CNPJ', cli.cnpj || ''],
      [125, 'Cidade', `${cli.cidade || ''}${cli.estado ? '/' + cli.estado : ''}`], [175, 'Campanha Comercial', /sem\s*campanha/i.test(camp) ? '' : camp.slice(0, 22)],
      [215, 'Antecipação', e.antec || 'N'], [240, 'Dt Firme', e.firme || 'N'], [262, 'Embal.', e.embalar || 'M']],
     [[5.5, 'PREPOSTO', `${p.comissionista || ''} - ${nomeCurto(p.comissionistaNome || '') || ''}`], [90, 'Tabela Preço', p.tabelaPreco || especial || ''],
      [125, 'Prazo Médio', pz.medio !== '' ? `${pz.medio} dias` : (p.prazo || '')], [150, 'Qtd Parc.', String(pz.parcelas || '')],
      [175, 'Tp. Entrega', e.entrega ? String(e.entrega) : '3 - Total Artigo/Cor'], [215, 'Pedido Mãe', e.mae || 'N'], [240, 'Tipo', tipo]]
    ].forEach((fx, i) => fx.forEach(([x, rot, val], j) => {
      if(j > 0) L(x - 1, faixas[i], x - 1, faixas[i + 1]);
      T(rot, x, faixas[i] + 2.8, { b:true }); T(val, x, faixas[i] + 6.8);
    }));
    L(ML, 41, MR, 41, 0.5);
    T('Itens do Pedido', ML, 46, { b:true, s:10.5 });
    if(p.pedidoCliente) T(`Pedido do cliente: ${p.pedidoCliente}`, MR, 46, { s:7, r:true });
    // Colunas (11/12/2026): foto grande numa coluna própria; texto à esquerda,
    // grade/faixa/data/tamanhos centralizados, dinheiro e pares à direita —
    // cabeçalho e valor sempre com o mesmo alinhamento.
    // A foto fica embaixo da cor, como no pedido que o Nexo cria (11/12/2026).
    const C = { item:8.5, fam:13, art:34, cor:74, fotoW:24, grade:114, faixa:131, data:148,
      tam0:168, dtam:7, venda:253, custo:266, ctot:281 };
    const ALT = 15.5, FH = 9;   // altura da linha e da foto
    const cab = yh => {
      T('Item', C.item, yh, { b:true, s:5.6, c:true });
      [['Família', C.fam], ['Artigo', C.art]].forEach(([t, x]) => T(t, x, yh, { b:true, s:5.6 }));
      T('Cor', C.cor + C.fotoW / 2 - 1, yh, { b:true, s:5.6, c:true });   // cor e foto no mesmo eixo
      [['Grade', C.grade], ['Faixa', C.faixa], ['Dt Desejada', C.data]].forEach(([t, x]) => T(t, x, yh, { b:true, s:5.6, c:true }));
      T('Tamanhos / pares', C.tam0 + 4.5 * C.dtam, yh, { b:true, s:5.6, c:true });
      T('Preço venda R$', C.venda, yh, { b:true, s:5.6, r:true }); T('Custo R$', C.custo, yh, { b:true, s:5.6, r:true });
      T('Custo total R$', C.ctot, yh, { b:true, s:5.6, r:true }); T('Total', MR, yh, { b:true, s:5.6, r:true }); L(ML, yh + 1, MR, yh + 1); };
    cab(50.5);
    let y = 51.5, n = 0, tot = 0, totCusto = 0, semCusto = 0;
    for(const it of p.itens || []){
      if(y + ALT > 199){ doc.addPage(); T('Itens do Pedido (continuação)', ML, 12, { b:true, s:10.5 }); cab(17.3); y = 18.3; }
      n++;
      const o = prod.get(String(it.artigo).trim() + '|' + ck(it.cor)) || {};
      const g = it.gradeSaida || {}, tams = Object.keys(g).filter(t => Number(g[t]) > 0).sort(ordTam);
      const pares = Number(it.total) || tams.reduce((a, t) => a + Number(g[t]), 0);
      const cx = Number(it.caixas) || 0;
      let gc = it.gradeCaixa || {};
      if(!Object.keys(gc).length && cx > 0 && tams.every(t => Number(g[t]) % cx === 0)) gc = Object.fromEntries(tams.map(t => [t, Number(g[t]) / cx]));
      const tc = Object.keys(gc).filter(t => Number(gc[t]) > 0).sort(ordTam);
      const somaCx = tc.reduce((a, t) => a + Number(gc[t]), 0);
      const comp = tc.length ? (tc.every(t => Number(gc[t]) < 10) ? tc.map(t => gc[t]).join('') : tc.map(t => gc[t]).join('-')) + ` = ${somaCx}` : '';
      const data = it.dataDesejada ? dataBR(it.dataDesejada) : it.prevFat ? String(it.prevFat) : it.origem === 'repasse' ? '' : 'Pronta entrega';
      const tp = tabPrazo.get(String(it.artigo).trim() + '|' + ck(it.cor)) || tabPrazo.get(String(it.artigo).trim()) || {};
      const pdv = Number(it.pdv) || Number(o.pdv) || Number(tp.venda) || 0;
      const cmp = especial && (o.campanhas || []).find(c => String(c.codigoTabela || '').toUpperCase() === especial);
      // Custo: 1) a tabela promocional do pedido; 2) a coluna do prazo no Catálogo Digital; 3) venda ÷ 2 (*).
      let custo = cmp && Number(cmp.custo) ? Number(cmp.custo) : 0, est = false;
      if(!custo && colPz && tp[colPz]){ custo = tp[colPz]; colsUsadas.add(colPz); }
      if(!custo && pdv){ custo = pdv / 2; est = true; estimado = true; }
      if(custo) totCusto += custo * pares; else semCusto++;
      const marca = String(p.marcaNome || (p.marca === 'ua' ? 'Under Armour' : 'Olympikus')).toUpperCase();
      // Em cima o produto e os tamanhos; embaixo o nome, a origem e as quantidades;
      // a foto embaixo da cor. Sem Subfamília e sem Caixas (11/12/2026): a grade
      // já diz o tamanho da caixa.
      const y1 = y + 4, y2 = y1 + 4;
      T(String(n), C.item, y1, { s:6.5, c:true });
      T(marca, C.fam, y1, { s:6 });
      T(String(it.artigo || ''), C.art, y1, { s:6.5, b:true });
      T(String(it.nome || o.nome || '').slice(0, 30), C.art, y2, { s:6 });
      T(String(it.cor || '').replace(/_/g, '/').slice(0, 22), C.cor + C.fotoW / 2 - 1, y1, { s:6, c:true });
      T(it.origem === 'repasse' ? 'Repasse' : it.origem === 'producao' ? 'Produção' : 'Estoque', C.data, y2, { s:5.6, c:true });
      T(comp, C.grade, y1, { s:6, c:true }); T(tams.length ? `${tams[0]} - ${tams[tams.length - 1]}` : '', C.faixa, y1, { s:6, c:true });
      T(data, C.data, y1, { s:6, c:true });
      tams.slice(0, 10).forEach((t, i) => { T(String(t), C.tam0 + i * C.dtam, y1, { s:6, c:true, b:true }); T(String(g[t]), C.tam0 + i * C.dtam, y2, { s:6, c:true }); });
      T(dinheiro(pdv), C.venda, y1, { s:6.5, r:true }); T(custo ? dinheiro(custo) + (est ? '*' : '') : '—', C.custo, y1, { s:6.5, r:true });
      T(custo ? dinheiro(custo * pares) + (est ? '*' : '') : '—', C.ctot, y1, { s:6.5, r:true });
      T(String(pares), MR, y1, { s:6.5, r:true, b:true });
      const foto = await Promise.resolve(d.foto({ ...o, ...it })).catch(() => null);
      if(foto && foto.url){ const q = Math.min((C.fotoW - 2) / foto.w, FH / foto.h), fw = foto.w * q, fh = foto.h * q;
        doc.addImage(foto.url, 'JPEG', C.cor + C.fotoW / 2 - 1 - fw / 2, y1 + 1.3 + (FH - fh) / 2, fw, fh, undefined, 'FAST'); }
      tot += pares; y += ALT; L(ML, y, MR, y);
    }
    y += 3;
    if(y > 190){ doc.addPage(); y = 20; }
    T('Total pares', 236, y + 1, { s:6.5, b:true }); T(String(tot), MR, y + 1, { s:6.5, b:true, r:true });
    T('Total custo', 236, y + 5.5, { s:6.5, b:true }); T('R$ ' + dinheiro(totCusto) + (estimado ? '*' : ''), C.ctot, y + 5.5, { s:6.5, b:true, r:true });
    if(semCusto) T(`${semCusto} item(ns) sem preço no Showroom: fora do total de custo`, 236, y + 9.5, { s:5.6 });
    d.passo && d.passo(k + 1, pedidos.length);
  }
  const pgs = doc.getNumberOfPages();
  for(let i = 1; i <= pgs; i++){
    doc.setPage(i); L(ML, 202, MR, 202);
    T(`Gerado pelo ${d.origem || 'Showroom'} · CMS Representações   ·   Custo: tabela promocional do pedido` + (colsUsadas.size ? `; senão, tabela de prazo do Catálogo Digital (${[...colsUsadas].join(', ')})` : '') + (estimado ? '; * sem preço no catálogo: venda ÷ 2' : '') + '', ML, 205, { s:6.2 });
    T(`Página ${i} de ${pgs}`, MR, 205, { s:6.5, r:true });
  }
  return doc;
}

const api = { gerar, deRepasse, fotoSemBorda, custosPorPrazo, colunaDoPrazo, partesPrazo };
if(typeof window !== 'undefined') window.PEDIDO_PDF = api;
if(typeof module !== 'undefined' && module.exports) module.exports = api;
})();
