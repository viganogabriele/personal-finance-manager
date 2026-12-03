import assert from 'node:assert/strict';
import test from 'node:test';

import { parseReceipt } from '../src/features/receipts/parser.ts';

test('riconosce esercente, data, totale e righe di uno scontrino italiano inventato', () => {
  const receipt = parseReceipt(`
    Supermercato Lume
    Via della Luna 12
    DOCUMENTO COMMERCIALE
    28/11/2026 10:37
    PANE INTEGRALE 3,50 A
    MELE ROSSE € 5,30
    FORMAGGIO DI PROVA 15,00
    TOTALE COMPLESSIVO EUR 23,80
    PAGAMENTO ELETTRONICO 23,80
    DI CUI IVA 2,12
  `);
  assert.deepEqual(receipt.merchant, { value: 'Supermercato Lume', confidence: 'high' });
  assert.deepEqual(receipt.date, { value: '2026-11-28', confidence: 'high' });
  assert.deepEqual(receipt.total, { value: 2380, confidence: 'high' });
  assert.deepEqual(receipt.lines, [
    { label: 'PANE INTEGRALE', minorUnits: 350, confidence: 'high' },
    { label: 'MELE ROSSE', minorUnits: 530, confidence: 'high' },
    { label: 'FORMAGGIO DI PROVA', minorUnits: 1500, confidence: 'high' },
  ]);
});

test('accetta uno sconto e un totale sulla riga successiva', () => {
  const receipt = parseReceipt(`Bottega della Cometa
  01-12-26
  CESTO DIMOSTRATIVO 1.250,00
  SCONTO -20,50
  TOTAL:
  EUR 1.229,50`);
  assert.deepEqual(receipt.total, { value: 122950, confidence: 'high' });
  assert.equal(receipt.lines[1].minorUnits, -2050);
  assert.equal(receipt.date.value, '2026-12-01');
});

test('mantiene il totale dichiarato e chiede una verifica quando non coincide con le righe', () => {
  const receipt = parseReceipt(`Bar della Nuvola
  31/02/2026
  CAFFÈ 1,70
  BRIOCHE 2,30
  TOTALE 4,80`);
  assert.deepEqual(receipt.total, { value: 480, confidence: 'low' });
  assert.deepEqual(receipt.date, { value: null, confidence: 'missing' });
});

test('segnala una lettura debole, somme senza totale e foto prive di testo', () => {
  const low = parseReceipt('Forno delle Stelle\n3/12/26\nPANE 3,10\nTOTALE 3,10', 45);
  assert.equal(low.merchant.confidence, 'low');
  assert.equal(low.date.confidence, 'low');
  assert.equal(low.total.confidence, 'low');
  assert.deepEqual(parseReceipt('PANE 3,10').total, { value: 310, confidence: 'low' });
  assert.deepEqual(parseReceipt('').total, { value: null, confidence: 'missing' });
});
