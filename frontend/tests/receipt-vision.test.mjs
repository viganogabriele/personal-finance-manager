import assert from 'node:assert/strict';
import test from 'node:test';

import { readVisionReceipt } from '../src/features/receipts/vision.ts';

const uri = 'file:///cache/scontrino-sintetico.jpeg';
const block = (text, centerY, left = 0.1, confidence = 0.95) =>
  ({ text, centerY, left, confidence, height: 0.025 });

test('ricompone le righe di Vision e passa importi e data al parser esistente', async () => {
  const receipt = await readVisionReceipt({
    async recognizeText(receivedUri) {
      assert.equal(receivedUri, uri);
      return [
        block('23,80', 0.561, 0.8),
        block('5,30', 0.722, 0.8),
        block('Bottega della Cometa', 0.91),
        block('PANE', 0.76),
        block('3,50 A', 0.756, 0.8),
        block('MELE', 0.72),
        block('FORMAGGIO DI PROVA 15,00', 0.68),
        block('TOTALE', 0.56),
        block('03/12/2026', 0.82),
      ];
    },
  }, uri, new AbortController().signal);

  assert.deepEqual(receipt.merchant, { value: 'Bottega della Cometa', confidence: 'high' });
  assert.deepEqual(receipt.date, { value: '2026-12-03', confidence: 'high' });
  assert.deepEqual(receipt.total, { value: 2380, confidence: 'high' });
  assert.deepEqual(receipt.lines.map(line => line.minorUnits), [350, 530, 1500]);
});

test('una lettura incerta conserva la proposta e chiede la verifica', async () => {
  const receipt = await readVisionReceipt({
    async recognizeText() {
      return [
        block('Forno delle Stelle', 0.90),
        block('PANE 3,10', 0.80),
        block('TOTALE 3,10', 0.70, 0.1, 0.60),
      ];
    },
  }, uri, new AbortController().signal);

  assert.deepEqual(receipt.total, { value: 310, confidence: 'low' });
  assert.equal(receipt.lines[0].confidence, 'low');
});

test('il modulo assente consente di continuare con la foto e i campi manuali', async () => {
  assert.equal(await readVisionReceipt(null, uri, new AbortController().signal), undefined);
});

test('un errore nativo o una foto senza testo attivano il percorso di lettura non riuscita', async () => {
  const signal = new AbortController().signal;
  const error = new Error('Foto illeggibile');
  await assert.rejects(readVisionReceipt({
    async recognizeText() { throw error; },
  }, uri, signal), error);
  await assert.rejects(readVisionReceipt({
    async recognizeText() { return [block('   ', 0.90)]; },
  }, uri, signal), /Vision found no receipt text/);
});

test('ignora il risultato precedente quando l’utente chiude o rifà la foto', async () => {
  const controller = new AbortController();
  const reading = readVisionReceipt({
    async recognizeText() { return [block('TOTALE 3,10', 0.80)]; },
  }, uri, controller.signal);
  controller.abort();

  assert.equal(await reading, undefined);
  assert.equal(await readVisionReceipt({
    async recognizeText() { assert.fail('Lettura avviata dopo l’annullamento'); },
  }, uri, controller.signal), undefined);
});

test('i riquadri normalizzati di ML Kit su Android producono lo stesso scontrino di Apple Vision', async () => {
  // Simulates Android ML Kit top-left pixel boxes converted to bottom-left normalized coordinates (1 - centerY / H).
  const W = 1000;
  const H = 2000;
  const mlKitLine = (text, leftPx, topPx, heightPx, confidence = 0.92) => ({
    text,
    confidence,
    left: leftPx / W,
    centerY: 1 - ((topPx + heightPx / 2) / H),
    height: heightPx / H,
  });
  const receipt = await readVisionReceipt({
    async recognizeText() {
      return [
        mlKitLine('Mercato Verde', 100, 180, 48),
        mlKitLine('12/12/2026', 100, 340, 40),
        mlKitLine('FRUTTA', 100, 520, 42),
        mlKitLine('4,20', 780, 522, 42),
        mlKitLine('LATTE', 100, 620, 42),
        mlKitLine('1,80', 780, 622, 42),
        mlKitLine('TOTALE', 100, 800, 50),
        mlKitLine('6,00', 780, 802, 50),
      ];
    },
  }, 'content://media/external/images/media/42', new AbortController().signal);

  assert.deepEqual(receipt.merchant, { value: 'Mercato Verde', confidence: 'high' });
  assert.deepEqual(receipt.date, { value: '2026-12-12', confidence: 'high' });
  assert.deepEqual(receipt.total, { value: 600, confidence: 'high' });
  assert.deepEqual(receipt.lines.map(line => line.minorUnits), [420, 180]);
});
