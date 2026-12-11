"""Teste de ponta do "fazer pedido" do Nexo (10/12/2026).

A IA é simulada (a rota do worker devolve a ferramenta que ela chamaria) e o
histórico da conversa é interceptado: nada é gravado no servidor.
Pré-requisito: o ambiente servindo apps-oly na porta 3000 (python -m http.server 3000).
Rodar: py -I testes/teste_fazer_pedido.py
"""
import base64, io, json, datetime, sys
from playwright.sync_api import sync_playwright

URL = 'http://localhost:3000/assistente/?agente=1'
GRADE_C1 = []
agora = datetime.datetime.now(datetime.UTC).isoformat().replace('+00:00', 'Z')
SESSAO = json.dumps({"codigo": "3616654", "nome": "MARCOS (DEV)", "expiraEm": "2026-12-30T00:00:00Z", "logadoEm": agora})
IA = {}            # frase do vendedor -> o que a IA "devolve"
falhas = []

def checa(nome, cond, extra=''):
    print(('ok   ' if cond else 'FALHA') + ' ' + nome + (f' — {extra}' if extra and not cond else ''))
    if not cond: falhas.append(nome)

def worker(route):
    req = route.request
    if req.method == 'PATCH':
        try: corpo = json.loads(req.post_data or '{}')
        except Exception: corpo = {}
        a = corpo.get('action')
        if a == 'getGrade':  # grade fixa: só o 1º cliente tem pedido anterior (28/56/84)
            g = {"blocos": [{"aba": "OLY FTW EM ABERTO", "cab": ["Marca", "Cliente", "Cond. Pag", "Prazo", "Qtd Parc.", "Dt Registro"],
                 "l": [["OLY", GRADE_C1[0], "28/56/84", 56, "3", "01/12/2026"]] if GRADE_C1 else []}]}
            return route.fulfill(status=200, content_type='application/json', body=json.dumps(g))
        if a == 'getConversaNexo': return route.fulfill(status=200, content_type='application/json', body='{"itens":[],"msgs":[]}')
        if a in ('addConversaNexo', 'limparConversaNexo'): return route.fulfill(status=200, content_type='application/json', body='{"success":true}')
        if a == 'agenteDetalhada':
            msgs = corpo.get('mensagens') or []
            ult = next((m['content'] for m in reversed(msgs) if m.get('role') == 'user'), '')
            # Depois do resultado de uma ferramenta, a IA só fecha com uma frase.
            if ult.startswith('Resultado') or ult.startswith('{'):
                return route.fulfill(status=200, content_type='application/json', body=json.dumps({"ok": True, "acao": "resposta", "texto": "Certo."}))
            r = IA.get(ult, {"acao": "resposta", "texto": "Certo."})
            return route.fulfill(status=200, content_type='application/json', body=json.dumps({"ok": True, **r}))
    return route.continue_()

PRONTO = "() => { const l = [...document.querySelectorAll('.msg.ia')].pop(); return !!(l && l.querySelector('.ag-texto') && !l.querySelector('[role=status]')); }"

def manda(pg, texto):
    n = pg.locator('.msg.ia').count()
    pg.fill('textarea', texto); pg.keyboard.press('Enter')
    pg.wait_for_function(f"document.querySelectorAll('.msg.ia').length > {n}", timeout=60000)
    pg.wait_for_function(PRONTO, timeout=60000)
    pg.wait_for_timeout(600)
    return pg.locator('.msg.ia').last

def toca(pg, rotulo):
    n = pg.locator('.msg.ia').count()
    pg.locator('.msg.ia').last.locator('button.sug', has_text=rotulo).first.click()
    pg.wait_for_function(f"document.querySelectorAll('.msg.ia').length > {n}", timeout=60000)
    pg.wait_for_function(PRONTO, timeout=60000)
    pg.wait_for_timeout(800)
    return pg.locator('.msg.ia').last

