// Writes a synthetic 1Money-style CSV with dates relative to today, for screenshots and manual checks.
// Usage: node scripts/demo-data.mjs > /tmp/quadra-demo.csv   (fake data only, never real exports)
const categories = [['Spesa alimentare', [18, 95]], ['Ristoranti', [12, 60]], ['Trasporti', [2, 40]], ['Casa', [30, 120]],
  ['Bollette', [40, 110]], ['Svago', [8, 50]], ['Salute', [10, 70]], ['Abbigliamento', [20, 90]], ['Abbonamenti', [5, 18]]];
let seed = 7;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const rows = ['"DATA","TIPOLOGIA","DAL CONTO","AL CONTO/ALLA CATEGORIA","IMPORTO","VALUTA","IMPORTO 2","VALUTA 2","TAG","NOTE"'];
const now = new Date();
const format = date => `${String(date.getDate()).padStart(2, '0')}.${String(date.getMonth() + 1).padStart(2, '0')}.${date.getFullYear()}`;
for (let back = 75; back >= 0; back--) {
  const date = new Date(now);
  date.setDate(now.getDate() - back);
  if (date.getDate() === 27) rows.push(`"${format(date)}","Entrata","Conto Corrente","Stipendio","2150.00","EUR","2150.00","EUR","",""`);
  if (date.getDate() === 1) rows.push(`"${format(date)}","Trasferimento","Conto Corrente","Risparmi","300.00","EUR","300.00","EUR","",""`);
  for (let index = Math.floor(random() * 3); index > 0; index--) {
    const [category, [low, high]] = categories[Math.floor(random() * categories.length)];
    const amount = (low + random() * (high - low)).toFixed(2);
    rows.push(`"${format(date)}","Spesa","${random() < 0.7 ? 'Carta' : 'Contanti'}","${category}","${amount}","EUR","${amount}","EUR","",""`);
  }
}
process.stdout.write('﻿' + rows.join('\n') + '\n');
