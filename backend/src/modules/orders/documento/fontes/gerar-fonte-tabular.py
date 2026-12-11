"""Deriva o Inter de ALGARISMOS TABULARES (largura igual) a partir do Inter original (OFL 1.1).

Só remapeia no `cmap` os dígitos 0-9 para os glifos `*.tf` que o próprio Inter já tem (o que o recurso OpenType `tnum`
faria) e troca o nome da família para «Inter Tab». Nenhum desenho é alterado. Existe porque o `pdfmake` aplicando `tnum`
por texto custava ~2 s a mais no pedido de 718 itens (F10e-1, RN-ENV-P6/R-ENV-10).

Uso: python gerar-fonte-tabular.py Inter_400Regular.ttf InterTab_400Regular.ttf
"""
import sys
from fontTools.ttLib import TTFont

origem, destino = sys.argv[1], sys.argv[2]
f = TTFont(origem)
nomes = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"]
for t in f["cmap"].tables:
    if not t.isUnicode():
        continue
    for i, n in enumerate(nomes):
        if ord(str(i)) in t.cmap:
            t.cmap[ord(str(i))] = n + ".tf"
for rec in f["name"].names:
    if rec.nameID in (1, 16):
        rec.string = "Inter Tab"
    elif rec.nameID == 4:
        rec.string = str(rec.toUnicode()).replace("Inter", "Inter Tab", 1)
    elif rec.nameID == 6:
        rec.string = str(rec.toUnicode()).replace("Inter", "InterTab", 1)
    elif rec.nameID in (3,):
        rec.string = "InterTab-derivada-" + str(rec.toUnicode())
f.save(destino)
