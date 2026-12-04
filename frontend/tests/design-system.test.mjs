import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { sourceGroups, sources } from '../src/features/sources/registry.ts';
import { sectionForPath, sections, sidebarSections, tabSections } from '../src/ui/navigation/sections.ts';
import { categoryPalette, color, palettes, withAlpha } from '../src/ui/theme.ts';

const src = fileURLToPath(new URL('../src/', import.meta.url));
const messages = readFileSync(join(src, 'i18n/messages.ts'), 'utf8');
const translated = text => messages.includes(`${JSON.stringify(text)}:`);

function files(directory) {
  return readdirSync(directory).flatMap(name => {
    const path = join(directory, name);
    return statSync(path).isDirectory() ? files(path) : /\.(tsx?|jsx?)$/.test(name) ? [path] : [];
  });
}

test('the phone has four tabs from the sections registry, with the + between the second and the third', () => {
  assert.deepEqual(tabSections.map(section => section.label), ['Categorie', 'Conti', 'Movimenti', 'Analisi']);
  assert.ok(tabSections.every(section => section.tab), 'every tab is a route of app/(tabs)');
});

test('every section has a route, a translated label and one place on desktop', () => {
  const ids = new Set();
  for (const section of sections) {
    assert.ok(!ids.has(section.id), `duplicate ${section.id}`);
    ids.add(section.id);
    assert.ok(translated(section.label), `missing English for ${section.label}`);
    const route = section.tab ? join(src, 'app/(tabs)', section.tab === 'index' ? 'index.tsx' : `${section.tab}.tsx`) : join(src, 'app', `${section.href.slice(1)}.tsx`);
    assert.ok(existsSync(route), `missing route for ${section.id}: ${route}`);
  }
  const desktop = ['main', 'tools', 'footer'].flatMap(group => sidebarSections(group));
  assert.equal(desktop.length, sections.length);
  // A link hidden while empty must have a number that brings it back, and a way in when it is hidden: Da rivedere
  // appears with pending drafts, which also show at the top of Movimenti.
  for (const section of sections.filter(item => item.hideWhenEmpty)) {
    assert.ok(section.badge, `${section.id} hides when empty but has no badge`);
    assert.notEqual(section.desktop.group, 'main', `${section.id}: a main section never disappears`);
  }
  assert.equal(sectionForPath('/')?.id, 'categories');
  assert.equal(sectionForPath('/account')?.id, 'accounts');
  assert.equal(sectionForPath('/reimbursements')?.id, 'commitments');
  assert.equal(sectionForPath('/movement'), undefined, 'the add card belongs to no section');
});

test('the add menu lists every source once, translated, with a route unless it is coming soon', () => {
  assert.equal(new Set(sources.map(source => source.id)).size, sources.length);
  for (const source of sources) {
    assert.ok(translated(source.label) && translated(source.hint), `missing English for ${source.label}`);
    assert.ok(source.soon || source.route, `${source.id} needs a route`);
    assert.ok(sourceGroups.some(group => group.id === source.group));
    if (source.route) assert.ok(existsSync(join(src, 'app', `${source.route.pathname.slice(1)}.tsx`)), `missing route ${source.route.pathname}`);
  }
  for (const group of sourceGroups) assert.ok(translated(group.label));
  assert.equal(sources[0].id, 'expense', 'a tap on + adds an expense');
});

test('screens and shared components take colours from the theme, never written by hand', () => {
  const offenders = [];
  for (const path of [...files(join(src, 'app')), ...files(join(src, 'components'))]) {
    readFileSync(path, 'utf8').split('\n').forEach((line, index) => {
      if (/#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(line)) offenders.push(`${path.slice(src.length)}:${index + 1}`);
    });
  }
  assert.deepEqual(offenders, []);
});

test('the palette keeps one meaning per colour and readable text', () => {
  const luminance = hex => {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a, b) => {
    const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
  };
  for (const [name, palette] of Object.entries(palettes)) {
    for (const token of ['text', 'textSecondary', 'positive', 'negative', 'warning', 'accent']) {
      for (const background of ['surface', 'bg', 'surfaceRaised']) {
        const ratio = contrast(palette[token], palette[background]);
        assert.ok(ratio >= 4.5, `${name}: ${token} on ${background} is ${ratio.toFixed(2)}`);
      }
    }
    assert.ok(contrast(palette.onAccent, palette.accent) >= 4.5, `${name}: onAccent`);
    assert.ok(contrast(palette.onAccent, palette.accentTo) >= 4.5, `${name}: onAccent on the gradient end`);
    assert.ok(contrast(palette.onSelected, palette.selected) >= 4.5, `${name}: onSelected`);
    assert.ok(contrast(palette.textMuted, palette.surface) >= 3, `${name}: textMuted`);
  }
  assert.equal(color, palettes.dark, 'Node and the static Web render use the dark palette');
  assert.notEqual(color.accent, color.positive);
  assert.equal(categoryPalette.length, 10);
  assert.ok(!categoryPalette.includes(color.positive) && !categoryPalette.includes(color.negative));
  assert.equal(withAlpha('#A99BFF', 0.5), '#A99BFF80');
});
