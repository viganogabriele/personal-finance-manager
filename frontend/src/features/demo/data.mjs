export function demoCsv() {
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
  const add = (days, type, from, to, amount, currency, note) => {
    const date = new Date(now);
    date.setDate(now.getDate() - days);
    rows.push(`"${format(date)}","${type}","${from}","${to}","${amount}","${currency}","${amount}","${currency}","","${note}"`);
  };
  add(75, 'Entrata', 'Conto Corrente', 'Saldo iniziale', '5000.00', 'EUR', 'Risparmi iniziali');
  add(74, 'Trasferimento', 'Conto Corrente', 'Carta', '4000.00', 'EUR', 'Ricarica carta');
  add(73, 'Trasferimento', 'Conto Corrente', 'Contanti', '1500.00', 'EUR', 'Prelievo');
  add(40, 'Spesa', 'Carta', 'Ristoranti', '90.00', 'EUR', 'Cena per amici');
  add(37, 'Entrata', 'Conto Corrente', 'Rimborsi', '90.00', 'EUR', 'Rimborso cena');
  add(30, 'Spesa', 'Carta', 'Viaggi', '240.00', 'EUR', 'Volo per Luca');
  add(24, 'Entrata', 'Contanti', 'Rimborsi', '240.00', 'EUR', 'Rimborso volo');
  add(20, 'Spesa', 'Carta', 'Tecnologia', '800.00', 'EUR', 'Telefono condiviso');
  add(12, 'Entrata', 'Conto Corrente', 'Rimborsi', '300.00', 'EUR', 'Quota telefono');
  add(6, 'Spesa', 'Carta', 'Viaggi', '120.00', 'EUR', 'Weekend con Luca');
  add(10, 'Entrata', 'Dollari', 'Freelance', '500.00', 'USD', 'Lavoro freelance');
  add(4, 'Spesa', 'Dollari', 'Svago', '35.00', 'USD', 'Libri');
  return '﻿' + rows.join('\n') + '\n';

}
