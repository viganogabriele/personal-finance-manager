export const sampleArchive = {
  accounts: [
    { id: 'cash', currency: 'EUR', name: 'Conto prova', type: 'asset', archived: false },
    { id: 'foreign', currency: 'USD', name: 'Dollari prova', type: 'asset', archived: false },
  ],
  categories: [{ id: 'shopping', name: 'Spesa prova', type: 'expense' }],
  movements: [],
  drafts: [{
    id: 'draft', source: 'wallet', externalId: 'wallet-sample',
    details: { date: '2026-07-01', amount: { minorUnits: 2400, currency: 'EUR' }, accountId: 'cash',
      merchant: 'Esercente di prova', category: '', note: '' },
    movementId: null,
  }],
};

export const expense = (id, minorUnits = 2400) => ({
  id, type: 'expense', accountId: 'cash', amount: { minorUnits, currency: 'EUR' },
  date: '2026-07-01', categoryId: 'shopping',
});

export const transfer = (minorUnits = 1000, destination = 1200) => ({
  id: 'transfer', type: 'transfer', date: '2026-07-02', fromAccountId: 'cash', toAccountId: 'foreign',
  fromAmount: { currency: 'EUR', minorUnits }, toAmount: { currency: 'USD', minorUnits: destination },
});
