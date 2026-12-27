// @vitest-environment node
import { expect, it, vi } from 'vitest';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { backfillMonth } from './booking-day-backfill';
import { getFirestoreMonthlyBookingStats } from './calendar';

const holder = vi.hoisted(() => ({ db: null as unknown as Firestore }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/firebase/admin', () => ({ getAdminDb: () => holder.db }));

it.skipIf(process.env.RUN_BACKFILL_TESTS !== 'true')('preserves monthly availability and eliminates fallback reads', async () => {
  vi.stubEnv('FIRESTORE_EMULATOR_HOST', '127.0.0.1:17143');
  const app = initializeApp({ projectId: 'demo-bm-' + Date.now() }, 'backfill');
  const db = holder.db = getFirestore(app);
  const log = vi.spyOn(console, 'log');
  try {
    const existing = db.doc('bookingDays/2027-01-08');
    await existing.create({ confirmedGuests: 7, notificationFullRevision: 4 });
    const bookings = db.collection('bookings');
    const batch = db.batch();
    for (let i = 0; i < 100; i++) {
      batch.create(bookings.doc(), { bookingDate: '2027-01-01', status: 'confirmed', numberOfGuests: 1 });
    }
    batch.create(bookings.doc(), { bookingDate: '2027-01-02', status: 'confirmed', adults: 2, children: 1 });
    batch.create(bookings.doc(), { bookingDate: '2027-01-03', status: 'cancelled', numberOfGuests: 6 });
    await batch.commit();
    const before = await getFirestoreMonthlyBookingStats(2027, 1);
    expect(log).toHaveBeenCalledWith('[calendar.monthly]', expect.objectContaining({ fallbackDocuments: 102 }));
    const preview = await backfillMonth(db, '2027-01');
    expect(preview).toHaveLength(30);
    expect((await db.collection('bookingDays').get()).size).toBe(1);
    expect(await backfillMonth(db, '2027-01', true)).toEqual(preview);
    expect((await existing.get()).data()).toEqual({ confirmedGuests: 7, notificationFullRevision: 4 });
    expect(await backfillMonth(db, '2027-01', true)).toEqual([]);
    const after = await getFirestoreMonthlyBookingStats(2027, 1);
    expect(after).toEqual(before);
    expect(after.slice(0, 4).map(day => day.bookingCount)).toEqual([100, 3, 0, 0]);
    expect(log).toHaveBeenCalledWith('[calendar.monthly]', expect.objectContaining({ fallbackDocuments: 0, fallbackQueries: 0 }));
    await bookings.add({ bookingDate: '2027-03-31', status: 'confirmed', numberOfGuests: -1 });
    await expect(backfillMonth(db, '2027-03', true)).rejects.toThrow('Invalid guest count');
    expect((await db.collection('bookingDays').get()).size).toBe(31);
  } finally {
    log.mockRestore();
    await deleteApp(app);
    vi.unstubAllEnvs();
  }
}, 45000);
