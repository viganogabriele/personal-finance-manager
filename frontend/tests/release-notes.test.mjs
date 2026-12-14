import assert from 'node:assert/strict';
import test from 'node:test';

import { releaseNotes } from '../scripts/release-notes-core.mjs';

const merge = (number, title) => `Merge pull request #${number} from viganogabriele/feat/x\x1f${title}\n\nDettagli\x1e`;

test('TestFlight notes list the merged pull requests in Italian', () => {
  const log = merge(97, 'P7-05: Riepilogo della settimana e avvisi') + merge(95, 'P7-02: Una spesa divisa su più categorie')
    + 'Merge branch \'main\' into feat\x1f\x1e' + merge(95, 'P7-02: Una spesa divisa su più categorie');
  assert.equal(releaseNotes(log, { version: '1.1.0' }),
    'Quadra 1.1.0: novità di questa versione\n• P7-05: Riepilogo della settimana e avvisi (#97)\n• P7-02: Una spesa divisa su più categorie (#95)');
  assert.equal(releaseNotes(''), 'Novità di questa versione\n• Correzioni e piccoli miglioramenti.');
});

test('the notes stay within the TestFlight limit', () => {
  const log = Array.from({ length: 200 }, (_, index) => merge(index, `Voce numero ${index} con un titolo abbastanza lungo da riempire`)).join('');
  const notes = releaseNotes(log);
  assert.ok(notes.length <= 4000);
  assert.ok(notes.endsWith('• …e altre modifiche.'));
});
