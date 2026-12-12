import assert from 'node:assert/strict';
import test from 'node:test';

import { palettes } from '../src/ui/theme.ts';

// WCAG 2.1 relative luminance and contrast ratio.
const channel = value => {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const rgb = hex => [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16));
const luminance = hex => {
  const [r, g, b] = rgb(hex).map(channel);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const tint = (fg, bg, alpha) => `#${rgb(fg).map((value, index) => Math.round(value * alpha + rgb(bg)[index] * (1 - alpha))
  .toString(16).padStart(2, '0')).join('')}`;

for (const [name, palette] of Object.entries(palettes)) {
  const surfaces = [palette.bg, palette.surface, palette.surfaceRaised];

  test(`${name}: text colours reach 4.5:1 on every surface (P6-03)`, () => {
    for (const key of ['text', 'textSecondary', 'textMuted', 'positive', 'negative', 'warning']) {
      for (const surface of surfaces) {
        assert.ok(contrast(palette[key], surface) >= 4.5, `${key} ${palette[key]} on ${surface}: ${contrast(palette[key], surface).toFixed(2)}`);
      }
    }
  });

  test(`${name}: status pills (text on its own 14 % tint) reach 4.5:1`, () => {
    for (const key of ['positive', 'negative', 'warning']) {
      for (const surface of surfaces) {
        const background = tint(palette[key], surface, 0.14);
        assert.ok(contrast(palette[key], background) >= 4.5, `${key} on its tint over ${surface}: ${contrast(palette[key], background).toFixed(2)}`);
      }
    }
  });
}
