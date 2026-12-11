/* ============================================================================
   FAZER PEDIDO — as contas do pedido que o Nexo monta pela conversa (10/12/2026)
   ----------------------------------------------------------------------------
   A IA só lê a mensagem do vendedor; tudo o que vira número na planilha do
   EBM sai daqui, por código: a leitura do vocabulário ("37-42", "123321",
   "1cx de 6", "56/3", "+56"), as datas (dia útil, quinzena, imediato), o
   casamento produto/cor com o cadastro, o que ainda falta perguntar e as
   linhas no layout de 64 colunas do catálogo digital.
   Desenho: docs/superpowers/specs/2026-12-10-nexo-pedido-ebm-design.md
   Testes:  node --test testes/*.test.mjs
   ========================================================================== */
(function (raiz) {
  'use strict';

  // ---------------------------------------------------------------- vocabulário
  const faixaDe = txt => {
    const m = String(txt || '').match(/(\d{2})\s*(?:-|a|ao|até|ate|à)\s*(\d{2})/i);
    return m ? [Number(m[1]), Number(m[2])] : null;
  };

  // "37-42" + "123321" → {tam:{37:1,…}, soma:12}. Um dígito por tamanho.
  function lerGrade(faixa, comp) {
    const f = faixaDe(faixa);
    if (!f) return { erro: 'faixa de tamanhos não entendida' };
    const [de, ate] = f;
    if (ate < de || ate - de > 20) return { erro: 'faixa de tamanhos não entendida' };
    // O layout do EBM só tem colunas de 28 a 48: fora disso o par sumiria da planilha.
    if (de < 28 || ate > 48) return { erro: `a planilha do EBM só tem tamanhos de 28 a 48 (veio ${de}–${ate})` };
    const dig = String(comp || '').replace(/\D/g, '');
    if (!dig) return { erro: 'falta a composição da caixa' };
    if (dig.length !== ate - de + 1) return { erro: `a faixa ${de}–${ate} tem ${ate - de + 1} tamanhos e a composição ${dig} tem ${dig.length}` };
    const tam = {}; let soma = 0;
    [...dig].forEach((c, i) => { const n = Number(c); if (n) { tam[de + i] = n; soma += n; } });
    return { tam, soma };
  }

  // "1cx" / "01 caixa" / "2 cxs" = caixa de 12; "1cx de 6" = caixa de 6.
  function lerCaixas(txt) {
    const s = String(txt || '').toLowerCase();
    const m = s.match(/(\d+)\s*(?:cx|cxs|caixa|caixas)\b(?:\s*(?:de|c\/|com)\s*(\d+))?/);
    if (!m) return null;
    const porCaixa = Number(m[2]) === 6 ? 6 : 12;
    return { caixas: Number(m[1]), porCaixa };
  }

  // "56/3" = prazo médio 56 em 3 parcelas; "28/56/84" = média e quantidade.
  function lerPrazo(txt) {
    // "+56" é a campanha, não parcela.
    const nums = (String(txt || '').replace(/\+\s*\d+/g, ' ').match(/\d+/g) || []).map(Number);
    if (nums.length === 2 && nums[1] <= 12 && nums[0] > nums[1]) return { prazoMedio: nums[0], parcelas: nums[1] };
    if (nums.length >= 1 && nums.every(n => n >= 7)) return { prazoMedio: Math.round(nums.reduce((a, b) => a + b, 0) / nums.length), parcelas: nums.length };
    return null;
  }

  const CAMPANHAS = { OLY: { 28: 'CO692', 56: 'CO693' }, UA: { 28: 'CO684', 56: 'CO690' } };
  function campanhaDe(marca, txt) {
    const m = String(txt || '').match(/\+\s*(28|56)/);
    return m ? ((CAMPANHAS[marca] || {})[m[1]] || '') : '';
  }

  // O que dá para ler do texto inteiro sem IA: rede de segurança para o que a
  // IA esquecer de copiar. Composição só vale se tiver um dígito por tamanho da
  // faixa e somar 6 ou 12 (código de cliente não passa). "20/01" é data;
  // "56/3" e "28/56/84" são prazo.
  function lerDoTexto(txt) {
    const s = String(txt || '');
    const f = faixaDe(s), faixa = f ? `${f[0]}-${f[1]}` : '';
    let comp = '';
    if (f) {
      const n = f[1] - f[0] + 1;
      comp = (s.match(/\b\d{2,13}\b/g) || []).find(t => t.length === n && [6, 12].includes([...t].reduce((a, c) => a + Number(c), 0))) || '';
    }
    const caixas = lerCaixas(s);
    const imediato = /\bimediat|\bpronta\s*entrega/i.test(s);
    let data = '', prazo = null;
    for (const m of s.matchAll(/(?<![\d/])(\d{1,3}(?:\s*\/\s*\d{1,4})+)(?![\d/])/g)) {
      const p = m[1].split('/').map(x => Number(x.trim()));
      const ehData = p[0] >= 1 && p[0] <= 31 && p[1] >= 1 && p[1] <= 12 && (p.length === 2 || (p.length === 3 && p[2] >= 2000));
      if (ehData) { if (!data) data = m[1].replace(/\s/g, ''); }
      else if (!prazo) prazo = lerPrazo(m[1]);
    }
    if (!data) { const dm = mesDoTexto(s, false); if (dm) data = fmtBr(dm); }
    const cm = s.match(/\+\s*(28|56)\b/);
    // O produto (com a cor) como foi escrito: "pedido de Marte preto pro …" ou "01 cx de cosmo pto".
    const pm = s.match(/\bpedido\s+(?:de|do|da)\s+(?!\d)(.+?)(?=\s+(?:pr[oa]s?|para|p\/|clientes?)\b|[,;\n]|\s+\d{3,}|$)/i)
      || s.match(/\bcxs?\s+(?:de|do|da)\s+(?!\d)([^,;\n]+?)(?=[,;\n]|\s+(?:do\s+)?\d{2}\s*(?:-|a|ao|até)\s*\d{2}|$)/i);
    return { faixa, comp, caixas, imediato, data, prazo, campanha: cm ? '+' + cm[1] : '', produto: pm ? pm[1].trim() : '' };
  }

  // Vigência como vem da tabela especial ("dezembro", "1º TRI 2027", "janeiro 2027", "dez/jan") cobre a data do
  // item (dd/mm/aaaa)? true | false | null (não deu para ler: quem decide é o vendedor).
  function vigenciaCobre(vig, dataBr) {
    const v = semAcento(String(vig || '')).toLowerCase(), d = String(dataBr || '').match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (!v.trim() || !d) return null;
    const mes = Number(d[2]), ano = Number(d[3]), anoV = (v.match(/\b(20\d{2})\b/) || [])[1];
    if (anoV && Number(anoV) !== ano) return false;
    const tri = v.match(/\b([1-4])\s*[ºo°]?\s*tri/);
    if (tri) return Math.ceil(mes / 3) === Number(tri[1]);
    const meses = MESES_LONGOS.map((m, i) => (new RegExp('\\b(' + m + '|' + MESES_CURTOS[i] + ')\\b').test(v) ? i + 1 : 0)).filter(Boolean);
    return meses.length ? meses.includes(mes) : null;
  }

  // "muda a tabela do VOA 3 para E4867", "coloca tudo na OL032", "o ambar sem promocional", "tabela normal"
  // → { tabela: 'E4867' | '' (normal), itens: [índices] | null (todos) }. Pergunta ("…tem promocional?") não é ordem.
  function tabelaDoTexto(txt, itens) {
    const s = semAcento(String(txt || '')).trim();
    if (!s || /\?\s*$/.test(s)) return null;
    let tabela = null;
    const m = s.match(/\b(?!CO\d)([A-Z]{1,2}\d{3,4})\b/i);
    if (m && /\b(tabela|muda|troca|coloca|poe|bota|passa|usa|vai|vao|na|no|para|pra)\b/i.test(s)) tabela = m[1].toUpperCase();
    else if (/\btabela\s+(normal|padrao|tradicional|cheia)\b|\bsem\s+(tabela\s+)?promocional\b|\btira\w*\s+(da|a)\s+(tabela\s+)?promocional\b/i.test(s)) tabela = '';
    if (tabela == null) return null;
    const T = ' ' + s.toUpperCase().replace(m ? new RegExp('\\b' + m[1] + '\\b', 'i') : /^$/, ' ').replace(/[^A-Z0-9/]+/g, ' ') + ' ';
    if (/\b(TUDO|TODOS|TODAS)\b/.test(T)) return { tabela, itens: null };
    const toks = new Set(T.trim().split(' ').map(chave));
    const nome = i => ' ' + semAcento(i.produto).toUpperCase().replace(/[^A-Z0-9/]+/g, ' ').trim() + ' ';
    const ditos = (itens || []).map((it, i) => T.includes(nome(it)) ? i : -1).filter(i => i >= 0);
    if (!ditos.length) return { tabela, itens: null };
    const comCor = ditos.filter(i => itens[i].cor && toks.has(chave(itens[i].cor)));
    return { tabela, itens: comCor.length ? comCor : ditos };
  }

  // Vários produtos escritos em fila ("VOA 3 GFT/PT 1CX DE 12 PARES 37-42 GRADE 123321 SOMA 2 …"): cada item é
  // nome (com a cor) + caixas + faixa + composição. Para quando a IA devolve só o texto. Com menos de dois itens,
  // ou no formato "1 cx de cosmo", devolve [] e fica com o caminho de sempre.
  function itensDoTexto(txt) {
    const s = String(txt || '');
    const ms = [...s.matchAll(/(?<![\w/])(\d{1,3})\s*(?:cxs?|caixas?)\b(?:\s*(?:de|c\/|com)\s*(\d{1,2})(?:\s*(?:pares|prs?)\b)?)?/gi)];
    if (ms.length < 2) return [];
    const cauda = /^\s*,?\s*(?:(?:do\s+)?(\d{2})\s*(?:-|a|ao|até|ate|à)\s*(\d{2})(?!\d))?(?:\s*,?\s*(?:grade\s*|composi\w*\s*)?(\d{3,13})\b)?/i;
    const itens = []; let ini = 0;
    for (const [n, m] of ms.entries()) {
      let nome = s.slice(ini, m.index);
      // O começo da frase ("faz um pedido pro cliente 17381", "clientes 18529 e 70408:") não é produto.
      if (n === 0) nome = nome.replace(/^[\s\S]*(?:\b\d{3,7}\b|:)/, '').replace(/^[\s\S]*\bpedido\s+(?:de|do|da)?\s*/i, '');
      nome = nome.replace(/^(?:\s|[,;:]|\be\b)+/i, '').replace(/(?:\s|[,;]|\be\b)+$/i, '').trim();
      if (!nome || !/\p{L}/u.test(nome)) return [];
      const t = s.slice(m.index + m[0].length).match(cauda);
      ini = m.index + m[0].length + t[0].length;
      const it = { produto: nome, caixas: `${Number(m[1])}cx de ${m[2] ? Number(m[2]) : 12}` };
      if (t[1]) it.faixa = `${t[1]}-${t[2]}`;
      if (t[3]) it.comp = t[3];
      itens.push(it);
    }
    return itens;
  }

  // Vários produtos numa mensagem: o que a IA pôs no nível do pedido (grade, previsao…) ou deixou de copiar,
  // cada item completa. Do texto só entra o que não deixa dúvida: a composição escrita logo depois da MESMA
  // faixa (uma só por faixa) e a data quando o texto tem uma só (ou "imediato" sem data nenhuma).
  const isoOuBr = v => { const m = String(v || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : v; };
  function completarItens(itens, txt, g = {}) {
    const s = String(txt || '');
    const digitos = v => /^\d{3,}$/.test(String(v || '').trim()) ? String(v).trim() : '';
    const gComp = digitos(g.comp) || digitos(g.grade), gFaixa = (faixaDe(g.faixa || '') || []).join('-');
    const gData = isoOuBr(g.data || g.previsao || g.entrega || g.data_entrega || '');
    // faixa → composições escritas logo depois dela no texto.
    const porFaixa = new Map();
    for (const m of s.matchAll(/(\d{2})\s*(?:-|a|ao|até|ate|à)\s*(\d{2})(?!\d)/gi)) {
      const n = Number(m[2]) - Number(m[1]) + 1; if (n < 2 || n > 13) continue;
      const depois = s.slice(m.index + m[0].length, m.index + m[0].length + 30);
      const c = (depois.match(/^\s*[,;]?\s*(?:grade\s*|composi\w*\s*)?(\d+)\b/i) || [])[1];
      if (c && c.length === n) { const k = `${m[1]}-${m[2]}`; porFaixa.set(k, (porFaixa.get(k) || new Set()).add(c)); }
    }
    const datas = new Set();
    for (const m of s.matchAll(/(?<![\d/])(\d{1,2})\s*\/\s*(\d{1,2})(?:\s*\/\s*(\d{4}))?(?![\d/])/g))
      if (m[1] >= 1 && m[1] <= 31 && m[2] >= 1 && m[2] <= 12) datas.add(`${m[1].padStart(2, '0')}/${m[2].padStart(2, '0')}${m[3] ? '/' + m[3] : ''}`);
    if (!datas.size) { const dm = mesDoTexto(s, false); if (dm) datas.add(fmtBr(dm)); }
    const imediato = /\bimediat|\bpronta\s*entrega/i.test(s);
    const tData = datas.size === 1 && !imediato ? [...datas][0] : '';
    const tImediato = imediato && !datas.size;
    return (itens || []).map(x0 => {
      const x = { ...x0 };
      if (!x.faixa) x.faixa = x.tamanhos || x.numeracao || x.tamanho || '';
      if (!x.comp && digitos(x.grade)) x.comp = digitos(x.grade);
      if (!x.faixa && gFaixa) x.faixa = gFaixa;
      const f = faixaDe(x.faixa || ''), n = f ? f[1] - f[0] + 1 : 0;
      if (!x.comp && gComp && (!n || gComp.length === n)) x.comp = gComp;
      if (!x.comp && f) { const cs = porFaixa.get(`${f[0]}-${f[1]}`); if (cs && cs.size === 1) x.comp = [...cs][0]; }
      if (x.pares_por_caixa && /^\d+$/.test(String(x.caixas ?? '').trim())) x.caixas = `${x.caixas}cx de ${x.pares_por_caixa}`;
      const dItem = x.data || x.previsao || x.entrega;
      if (dItem) x.data = isoOuBr(dItem);
      else if (!x.imediato) {
        if (g.imediato) x.imediato = true;
        else if (gData) x.data = gData;
        else if (tImediato) x.imediato = true;
        else if (tData) x.data = tData;
      }
      return x;
    });
  }

  // ---------------------------------------------------------------- datas
  // Dia útil: nem fim de semana nem feriado nacional fixo.
  const FERIADOS = ['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '11-20', '12-25'];
  const dd = n => String(n).padStart(2, '0');
  const ehDiaUtil = d => { const w = d.getDay(); return w !== 0 && w !== 6 && !FERIADOS.includes(`${dd(d.getMonth() + 1)}-${dd(d.getDate())}`); };
  const meioDia = d => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12);
  const somaDia = (d, n) => { const x = meioDia(d); x.setDate(x.getDate() + n); return x; };
  function proximoDiaUtil(d) { let x = somaDia(d, 1); while (!ehDiaUtil(x)) x = somaDia(x, 1); return x; }
  const diaUtilDesde = d => ehDiaUtil(d) ? meioDia(d) : proximoDiaUtil(d);

  const MESES = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'];
  // '2Q_JAN' → 16/01 (ou o dia útil seguinte); 1Q = dia 1º. A próxima vez que
  // o mês acontece, contando o mês de hoje.
  function dataDaQuinzena(chave, hoje) {
    const [q, sig] = String(chave || '').toUpperCase().split('_');
    const mes = MESES.indexOf(sig);
    if (mes < 0) return null;
    const ano = hoje.getFullYear() + (mes < hoje.getMonth() ? 1 : 0);
    return diaUtilDesde(new Date(ano, mes, q === '1Q' ? 1 : 16, 12));
  }

  const fmtBr = d => d ? `${dd(d.getDate())}/${dd(d.getMonth() + 1)}/${d.getFullYear()}` : '';
  const fmtIso = d => d ? `${d.getFullYear()}-${dd(d.getMonth() + 1)}-${dd(d.getDate())}` : '';

  // ---------------------------------------------------------------- produto e cor
  const semAcento = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '');
  const chave = s => semAcento(s).toUpperCase().replace(/[^A-Z0-9]/g, '');
  const marcaDe = m => /^(ua|under)/i.test(String(m || '')) ? 'UA' : 'OLY';

  // Só calçado: no cadastro categoria FTW, na disponibilidade TENIS. A 1S27 está
  // quase toda só na disponibilidade; quando as duas têm o artigo+cor, ela ganha.
  // O EBM escreve a cor com "/" (PTO/PT); a planilha de disponibilidade troca por "_" (PTO_PT).
  const corEbm = c => String(c || '').trim().replace(/_/g, '/');
  function montarCatalogo(produtos, disponibilidades) {
    const mapa = new Map();
    for (const p of produtos || []) {
      if (String(p.categoria || '').toUpperCase() !== 'FTW') continue;
      const art = String(p.codigo || '').trim(), cor = corEbm(p.cor || p.corCodigo);
      if (!art || !cor) continue;
      mapa.set(art + '|' + chave(cor), { artigo: art, produto: String(p.produto || '').trim().toUpperCase(), cor, marca: marcaDe(p.marca), genero: p.genero || '' });
    }
    for (const i of disponibilidades || []) {
      if (String(i.categoriaProduto || '').toUpperCase() !== 'TENIS') continue;
      const art = String(i.artigo || '').trim(), cor = corEbm(i.cor);
      if (!art || !cor) continue;
      const k = art + '|' + chave(cor), antes = mapa.get(k);
      mapa.set(k, { artigo: art, produto: String(i.descricao || '').trim().toUpperCase(), cor: antes ? antes.cor : cor,
        marca: marcaDe(i.marca), genero: String(i.genero || (antes && antes.genero) || '') });
    }
    return [...mapa.values()];
  }

  function distancia(a, b) {
    const m = a.length, n = b.length, d = Array.from({ length: m + 1 }, (_, i) => [i]);
    for (let j = 1; j <= n; j++) d[0][j] = j;
    for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[m][n];
  }

  // Como o vendedor escreve a cor x como o código começa.
  const SINONIMOS = [['PRETO', 'PTO', 'PT'], ['BRANCO', 'BCO', 'BC', 'BR'], ['AZUL', 'AZ'], ['CINZA', 'CZ'],
    ['MARINHO', 'MRH', 'MR'], ['VERMELHO', 'VML', 'VM'], ['ROSA', 'RS'], ['VERDE', 'VD'], ['AREIA', 'ARE', 'AR']];

  // nome e cor como o vendedor escreveu → {ok} | {opcoes} | {nenhum, parecidos}
  function casarProduto(nome, cor, catalogo) {
    // "cosmo pto" sem cor: se o nome inteiro não existe, as últimas palavras viram a cor.
    const palavras = String(nome || '').trim().split(/\s+/);
    if (palavras.length > 1 && !catalogo.some(i => chave(i.produto) === chave(nome))) {
      for (let k = palavras.length - 1; k >= 1; k--) {
        const n2 = palavras.slice(0, k).join(' ');
        if (catalogo.some(i => chave(i.produto) === chave(n2))) return casarProduto(n2, [palavras.slice(k).join(' '), cor].filter(Boolean).join(' '), catalogo);
      }
    }
    const kn = chave(nome);
    let doNome = catalogo.filter(i => chave(i.produto) === kn);
    if (!doNome.length) doNome = catalogo.filter(i => chave(i.produto).startsWith(kn) && kn.length >= 3);
    if (!doNome.length) {
      const nomes = [...new Set(catalogo.map(i => i.produto))]
        .map(p => [p, distancia(kn, chave(p))]).filter(([, x]) => x <= Math.max(2, Math.floor(kn.length / 3)))
        .sort((a, b) => a[1] - b[1]).slice(0, 3).map(([p]) => p);
      return { nenhum: true, parecidos: nomes };
    }
    const kc = chave(cor);
    if (!kc) return doNome.length === 1 ? { ok: doNome[0] } : { opcoes: doNome, semCor: true };
    const um = l => l.length === 1 ? { ok: l[0] } : l.length ? { opcoes: l } : null;
    const exato = doNome.filter(i => chave(i.cor) === kc);
    if (exato.length) return um(exato);
    const prefixo = doNome.filter(i => chave(i.cor).startsWith(kc));
    if (prefixo.length) return um(prefixo);
    const grupo = SINONIMOS.find(g => g.includes(kc));
    if (grupo) {
      const pelo = doNome.filter(i => grupo.some(s => s.length <= 3 && chave(i.cor).startsWith(s)));
      if (pelo.length) return um(pelo);
    }
    // Por partes, com a cor por extenso: "preto/preto" = PTO/PT, "branco azul" = BCO/AZ.
    const partes = String(cor).toUpperCase().split(/[\s/_\-]+/).map(chave).filter(Boolean);
    if (partes.length > 1) {
      const formas = p => (SINONIMOS.find(g => g.includes(p)) || [p]).filter(f => f.length >= 2);
      const pelaParte = doNome.filter(i => { const pc = corEbm(i.cor).split('/').map(chave);
        return pc.length === partes.length && partes.every((p, j) => formas(p).some(f => pc[j].startsWith(f))); });
      if (pelaParte.length) return um(pelaParte);
    }
    // Errinho de digitação (GRT/PT por GFT/PT): uma letra só de diferença e uma cor só nessa distância.
    // "corrigida" leva a cor como o vendedor escreveu, para o aviso.
    const dist = doNome.map(i => [i, distancia(kc, chave(i.cor))]).sort((a, b) => a[1] - b[1]);
    if (kc.length >= 4 && dist[0][1] === 1 && !(dist[1] && dist[1][1] === 1)) return { ok: dist[0][0], corrigida: String(cor).trim() };
    // Sem certeza: pergunta, com as mais parecidas primeiro; "sugerida" só quando uma está sozinha mais perto.
    const sugerida = dist[0][1] <= 2 && !(dist[1] && dist[1][1] === dist[0][1]) ? dist[0][0] : null;
    return { opcoes: dist.map(x => x[0]), semCor: true, sugerida, dita: String(cor).trim() };
  }

  // ---------------------------------------------------------------- disponibilidade
  // disp = { pronta?: {total}, quinzenas?: {'2Q_JAN': pares} } (a linha crua da
  // disponibilidades.json; o disponivel.js perde a chave da quinzena).
  const prontaTotal = disp => Number(disp && disp.pronta && (disp.pronta.total ?? disp.pronta)) || 0;
  function quinzenasEmOrdem(disp, hoje) {
    const amanha = proximoDiaUtil(hoje);
    return Object.entries((disp && disp.quinzenas) || {})
      .map(([k, v]) => { let dt = dataDaQuinzena(k, hoje); if (dt && dt < amanha) dt = amanha; return { k, v: Number(v) || 0, dt }; })
      .filter(q => q.dt).sort((a, b) => a.dt - b.dt);
  }
  const rotQ = k => { const [q, m] = String(k).split('_'); return (q === '1Q' ? '1ª' : '2ª') + ' quinzena de ' + (m || '').toLowerCase(); };

  // "imediato": estoque → próximo dia útil; senão a 1ª quinzena que cobre o
  // pedido inteiro; sem nada, próximo dia útil com aviso (avisa e segue).
  function dataImediata(disp, pares, hoje) {
    if (prontaTotal(disp) >= pares) return { data: fmtIso(proximoDiaUtil(hoje)), origem: 'estoque', aviso: '' };
    const q = quinzenasEmOrdem(disp, hoje).find(x => x.v >= pares);
    if (q) return { data: fmtIso(q.dt), origem: 'producao', aviso: `sem estoque agora; vai pela produção da ${rotQ(q.k)}` };
    return { data: fmtIso(proximoDiaUtil(hoje)), origem: 'sem', aviso: `sem disponibilidade para ${pares} pares` };
  }

  // Data dita pelo vendedor: '' se a disponibilidade cobre até lá; senão o aviso.
  function confereData(disp, pares, dataIso, hoje) {
    if (prontaTotal(disp) >= pares) return '';
    const alvo = new Date(dataIso + 'T12:00:00');
    const qs = quinzenasEmOrdem(disp, hoje).filter(x => x.v >= pares);
    if (qs.some(x => x.dt <= alvo)) return '';
    return qs.length ? `a fábrica só tem ${pares} pares a partir da ${rotQ(qs[0].k)}` : `sem disponibilidade para ${pares} pares`;
  }

  // ---------------------------------------------------------------- mês dito
  // "fevereiro de 2027", "fev/27", "02/2027", "15 de fevereiro", "2a quinzena de março",
  // "meados de março", "para fevereiro". Devolve a Date (meio-dia) ou null. Sem ano = a
  // próxima vez que o dia chega. estrito = a frase inteira tem de ser só isso.
  const MESES_LONGOS = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  function mesDoTexto(txt, estrito, hoje) {
    const s = semAcento(String(txt || '')).toLowerCase().replace(/[.!?]+$/, '').replace(/_/g, ' ').trim();
    hoje = hoje || new Date();
    const zero = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
    // Sem ano: mês que já passou é do ano que vem; o mês corrente sem dia é este (o mínimo vem de fora).
    const monta = (ano, mes, dia, comDia) => {
      if (!(mes >= 0 && mes <= 11) || !(dia >= 1 && dia <= 31)) return null;
      let d = new Date(ano == null ? hoje.getFullYear() : ano, mes, dia, 12);
      if (d.getMonth() !== mes) return null;
      if (ano == null && (comDia ? d < zero : mes < hoje.getMonth())) d = new Date(hoje.getFullYear() + 1, mes, dia, 12);
      return d;
    };
    const ano4 = y => y == null ? null : Number(String(y).length === 2 ? '20' + y : y);
    const idx = t => Math.max(MESES_LONGOS.indexOf(t), MESES_CURTOS.indexOf(t));
    const MES = `(${MESES_LONGOS.join('|')}|${MESES_CURTOS.join('|')})(?![a-z])`;
    const ANO = `(?:\\s*(?:de|\\/|-)?\\s*(\\d{4}|\\d{2})(?![\\d/]))?`;
    const PRE = `(?:(para|pra|p\\/|em|no|na|ate|pro|entrega|de|do|da)\\s+)?`;
    const casa = rx => s.match(new RegExp(estrito ? `^${PRE}${rx}$` : `(?:^|[^a-z0-9/])${PRE}${rx}(?![a-z0-9])`));
    let m;
    // "mês 02", "mes 2 de 2027"
    if ((m = casa(`m[e]s\\s*(\\d{1,2})${ANO}`))) return monta(ano4(m[3]), Number(m[2]) - 1, 1, false);
    // "02/2027"
    if ((m = casa(`(\\d{1,2})\\s*\\/\\s*(\\d{4})`))) return monta(Number(m[3]), Number(m[2]) - 1, 1, false);
    // "1q fev", "2Q_FEV", "2a quinzena de março"
    if ((m = casa(`([12])\\s*(?:a|ª|º)?\\s*q(?:uinz\\w*)?\\s*(?:de\\s+|do\\s+)?${MES}${ANO}`))) return monta(ano4(m[4]), idx(m[3]), m[2] === '2' ? 16 : 1, true);
    // "segunda quinzena de", "meados de", "inicio de", "fim de"
    if ((m = casa(`(inicio|comeco|primeira|segunda|meados|metade|meio|fim|final)\\s+(?:quinzena\\s+)?(?:de\\s+|do\\s+)?${MES}${ANO}`)))
      return monta(ano4(m[4]), idx(m[3]), /^(segunda|meados|metade|meio)/.test(m[2]) ? 16 : /^(fim|final)/.test(m[2]) ? 25 : 1, true);
    // "02-fev" / "02/fev" (o número do próprio mês = o mês); "20-fev", "2 de fevereiro", "15 fev" = o dia
    if ((m = casa(`(\\d{1,2})\\s*(-|\\/|\\s+de\\s+|\\s+)${MES}${ANO}`))) {
      const n = Number(m[2]), mi = idx(m[4]), rotulo = /[-/]/.test(m[3]) && n === mi + 1;
      return monta(ano4(m[5]), mi, rotulo ? 1 : n, !rotulo);
    }
    // "fevereiro", "fev/27", "pra fev". Solto na frase, o mês curto só com preposição ou ano antes/depois
    // ("dez caixas", "set de meias" não são mês); "de" só vale com o nome inteiro.
    if ((m = casa(`${MES}${ANO}`))) {
      const curto = MESES_CURTOS.includes(m[2]);
      if (!estrito && curto && !m[3] && !/^(para|pra|p\/|em|ate|pro|entrega)$/.test(m[1] || '')) return null;
      return monta(ano4(m[3]), idx(m[2]), 1, false);
    }
    return null;
  }

  // ---------------------------------------------------------------- prazo do cliente
  // O prazo do último pedido de cada cliente, lido da grade da Detalhada (Prazo = prazo
  // médio, Qtd Parc. = parcelas). Guarda o mais recente por marca; prazo zero não conta.
  const dataBrIso = x => { const m = String(x || '').match(/^(\d{2})\/(\d{2})\/(\d{4})/); return m ? `${m[3]}-${m[2]}-${m[1]}` : ''; };
  function indicePrazos(blocos) {
    const out = new Map();
    for (const b of blocos || []) {
      const ix = {}; (b.cab || []).forEach((c, i) => { ix[String(c).trim()] = i; });
      if (ix.Cliente == null || ix.Prazo == null) continue;
      for (const l of b.l || []) {
        const cli = String(l[ix.Cliente] ?? '').trim(), pm = Number(l[ix.Prazo]);
        if (!cli || !(pm > 0)) continue;
        const marca = /^\s*UA/i.test(String(ix.Marca != null ? l[ix.Marca] : b.aba || '')) ? 'UA' : 'OLY';
        const r = { prazoMedio: pm, parcelas: Number(l[ix['Qtd Parc.']]) || 1, cond: String(l[ix['Cond. Pag']] ?? '').trim(), data: dataBrIso(l[ix['Dt Registro']]) };
        const m = out.get(cli) || {};
        if (!m[marca] || r.data > m[marca].data) m[marca] = r;
        out.set(cli, m);
      }
    }
    return out;
  }
  // Mesma marca do pedido primeiro; sem ela, o pedido mais recente de qualquer marca.
  function prazoDoCliente(ind, cli, marcas) {
    const m = ind && ind.get(String(cli)); if (!m) return null;
    for (const mc of marcas || []) if (m[mc]) return { ...m[mc], marca: mc };
    const t = Object.entries(m).sort((a, b) => b[1].data.localeCompare(a[1].data))[0];
    return t ? { ...t[1], marca: t[0] } : null;
  }
  // O prazo dado para um cliente ("o 70408 é 28/56/84") ganha de tudo; depois o dito
  // para o pedido inteiro; depois o do último pedido do cliente.
  const prazoDe = (p, cli) => (cli && cli.prazo && cli.prazo.origem === 'cliente' ? cli.prazo : null) || p.prazo || (cli && cli.prazo) || null;
  // Campanha: a do cliente ('' = sem campanha) ganha da do pedido.
  const campanhaDoCliente = (p, cli) => (cli && cli.campanha != null ? cli.campanha : p.campanha) || '';

  // "talentus tem campanha +56", "o 70408 é prazo 28/56/84", "matriz sem campanha", "campanha +28 pra todos".
  // Devolve { clientes: [códigos] | null (= todos), campanha?, prazo? } ou null quando não é ajuste.
  const GENERICAS = new Set(['LTDA', 'EIRELI', 'COMERCIO', 'CALCADOS', 'CALCADO', 'MAGAZINE', 'LOJA', 'LOJAS', 'MODAS', 'MODA', 'ESPORTE', 'ESPORTES', 'SPORT', 'SPORTS', 'CONFECCOES', 'FILIAL']);
  function ajusteDoTexto(txt, clientes) {
    const s = semAcento(String(txt || '')).toLowerCase();
    const out = {};
    if (/\bsem\s+campanha\b/.test(s)) out.campanha = '';
    else { const m = s.match(/\bcampanha\b[^\d+]{0,12}\+?\s*(28|56)\b/) || (/\bcampanha\b/.test(s) && s.match(/\+\s*(28|56)\b/)); if (m) out.campanha = '+' + m[1]; }
    const pm = s.match(/\bprazo\b[^\d]{0,12}(\d{1,3}(?:\s*\/\s*\d{1,3})+)/);
    if (pm) { const pz = lerPrazo(pm[1]); if (pz) out.prazo = pz; }
    if (!('campanha' in out) && !out.prazo) return null;
    const S = ' ' + s.toUpperCase().replace(/[^A-Z0-9]+/g, ' ') + ' ';
    const cods = (clientes || []).filter(c => S.includes(' ' + c.codigo + ' ') ||
      semAcento(c.nome || '').toUpperCase().split(/[^A-Z0-9]+/).some(w => w.length >= 4 && !GENERICAS.has(w) && S.includes(' ' + w + ' '))).map(c => c.codigo);
    return { clientes: cods.length ? cods : null, ...out };
  }

  // ---------------------------------------------------------------- o que falta
  const paresDoItem = it => { const g = lerGrade(it.faixa, it.comp); return g.erro ? 0 : g.soma * (Number(it.caixas) || 0); };
  // A ordem das perguntas. Devolve a 1ª que faltar, ou null.
  function faltando(p) {
    if (!p.comissionista) return { campo: 'comissionista', pergunta: 'Para qual comissionista é o pedido?' };
    if (!p.clientes || !p.clientes.length) return { campo: 'clientes', pergunta: 'Para qual cliente (código ou nome)?' };
    if (!p.itens || !p.itens.length) return { campo: 'produto', pergunta: 'Qual produto?' };
    for (let i = 0; i < p.itens.length; i++) {
      const it = p.itens[i], nome = it.produto ? `do ${it.produto}${it.cor ? ' ' + it.cor : ''}` : '';
      if (!it.artigo) return { campo: 'produto', item: i, pergunta: 'Qual produto?' };
      if (!it.cor) return { campo: 'cor', item: i, pergunta: `Qual a cor ${nome}?` };
      if (!it.caixas || !it.porCaixa) return { campo: 'caixas', item: i, pergunta: `Quantas caixas ${nome}?` };
      const g = lerGrade(it.faixa, it.comp);
      if (!it.faixa && /^\d{3,}$/.test(String(it.comp || ''))) return { campo: 'grade', item: i,
        pergunta: `De que número a que número vai a grade ${it.comp} ${nome}? Ex.: 37-42.` };
      if (g.erro || g.soma !== it.porCaixa) return { campo: 'grade', item: i,
        pergunta: `Qual a grade ${nome} (tamanhos e composição da caixa de ${it.porCaixa})?${g.erro ? '' : ` A ${it.comp} soma ${g.soma} pares.`}` };
      if (!it.data) return { campo: 'data', item: i, pergunta: `Para quando ${nome}? (imediato ou uma data)` };
    }
    const sem = p.clientes.filter(c => !prazoDe(p, c));
    if (sem.length) {
      const cods = sem.map(c => c.codigo);
      return { campo: 'prazo', clientes: cods, pergunta: sem.length < p.clientes.length
        ? `Qual o prazo de pagamento ${cods.length > 1 ? 'dos clientes' : 'do cliente'} ${cods.join(', ')}? Os outros já vêm do último pedido.`
        : 'Qual o prazo de pagamento?' };
    }
    return null;
  }

  // ---------------------------------------------------------------- linhas do EBM
  // As 64 colunas de ORDER_EXPORT_HEADERS (apps-oly-v2/index.html), literais.
  const CABECALHO_EBM = ['Nº', 'Comissionista', 'Loja', 'Cliente', 'Pedido do Cliente', 'Observação da NF', 'Observação do Pedido', 'Tabela de Preço', 'Prazo Médio', 'Número de Parcelas', 'Condição de Pagamento', 'Campanha', 'Desconto Global', 'Forma de Embalar', 'Tipo de Entrega', 'Data Firme', 'Pedido Mãe', 'Aceita Antecipação?', 'Data Desejada', 'Data de Faturamento', 'Data Início da Agenda', 'Horário Início da Agenda', 'Horário Fim da Agenda', 'Data da Liberação do Faturamento', 'Artigo', 'Descrição', 'Cor', 'Quantidade de Caixas', '28', '29', '30', '31', '32', '33', '34', '35', '36', '37', '38', '39', '40', '41', '42', '43', '44', '45', '46', '47', '48', '33/34', '35/36', '37/38', '39/40', '41/42', '43/44', 'PP', 'P', 'M', 'G', 'GG', 'U', '33/38', '39/44', 'Total'];
  const TABELA_PADRAO = { OLY: 'OL032', UA: 'UA040' };
  const isoBr = iso => { const [a, m, d] = String(iso || '').split('-'); return a && m && d ? `${d}/${m}/${a}` : ''; };

  // Qualquer coluna pode ser mudada pelo vendedor, menos as que o pedido calcula (número, cliente, produto,
  // caixas, tamanhos, total): essas têm caminho próprio. Nome dito → coluna exata.
  const CALCULADAS = new Set(['Nº', 'Comissionista', 'Cliente', 'Artigo', 'Descrição', 'Cor', 'Quantidade de Caixas', 'Total']);
  const ehTamanho = h => /^\d{2}(\/\d{2})?$|^(PP|P|M|G|GG|U)$/.test(h);
  const COLUNAS_LIVRES = CABECALHO_EBM.filter(h => !CALCULADAS.has(h) && !ehTamanho(h));
  const APELIDOS = [[/antecipa/, 'Aceita Antecipação?'], [/firme/, 'Data Firme'], [/pedido\s*mae|\bmae\b/, 'Pedido Mãe'],
    [/obs\w*\s*(da\s*)?(nf|nota)/, 'Observação da NF'], [/^obs\w*(\s*do\s*pedido)?$/, 'Observação do Pedido'],
    [/ordem\s*de\s*compra|^oc$|pedido\s*do\s*cliente/, 'Pedido do Cliente'], [/embal/, 'Forma de Embalar'], [/desconto/, 'Desconto Global'],
    [/tipo\s*de\s*entrega/, 'Tipo de Entrega'], [/libera/, 'Data da Liberação do Faturamento'], [/condi\w*\s*(de\s*)?pag/, 'Condição de Pagamento'],
    [/data\s*(de\s*)?fatur|faturamento/, 'Data de Faturamento'], [/data\s*desejada|desejada/, 'Data Desejada'], [/tabela/, 'Tabela de Preço'],
    [/parcela/, 'Número de Parcelas'], [/prazo/, 'Prazo Médio'], [/campanha/, 'Campanha'],
    [/inicio\s*da\s*agenda|data\s*(da\s*)?agenda/, 'Data Início da Agenda'], [/horario\s*(de\s*)?inicio/, 'Horário Início da Agenda'], [/horario\s*(de\s*)?fim/, 'Horário Fim da Agenda']];
  function colunaEbm(nome) {
    const k = chave(nome); if (!k) return null;
    const exata = CABECALHO_EBM.find(h => chave(h) === k);
    if (exata) return COLUNAS_LIVRES.includes(exata) ? exata : null;
    const t = semAcento(String(nome)).toLowerCase().trim();
    const a = APELIDOS.find(([re]) => re.test(t));
    return a ? a[1] : null;
  }
  const SN = new Set(['Data Firme', 'Pedido Mãe', 'Aceita Antecipação?']);
  function valorColuna(col, v) {
    if (SN.has(col)) { const t = semAcento(String(v)).toLowerCase().trim(); return v === true || /^(s|sim|true|aceita|pode|yes)$/.test(t) ? 'S' : 'N'; }
    if (/^Data/.test(col)) {
      const iso = String(v || '').match(/^(\d{4})-(\d{2})-(\d{2})/); if (iso) return `${iso[3]}/${iso[2]}/${iso[1]}`;
      return String(v || '').trim();
    }
    return typeof v === 'number' ? v : String(v ?? '').trim();
  }

  function linhasEbm(p) {
    const c = Object.fromEntries(CABECALHO_EBM.map((h, i) => [h, i]));
    const aoa = [CABECALHO_EBM.slice()], numeros = [], nDe = new Map();
    for (const cli of p.clientes) for (const it of p.itens) {
      const k = cli.codigo + '|' + it.marca;
      if (!nDe.has(k)) { nDe.set(k, nDe.size + 1); numeros.push({ n: nDe.size, cliente: cli.codigo, marca: it.marca }); }
      const g = lerGrade(it.faixa, it.comp), r = new Array(CABECALHO_EBM.length).fill('');
      const dt = isoBr(it.data), pz = prazoDe(p, cli);
      Object.assign(r, {
        [c['Nº']]: nDe.get(k), [c['Comissionista']]: String(p.comissionista), [c['Cliente']]: String(cli.codigo),
        [c['Tabela de Preço']]: it.tabela || TABELA_PADRAO[it.marca] || 'OL032',
        [c['Prazo Médio']]: pz ? pz.prazoMedio : '', [c['Número de Parcelas']]: pz ? pz.parcelas : '',
        [c['Campanha']]: campanhaDe(it.marca, campanhaDoCliente(p, cli)),
        [c['Forma de Embalar']]: Object.keys(g.tam).length > 1 ? 'M' : 'S', [c['Tipo de Entrega']]: 3,
        [c['Data Firme']]: 'N', [c['Pedido Mãe']]: 'N', [c['Aceita Antecipação?']]: 'N',
        [c['Data Desejada']]: dt, [c['Data de Faturamento']]: dt,
        [c['Artigo']]: String(it.artigo), [c['Descrição']]: it.produto, [c['Cor']]: it.cor, [c['Quantidade de Caixas']]: Number(it.caixas),
      });
      // O que o vendedor mandou mudar: o do pedido vale para todos, o do item passa por cima.
      for (const [col, v] of Object.entries({ ...(p.colunas || {}), ...(it.colunas || {}) })) if (col in c && COLUNAS_LIVRES.includes(col)) r[c[col]] = v;
      let total = 0;
      for (const [t, q] of Object.entries(g.tam)) { const n = q * Number(it.caixas); r[c[String(t)]] = n; total += n; }
      r[c['Total']] = total;
      aoa.push(r);
    }
    return { aoa, numeros };
  }

  raiz.PEDIDO_NOVO = { colunaEbm, valorColuna, COLUNAS_LIVRES, lerDoTexto, completarItens, itensDoTexto, tabelaDoTexto, vigenciaCobre, mesDoTexto, ajusteDoTexto, campanhaDoCliente, indicePrazos, prazoDoCliente, prazoDe, CABECALHO_EBM, TABELA_PADRAO, linhasEbm, faltando, paresDoItem, dataImediata, confereData, montarCatalogo, casarProduto, chave, lerGrade, lerCaixas, lerPrazo, campanhaDe, ehDiaUtil, proximoDiaUtil, dataDaQuinzena, fmtBr, fmtIso, faixaDe };
  if (typeof module !== 'undefined' && module.exports) module.exports = raiz.PEDIDO_NOVO;
})(typeof window !== 'undefined' ? window : globalThis);
