import { initializeApp, deleteApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { backfillMonth } from '../src/lib/firebase/booking-day-backfill';

async function run() {
  const [target, month, mode, ...extra] = process.argv.slice(2);
  const production = target === '--production';
  if ((!production && target !== '--emulator') || extra.length ||
      (mode !== '--dry-run' && mode !== (production ? '--confirm-production' : '--apply'))) {
    throw new Error('Expected --emulator|--production YYYY-MM --dry-run|--apply (production: --confirm-production)');
  }
  if (production) {
    if (process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Unset emulator host for production');
  } else {
    process.env.FIRESTORE_EMULATOR_HOST ??= '127.0.0.1:7003';
    if (!/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST)) {
      throw new Error('Emulator must use loopback');
    }
  }
  const app = initializeApp({ projectId: 'birdman-7e745' });
  try {
    const db = production ? getFirestore(app, 'birdman-db') : getFirestore(app);
    const plan = await backfillMonth(db, month, mode !== '--dry-run');
    console.log(target, month, mode, { missing: plan.length,
      fallbackDocuments: plan.reduce((n, d) => n + d.bookings, 0),
      confirmedGuests: plan.reduce((n, d) => n + d.confirmedGuests, 0) });
    console.table(plan);
  } finally {
    await deleteApp(app);
  }
}

run().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
