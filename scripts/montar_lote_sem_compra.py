# -*- coding: utf-8 -*-
"""Monta o lote de "Clientes sem compra" que o CMS PASS mostra ao vendedor.

Entra a planilha que a gestão comercial manda (uma linha por líder × marca,
colunas da tabela justificativa_lote_cliente) e sai data/sem-compra/lote.json.
No caminho, o lote passa pelo filtro da casa, porque a fonte deles não vê
tudo o que nós vemos:

  1. sai o líder que comprou no semestre em QUALQUER loja do grupo e em
     qualquer marca: faturado pela data da nota ou carteira pela prev. fat.
     (Detalhada). O grupo vem da STATUS CLIENTES (agrupamento do EBM) mais o
     COD. COMER da própria Detalhada;
  2. sai o líder com pedido no Repasses desde o início do semestre (não
     cancelado), em qualquer loja do grupo. Depois de montado, a tela
     continua conferindo os pedidos a cada abertura (campo "g" do cartão);
  3. sai o líder que a própria planilha mostra comprando no semestre.
     Devolução não é compra: semestre negativo vira 0 na tela.

Quem fica leva o status do cadastro no EBM (ativo, inativo ou fora do
agrupamento). As respostas NÃO moram aqui: ficam em
data/sem-compra/respostas.json, só de inserção, e remontar o lote não as toca.

Uso:
  python -I -X utf8 scripts/montar_lote_sem_compra.py LOTE.xlsx "STATUS CLIENTES.xlsx"
         [--lancar AAAA-MM-DD] [--saidos ARQUIVO.xlsx]

--lancar grava a data do lançamento: é dela que contam os 3 dias corridos
do prazo, e só com ela o vendedor passa a ver a tela. Sem --lancar, um
lote já lançado mantém a data que tinha.
"""
import argparse
import collections
import datetime as dt
import json
import os
import re
import sys

import openpyxl

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(RAIZ, "data")
SAIDA = os.path.join(DATA, "sem-compra", "lote.json")
SEMESTRES = ["1S25", "2S25", "1S26", "2S26"]

# As chaves são as do contrato com a gestão comercial: não renomear.
MOTIVOS = [
    {"chave": "fechou",   "rotulo": "Fechou",       "dica": "encerrou, faliu, mudou de ramo, dono faleceu", "exige_obs": False},
    {"chave": "inad",     "rotulo": "Inadimplente", "dica": "bloqueado no crédito",                         "exige_obs": False},
    {"chave": "estoque",  "rotulo": "Estoque alto", "dica": "ainda tem mercadoria",                         "exige_obs": False},
    {"chave": "reativar", "rotulo": "Vou reativar", "dica": "vou voltar a vender",                          "exige_obs": False},
    {"chave": "outro",    "rotulo": "Outro",        "dica": "explique na observação",                       "exige_obs": True},
]


def inicio_do_semestre(periodo):
    m = re.fullmatch(r"([12])S(\d\d)", periodo)
    if not m:
        sys.exit(f"Período estranho no lote: {periodo!r} (esperava algo como 2S26)")
    return dt.date(2000 + int(m.group(2)), 1 if m.group(1) == "1" else 7, 1)


def ler_lote(caminho):
    ws = openpyxl.load_workbook(caminho, read_only=True, data_only=True).worksheets[0]
    linhas = list(ws.iter_rows(values_only=True))
    i_cab = next(i for i, r in enumerate(linhas) if r and r[0] == "lote_id")
    cab = [str(c or "").strip() for c in linhas[i_cab]]
    saida = []
    for r in linhas[i_cab + 1:]:
        if not r or not r[0]:
            continue
        d = dict(zip(cab, r))
        saida.append(d)
    return saida


def ler_status(caminho):
    """Agrupamento do EBM: o líder abre cada grupo em negrito."""
    ws = openpyxl.load_workbook(caminho).worksheets[0]
    lojas, g = [], -1
    for r in ws.iter_rows(min_row=2):
        if r[0].value is None:
            continue
        if r[0].font.bold:
            g += 1
        lojas.append({"g": g, "cod": str(r[0].value).strip(),
                      "ativo": str(r[6].value or "").strip().lower()})
    return lojas


