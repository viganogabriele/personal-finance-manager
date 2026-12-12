/** Legacy fingerprints include optional reporting amounts that do not post to the ledger. */
export function postingFingerprint(fingerprint: string) {
  const values = JSON.parse(fingerprint);
  return values[1] === 'expense' || values[1] === 'income'
    ? JSON.stringify(values.slice(0, 5))
    : fingerprint;
}