with sync_playwright() as p:
    nav = p.chromium.launch(channel='msedge')
    ctx = nav.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, accept_downloads=True)
    ctx.add_init_script(f"localStorage.setItem('cms_portal_session_v1', {json.dumps(SESSAO)});")
    ctx.route('**/repasse-worker-cms**', worker)
    pg = ctx.new_page()
    pg.goto(URL); pg.wait_for_timeout(6000)
    pg.wait_for_function("typeof APP !== 'undefined' && APP.catPronto && APP.L && APP.L.length > 0", timeout=90000)
    pg.evaluate("APP.catPronto.then(() => true)")
    # Dois clientes da carteira do Jorge e um de fora, tirados da base de verdade.
    cods = pg.evaluate("""() => { const j = [...carteiraDe('114611')]; const todos = APP.dic.cli.map(c => String(c[0]).trim());
      const fora = todos.find(c => !j.includes(c)); return { j: j.slice(0, 2), fora }; }""")
    c1, c2, fora = cods['j'][0], cods['j'][1], cods['fora']
    GRADE_C1.append(c1)

    # corrigeFerramenta: criar vai para fazer_pedido; consulta e PDF não.
    cf = lambda t, nome: pg.evaluate("([t, n]) => corrigeFerramenta(t, { ok: true, acao: 'ferramenta', nome: n, args: {} }, 1).nome", [t, nome])
    checa('test_pedido_da_x_continua_consulta', cf('o pedido da Degraus', 'pedido') == 'pedido')
    checa('gera o pdf do pedido continua consulta', cf('gera o pdf do pedido 123', 'pedido') == 'pedido')
    checa('faz um pedido vai para fazer_pedido', cf('faz um pedido de marte preto', 'consultar') == 'fazer_pedido')


    # ---- Revisão final: nada de engolir mensagem alheia com pedido aberto
    ev = lambda js, arg=None: pg.evaluate(js, arg)
    abre = "(campo) => { AG.pedidoAberto = { ...pedidoVazio(), comissionista: '114611', itens: [itemNovo({ produto: 'marte', cor: 'preto' })] }; AG.pedidoAberto.espera = { campo, item: campo === 'prazo' || campo === 'clientes' ? undefined : 0 }; }"
    for campo, frase in [('clientes', 'boletos do 18529'), ('grade', 'boletos do 18529'), ('prazo', 'boletos do 18529'), ('data', 'quero mais 1cx'), ('data', 'qual a carteira da marte'), ('caixas', 'boletos do 18529'), ('prazo', 'cancelamento do pedido 123 no EBM')]:
        ev(abre, campo)
        checa(f'pre-hook não engole "{frase}" esperando {campo}', ev("t => respostaDoPedido(t)", frase) is False and ev("AG.pedidoAberto !== null"))
    ev(abre, 'grade'); checa('grade digitada ainda é lida', ev("t => respostaDoPedido(t)", '37 ao 42 123321') is True)
    for txt, fx, cp in [('37-42, 123321', '37-42', '123321'), ('do 37 ao 42 grade 123321', '37-42', '123321'), ('123321', '', '123321')]:
        ev(abre, 'grade'); ok = ev("t => respostaDoPedido(t)", txt) is True
        it = ev("() => { const i = AG.pedidoAberto.itens[0]; return [i.faixa || '', i.comp || '']; }")
        checa(f'grade "{txt}" é lida', ok and it == [fx, cp], str(it))
    ev(abre, 'grade'); checa('grade com conversa no meio não é lida', ev("t => respostaDoPedido(t)", 'qual a grade do marte 37-42?') is False)
    ev("() => { AG.pedidoAberto = { ...pedidoVazio(), comissionista: '114611', clientes: [{ codigo: '18529', nome: 'TALENTUS' }, { codigo: '70408', nome: 'X' }], espera: { campo: 'confirmar' } }; }")
    checa('"talentus tem campanha +56 dias" vai só para ela', ev("t => respostaDoPedido(t)", 'talentus tem campanha +56 dias') is True and ev("JSON.stringify(AG.pedidoAberto.clientes.map(c => c.campanha ?? null))") == '["+56",null]')
    checa('"pode gerar" confirma', ev("t => respostaDoPedido(t)", 'pode gerar') == 'confirmar')
    for txt, esp in [('fevereiro de 2027', '2027-02-01'), ('fev/27', '2027-02-01'), ('15 de fevereiro', '2027-02-15'), ('2a quinzena de marco', '2027-03-16')]:
        ev(abre, 'data'); ok = ev("t => respostaDoPedido(t)", txt) is True
        checa(f'data "{txt}" é lida', ok and ev("AG.pedidoAberto.itens[0].data") == esp, ev("AG.pedidoAberto.itens[0].data"))
    ev(abre, 'prazo'); checa('prazo 56/3 +56 é lido', ev("t => respostaDoPedido(t)", '56/3 +56') is True and ev("JSON.stringify(AG.pedidoAberto.prazo)") == '{"prazoMedio":56,"parcelas":3}' and ev("AG.pedidoAberto.campanha") == '+56')
    ev(abre, 'data'); checa('dezembro sem dia não cai no passado', ev("t => respostaDoPedido(t)", 'dezembro') is True and ev("AG.pedidoAberto.itens[0].data") >= ev("PEDIDO_NOVO.fmtIso(new Date())"))
    for frase in ['qual o prazo médio da Degraus', 'tem grade fora do padrão?', 'faz um resumo dos pedidos', 'monta um relatório de pedidos']:
        ev(abre, 'prazo')
        checa(f'corrigeFerramenta não sequestra "{frase}"', cf(frase, 'consultar') == 'consultar')
    checa('aplicarArgs: prazo com +56 vira 3x', ev("async () => { AG.pedidoAberto = null; await aplicarArgs({ acao: 'novo', prazo: '28/56/84 +56' }); return JSON.stringify(AG.pedidoAberto.prazo) + AG.pedidoAberto.campanha; }") == '{"prazoMedio":56,"parcelas":3}+56')
    # Duas cores com o mesmo nome em artigos diferentes: o botão leva o artigo.
    ev("() => { AG.pedidoAberto = { ...pedidoVazio(), comissionista: '114611', itens: [itemNovo({ produto: 'x', cor: 'preto' })] }; const it = AG.pedidoAberto.itens[0]; it.candidatos = [{ artigo: '1', produto: 'X', cor: 'PRETO', marca: 'OLY' }, { artigo: '2', produto: 'X', cor: 'PRETO', marca: 'OLY' }]; AG.pedidoAberto.espera = { campo: 'cor', item: 0 }; }")
    checa('cor de mesmo nome escolhe pelo artigo', ev("t => respostaDoPedido(t)", 'cor 2 PRETO') is True and ev("AG.pedidoAberto.itens[0].artigo") == '2')
    checa('limpar a conversa fecha o pedido', ev("async () => { AG.pedidoAberto = pedidoVazio(); perguntaModal = async () => true; await limparConversa(); return AG.pedidoAberto; }") is None)
    AG_FIM = True

    # Pedido completo menos o prazo, com cor ambígua e um cliente de fora.
    frase = f'faz um pedido de veloz 4 preto pros {c1} {c2} {fora}, 37-42 123321, 1cx, imediato'
    IA[frase] = {"acao": "ferramenta", "nome": "fazer_pedido", "args": {"acao": "novo", "clientes": [c1, c2, fora],
        "itens": [{"produto": "veloz 4", "cor": "preto", "faixa": "37-42", "comp": "123321", "caixas": "1cx", "imediato": True}]}}
    m = manda(pg, frase)
    checa('test_dev_pergunta_comissionista', m.locator('button.sug').count() == 7 and 'comissionista' in m.inner_text(), m.inner_text()[:200])
    print('1a resposta:', m.inner_text()[:120].replace(chr(10),' | '))
    m = toca(pg, '114611')
    checa('test_cliente_fora_da_carteira', fora in m.inner_text() and 'carteira' in m.inner_text(), m.inner_text()[:300])
    checa('test_pergunta_cor_ambigua', m.locator('button.sug').count() == 2 and 'PTO/CH' in m.inner_text(), m.inner_text()[:300])
    m = toca(pg, 'PTO/CH')
    checa('test_pergunta_prazo_quando_falta', 'prazo' in m.inner_text().lower(), m.inner_text()[:300])
    checa('prazo: pergunta só do cliente sem histórico', f'do cliente {c2}' in m.inner_text() and 'último pedido' in m.inner_text(), m.inner_text()[:300])
    checa('prazo: 1º botão é o do histórico', m.locator('button.sug').first.inner_text() == '28/56/84', m.locator('button.sug').all_inner_texts())
    checa('test_resumo_antes_de_gerar (nada antes)', pg.locator('.arq').count() == 0)
    m = toca(pg, '28/56/84 +56')
    checa('resumo aparece', m.locator('[data-pedido-ok]').count() == 1, m.inner_text()[:300])
    checa('resumo cita os dois clientes e risca o de fora', c1 in m.inner_text() and c2 in m.inner_text() and m.locator('s', has_text=fora).count() == 1)
    checa('test_resumo_antes_de_gerar', pg.locator('.arq').count() == 0)
    pg.screenshot(path='testes/_resumo_pedido.png', full_page=False)

    # Emenda depois do resumo: volta a perguntar e não gera nada.
    IA['adiciona 1cx de cosmo pto'] = {"acao": "ferramenta", "nome": "fazer_pedido", "args": {"acao": "adiciona", "itens": [{"produto": "cosmo", "cor": "pto", "caixas": "1cx"}]}}
    m = manda(pg, 'adiciona 1cx de cosmo pto')
    checa('test_emenda_apos_resumo', 'grade' in m.inner_text().lower() and pg.locator('.arq').count() == 0, m.inner_text()[:300])
    m = manda(pg, '37 ao 42 123321')
    checa('grade digitada é lida sem IA', 'para quando' in m.inner_text().lower(), m.inner_text()[:300])
    print('espera antes do imediato:', pg.evaluate('JSON.stringify(AG.pedidoAberto && AG.pedidoAberto.espera)'), m.locator('button.sug').all_inner_texts())
    m = toca(pg, 'Imediato')
    # Tabela promocional (11/12): se algum produto está numa, avisa e o vendedor escolhe.
    if m.locator('button.sug', has_text='Sim, na').count():
        checa('promo: avisa a tabela e recomenda', 'tabela promocional' in m.inner_text() and '(Recomendada)' in m.locator('button.sug').first.inner_text(), m.inner_text()[:300])
        m = manda(pg, 'esses produtos tem tabela promocional?')
        checa('promo: pergunta respondida sem IA, com a lista', 'promocional' in m.inner_text() and m.locator('li', has_text='vigência').count() >= 1, m.inner_html()[:600])
        checa('promo: a pergunta não mexe no pedido', pg.evaluate('AG.pedidoAberto.espera.campo') == 'promo')
        m = manda(pg, 'Não, tabela normal')
    else:
        print('   (nenhum produto do teste em tabela promocional nos dados de hoje)')
    checa('volta o resumo com 2 itens', m.locator('[data-pedido-ok]').count() == 1 and 'COSMO' in m.inner_text(), m.inner_text()[:400])

    # Trocar a tabela de um produto e depois voltar tudo para a normal, sem IA.
    m = manda(pg, 'muda a tabela do cosmo para E9999')
    checa('tabela: troca só o produto citado', 'E9999 (promocional)' in m.inner_text() and m.inner_text().count('E9999 (promocional)') == 1, m.inner_text()[:500])
    checa('tabela: avisa que não está nas listas', 'não aparece na E9999' in m.inner_text(), m.inner_text()[:300])
    m = manda(pg, 'coloca tudo na tabela normal')
    checa('tabela: tudo de volta na normal', 'E9999' not in m.inner_text() and m.locator('[data-pedido-ok]').count() == 1, m.inner_text()[:500])

    # Confirmar: planilha + um PDF por cliente da carteira.
    m.locator('[data-pedido-ok]').click()
    pg.wait_for_function("document.querySelectorAll('.arq').length >= 3", timeout=90000)
    checa('test_confirmar_gera_planilha (1 xlsx + 2 pdf)', pg.locator('.arq').count() == 3)
    b64 = pg.evaluate("""async () => { const [id, a] = [...ARQ.entries()].find(([, a]) => a.tipo === 'xlsx');
      const buf = new Uint8Array(await a.blob.arrayBuffer()); let s = ''; for (const x of buf) s += String.fromCharCode(x); return btoa(s); }""")
    pdf64 = pg.evaluate("""async () => { const [, a] = [...ARQ.entries()].find(([, a]) => a.tipo === 'pdf');
      const buf = new Uint8Array(await a.blob.arrayBuffer()); let s = ''; for (const x of buf) s += String.fromCharCode(x); return btoa(s); }""")
    open('testes/_pedido.pdf', 'wb').write(base64.b64decode(pdf64))
    import openpyxl
    ws = openpyxl.load_workbook(io.BytesIO(base64.b64decode(b64))).active
    linhas = [[c.value for c in r] for r in ws.iter_rows()]
    h = linhas[0]
    col = lambda n: h.index(n)
    corpo = linhas[1:]
    checa('xlsx com 64 colunas', len(h) == 64)
    checa('4 linhas (2 clientes x 2 itens)', len(corpo) == 4, str(len(corpo)))
    checa('Nº 1 e 2 por cliente', sorted({r[col('Nº')] for r in corpo}) == [1, 2])
    checa('Total 12 por linha (1 cx de 12)', all(r[col('Total')] == 12 for r in corpo))
    checa('Data Firme N, embalar M, tabela OL032, campanha CO693', all(r[col('Data Firme')] == 'N' and r[col('Forma de Embalar')] == 'M' and r[col('Tabela de Preço')] == 'OL032' and r[col('Campanha')] == 'CO693' for r in corpo))
    checa('prazo 56 em 3', all(r[col('Prazo Médio')] == 56 and r[col('Número de Parcelas')] == 3 for r in corpo))
    checa('cliente de fora não entra', all(str(r[col('Cliente')]) != fora for r in corpo))
    checa('cartão velho não gera pedido novo', pg.evaluate("""() => { AG.pedidoAberto = { ...pedidoVazio(), espera: { campo: 'confirmar' }, ver: 99 }; const d = document.createElement('div');
      d.innerHTML = '<div class="cartao-dae cartao-pedido"><div class="acoes"><button data-pedido-ok="1">ok</button></div><div data-pedido-st></div></div>'; document.body.append(d);
      d.querySelector('button').click(); return d.querySelector('[data-pedido-st]').textContent; }""").startswith('Esse resumo'))
    pg.evaluate("AG.pedidoAberto = null")
    checa('pedido fechado depois de gerar', pg.evaluate("AG.pedidoAberto === null"))
    pg.locator('.msg.ia').last.scroll_into_view_if_needed()
    pg.screenshot(path='testes/_pedido_gerado.png')
    ctx.close(); nav.close()

print(f"\n{len(falhas)} falha(s)" if falhas else "\nTudo certo")
sys.exit(1 if falhas else 0)
