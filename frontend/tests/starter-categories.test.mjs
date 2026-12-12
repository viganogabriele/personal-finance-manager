import assert from 'node:assert/strict';
import test from 'node:test';

import { categoryAppearance } from '../src/features/categories/appearance.ts';
import { defaultStarterKeys, needsStarterCategories, starterCategories } from '../src/features/categories/starter.ts';

test('every starter category gets its own icon from the name, in Italian and English', () => {
  for (const item of starterCategories) {
    for (const language of ['it', 'en']) {
      const { icon } = categoryAppearance(item.names[language], item.type);
      if (item.key === 'other-income') assert.equal(icon, 'money');
      else assert.notEqual(icon, 'other', `${item.names[language]} has no icon`);
    }
  }
});

test('starter names are unique per kind and language, and the defaults cover both kinds', () => {
  for (const language of ['it', 'en']) for (const type of ['expense', 'income']) {
    const names = starterCategories.filter(item => item.type === type).map(item => item.names[language]);
    assert.equal(new Set(names).size, names.length);
  }
  const chosen = defaultStarterKeys();
  assert.ok(starterCategories.some(item => item.type === 'income' && chosen.has(item.key)));
  assert.ok(starterCategories.filter(item => item.type === 'expense' && chosen.has(item.key)).length >= 6);
});

test('the starter list is offered only to an archive with accounts and no categories', () => {
  assert.equal(needsStarterCategories({ accounts: [], categories: [] }), false);
  assert.equal(needsStarterCategories({ accounts: [{}], categories: [] }), true);
  assert.equal(needsStarterCategories({ accounts: [{}], categories: [{ archived: 1 }] }), false);
});
