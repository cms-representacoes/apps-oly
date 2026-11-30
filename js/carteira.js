/* ============================================================================
   AVISO DE CARTEIRA — "esse cliente já não tem esse par chegando?"
   ----------------------------------------------------------------------------
   Um cliente reclamou de receber produto repassado que já estava na carteira
   dele. Acontece porque a tela de repasse só olhava os outros repasses: o que
   o cliente comprou pelo pedido normal, no EBM, ela não via. Então o vendedor
   repassava de boa-fé um par que já ia chegar de outro jeito.

   Aqui a conferência é feita contra a carteira de verdade, a da Detalhada:
   antes de enviar, se o cliente já tem aquele artigo na mesma cor em carteira
   — ou se recebeu nos últimos 90 dias —, o vendedor vê produto, GCI e data de
   faturamento e decide. Ele pode enviar mesmo assim: a conferência avisa, não
   proíbe. Quem decide é quem conhece a loja.

   Também aparecem, como contexto, as outras cores do mesmo artigo. Cor
   diferente não é duplicidade e por isso não dispara o aviso sozinha, mas
   quem está decidindo quer saber.

   A base é data/carteira-aberta.json, derivada da Detalhada pelo worker na
   publicação diária (~180 KB na rede, contra os 5 MB da base inteira). Baixa
   uma vez por sessão, no primeiro envio.

   Uso, nos dois apps:

     const r = await CarteiraAviso.conferir({
       cliente: '12345',
       itens: [{ codigo:'43447473', produto:'CORRE VENTO 3', cor:'PTO/CH', pares:36 }]
     });
     if (r === 'revisar') return;            // o vendedor voltou para a sacola
     if (r === 'enviar') pedido.avisoCarteira = true;   // viu o aviso e mandou

   'livre' = nada parecido na carteira (ou cliente sem carteira nenhuma).
   ========================================================================== */
