/**
 * The add card has one field, "Nota o #etichetta": words starting with `#` are the tags, the rest is the note.
 * Tags are stored as plain words separated by a space (without `#`).
 */
const tagWord = /(^|\s)#([^\s#]+)/g;

export function splitNoteAndTags(text: string): { note: string; tag: string } {
  const tags: string[] = [];
  const note = text.replace(tagWord, (_match, _lead, word: string) => {
    if (!tags.includes(word)) tags.push(word);
    return ' ';
  }).replace(/\s+/g, ' ').trim();
  return { note, tag: tags.join(' ') };
}

/** Words of a stored tag: older archives and the 1Money import may separate them with commas or semicolons. */
export function tagWords(tag: string) {
  return tag.split(/[\s,;#]+/).filter(Boolean);
}

/** Tag text stored for a movement: one word per tag, separated by a space. */
export function normalizeTag(tag: string) {
  return [...new Set(tagWords(tag))].join(' ');
}

/** The single field's text for a stored note and tag, e.g. "Cena #famiglia". */
export function joinNoteAndTags(note: string, tag: string) {
  const hashtags = tagWords(tag).map(word => `#${word}`).join(' ');
  return [note.trim(), hashtags].filter(Boolean).join(' ');
}

/**
 * Note and tag to save from the single field. While the field still shows exactly what was loaded, the stored note
 * and tag are kept as they are: a note written elsewhere ("Fattura #12" from 1Money) must not turn into a tag just
 * because the amount or the category of the movement was changed (V2-13 B09).
 */
export function noteAndTagsToSave(text: string, loaded?: { note: string; tag: string }) {
  if (loaded && text === joinNoteAndTags(loaded.note, loaded.tag)) return { note: loaded.note, tag: loaded.tag };
  return splitNoteAndTags(text);
}
