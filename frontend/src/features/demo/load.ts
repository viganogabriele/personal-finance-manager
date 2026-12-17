import { CryptoDigestAlgorithm, digestStringAsync } from 'expo-crypto';
import { parseAccountingDate } from '@/domain/ledger/accounting-date';
import { getArchiveForProfile, withTemporaryArchive } from '@/features/local-ledger/database';
import { today } from '@/features/local-ledger/presentation';
import { runSyncOperation } from '@/features/sync/automatic';
import { demoCsv } from './data.mjs';
import { setProfile } from './profile';
import { demoMemberId, demoSpaceId, seedDemo } from './seed';
import { readDemoStatus, withDemoLock, writeDemoStatus } from './status';
import { demoVersion } from './version';

export function enterDemo() {
  return openDemo(false);
}

export function loadDemo() {
  return openDemo(true);
}

function openDemo(reset: boolean) {
  return runSyncOperation(() => withDemoLock(async () => {
    if (reset || await readDemoStatus() !== demoVersion) {
      const archive = await getArchiveForProfile('demo');
      if (!archive) throw new Error('Demo archive unavailable');
      const date = parseAccountingDate(today());
      const text = demoCsv(new Date(`${date}T12:00:00`)).replace(/^\uFEFF/, '');
      const id = await digestStringAsync(CryptoDigestAlgorithm.SHA256, text);
      // A failure while generating the new data leaves the previous demo intact.
      const backup = await withTemporaryArchive(async temporary => {
        await seedDemo(temporary, date, { id, name: 'demo-1money.csv', text });
        return temporary.exportBackup();
      });
      await archive.restoreBackup(backup);
      // The demo space has no server: the link only says which member this device is, so new movements record it.
      await archive.saveSpaceLink({ spaceId: demoSpaceId, memberId: demoMemberId, origin: null, token: null, memberKey: null,
        state: { revision: 0, base: null, attempt: null } });
      await writeDemoStatus(demoVersion);
    }
    setProfile('demo');
  }));
}