def inteiro(v):
    try:
        return int(round(float(v)))
    except (TypeError, ValueError):
        return 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("lote")
    ap.add_argument("status")
    ap.add_argument("--lancar")
    ap.add_argument("--saidos")
    a = ap.parse_args()

    lote = ler_lote(a.lote)
    if not lote:
        sys.exit("A planilha do lote veio vazia.")
    lote_id = str(lote[0]["lote_id"]).strip()
    periodo = lote_id.split("-")[0]
    ini = inicio_do_semestre(periodo)
    ini_dia = (ini - dt.date(1970, 1, 1)).days
    ini_iso = ini.isoformat()

    # ── grupos do EBM ──
    status = ler_status(a.status)
    grupo_de = {x["cod"]: x["g"] for x in status}
    membros = collections.defaultdict(set)
    for x in status:
        membros[x["g"]].add(x["cod"])
    ativo_de = {x["cod"]: x["ativo"] for x in status}

    # ── Detalhada: faturado e carteira no semestre, por loja ──
    with open(os.path.join(DATA, "detalhada.json"), encoding="utf-8") as f:
        det = json.load(f)
    dic = det["dic"]
    cli = [c[0] for c in dic["cli"]]
    comer = dic.get("comer") or []
    fat, cart = collections.Counter(), collections.Counter()
    comer_de = {}
    for r in det["l"]:
        c = cli[r[1]]
        if len(r) > 15 and r[15] is not None and comer:
            comer_de[c] = comer[r[15]]
        if r[12] and r[13] and r[13] >= ini_dia:
            fat[c] += r[12]
        if r[11] and r[10] and r[10] >= ini_dia:
            cart[c] += r[11]
    filhos_comer = collections.defaultdict(set)
    for c, cm in comer_de.items():
        filhos_comer[cm].add(c)

    # ── Repasses: pedidos não cancelados e a base de vendas do Chris ──
    rep = collections.Counter()
    with open(os.path.join(DATA, "pedidos.json"), encoding="utf-8") as f:
        for p in json.load(f):
            if p.get("status") == "Cancelado":
                continue
            if str(p.get("createdAt") or "") >= ini_iso:
                rep[str(p.get("clienteCodigo") or "").strip()] += inteiro((p.get("totals") or {}).get("units"))
    try:
        with open(os.path.join(DATA, "repasses_historico.json"), encoding="utf-8") as f:
            for l in json.load(f).get("linhas", []):
                if str(l.get("data") or "") >= ini_iso:
                    rep[str(l.get("cod") or "").strip()] += inteiro(l.get("pares"))
    except FileNotFoundError:
        pass

    # ── por líder ──
    por_lider = collections.defaultdict(list)
    for d in lote:
        por_lider[str(d["lider_cod"]).strip()].append(d)

    clientes, saidos = [], []
    vendedores = {}
    for lider, cartoes in por_lider.items():
        grupo = {lider} | filhos_comer.get(lider, set())
        if lider in grupo_de:
            grupo |= membros[grupo_de[lider]]
        compra_lider = fat[lider] + cart[lider]
        compra_filial = sum(fat[c] + cart[c] for c in grupo - {lider})
        repasse = sum(rep[c] for c in grupo)
        compra_planilha = max(inteiro(d.get("pares_" + periodo.lower())) for d in cartoes)
        motivos_saida = []
        if compra_lider > 0:
            motivos_saida.append(f"comprou {compra_lider} pares no próprio código "
                                 f"({fat[lider]} faturados, {cart[lider]} em carteira)")
        if compra_filial > 0:
            motivos_saida.append(f"comprou {compra_filial} pares por outra loja do grupo")
        if repasse > 0:
            motivos_saida.append(f"tem {repasse} pares no Repasses desde {ini.strftime('%d/%m')}")
        if compra_planilha > 0:
            motivos_saida.append(f"a própria planilha mostra {compra_planilha} pares no {periodo}")
        d0 = cartoes[0]
        if motivos_saida:
            saidos.append({"vendedor": d0.get("vendedor_nome") or d0["vendedor_cod"],
                           "lider_cod": lider, "fantasia": d0.get("fantasia"),
                           "marcas": ", ".join(sorted({str(d["marca"]) for d in cartoes})),
                           "motivo": "; ".join(motivos_saida)})
            continue

        a_ebm = ativo_de.get(lider)
        ebm = "fora" if a_ebm is None else ("ativo" if a_ebm == "sim" else "inativo")
        for d in cartoes:
            pares = [max(0, inteiro(d.get("pares_" + s.lower()))) for s in SEMESTRES]
            faixa = "12+" if str(d.get("faixa")).strip() == "12+" else "semestre"
            ult = None
            if faixa == "semestre":
                # a da planilha vale se for compra de verdade e fora do semestre atual
                m = re.match(r"\s*(\dS\d\d)\D+(-?\d+)", str(d.get("ultima_compra") or ""))
                if m and m.group(1) != periodo and int(m.group(2)) > 0:
                    ult = [m.group(1), int(m.group(2))]
                else:
                    for s, p in reversed(list(zip(SEMESTRES, pares))):
                        if s != periodo and p > 0:
                            ult = [s, p]
                            break
            fant = str(d.get("fantasia") or "").strip()
            razao = str(d.get("razao_social") or "").strip()
            vcod = str(d["vendedor_cod"]).strip()
            vendedores[vcod] = str(d.get("vendedor_nome") or vcod).strip()
            clientes.append({
                "v": vcod, "l": lider, "m": str(d["marca"]).strip(),
                "f": fant or razao, "r": razao if razao and razao != fant else "",
                "c": str(d.get("cidade_uf") or "").strip(),
                "fx": faixa, "ult": ult, "p": pares, "ebm": ebm,
                # as outras lojas do grupo: a tela tira o cliente sozinha
                # quando qualquer uma delas entra no Repasses depois daqui
                "g": sorted(grupo - {lider}),
            })

    clientes.sort(key=lambda c: (c["v"], c["f"], c["m"]))

    anterior = {}
    if os.path.exists(SAIDA):
        with open(SAIDA, encoding="utf-8") as f:
            anterior = json.load(f)
    lancado = anterior.get("lancadoEm") if anterior.get("id") == lote_id else None
    if a.lancar:
        lancado = dt.date.fromisoformat(a.lancar).isoformat()
    # 3 dias CORRIDOS depois do lançamento, até o fim do dia (horário de Brasília)
    prazo = None
    if lancado:
        prazo = (dt.date.fromisoformat(lancado[:10]) + dt.timedelta(days=3)).isoformat() + "T23:59:59-03:00"

    saida = {
        "id": lote_id, "periodo": periodo, "semestres": SEMESTRES,
        "lancadoEm": lancado, "prazoEm": prazo,
        "geradoEm": dt.datetime.now().astimezone().isoformat(timespec="seconds"),
        "fonte": os.path.basename(a.lote),
        "motivos": MOTIVOS, "vendedores": vendedores, "clientes": clientes,
    }
    os.makedirs(os.path.dirname(SAIDA), exist_ok=True)
    with open(SAIDA, "w", encoding="utf-8") as f:
        json.dump(saida, f, ensure_ascii=False, separators=(",", ":"))
        f.write("\n")
    resp = os.path.join(DATA, "sem-compra", "respostas.json")
    if not os.path.exists(resp):
        with open(resp, "w", encoding="utf-8") as f:
            f.write("[]\n")

    if a.saidos:
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = "SAIRAM DO LOTE"
        ws.append(["Vendedor", "lider_cod", "Fantasia", "Marcas", "Por que saiu"])
        for s in sorted(saidos, key=lambda s: (s["vendedor"], s["fantasia"] or "")):
            ws.append([s["vendedor"], s["lider_cod"], s["fantasia"], s["marcas"], s["motivo"]])
        for col, larg in zip("ABCDE", (32, 12, 34, 10, 90)):
            ws.column_dimensions[col].width = larg
        for c in ws[1]:
            c.font = openpyxl.styles.Font(bold=True)
        ws.freeze_panes = "A2"
        ws.auto_filter.ref = ws.dimensions
        wb.save(a.saidos)

    lideres = len({c["l"] for c in clientes})
    print(f"lote {lote_id}: {len(por_lider)} líderes na planilha, {len(saidos)} saíram, "
          f"ficam {lideres} líderes em {len(clientes)} cartões")
    print("status EBM (por cartão):", dict(collections.Counter(c["ebm"] for c in clientes)))
    print("por vendedor:", dict(collections.Counter(vendedores[c["v"]] for c in clientes)))
    print("lançado em:", lancado or "ainda não (só a CMS e o ambiente local veem)")


if __name__ == "__main__":
    main()
