#!/usr/bin/env node
// Prints the TestFlight notes in Italian (P3-05). Usage, from frontend/:
//   node scripts/release-notes.mjs [since] [version]
// `since` defaults to the last tag v*; without tags, the last 30 merges.
import { execFileSync } from 'node:child_process';

import { releaseNotes } from './release-notes-core.mjs';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
let since = process.argv[2];
if (!since) {
  try {
    since = git('describe', '--tags', '--abbrev=0', '--match', 'v*');
  } catch {
    since = '';
  }
}
const range = since ? [`${since}..HEAD`] : ['-30'];
const log = git('log', '--merges', '--first-parent', '--pretty=%s%x1f%b%x1e', ...range);
process.stdout.write(`${releaseNotes(log, { version: process.argv[3] ?? '' })}\n`);
