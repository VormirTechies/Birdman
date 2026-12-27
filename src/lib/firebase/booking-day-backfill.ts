import { FieldValue, type Firestore } from 'firebase-admin/firestore';

function count(value: unknown, date: string) {
  if (typeof value !== 'number' && !(typeof value === 'string' && /^\d+$/.test(value))) {
    throw new Error(`Invalid guest count on ${date}`);
  }
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 0) throw new Error(`Invalid guest count on ${date}`);
  return n;
}

export async function backfillMonth(db: Firestore, month: string, apply = false) {
  if (!/^20\d\d-(0[1-9]|1[0-2])$/.test(month)) throw new Error('Expected YYYY-MM');
  const [year, m] = month.split('-').map(Number);
  const days = new Date(Date.UTC(year, m, 0)).getUTCDate();
  const refs = Array.from({ length: days }, (_, i) =>
    db.collection('bookingDays').doc(`${month}-${String(i + 1).padStart(2, '0')}`));

  // Read a consistent snapshot. An apply always recalculates, never replays a preview.
  return db.runTransaction(async tx => {
    const missing = (await tx.getAll(...refs)).filter(doc => !doc.exists).map(doc => doc.id);
    const plan = new Map(missing.map(date => [date, { date, confirmedGuests: 0, bookings: 0 }]));
    for (let i = 0; i < missing.length; i += 30) {
      const rows = await tx.get(db.collection('bookings')
        .where('bookingDate', 'in', missing.slice(i, i + 30))
        .select('bookingDate', 'status', 'numberOfGuests', 'number_of_guests', 'adults', 'children'));
      for (const doc of rows.docs) {
        const data = doc.data();
        const date = data.bookingDate;
        const day = plan.get(date);
        if (!day) throw new Error('Unexpected booking date');
        day.bookings++;
        if (data.status !== 'confirmed') continue;
        const guests = data.numberOfGuests != null ? count(data.numberOfGuests, date)
          : count(data.adults ?? 0, date) + count(data.children ?? 0, date);
        // Calendar falls back to adults + children; booking mutations also accept legacy totals.
        if (!guests || (data.numberOfGuests == null && data.number_of_guests != null &&
            count(data.number_of_guests, date) !== guests)) {
          throw new Error(`Ambiguous confirmed guest count on ${date}; review before backfill`);
        }
        day.confirmedGuests = count(day.confirmedGuests + guests, date);
      }
    }
    if (apply) {
      for (const { date, confirmedGuests } of plan.values()) {
        tx.create(db.collection('bookingDays').doc(date), {
          confirmedGuests, updatedAt: FieldValue.serverTimestamp(),
        });
      }
    }
    return [...plan.values()];
  }, apply ? { readOnly: false } : { readOnly: true });
}