(function (raiz) {
  'use strict';

  const ARQUIVO = 'carteira-aberta.json';
  // Acima disso a base está velha o bastante para o aviso poder estar errado,
  // e o rodapé do modal diz isso em vez de deixar o vendedor supor.
  const DIAS_BASE_VELHA = 4;

  let CAMINHO = '../data/';
  const PASTA_FOTOS = '../Catalogo/';   // a mesma do Showroom e do Repasses
  let base = null;         // o arquivo, como veio
  let indice = null;       // cliente → { cart:Map(ref→linhas), fat:Map(ref→linhas) }
  let baixando = null;     // promessa em voo, para dois envios não baixarem duas vezes
  let ultimo = null;       // o detalhe da última conferência, para ir dentro do pedido

  const chave = v => String(v == null ? '' : v).trim().toUpperCase();
  const nf = n => Number(n || 0).toLocaleString('pt-BR');
  const esc = s => String(s == null ? '' : s)
    .replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  /* Datas viajam como dias inteiros desde 1970-01-01, igual na Detalhada
     (-1 = vazio). Os getters são UTC de propósito: com os locais, no Brasil
     toda data voltaria um dia. */
  function diaBR(d) {
    if (d == null || d < 0) return '';
    const dt = new Date(d * 86400000);
    return `${String(dt.getUTCDate()).padStart(2, '0')}/${String(dt.getUTCMonth() + 1).padStart(2, '0')}/${dt.getUTCFullYear()}`;
  }
  const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  function diaCurto(d) {
    if (d == null || d < 0) return '';
    const dt = new Date(d * 86400000);
    return `${String(dt.getUTCDate()).padStart(2, '0')}/${MESES[dt.getUTCMonth()]}`;
  }

  /* ── o mês, que decide a palavra ────────────────────────────────────────
     Desde 23/11/2026 "duplicado" é só o que cai no MESMO MÊS. Mês diferente
     continua aparecendo - o cliente precisa saber que já tem -, mas como
     aviso, não como duplicidade, e sem marcar o pedido.
     Os dois lados viram "AAAA-MM": a carteira guarda dia inteiro desde
     1970 e o repasse carrega a data em texto (30/01/2027 ou 2027-01-30). */
  function mesDoDia(d) {
    if (d == null || d < 0) return '';
    const dt = new Date(d * 86400000);
    return dt.getUTCFullYear() + '-' + String(dt.getUTCMonth() + 1).padStart(2, '0');
  }
  function mesDoTexto(v) {
    const t = String(v == null ? '' : v).trim();
    if (!t) return '';
    let m = /^(\d{4})-(\d{2})/.exec(t);              // 2027-01-30
    if (m) return m[1] + '-' + m[2];
    m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(t);        // 30/01/2027
    if (m) return m[3] + '-' + m[2];
    m = /^(\d{2})\/(\d{4})/.exec(t);                 // 01/2027
    if (m) return m[2] + '-' + m[1];
    return '';
  }
  const MES_EXT = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
                   'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  function mesPorExtenso(mes) {
    const m = /^(\d{4})-(\d{2})$/.exec(String(mes || ''));
    return m ? `${MES_EXT[Number(m[2]) - 1]}/${m[1]}` : '';
  }
  function mesCurto(mes) {
    const m = /^(\d{4})-(\d{2})$/.exec(String(mes || ''));
    return m ? `${MESES[Number(m[2]) - 1]}/${m[1].slice(2)}` : '';
  }

  /* ── a base ──────────────────────────────────────────────────────────── */

  function montarIndice(b) {
    const refs = (b.ref || []).map(p => [chave(p && p[0]), String((p && p[1]) || '')]);
    const cores = (b.cor || []).map(chave);
    const porCliente = new Map();
    const lado = (nome, mapa) => {
      for (const cli of Object.keys(mapa || {})) {
        const cod = chave(cli);
        let reg = porCliente.get(cod);
        if (!reg) porCliente.set(cod, reg = { cart: new Map(), fat: new Map() });
        for (const linha of mapa[cli] || []) {
          const [iRef, iCor, gci, dia, pares] = linha;
          const ref = refs[iRef];
          if (!ref) continue;
          const item = { ref: ref[0], produto: ref[1], cor: cores[iCor] || '', gci: gci || 0, dia: dia, pares: pares || 0 };
          const lista = reg[nome].get(ref[0]);
          if (lista) lista.push(item); else reg[nome].set(ref[0], [item]);
        }
      }
    };
    lado('cart', b.cart);
    lado('fat', b.fat);
    return porCliente;
  }

  /** Baixa a base uma vez por sessão. Devolve false se não deu — quem chama
   *  decide o que fazer; aqui ninguém fica preso. */
  function carregar() {
    if (indice) return Promise.resolve(true);
    if (baixando) return baixando;
    baixando = (async () => {
      try {
        const r = await fetch(CAMINHO + ARQUIVO + '?t=' + Math.floor(Date.now() / 3600000), { cache: 'no-cache' });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const b = await r.json();
        if (!b || typeof b !== 'object' || !b.cart) throw new Error('arquivo inesperado');
        base = b;
        indice = montarIndice(b);
        return true;
      } catch (e) {
        console.warn('Carteira do cliente: não deu para ler a base.', e);
        base = null; indice = null;
        return false;
      } finally {
        baixando = null;
      }
    })();
    return baixando;
  }

  /** Dias desde a geração da base. null quando não se sabe. */
  function idadeDaBase() {
    const t = Date.parse((base && base.gerado) || '');
    if (!t) return null;
    return Math.floor((Date.now() - t) / 86400000);
  }

  /* ── a regra ─────────────────────────────────────────────────────────── */

  /** O que o cliente já tem de cada item da sacola. */
  function analisar(cliente, itens) {
    const reg = indice && indice.get(chave(cliente));
    const alertas = [], contexto = [];
    if (!reg) return { alertas, contexto };

    // A sacola pode ter dois lotes do mesmo artigo e cor, com datas
    // diferentes. Para o aviso é um produto só: os pares somam e o cliente
    // aparece uma vez.
    const juntos = new Map();
    for (const it of itens || []) {
      const k = chave(it.codigo) + '|' + chave(it.cor);
      const ja = juntos.get(k);
      /* Dois lotes do mesmo artigo e cor, em meses diferentes, viram duas
         entradas: é o mês que decide a palavra, então ele entra na chave. */
      const mes = mesDoTexto(it.data || it.dataEntrega || it.prevFaturamento || it.prev);
      if (ja) {
        ja.pares += Number(it.pares || 0);
        ja.imagem = ja.imagem || it.imagem;
        if (mes) ja.meses.add(mes);
      } else {
        juntos.set(k, { codigo: it.codigo, cor: it.cor, produto: it.produto || it.nome,
                        pares: Number(it.pares || 0), imagem: it.imagem || '',
                        meses: new Set(mes ? [mes] : []) });
      }
    }

    for (const it of juntos.values()) {
      const ref = chave(it.codigo);
      const cor = chave(it.cor);
      if (!ref) continue;
      const cart = reg.cart.get(ref) || [];
      const fat = reg.fat.get(ref) || [];
      const meses = it.meses || new Set();
      /* Cada linha da carteira sabe se bate com o mês do repasse. Sem a data
         do repasse (chamador antigo) nada bate, e o aviso sai como "já tem",
         nunca como duplicado - prefiro errar para o lado de não acusar. */
      const marcar = x => ({ ...x, mes: mesDoDia(x.dia),
                             mesmoMes: meses.has(mesDoDia(x.dia)) });
      const linha = {
        produto: it.produto || it.nome || ref,
        codigo: ref,
        cor,
        imagem: it.imagem || '',
        pares: Number(it.pares || 0),
        meses: [...meses].sort(),
        cart: cart.filter(x => x.cor === cor).map(marcar),
        fat: fat.filter(x => x.cor === cor).map(marcar),
        outrasCart: cart.filter(x => x.cor !== cor),
        outrasFat: fat.filter(x => x.cor !== cor)
      };
      linha.duplicado = linha.cart.some(x => x.mesmoMes) || linha.fat.some(x => x.mesmoMes);
      // Dispara só a mesma cor: é o par que chega igual na loja. Cor diferente
      // entra como contexto, nunca como motivo do aviso.
      if (linha.cart.length || linha.fat.length) alertas.push(linha);
      else if (linha.outrasCart.length || linha.outrasFat.length) contexto.push(linha);
    }
    return { alertas, contexto };
  }

  /* ── o que fica guardado no pedido ───────────────────────────────────
     Uma foto do que a conferencia mostrou, para o admin poder explicar o
     aviso meses depois. Enxuto de proposito: isto viaja dentro de
     pedidos.json. Os limites cortam o caso extremo (um cliente com uma
     dezena de lotes do mesmo par) sem mentir - o que sobrou vira
     contagem. */
  const LIM_ITENS = 8, LIM_LINHAS = 8;

  function resumir(res) {
    if (!res || !res.alertas || !res.alertas.length) return null;
    const itens = res.alertas.slice(0, LIM_ITENS).map(a => {
      const linhas = [
        ...a.cart.map(x => ({ ...x, tipo: 'cart' })),
        ...a.fat.map(x => ({ ...x, tipo: 'fat' }))
      ].sort((p, q) => (p.dia || 0) - (q.dia || 0));
      return {
        produto: a.produto, cor: a.cor, codigo: a.codigo, pares: a.pares,
        meses: a.meses || [], dup: !!a.duplicado,
        linhas: linhas.slice(0, LIM_LINHAS).map(x => ({
          gci: x.gci || 0, pares: x.pares || 0, data: diaBR(x.dia),
          tipo: x.tipo, mesmoMes: !!x.mesmoMes
        })),
        maisLinhas: Math.max(0, linhas.length - LIM_LINHAS)
      };
    });
    return {
      em: new Date().toISOString(),
      base: String((base && base.gerado) || '').slice(0, 10),
      dup: res.alertas.some(a => a.duplicado),
      itens,
      maisItens: Math.max(0, res.alertas.length - LIM_ITENS)
    };
  }

  /* ── a tela ──────────────────────────────────────────────────────────── */

  const CSS = `
  .cav-fundo{position:fixed;inset:0;z-index:120;background:rgba(15,23,42,.58);display:flex;
    align-items:center;justify-content:center;padding:16px;opacity:0;transition:opacity .15s}
  .cav-fundo.show{opacity:1}
  .cav-folha{background:#fff;color:#0f172a;border-radius:20px;width:100%;max-width:560px;
    max-height:min(88vh,760px);display:flex;flex-direction:column;overflow:hidden;
    box-shadow:0 24px 60px rgba(15,23,42,.35);font-family:inherit;
    transform:translateY(8px) scale(.98);transition:transform .15s}
  .cav-fundo.show .cav-folha{transform:none}
  .cav-topo{display:flex;gap:12px;align-items:flex-start;padding:18px 20px 16px;
    background:#fffbeb;border-bottom:1px solid #fde68a}
  .cav-ico{width:40px;height:40px;flex:none;border-radius:12px;display:flex;align-items:center;
    justify-content:center;background:#fef3c7;color:#b45309}
  .cav-chapeu{margin:0;font-size:11.5px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:#b45309}
  .cav-tit{margin:2px 0 0;font-size:18px;font-weight:800;line-height:1.25;color:#78350f}
  .cav-sub{margin:4px 0 0;font-size:13px;font-weight:600;color:#92400e}
  .cav-corpo{padding:14px 20px 4px;overflow-y:auto;overscroll-behavior:contain;flex:1}
  .cav-intro{margin:0 0 12px;font-size:13.5px;line-height:1.5;color:#475569}
  .cav-item{border:1px solid #e2e8f0;border-radius:14px;padding:12px 14px;margin-bottom:10px}
  .cav-item + .cav-rodape-ctx{margin-top:14px}
  /* Foto à esquerda: o vendedor reconhece o par pela imagem antes de ler o
     código. Sem foto publicada, a coluna some em vez de deixar buraco. */
  .cav-cab{display:flex;gap:11px;align-items:flex-start}
  .cav-cab > div{min-width:0;flex:1}
  .cav-foto{width:60px;height:60px;flex:none;border-radius:10px;border:1px solid #e2e8f0;
    background:#f8fafc;object-fit:contain;padding:2px}
  .cav-foto.cav-sem{display:none}
  .cav-nome{margin:0;font-size:14.5px;font-weight:800;line-height:1.3}
  .cav-nome span{font-weight:700;color:#64748b}
  .cav-dup{display:inline-block;margin:5px 0 0;font-size:10.5px;font-weight:800;
    letter-spacing:.04em;text-transform:uppercase;padding:3px 8px;border-radius:999px;
    background:#fee2e2;color:#b91c1c}
  /* Mês diferente não é duplicidade: muda a palavra e muda a cor, do
     vermelho para o azul de informação. */
  .cav-dup.mes{background:#e0f2fe;color:#075985}
  .cav-topo.dup{background:#fef2f2;border-bottom-color:#fecaca}
  .cav-topo.dup .cav-ico{background:#fee2e2;color:#b91c1c}
  .cav-topo.dup .cav-chapeu{color:#b91c1c}
  .cav-topo.dup .cav-tit{color:#7f1d1d}
  .cav-topo.dup .cav-sub{color:#991b1b}
  .cav-mesmo,.cav-outro{font-size:10.5px;font-weight:800;text-transform:uppercase;
    letter-spacing:.04em;padding:2px 7px;border-radius:999px;margin-left:auto}
  .cav-mesmo{background:#fee2e2;color:#b91c1c}
  .cav-outro{background:#e2e8f0;color:#475569}
  .cav-bts .cav-ok.dup{background:#b91c1c}
  .cav-bts .cav-ok.dup:hover{background:#991b1b}
  .cav-rep{margin:3px 0 0;font-size:12px;font-weight:700;color:#0d9488}
  .cav-linhas{list-style:none;margin:10px 0 0;padding:0;display:flex;flex-direction:column;gap:6px}
  .cav-linhas li{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 8px;font-size:12.5px;
    line-height:1.4;padding:7px 9px;border-radius:10px;background:#f8fafc;border:1px solid #eef2f6}
  .cav-linhas li.cav-l-cart{background:#eff6ff;border-color:#dbeafe}
  .cav-linhas li.cav-l-fat{background:#f0fdf4;border-color:#dcfce7}
  .cav-linhas li.cav-mais{background:#fff;border-style:dashed;color:#475569}
  .cav-tag{font-size:10.5px;font-weight:800;letter-spacing:.04em;text-transform:uppercase;
    padding:2px 7px;border-radius:999px;background:#1d4ed8;color:#fff}
  .cav-l-fat .cav-tag{background:#15803d}
  .cav-dado{font-weight:700;color:#0f172a}
  .cav-dado small{font-weight:600;color:#64748b}
  .cav-outras{margin:9px 0 0;font-size:12px;line-height:1.45;color:#475569}
  .cav-outras b{color:#334155}
  .cav-rodape-ctx{border-top:1px dashed #e2e8f0;padding-top:12px;font-size:12.5px;line-height:1.5;color:#475569}
  .cav-rodape-ctx b{color:#334155}
  .cav-pe{border-top:1px solid #e2e8f0;background:#f8fafc;padding:12px 20px calc(14px + env(safe-area-inset-bottom))}
  .cav-base{margin:0 0 10px;font-size:11.5px;font-weight:600;color:#64748b}
  .cav-base.velha{color:#b45309;font-weight:700}
  .cav-bts{display:flex;gap:8px;justify-content:flex-end}
  .cav-bts button{height:42px;padding:0 16px;border-radius:12px;font-family:inherit;
    font-size:13.5px;font-weight:800;cursor:pointer;border:1px solid #e2e8f0;background:#fff;color:#334155}
  .cav-bts button:hover{background:#f1f5f9}
  .cav-bts .cav-ok{border:0;background:#d97706;color:#fff}
  .cav-bts .cav-ok:hover{background:#b45309}
  .cav-bts button:focus-visible{outline:2px solid #0d9488;outline-offset:2px}
  @media (max-width:560px){
    .cav-fundo{align-items:flex-end;padding:0}
    .cav-folha{max-width:none;border-radius:18px 18px 0 0;max-height:92vh}
    .cav-topo{padding:16px 15px 14px}
    .cav-tit{font-size:16.5px}
    .cav-corpo{padding:12px 15px 4px}
    .cav-item{padding:11px 12px}
    .cav-foto{width:50px;height:50px}
    .cav-pe{padding:12px 15px calc(14px + env(safe-area-inset-bottom))}
    .cav-bts{flex-direction:column-reverse}
    .cav-bts button{width:100%;height:46px}
  }
  @media (prefers-reduced-motion:reduce){
    .cav-fundo,.cav-folha{transition:none}
  }`;

  const ICO = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
    'stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>' +
    '<path d="M12 9v4"/><path d="M12 17h.01"/></svg>';

  let cssPosto = false;
  function garantirCss() {
    if (cssPosto) return;
    const st = document.createElement('style');
    st.textContent = CSS;
    document.head.appendChild(st);
    cssPosto = true;
  }

  const selo = item => item.mesmoMes
    ? '<span class="cav-mesmo">mesmo mês</span>'
    : (item.mes ? `<span class="cav-outro">${esc(mesCurto(item.mes))}</span>` : '');
  const linhaHtml = (item, tipo) =>
    `<li class="cav-l-${tipo}"><span class="cav-tag">${tipo === 'cart' ? 'Em carteira' : 'Faturado'}</span>` +
    `<span class="cav-dado">GCI ${esc(item.gci || '—')}</span>` +
    `<span class="cav-dado"><small>${tipo === 'cart' ? 'fatura em' : 'saiu em'}</small> ${esc(diaBR(item.dia) || '—')}</span>` +
    `<span class="cav-dado">${nf(item.pares)} ${item.pares === 1 ? 'par' : 'pares'}</span>` +
    selo(item) + `</li>`;

  /* Um cliente grande tem seis, oito encomendas do mesmo par em meses
     seguidos. Listar todas empurra o botão para fora da tela do celular: as
     três primeiras (as mais próximas de faturar) aparecem inteiras e o resto
     vira uma linha de resumo. */
  const LIMITE_LINHAS = 3;
  function blocoHtml(lista, tipo) {
    if (!lista.length) return '';
    const mostra = lista.slice(0, LIMITE_LINHAS), resto = lista.slice(LIMITE_LINHAS);
    let html = mostra.map(x => linhaHtml(x, tipo)).join('');
    if (resto.length) {
      const pares = resto.reduce((a, x) => a + Number(x.pares || 0), 0);
      const datas = resto.map(x => x.dia).filter(d => d > 0);
      html += `<li class="cav-l-${tipo} cav-mais"><span class="cav-dado">+ ${nf(resto.length)} ` +
        `${resto.length === 1 ? 'encomenda' : 'encomendas'}</span>` +
        `<span class="cav-dado">${nf(pares)} ${pares === 1 ? 'par' : 'pares'}</span>` +
        (datas.length ? `<span class="cav-dado"><small>${tipo === 'cart' ? 'até' : 'desde'}</small> ` +
          `${esc(diaBR(tipo === 'cart' ? Math.max(...datas) : Math.min(...datas)))}</span>` : '') + '</li>';
    }
    return html;
  }

  /* Contexto, não aviso: uma cor por vez, com os pares somados e a data mais
     próxima. Seis cabem na linha; o resto é contado. */
  const LIMITE_CORES = 6;
  function outrasHtml(lista, rotulo) {
    if (!lista.length) return '';
    const porCor = new Map();
    for (const x of lista) {
      const r = porCor.get(x.cor);
      if (r) { r.pares += Number(x.pares || 0); if (x.dia > 0 && (r.dia < 0 || x.dia < r.dia)) r.dia = x.dia; }
      else porCor.set(x.cor, { cor: x.cor, pares: Number(x.pares || 0), dia: x.dia });
    }
    const cores = [...porCor.values()].sort((a, b) => (a.dia || 0) - (b.dia || 0));
    const mostra = cores.slice(0, LIMITE_CORES);
    const sobra = cores.length - mostra.length;
    return `<p class="cav-outras"><b>${rotulo}:</b> ` +
      mostra.map(x => `${esc(x.cor)} <small>(${esc(diaCurto(x.dia))} · ${nf(x.pares)})</small>`).join(' · ') +
      (sobra ? ` · <small>e ${nf(sobra)} ${sobra === 1 ? 'outra cor' : 'outras cores'}</small>` : '') + '</p>';
  }

  /* A foto sai da mesma pasta do catálogo que as duas telas já usam. Quem
     chama pode mandar a URL pronta (a vitrine tem a miniatura de 420 px);
     sem ela, o nome do arquivo é referência_COR. Se não existir nenhuma das
     duas, a coluna some — melhor isso que o quadrado quebrado. */
  const corArquivo = c => chave(c).replace(/[\/\\\s-]+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '');
  function fotoHtml(a) {
    const nome = a.codigo + (a.cor ? '_' + corArquivo(a.cor) : '');
    const cheia = PASTA_FOTOS + encodeURIComponent(nome + '.jpg');
    const src = a.imagem || PASTA_FOTOS + 'mini/' + encodeURIComponent(nome + '.jpg');
    return `<img class="cav-foto" alt="" loading="lazy" src="${esc(src)}" data-cheia="${esc(cheia)}"
      onerror="if(this.dataset.cheia&&this.src!==this.dataset.cheia){this.src=this.dataset.cheia;}else{this.classList.add('cav-sem');}">`;
  }

  function corpoHtml(res) {
    const itens = res.alertas.map(a => {
      const outras = outrasHtml(a.outrasCart, 'Parecido (outra cor), em carteira') +
                     outrasHtml(a.outrasFat, 'Parecido (outra cor), já faturado');
      return `<article class="cav-item">
        <div class="cav-cab">
          ${fotoHtml(a)}
          <div>
            <p class="cav-nome">${esc(a.produto)} <span>· ${esc(a.cor)}</span></p>
            <p class="cav-dup${a.duplicado ? '' : ' mes'}">${
              a.duplicado ? 'Duplicado · mesmo mês' : 'Já tem · outro mês'}</p>
            ${a.pares ? `<p class="cav-rep">neste repasse: ${nf(a.pares)} ${a.pares === 1 ? 'par' : 'pares'}${
              (a.meses && a.meses.length) ? ' · ' + a.meses.map(mesCurto).join(' e ') : ''}</p>` : ''}
          </div>
        </div>
        <ul class="cav-linhas">
          ${blocoHtml(a.cart, 'cart')}
          ${blocoHtml(a.fat, 'fat')}
        </ul>
        ${outras}
      </article>`;
    }).join('');

    // Os demais itens do repasse que o cliente tem só em outra cor: não são
    // duplicidade, mas quem está decidindo o repasse quer ver.
    const ctx = res.contexto.length
      ? `<div class="cav-rodape-ctx"><b>Parecido, não duplicado — do mesmo repasse, o cliente já tem em outra cor:</b><br>` +
        res.contexto.map(c => `${esc(c.produto)} — ` +
          [...c.outrasCart, ...c.outrasFat].map(x => `${esc(x.cor)} <small>(${esc(diaCurto(x.dia))})</small>`).join(' · ')
        ).join('<br>') + '</div>'
      : '';

    return itens + ctx;
  }

  /** O modal. Resolve 'enviar' ou 'revisar'. */
  function mostrar(res, cliente) {
    garantirCss();
    const n = res.alertas.length;
    const idade = idadeDaBase();
    const velha = idade != null && idade > DIAS_BASE_VELHA;
    const antes = document.activeElement;

    /* Duas caras, uma tela: duplicidade de verdade (mesmo mês) fala em
       vermelho e chama o que é; mês diferente é informação, e a palavra
       "duplicado" não aparece em lugar nenhum. */
    const dup = res.alertas.some(a => a.duplicado);
    const nDup = res.alertas.filter(a => a.duplicado).length;
    /* Quando o cliente tem o par em um mês só, o cabeçalho nomeia o mês;
       com vários, nomear um deles seria meia verdade - a lista abaixo já
       mostra todos, cada linha com o seu. */
    const mesesOutros = [...new Set(res.alertas
      .flatMap(a => [...a.cart, ...a.fat].filter(x => !x.mesmoMes && x.mes).map(x => x.mes))
    )].sort();
    const mesOutro = mesesOutros.length === 1 ? mesesOutros[0] : '';

    const f = document.createElement('div');
    f.className = 'cav-fundo';
    f.innerHTML = `<div class="cav-folha" role="alertdialog" aria-modal="true" aria-labelledby="cav-tit">
      <header class="cav-topo${dup ? ' dup' : ''}">
        <div class="cav-ico">${ICO}</div>
        <div>
          <p class="cav-chapeu">Confira antes de enviar</p>
          <h2 class="cav-tit" id="cav-tit">${dup
            ? (nDup === 1 ? 'Produto duplicado' : `${nf(nDup)} produtos duplicados`)
            : (n === 1 ? 'Esse cliente já tem este produto' : `Esse cliente já tem ${nf(n)} destes produtos`)}</h2>
          <p class="cav-sub">Cliente ${esc(cliente)}${dup ? ' · chega no mesmo mês'
            : (mesOutro ? ' · ele já tem para ' + esc(mesPorExtenso(mesOutro))
                        : (mesesOutros.length > 1 ? ' · ele já tem em outros meses' : ''))}</p>
        </div>
      </header>
      <div class="cav-corpo">
        <p class="cav-intro">${dup
          ? `Mesmo artigo, <b>mesma cor</b> e <b>mesmo mês</b> do que ${nDup === 1 ? 'já está' : 'já estão'} na carteira do cliente ou saiu para ele nos últimos ${esc((base && base.janela) || 90)} dias. Enviando assim, a loja recebe o mesmo par duas vezes no mês.`
          : `Mesmo artigo e <b>mesma cor</b>, mas a entrega cai em <b>outro mês</b> — não é duplicidade. Vale conferir se a loja precisa dos dois.`}</p>
        ${corpoHtml(res)}
      </div>
      <footer class="cav-pe">
        <p class="cav-base${velha ? ' velha' : ''}">Carteira da Detalhada de ${esc(diaBR(base && base.dataDia) || '—')}` +
        `${velha ? ` · a base está com ${nf(idade)} dias; o que entrou depois não aparece aqui` : ''}</p>
        <div class="cav-bts">
          <button type="button" class="cav-nao">${dup ? 'Revisar o pedido' : 'Voltar à sacola'}</button>
          <button type="button" class="cav-ok${dup ? ' dup' : ''}">${
            dup ? 'Enviar mesmo assim' : 'Pedir assim mesmo'}</button>
        </div>
      </footer>
    </div>`;
    document.body.appendChild(f);
    requestAnimationFrame(() => f.classList.add('show'));

    const btOk = f.querySelector('.cav-ok'), btNao = f.querySelector('.cav-nao');
    // O foco começa em "Revisar": o caminho seguro é o padrão.
    btNao.focus();

    return new Promise(resolve => {
      const fim = r => {
        window.removeEventListener('keydown', tecla, true);
        f.remove();
        if (antes && antes.focus) { try { antes.focus(); } catch (_) {} }
        resolve(r);
      };
      // Captura antes das telas de trás: o Esc aqui só fecha este modal.
      const tecla = e => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); fim('revisar'); }
        else if (e.key === 'Tab') { e.preventDefault(); (document.activeElement === btOk ? btNao : btOk).focus(); }
      };
      window.addEventListener('keydown', tecla, true);
      btOk.onclick = () => fim(dup ? 'enviar-dup' : 'enviar');
      btNao.onclick = () => fim('revisar');
      // Clicar fora é voltar, nunca enviar.
      f.addEventListener('click', e => { if (e.target === f) fim('revisar'); });
    });
  }

  /** Base indisponível: o vendedor escolhe, mas sabendo que ninguém conferiu. */
  function mostrarSemBase() {
    garantirCss();
    const antes = document.activeElement;
    const f = document.createElement('div');
    f.className = 'cav-fundo';
    f.innerHTML = `<div class="cav-folha" role="alertdialog" aria-modal="true" aria-labelledby="cav-tit" style="max-width:420px">
      <header class="cav-topo">
        <div class="cav-ico">${ICO}</div>
        <div>
          <p class="cav-chapeu">Sem conferência</p>
          <h2 class="cav-tit" id="cav-tit">Não deu para ver a carteira do cliente</h2>
        </div>
      </header>
      <div class="cav-corpo">
        <p class="cav-intro">A base da Detalhada não respondeu agora, então ninguém conferiu se o cliente
          já tem estes pares chegando. Dá para enviar assim mesmo — ou voltar e tentar em instantes.</p>
      </div>
      <footer class="cav-pe">
        <div class="cav-bts">
          <button type="button" class="cav-nao">Voltar</button>
          <button type="button" class="cav-ok">Enviar sem conferir</button>
        </div>
      </footer>
    </div>`;
    document.body.appendChild(f);
    requestAnimationFrame(() => f.classList.add('show'));
    const btOk = f.querySelector('.cav-ok'), btNao = f.querySelector('.cav-nao');
    btNao.focus();
    return new Promise(resolve => {
      const fim = r => {
        window.removeEventListener('keydown', tecla, true);
        f.remove();
        if (antes && antes.focus) { try { antes.focus(); } catch (_) {} }
        resolve(r);
      };
      const tecla = e => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); fim('revisar'); }
        else if (e.key === 'Tab') { e.preventDefault(); (document.activeElement === btOk ? btNao : btOk).focus(); }
      };
      window.addEventListener('keydown', tecla, true);
      btOk.onclick = () => fim('enviar');
      btNao.onclick = () => fim('revisar');
      f.addEventListener('click', e => { if (e.target === f) fim('revisar'); });
    });
  }

  /* ── a porta de entrada ──────────────────────────────────────────────── */

  /** 'livre' (nada parecido) · 'enviar' (viu o aviso de OUTRO MÊS e mandou) ·
   *  'enviar-dup' (viu a duplicidade do MESMO MÊS e mandou) · 'revisar'.
   *  Quem chama passa a data prevista de cada item (campo `data`): é dela que
   *  sai o mês, e sem ela nada é tratado como duplicado. */
  async function conferir({ cliente, itens } = {}) {
    ultimo = null;
    const cod = chave(cliente);
    if (!cod || !Array.isArray(itens) || !itens.length) return 'livre';
    const temBase = await carregar();
    if (!temBase) return await mostrarSemBase();
    const res = analisar(cod, itens);
    if (!res.alertas.length) return 'livre';
    ultimo = resumir(res);
    return await mostrar(res, cod);
  }

  raiz.CarteiraAviso = {
    conferir,
    carregar,
    analisar,
    resumir,
    /** O detalhe da última conferência desta sessão, ou null. Quem envia o
     *  pedido copia isto para dentro dele: depois, a carteira muda e esta é
     *  a única memória do que o vendedor tinha na frente. */
    detalhe() { return ultimo; },
    definirCaminho(p) { CAMINHO = String(p || '../data/'); },
    get base() { return base; }
  };
})(window);
