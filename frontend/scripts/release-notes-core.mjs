/**
 * P3-05 · TestFlight "What to Test" in Italian, from the pull requests merged since the last release. Each merge commit
 * of GitHub is "Merge pull request #N from …" followed by the PR title: the title becomes one line of the notes.
 */
export const testFlightLimit = 4000;

/** `log` is `git log --merges --pretty=%s%x1f%b%x1e`: one record per merge, subject and body separated by U+001F. */
export function releaseNotes(log, { version = '', limit = testFlightLimit } = {}) {
  const items = [];
  for (const record of log.split('\x1e')) {
    const [subject = '', body = ''] = record.split('\x1f');
    const match = /^Merge pull request #(\d+) from /.exec(subject.trim());
    if (!match) continue;
    const title = body.trim().split('\n')[0]?.trim();
    if (!title) continue;
    const line = `• ${title} (#${match[1]})`;
    if (!items.includes(line)) items.push(line);
  }
  const header = version ? `Quadra ${version}: novità di questa versione` : 'Novità di questa versione';
  if (!items.length) return `${header}\n• Correzioni e piccoli miglioramenti.`;
  let text = `${header}\n${items.join('\n')}`;
  if (text.length > limit) {
    const kept = [];
    for (const item of items) {
      if (`${header}\n${[...kept, item].join('\n')}\n• …e altre modifiche.`.length > limit) break;
      kept.push(item);
    }
    text = `${header}\n${kept.join('\n')}\n• …e altre modifiche.`;
  }
  return text;
}
