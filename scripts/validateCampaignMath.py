#!/usr/bin/env python3
"""Verifica con Decimal resultados reales previamente obtenidos mediante SELECT.
No abre conexiones ni escribe en bases de datos. Uso: python3 scripts/validateCampaignMath.py
"""
import json
from collections import defaultdict
from datetime import date, timedelta
from decimal import Decimal
from pathlib import Path

path = Path('reports/campaign-validation-real.json')
data = json.loads(path.read_text())
D = lambda value: Decimal(str(value))
TOLERANCE = Decimal('0.000001')
checks = []

def check(label, expected, actual):
    expected, actual = D(expected), D(actual)
    if abs(expected - actual) > TOLERANCE:
        raise AssertionError(f'{label}: esperado {expected}, recibido {actual}')
    checks.append(label)

def days(first, last):
    current, end = date.fromisoformat(first), date.fromisoformat(last)
    while current <= end:
        yield current
        current += timedelta(days=1)

net_by_day = defaultdict(lambda: [Decimal(0), Decimal(0)])
for row in data['independentDaily']:
    sign = -1 if row['returned'] else 1
    units = D(row['absolute_units'] if row['returned'] else row['signed_units'])
    amount = D(row['absolute_amount'] if row['returned'] else row['signed_amount'])
    key = (row['store'] or 'SIN-EQUIVALENCIA', date.fromisoformat(row['date']))
    net_by_day[key][0] += sign * units
    net_by_day[key][1] += sign * amount

m = data['result']['combined']['metrics']
for kind, metric in [('units', 'Units'), ('amount', 'Amount')]:
    gross = sum((D(r[f'signed_{kind}']) for r in data['independent'] if not r['returned']), Decimal(0))
    returns = sum((D(r[f'absolute_{kind}']) for r in data['independent'] if r['returned']), Decimal(0))
    check(f'Bruto {kind}', gross, m[f'gross{metric}'])
    check(f'Devoluciones {kind}', returns, m[f'returned{metric}'])
    check(f'Neto {kind}', gross - returns, m[f'net{metric}'])

results = data['result']['campaigns']
stores = sorted({store for store, day in net_by_day})
for result in results:
    current_days = list(days(result['dateFrom'], result['dateTo']))
    for metric, idx in [('netUnits', 0), ('netAmount', 1)]:
        observed = sum((net_by_day[(store, day)][idx] for store in stores for day in current_days), Decimal(0))
        check(f"Campaña {result['id']} observado {metric}", observed, result['metrics'][metric])
        history = result['comparison']
        if history['method'] != 'weekday_four_weeks':
            raise AssertionError('Esta validación requiere el método de cuatro semanas.')
        hist_days = list(days(history['dateFrom'], history['dateTo']))
        baseline = sum((sum((net_by_day[(store, hd)][idx] for hd in hist_days if hd.weekday() == day.weekday()), Decimal(0)) / 4 for store in stores for day in current_days), Decimal(0))
        check(f"Campaña {result['id']} histórico {metric}", baseline, history['metrics'][metric])

all_current_days = sorted({day for result in results for day in days(result['dateFrom'], result['dateTo'])})
for metric, idx in [('netUnits', 0), ('netAmount', 1)]:
    expected = Decimal(0)
    for current_day in all_current_days:
        eligible = [r for r in results if date.fromisoformat(r['dateFrom']) <= current_day <= date.fromisoformat(r['dateTo'])]
        for store in stores:
            bases = []
            for result in eligible:
                h = result['comparison']
                matching = [hd for hd in days(h['dateFrom'], h['dateTo']) if hd.weekday() == current_day.weekday()]
                bases.append(sum((net_by_day[(store, hd)][idx] for hd in matching), Decimal(0)) / 4)
            expected += sum(bases, Decimal(0)) / len(bases)
    check(f'Histórico conjunto sin duplicación {metric}', expected, data['result']['combined']['comparison']['metrics'][metric])

restricted = data['restricted']
own_stores = {r['branchSapId'] for r in restricted['combined']['stores']}
assert len(own_stores) == 1
own = next(iter(own_stores))
assert all(r['branchSapId'] == own for r in restricted['combined']['detail'])
assert all(r['branchSapId'] == own for r in restricted['combined']['comparison']['stores'])
checks.append('Privacidad de tiendas en resultado y exportación')
summary = {'checksPassed': len(checks), 'checks': checks, 'decimalTolerance': str(TOLERANCE), 'readonlySource': data['readonly'], 'campaignsPersisted': data['campaignsPersisted'], 'queryIndexes': data['indexes']}
Path('reports/campaign-validation-python.json').write_text(json.dumps(summary, indent=2, ensure_ascii=False) + '\n')
print(json.dumps(summary, indent=2, ensure_ascii=False))
