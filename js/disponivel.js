/* O que está disponível de cada produto: estoque (pronta entrega), lotes de repasse e produção.
   Uma conta só, usada pelo Showroom (vitrine/index.html) e pelo Nexo (assistente/index.html):
   se cada um calculasse o seu, o Nexo diria "tem" onde a tela diz "não tem".
   Desconta o que já foi pedido, respeita a cota do rateio, os ocultos, os exclusivos e o mínimo
   de pares. Quem chama diz quem é o vendedor (souCms, meu); os trechos vieram do Showroom como estavam. */
window.DISPONIVEL = (() => {
  const MIN_PARES = 48;
  const norm = v => String(v==null?'':v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toUpperCase();
  const corArquivo = c => norm(c).replace(/[\/\-]+/g,'_').replace(/_+/g,'_').replace(/^_|_$/g,'');
  const chave = (artigo, cor) => norm(artigo) + '|' + corArquivo(cor);
  /* A marca pelo código do artigo. A Under Armour tem 7 dígitos (12…, 13…,
     30…, 60…); a Olympikus tem 8 dígitos (43…, 54…) ou começa com letra
     (OB…, OI…, OF…). Medido em 16/12/2026 contra as 3.192 linhas da DISPO do
     EBM, que trazem a marca declarada: zero exceções. Serve de rede para o
     repasse, que chega sem marca nenhuma — nunca para sobrepor a marca que
     veio na linha. */
  const marcaDoCodigo = c => /^\d{7}$/.test(String(c || '').trim()) ? 'ua' : 'oly';
  const SELO_PADRAO = 'Forecast';

  // Algumas planilhas chegam com Código e Produto trocados: o código traz o nome
  // e o produto traz a referência. A referência é sempre numérica e o nome nunca.
  const ehRef = v => /^\d+$/.test(String(v==null?'':v).replace(/\s+/g,''));
  function desinverte(cod, prod){
    const c = String(cod||'').trim(), p = String(prod||'').trim();
    return (c && p && !ehRef(c) && ehRef(p)) ? [p, c] : [c, p];
  }

  const MES = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];
  const SIGLA = { JAN:'Jan', FEV:'Fev', MAR:'Mar', ABR:'Abr', MAI:'Mai', JUN:'Jun',
                  JUL:'Jul', AGO:'Ago', SET:'Set', OUT:'Out', NOV:'Nov', DEZ:'Dez' };
  // A fonte so manda 2Q hoje, e todo mundo sabe disso — entao o rotulo e so o
  // mes. Se um dia vier 1Q, ele volta a diferenciar em vez de mentir que sao
  // a mesma quinzena.
  function rotuloQuinzena(k){                      // '2Q_DEZ' → 'Dez'
    const [q, m] = String(k||'').split('_');
    const mes = SIGLA[m] || m || '';
    return q === '2Q' ? mes : '1ª ' + mes;
  }
  // Quantos meses faltam ate esse mes, contando de hoje. Dezembro visto em
  // janeiro da 11, nao -11.
  const MES_HOJE = new Date().getMonth();
  function distanciaMes(m){
    const i = MES.indexOf(m);
    return i < 0 ? 99 : (i - MES_HOJE + 12) % 12;
  }
  function mesDaData(br){                          // '01/11/2026' → 'NOV'
    const m = String(br||'').match(/^(\d{2})\/(\d{2})\//);
    return m ? MES[Number(m[2])-1] || '' : '';
  }

  function cotasDoLote(rateio, num){
    const r = rateio && typeof rateio === 'object' ? rateio[String(num).trim()] : null;
    return (r && typeof r === 'object') ? r : null;
  }
  function loteERateado(cotas){
    return !!cotas && Object.keys(cotas).some(k => k !== '_selo' && Number(cotas[k]) > 0);
  }
  function nomeDoSelo(cotas){
    const n = cotas && typeof cotas._selo === 'string' ? cotas._selo.trim() : '';
    return n || SELO_PADRAO;
  }

  // Quanto o próprio vendedor já pediu de cada Nº: a cota desconta o que ele
  // mesmo já tirou, senão ele pediria a cota inteira de novo a cada pedido.
  function reservasDoVendedor(pedidos, codigo){
    const r = new Map();
    const cod = String(codigo || '').trim();
    if(!cod) return r;
    const contam = new Set(['PENDENTE','EM ANALISE','APROVADO','ATENDIDO PARCIALMENTE']);
    for(const p of (pedidos || [])){
      if(p && p.archived) continue;
      if(!contam.has(norm(p && p.status || 'Pendente'))) continue;
      if(String(p.preposto && p.preposto.codigo || '').trim() !== cod) continue;
      for(const it of (p.items || [])){
        const num = String(it && it.num || '').trim();
        if(!num) continue;
        r.set(num, (r.get(num) || 0) + (Number(it.totalUnits) || 0));
      }
    }
    return r;
  }

  function reservasPorNum(pedidos){
    const r = new Map();
    // norm() tira o acento: com 'EM ANÁLISE' aqui, esse status nunca reservava.
    const contam = new Set(['PENDENTE','EM ANALISE','APROVADO','ATENDIDO PARCIALMENTE']);
    for(const p of (pedidos||[])){
      if(p && p.archived) continue;
      if(!contam.has(norm(p && p.status || 'Pendente'))) continue;
      for(const it of (p.items || [])){
        const num = String(it && it.num || '').trim();
        if(!num) continue;
        r.set(num, (r.get(num) || 0) + (Number(it.totalUnits) || 0));
      }
    }
    return r;
  }

  // As chaves são as mesmas que os dois painéis gravam — copiar o formato errado
  // aqui faria o filtro passar batido sem erro nenhum.
  const chaveLote = r => `${String(r.codigo || '').trim().toUpperCase()}|` +
    `${String(r.cor || '').trim().toUpperCase()}|${String(r.gci || '').trim()}`;
  const chaveProduto = i => `${String(i.artigo || '').trim().toUpperCase()}|` +
    `${String(i.cor || '').trim().toUpperCase()}`;

  const ESCALA_TAM = ['PP', 'P', 'M', 'G', 'GG', 'G1', 'G2', 'G3', '2GG', '3GG', 'U'];
  function posTamanho(t){
    const x = String(t || '').trim().toUpperCase();
    const n = x.match(/^\d+/);            // 34, e também o 33 de "33/34"
    if(n) return Number(n[0]);
    const i = ESCALA_TAM.indexOf(x);
    return i >= 0 ? 1000 + i : 2000;      // o que não se conhece vai para o fim
  }
  function faixaDeGrade(tamanhos){
    const ts = [...new Set((tamanhos || []).map(t => String(t || '').trim().toUpperCase()).filter(Boolean))]
      .sort((a, b) => posTamanho(a) - posTamanho(b));
    if(!ts.length) return '';
    return ts.length === 1 ? ts[0] : `${ts[0]}–${ts[ts.length - 1]}`;
  }

  /* ── A RÉGUA DA GRADE (14/12/2026) ────────────────────────────────────
     Pronta entrega só se a grade montar. É a mesma régua do admin da DISPO
     (GRADE_MIN_SEQUENCIA = 5 tamanhos seguidos), repetida aqui porque é a
     vitrine que decide o que o vendedor vê.

     Até hoje, quem tinha meta produtiva pulava a régua INTEIRA, e a isenção
     levava junto a parte que já está fechada: o BRUMA ARENIT aparecia com
     62 pares em dois tamanhos (40 e 41) como se fosse grade. A meta é que
     não se julga pela grade — ela vem da fábrica depois do pedido. O que
     está pronto, sim.

     Vale só para TÊNIS em linha. Chinelo e acessório têm outra grade (faixas,
     tamanho único), e fora de linha passa reto porque ali a grade quebrada É
     o produto — é a aba de oportunidade. */
  const MIN_SEQ_GRADE = 5;
  function maiorSequencia(grade){
    const nums = Object.entries(grade || {})
      .filter(([k, v]) => /^\d+$/.test(String(k).trim()) && Number(v) > 0)
      .map(([k]) => Number(k))
      .sort((a, b) => a - b);
    if(!nums.length) return 0;
    let melhor = 1, atual = 1;
    for(let i = 1; i < nums.length; i++){
      atual = (nums[i] === nums[i-1] + 1) ? atual + 1 : 1;
      if(atual > melhor) melhor = atual;
    }
    return melhor;
  }
  const gradeMonta = grade => maiorSequencia(grade) >= MIN_SEQ_GRADE;

  /* O que o painel esconde. Os dois conjuntos eram um só, e isso passou a
     importar: produto FORA DE LINHA entra na vitrine mesmo sendo exclusivo,
     porque o canal direto também já não tem o que vender. Mas o OCULTO
     continua valendo sempre - ali alguém escondeu de propósito, e fora de
     linha não desfaz essa escolha. Juntos, o exclusivo nunca seria liberado
     sem liberar o oculto junto. */
  function bloqueiosDe({ ocultos, ocultosDisp, exclusivos, rateio }){
    return {
      // Rateio: o lote dividido por vendedor. Cada Nº traz as cotas em pares e,
      // opcionalmente, o nome do selo que aparece no card.
      rateio: (rateio && typeof rateio === 'object' && !Array.isArray(rateio)) ? rateio : {},
      lotes: new Set(Array.isArray(ocultos) ? ocultos : []),
      escondidos: new Set(Array.isArray(ocultosDisp) ? ocultosDisp : []),
      exclusivos: new Set(
        exclusivos && typeof exclusivos === 'object' && !Array.isArray(exclusivos)
          ? Object.keys(exclusivos) : []),
      // Mantido para quem ainda lê bloq.produtos: é a soma dos dois.
      get produtos(){ return new Set([...this.escondidos, ...this.exclusivos]); }
    };
  }

  function montar({ dispo, disponib, produtos, pedidos, oculto, souCms, meu }){
    const bloq = oculto || { lotes:new Set(), produtos:new Set() };
    const mapa = new Map();
    const refCor = new Map();   // artigo|cor — a linha exata
    const refArt = new Map();   // artigo — só para o que não muda com a cor
    for(const p of (produtos || [])){
      refCor.set(chave(p.codigo, p.cor || p.corCodigo), p);
      if(!refArt.has(norm(p.codigo))) refArt.set(norm(p.codigo), p);
    }

    /* A familia do card: repasse comum e bolsao de colecao (1S27) sao
       produtos DIFERENTES na tela, mesmo sendo o mesmo tenis. Antes o card
       era um so e somava os dois: o ATMOS 43286101 PRETO aparecia na aba
       Repasse com 4.008 pares, sendo 360 de repasse e 3.648 de seis lotes
       do bolsao - e de la esses lotes podiam ser pedidos como repasse.
       E a mesma separacao que a DISPO ganhou em 19/11/2026. */
    /* UMA ficha por artigo+cor, qualquer que seja a origem.
       Ate 14/12/2026 a colecao entrava na chave, e o mesmo artigo+cor virava
       duas fichas: o EROS 2 PTO/PT aparecia como dois cards, um com os lotes
       de repasse e outro com os do GTM - e um terceiro quando tinha pronta
       entrega, porque a ficha das disponibilidades nasce sem colecao. Quem
       separa repasse de GTM e a colecao DO LOTE (l.colecao), que continua
       no lugar; o que a tela mostra junto, a conta ja sabia separar. */
    const pega = (artigo, cor) => {
      const k = chave(artigo, cor);
      if(!mapa.has(k)) mapa.set(k, {
        k, artigo:norm(artigo), cor:String(cor||'').trim().toUpperCase(),
        nome:'', marca:'', pdv:0, categoria:'', genero:'', imagem:'', fabrica:'',
        sub:'', faixa:'', camp:[], chega:[], campanhas:[],
        pronta:null, repasse:null, meta:null,
        /* Os pares que a fábrica ainda vai produzir NESTA cor (a coluna
           T. COR do relatório do EBM). É número à parte: `pronta` e as
           janelas de `meta` têm grade fechada, isto não tem — quem monta a
           grade é o vendedor, no pedido. Separado em 14/12/2026, depois que
           o DAY 2 PRETO apareceu na vitrine com "2 pares" tendo 5.214 de
           meta produtiva. Ver [[colunas-relatorio-dispo-ebm]]. */
        metaProdutiva:0,
        /* A janela em que essa meta começa, { rot, mes }, ou null. O T. COR
           não nasce em todos os arquivos: no PROOF 3 PTO/CH ele está vazio em
           fevereiro e aparece com 4.871 de março em diante, sempre o mesmo
           número. Vale a janela MAIS PRÓXIMA — é dela em diante que existe. */
        metaInicio:null,
        /* Todas as janelas em que a meta aparece, { rot, mes, v }, da mais
           próxima para a mais distante. O relatório é acumulado: no PROOF 3
           o T. COR repete 4.871 de março a junho, mas há produto em que ele
           cresce de uma janela para outra — e aí o vendedor precisa ver qual
           mês tem quanto. */
        metaJanelas:[],
        /* A meta produtiva do ARTIGO (coluna T. ART), sem cor definida: a
           fábrica vai produzir X pares do artigo e a cor se escolhe no
           pedido. É o MESMO bolo para todas as cores do artigo, e por isso
           NUNCA entra no chip da cor nem é somada ao saldo — somar contaria
           o mesmo número uma vez por cor (medido em 14/12/2026: 4,7 milhões
           de pares virariam 23,5 milhões). Fica só no detalhe, com nome
           próprio. Formato: { total, janelas:[{rot, mes, v}] } ou null.
           Ver [[colunas-relatorio-dispo-ebm]]. */
        metaArtigo:null,
        // null = ainda nao se sabe. So vira true se TODAS as linhas de
        // disponibilidade deste artigo+cor forem fora de linha: um produto
        // com qualquer parte viva nao e oportunidade, e a mesma regra do
        // desempate por fabrica feito na importacao.
        foraDeLinha:null
      });
      return mapa.get(k);
    };

    // 1) disponibilidades: pronta entrega e meta produtiva
    for(const i of (disponib || [])){
      const kProd = chaveProduto(i);
      if(bloq.escondidos && bloq.escondidos.has(kProd)) continue;
      // Exclusivo só barra enquanto o produto está vivo.
      if(!i.foraDeLinha && bloq.exclusivos && bloq.exclusivos.has(kProd)) continue;
      // Montagem antiga (sem os conjuntos separados): comporta-se como antes.
      if(!bloq.escondidos && bloq.produtos && bloq.produtos.has(kProd)) continue;
      // O admin marca o que ainda nao tem foto, e a vitrine de disponibilidades
      // ja respeitava isso. Aqui a marcacao passava batido: o card saia com o
      // buraco branco no lugar da imagem, porque o arquivo nao existe mesmo.
      if(i._aguardandoImagem || i._oculto) continue;
      const o = pega(i.artigo, i.cor);
      o.foraDeLinha = (o.foraDeLinha === null) ? !!i.foraDeLinha
                                               : (o.foraDeLinha && !!i.foraDeLinha);
      o.nome      = o.nome      || String(i.descricao || '').trim();
      o.marca     = o.marca     || String(i.marca || '').toLowerCase();
      o.pdv       = o.pdv       || Number(i.pdv || 0);
      o.categoria = o.categoria || String(i.categoriaProduto || '').toUpperCase();
      o.genero    = o.genero    || String(i.genero || '').toUpperCase();
      o.imagem  = o.imagem  || String(i.imagem || '').trim();
      o.fabrica = o.fabrica || String(i.empresa || '').trim().toUpperCase();
      // 70 linhas da Olympikus trazem DUAS campanhas, e a segunda (E4822, MKP
      // 2,8) nunca aparecia porque só a primeira era guardada. O produto pode
      // estar em mais de uma promoção ao mesmo tempo.
      if(!o.campanhas.length){
        const te = Array.isArray(i.tabelasEspeciais) ? i.tabelasEspeciais : [];
        o.campanhas = te.length ? te.slice()
          : (i.codigoTabela ? [{ codigoTabela:i.codigoTabela, mkp:i.mkp, custo:i.custo }] : []);
      }
      if(i._meta){
        /* Entre duas linhas do mesmo artigo+cor vale a MAIOR meta, nunca a
           soma: o relatório do EBM é acumulado e cada janela repete o que
           veio antes. */
        o.metaProdutiva = Math.max(o.metaProdutiva || 0,
                                   Number(i.metaProdutiva || 0));
        for(const [kq, vq] of Object.entries(i.metaQuinz || {})){
          const v = Number(vq);
          if(v <= 0) continue;
          const mq = SIGLA[String(kq).split('_')[1]] || '';
          if(!mq) continue;
          // Entre duas linhas da mesma janela vale a MAIOR, como no total.
          const ja = o.metaJanelas.find(x => x.mes === mq);
          if(ja) ja.v = Math.max(ja.v, v);
          else o.metaJanelas.push({ rot:rotuloQuinzena(kq), mes:mq, v });
        }
        o.metaJanelas.sort((a, b) => distanciaMes(a.mes) - distanciaMes(b.mes));
        o.metaInicio = o.metaJanelas[0] || null;
        /* A meta do ARTIGO vem por janela, igual à da cor, e entre duas
           linhas da mesma janela vale a MAIOR — o relatório é acumulado e
           repete. O total exibido é o da janela mais distante, que é onde o
           acumulado fecha. */
        const ja = { ...(o.metaArtigo ? Object.fromEntries(
              o.metaArtigo.janelas.map(x => [x.mes, x])) : {}) };
        for(const [kq, vq] of Object.entries(i.metaArtigoQuinz || {})){
          const v = Number(vq);
          if(v <= 0) continue;
          const mq = SIGLA[String(kq).split('_')[1]] || '';
          if(!mq) continue;
          if(ja[mq]) ja[mq].v = Math.max(ja[mq].v, v);
          else ja[mq] = { rot:rotuloQuinzena(kq), mes:mq, v };
        }
        const jans = Object.values(ja)
          .sort((a, b) => distanciaMes(a.mes) - distanciaMes(b.mes));
        o.metaArtigo = jans.length
          ? { total:jans[jans.length - 1].v, janelas:jans } : null;
        /* Só é pronta entrega o que monta grade — ver a régua lá em cima.
           Julga janela a janela: o saldo costuma repetir nas seis, mas quando
           uma delas tem grade e a outra não, só a que tem é oferecida. */
        const julgarGrade = String(i.categoriaProduto || '').toUpperCase() === 'TENIS'
                            && !i.foraDeLinha;
        const q = Object.entries(i.quinzenas || {}).filter(([k, v]) =>
          Number(v) >= MIN_PARES
          && (!julgarGrade || gradeMonta((i.gradeQuinz || {})[k])));
        // A grade de cada janela. Até 11/12/2026 a importação apagava a grade
        // dos arquivos de quinzena e a produção chegava aqui só com o total —
        // daí o "Produção ainda não traz grade" do Showroom, e daí o produto
        // com 62 pares em dois tamanhos ter sido oferecido como se tivesse
        // grade. Agora ela vem em i.gradeQuinz, uma por quinzena.
        const gradeDa = k => {
          const g = {};
          for(const [t,v] of Object.entries((i.gradeQuinz || {})[k] || {}))
            if(Number(v) > 0) g[t] = Number(v);
          return g;
        };
        if(q.length) o.meta = { quinzenas:q
          .map(([k,v]) => ({ rot:rotuloQuinzena(k),
                             mes:SIGLA[String(k).split('_')[1]] || '', v:Number(v),
                             grade:gradeDa(k) }))
          .sort((a, b) => distanciaMes(a.mes) - distanciaMes(b.mes)) };
      }else{
        const g = {};
        for(const [t,v] of Object.entries(i.grade || {})) if(Number(v) > 0) g[t] = Number(v);
        const total = Object.values(g).reduce((s,v) => s+v, 0);
        if(total >= MIN_PARES) o.pronta = { total, grade:g };
      }
    }

    // 2) dispo: lotes de repasse, um por Nº
    const reservas = reservasPorNum(pedidos);
    const rateio = (oculto && oculto.rateio) || {};
      const jaPedi = souCms ? new Map() : reservasDoVendedor(pedidos, meu);
    for(const r of (dispo || [])){
      const [cod, nome] = desinverte(r.codigo, r.produto);
      if(!cod) continue;
      // O painel esconde LOTE, não produto: o CHALLENGER tem seis entregas e
      // cinco delas estão ocultas. Filtrar o produto inteiro tiraria a sexta
      // junto, e ignorar a lista somava as seis no saldo do card.
      if(bloq.lotes.has(chaveLote(r))) continue;
      /* Bolsao de colecao (1S27): ABERTO para o time desde 19/11/2026, por
         decisao dele e SEM rateio - quem pedir primeiro leva, e o
         escritorio arbitra se dois quiserem o mesmo lote. Enquanto esteve
         fechado, a trava era aqui, no LOTE, e nao na aba: esconder so a aba
         deixaria o produto a mostra em "Tudo", e de la ele seria pedido do
         mesmo jeito. Para fechar de novo:
             if(String(r.colecao || '').trim() && !souCms) continue;
         e devolver podeVerBolsao() para ehCmsSessao() na vitrine. */
      const colecaoDoLote = String(r.colecao || '').trim().toUpperCase();
      const o = pega(cod, r.cor);
      /* A fabrica, quando a planilha da DISPO trouxer a coluna FILIAL
         preenchida. Hoje ela vem vazia nos 633 lotes do bolsao, e por isso
         existe o de-para em data/fabricas-1s27.json - mas o dia em que vier,
         manda ela, que e do proprio lote. */
      o.fabrica = o.fabrica || String(r.filial || '').trim().toUpperCase();
      const pc = refCor.get(chave(cod, r.cor));      // mesma cor
      const p  = pc || refArt.get(norm(cod));         // qualquer cor do artigo
      o.nome      = o.nome      || nome || String(p && p.produto || '').trim();
      o.pdv       = o.pdv       || Number(p && p.preco || 0);
      o.categoria = o.categoria || String(p && p.categoria || '').toUpperCase();
      o.genero    = o.genero    || String(p && p.genero || '').toUpperCase();
      // A foto sai SÓ da cor exata. Nome e preço podem vir de outra cor do mesmo
      // artigo sem prejuízo; a foto não — ela passaria a cor errada pro cliente.
      o.imagem    = o.imagem    || String(pc && pc.imagem || '').trim();
      /* Sem marca no dispo.json: quem diz é o código do artigo. Até
         16/12/2026 isto assumia Olympikus, com o motivo "hoje o repasse é
         todo Oly" — e deixou de ser verdade: seis artigos da Under Armour
         entraram no repasse, e as cores que não existem também na DISPO do
         EBM (que traz a marca) nasciam Oly e apareciam na tela errada.
         A régua está em marcaDoCodigo, lá em cima. */
      o.marca = o.marca || marcaDoCodigo(cod);

      const num   = String(r.num || '').trim();
      let saldo = Math.max(0, Number(r.saldo || 0) - (reservas.get(num) || 0));

      // Lote rateado: o vendedor vê só a própria cota (menos o que já pediu) e,
      // sem cota, o lote nem aparece para ele.
      // A CMS vê e pega o saldo inteiro: o escritório lança em nome do vendedor
      // e, se o pedido passar da cota dele, o aviso sai na hora de enviar — não
      // aqui. Travar a CMS na cota não funcionaria: o vendedor só é escolhido
      // no fim, e o rateio divide 100% do lote, então ela nunca pegaria nada.
      const cotas = cotasDoLote(rateio, num);
      const rateado = loteERateado(cotas);
      let selo = '';
      if(rateado){
        selo = nomeDoSelo(cotas);
        if(!souCms){
          const cota = Number(cotas[meu] || 0);
          if(cota <= 0) continue;
          saldo = Math.min(saldo, Math.max(0, cota - (jaPedi.get(num) || 0)));
        }
      }
      if(saldo <= 0) continue;
      const g = {};
      for(const [t,v] of Object.entries(r.grade || {})) if(Number(v) > 0) g[t] = Number(v);
      if(!o.repasse) o.repasse = { total:0, lotes:[], mes:'' };
      o.repasse.total += saldo;
      // A coleção vem do lote e sobe para o produto. É o que separa o bolsão
      // da 1S27 - a cota que a fábrica reservou para o escritório atender os
      // clientes pequenos - do repasse de todo dia.
      const colecao = colecaoDoLote;
      o.repasse.lotes.push({ num, gci:String(r.gci||'').trim(),
                             data:String(r.dataEntrega||'').trim(), saldo, grade:g,
                             rateado, selo, colecao });
      if(colecao) o.colecoes = [...new Set([...(o.colecoes || []), colecao])];
      if(rateado){ o.rateado = true; o.selo = o.selo || selo; }
    }

    // mês mais próximo entre os lotes, para a faixa do card
    for(const o of mapa.values()){
      if(!o.repasse) continue;
      o.repasse.lotes.sort((a,b) => String(a.data).split('/').reverse().join('')
                                    .localeCompare(String(b.data).split('/').reverse().join('')));
      o.repasse.mes = mesDaData(o.repasse.lotes[0].data);
    }
    return mapa;
  }

  return { MIN_PARES, montar, bloqueiosDe, desinverte, distanciaMes, mesDaData, posTamanho, faixaDeGrade };
})();
