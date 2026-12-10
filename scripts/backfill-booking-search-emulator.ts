import { deleteApp, initializeApp } from 'firebase-admin/app';
import { FieldPath, getFirestore } from 'firebase-admin/firestore';
import { bookingSearchIndexFields } from '../src/lib/firebase/booking-search-index';

const emulatorHost = '127.0.0.1:7003';
const projectId = 'birdman-7e745';

async function main() {
  const args = process.argv.slice(2);
  if (args.length > 1 || args.some((arg) => arg !== '--apply')) {
    throw new Error('Usage: tsx scripts/backfill-booking-search-emulator.ts [--apply]');
  }
  const apply = args.includes('--apply');
  if (process.env.FIRESTORE_EMULATOR_HOST && process.env.FIRESTORE_EMULATOR_HOST !== emulatorHost) {
    throw new Error('Only the local Firestore emulator at 127.0.0.1:7003 is supported.');
  }
  process.env.FIRESTORE_EMULATOR_HOST = emulatorHost;
  const probe = await fetch(`http://${emulatorHost}/`, { signal: AbortSignal.timeout(3000) });
  if (!probe.ok || (await probe.text()).trim() !== 'Ok') throw new Error('Local Firestore emulator not available.');

  const app = initializeApp({ projectId });
  try {
    const db = getFirestore(app);
    const query = db.collection('bookings').orderBy(FieldPath.documentId()).limit(100)
      .select('visitorName', 'email', 'phone', 'bookingSearchGrams', 'bookingSearchIndexVersion');
    const stats = { scanned: 0, current: 0, missingOrStale: 0, unindexable: 0, written: 0 };
    let after: string | undefined;

    for (;;) {
      const page = await (after ? query.startAfter(after) : query).get();
      if (page.empty) break;
      const batch = db.batch();
      let writes = 0;
      for (const doc of page.docs) {
        stats.scanned += 1;
        const fields = bookingSearchIndexFields(doc.data());
        if (fields.bookingSearchIndexVersion === null) {
          stats.unindexable += 1;
          continue;
        }
        const existing: unknown = doc.get('bookingSearchGrams');
        if (doc.get('bookingSearchIndexVersion') === fields.bookingSearchIndexVersion &&
          Array.isArray(existing) && existing.length === fields.bookingSearchGrams.length &&
          existing.every((gram, i) => gram === fields.bookingSearchGrams[i])) {
          stats.current += 1;
          continue;
        }
        stats.missingOrStale += 1;
        if (apply) {
          // Reject the batch if a scanned booking changes before commit. A rerun
          // safely skips documents already updated by earlier batches.
          batch.update(doc.ref, fields, { lastUpdateTime: doc.updateTime });
          writes += 1;
        }
      }
      if (writes > 0) {
        await batch.commit();
        stats.written += writes;
      }
      after = page.docs.at(-1)?.id;
      if (!after || page.size < 100) break;
    }
    console.log(JSON.stringify({ target: emulatorHost, database: '(default)', mode: apply ? 'apply' : 'dry-run', ...stats }));
    if (stats.unindexable) process.exitCode = 2;
  } finally {
    await deleteApp(app);
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Booking search backfill failed.');
  process.exitCode = 1;
});
