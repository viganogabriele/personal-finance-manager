/**
 * Synthetic 1Money export for the demo profile and the local screenshots: three years of an invented, ordinary life
 * (salary, rent, bills, groceries, holidays, a freelance job paid in dollars, savings and investments), always
 * ending today so every chart has history. Deterministic: the same day gives the same file.
 */
export function demoCsv(asOf = new Date()) {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const between = (low, high) => low + random() * (high - low);
  const pick = list => list[Math.floor(random() * list.length)];
  const rows = ['"DATA","TIPOLOGIA","DAL CONTO","AL CONTO/ALLA CATEGORIA","IMPORTO","VALUTA","IMPORTO 2","VALUTA 2","TAG","NOTE"'];
  const now = new Date(asOf);
  now.setHours(12, 0, 0, 0);
  const format = date => `${String(date.getDate()).padStart(2, '0')}.${String(date.getMonth() + 1).padStart(2, '0')}.${date.getFullYear()}`;
  const day = back => {
    const date = new Date(now);
    date.setDate(now.getDate() - back);
    return date;
  };
  const push = (date, type, from, to, amount, currency = 'EUR', note = '', tag = '', amount2 = amount, currency2 = currency) => {
    rows.push(`"${format(date)}","${type}","${from}","${to}","${Number(amount).toFixed(2)}","${currency}","${Number(amount2).toFixed(2)}","${currency2}","${tag}","${note}"`);
  };

  const years = 3;
  const start = years * 365 + 20;
  // Opening balances, the day before the history starts.
  push(day(start + 1), 'Entrata', 'Conto Corrente', 'Saldo iniziale', 6200, 'EUR', 'Saldo di partenza');
  push(day(start + 1), 'Entrata', 'Contanti', 'Saldo iniziale', 300, 'EUR', 'Saldo di partenza');
  push(day(start + 1), 'Entrata', 'Risparmi', 'Saldo iniziale', 3500, 'EUR', 'Saldo di partenza');
  push(day(start + 1), 'Entrata', 'Dollari', 'Saldo iniziale', 300, 'USD', 'Saldo di partenza');

  let cardMonth = 0;
  let cardPrevious = 600;
  for (let back = start; back >= 0; back--) {
    const date = day(back);
    const dom = date.getDate();
    const month = date.getMonth();
    const yearIndex = years - Math.floor(back / 365);
    const weekday = date.getDay();
    const expense = (account, category, low, high, note = '', tag = '') => {
      const amount = between(low, high);
      push(date, 'Spesa', account, category, amount, 'EUR', note, tag);
      if (account === 'Carta') cardMonth += amount;
    };

    if (dom === 1) {
      cardPrevious = cardMonth || cardPrevious;
      cardMonth = 0;
      push(date, 'Spesa', 'Conto Corrente', 'Casa', 750 + 25 * yearIndex, 'EUR', 'Affitto');
      push(date, 'Spesa', 'Carta', 'Sport', 39, 'EUR', 'Palestra');
      cardMonth += 39;
    }
    // The card is topped up with what it spent last month, rounded up.
    if (dom === 2) push(date, 'Trasferimento', 'Conto Corrente', 'Carta', Math.ceil(cardPrevious / 50) * 50 + 50, 'EUR', 'Ricarica carta');
    if (dom === 3) push(date, 'Trasferimento', 'Conto Corrente', 'Risparmi', 250 + 50 * yearIndex, 'EUR', 'Risparmio del mese');
    if (dom === 4) push(date, 'Trasferimento', 'Conto Corrente', 'ETF Mondo', 150, 'EUR', 'Piano di accumulo');
    if (dom === 8) expense('Carta', 'Abbonamenti', 10.99, 10.99, 'Musica');
    if (dom === 12) expense('Carta', 'Abbonamenti', 12.99, 12.99, 'Video');
    if (dom === 18) expense('Carta', 'Abbonamenti', 2.99, 2.99, 'Cloud');
    if (dom === 10) push(date, 'Spesa', 'Conto Corrente', 'Bollette', between(45, 80) * (month < 2 || month > 9 ? 1.25 : 1), 'EUR', 'Luce');
    if (dom === 20 && month % 2 === 0) push(date, 'Spesa', 'Conto Corrente', 'Bollette', between(30, 70) * (month < 3 || month > 9 ? 2.2 : 1), 'EUR', 'Gas');
    if (dom === 22) push(date, 'Spesa', 'Conto Corrente', 'Bollette', 26.9, 'EUR', 'Internet');
    if (dom === 15) push(date, 'Trasferimento', 'Conto Corrente', 'Contanti', pick([180, 220, 260]), 'EUR', 'Prelievo');
    if (dom === 27) push(date, 'Entrata', 'Conto Corrente', 'Stipendio', 2900 + 110 * yearIndex, 'EUR', 'Stipendio');
    if (dom === 16 && month === 11) push(date, 'Entrata', 'Conto Corrente', 'Stipendio', 2900 + 110 * yearIndex, 'EUR', 'Tredicesima');
    if (dom === 15 && month % 3 === 2) push(date, 'Entrata', 'Risparmi', 'Interessi', between(12, 19), 'EUR', 'Interessi trimestrali');
    if (dom === 6 && month % 4 === 1) push(date, 'Spesa', 'Conto Corrente', 'Salute', between(60, 140), 'EUR', 'Dentista');
    if (dom === 14 && month % 3 === 0) push(date, 'Entrata', 'Dollari', 'Freelance', between(150, 400), 'USD', 'Lavoro freelance');
    if (dom === 21 && month % 3 === 1) push(date, 'Spesa', 'Dollari', 'Tecnologia', between(20, 80), 'USD', 'Software');
    if (dom === 9 && month === 3) push(date, 'Spesa', 'Conto Corrente', 'Auto', between(380, 520), 'EUR', 'Assicurazione auto');

    // Everyday spending.
    if (weekday === 6 || weekday === 3) expense(random() < 0.75 ? 'Carta' : 'Contanti', 'Spesa alimentare', 22, 95);
    if (random() < 0.16) expense('Carta', 'Ristoranti', 18, 65, pick(['', '', 'Pizza', 'Sushi', 'Cena fuori']));
    if (random() < 0.35 && weekday > 0 && weekday < 6) push(date, 'Spesa', 'Contanti', 'Bar e caffè', between(1.2, 6), 'EUR');
    if (random() < 0.22) expense(random() < 0.5 ? 'Carta' : 'Contanti', 'Trasporti', 1.9, 22, pick(['', 'Metro', 'Treno', 'Taxi']));
    if (random() < 0.09) expense('Carta', 'Auto', 45, 75, 'Benzina');
    if (random() < 0.12) expense('Carta', 'Svago', 8, 55, pick(['', 'Cinema', 'Concerto', 'Libri', 'Museo']));
    if (random() < (month === 0 || month === 6 ? 0.12 : 0.04)) expense('Carta', 'Abbigliamento', 20, 120);
    if (random() < 0.04) expense('Carta', 'Casa', 12, 90, pick(['', 'Detersivi', 'Arredamento', 'Ferramenta']));
    if (random() < 0.025) expense('Contanti', 'Salute', 6, 35, 'Farmacia');
    if (random() < 0.012) expense('Carta', 'Tecnologia', 25, 260);
    if (month === 11 && dom > 5 && dom < 24 && random() < 0.3) expense('Carta', 'Regali', 15, 80, 'Regali di Natale');
    if (month === 7 && dom === 8) expense('Carta', 'Viaggi', 380, 820, 'Vacanze estive');
    if (month === 7 && dom > 8 && dom < 20 && random() < 0.5) expense('Carta', 'Viaggi', 25, 90, 'Vacanze', 'vacanza');
    if ((month === 3 || month === 9) && dom === 17) expense('Carta', 'Viaggi', 120, 320, 'Weekend fuori', 'viaggi');
  }

  // The ETF gets monthly contributions. The bond and fixed-term deposit each have one purchase.
  push(day(start - 40), 'Trasferimento', 'Risparmi', 'Buono fruttifero', 2000, 'EUR', 'Acquisto buono');
  push(day(290), 'Trasferimento', 'Risparmi', 'Deposito vincolato', 3000, 'EUR', 'Apertura deposito');
  push(day(75), 'Trasferimento', 'Conto Corrente', 'Dollari', 180, 'EUR', 'Cambio per il viaggio', 'viaggi', 194.4, 'USD');
  push(day(420), 'Trasferimento', 'Conto Corrente', 'Carta viaggio', 200, 'EUR', 'Ricarica prima del viaggio');
  push(day(405), 'Spesa', 'Carta viaggio', 'Viaggi', 152.5, 'EUR', 'Fine settimana a Praga', 'viaggi');
  push(day(390), 'Trasferimento', 'Carta viaggio', 'Conto Corrente', 47.5, 'EUR', 'Chiusura carta viaggio');
  push(day(395), 'Spesa', 'Carta', 'Bagagli', 65, 'EUR', 'Zaino da viaggio', 'viaggi');

  // Shared expenses and their reimbursements, plus activity in the current month even on the first day.
  const add = (days, type, from, to, amount, currency, note, tag) => push(day(days), type, from, to, amount, currency, note, tag);
  add(40, 'Spesa', 'Carta', 'Ristoranti', 90, 'EUR', 'Cena per amici', 'amici');
  add(37, 'Entrata', 'Conto Corrente', 'Rimborsi', 90, 'EUR', 'Rimborso cena');
  add(30, 'Spesa', 'Carta', 'Viaggi', 240, 'EUR', 'Volo per Luca', 'viaggi');
  add(24, 'Entrata', 'Contanti', 'Rimborsi', 240, 'EUR', 'Rimborso volo');
  add(20, 'Spesa', 'Carta', 'Tecnologia', 800, 'EUR', 'Telefono condiviso');
  add(12, 'Entrata', 'Conto Corrente', 'Rimborsi', 300, 'EUR', 'Quota telefono');
  add(6, 'Spesa', 'Carta', 'Viaggi', 120, 'EUR', 'Weekend con Luca', 'viaggi');
  add(0, 'Spesa', 'Carta', 'Ristoranti', 76, 'EUR', 'Brunch con Giulia', 'amici');
  add(0, 'Spesa', 'Contanti', 'Spesa alimentare', 6.8, 'EUR', 'Pane e focaccia');
  add(0, 'Entrata', 'Risparmi', 'Interessi', 18.4, 'EUR', 'Interessi del deposito');
  add(10, 'Entrata', 'Dollari', 'Freelance', 500, 'USD', 'Lavoro freelance');
  add(4, 'Spesa', 'Dollari', 'Svago', 35, 'USD', 'Libri');
  push(day(0), 'Spesa', 'Conto Corrente', 'Auto', 45, 'EUR', 'Bollo scooter', 'auto');
  push(day(2), 'Spesa', 'Carta', 'Spesa alimentare', 28.6, 'EUR', 'Spesa al mercato', 'spesa');
  return '﻿' + rows.join('\n') + '\n';
}
