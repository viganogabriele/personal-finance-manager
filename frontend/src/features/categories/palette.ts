import { categoryPalette, categoryPalettes, legacyCategoryPalette } from '../../ui/theme.ts';

/**
 * Category colours (DESIGN.md → Palette categorie, decision D7). A category stores one of the ten tints of the dark
 * palette; each theme shows the tint at the same position of its own palette, so the light theme gets the darker one.
 */
export const categoryColors = categoryPalettes.dark;

const position = (hex: string) => {
  const value = hex.toUpperCase();
  const dark = categoryPalettes.dark.indexOf(value);
  if (dark >= 0) return dark;
  const light = categoryPalettes.light.indexOf(value);
  return light >= 0 ? light : (legacyCategoryPalette as readonly string[]).indexOf(value);
};

/** The value to store: a tint of either palette becomes the dark one; any other colour is kept as it is. */
export function canonicalCategoryColor(hex: string) {
  const index = position(hex);
  return index >= 0 ? categoryColors[index] : hex.toUpperCase();
}

/** The colour to paint in the current theme. */
export function displayCategoryColor(hex: string) {
  const index = position(hex);
  return index >= 0 ? categoryPalette[index] : hex;
}

/** The tint for a new category: the one used least among its siblings, first in palette order on a tie. */
export function nextCategoryColor(used: readonly (string | null | undefined)[]) {
  const counts = categoryColors.map(tint => used.filter(value => value && canonicalCategoryColor(value) === tint).length);
  return categoryColors[counts.indexOf(Math.min(...counts))];
}
