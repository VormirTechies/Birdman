// @vitest-environment node
import { randomUUID } from 'node:crypto';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { expect, it, vi } from 'vitest';
import {
  getBookingSearchCandidateGram,
  makeBookingSearchGrams,
  matchesBookingSearch,
  bookingSearchIndexFields,
  withoutBookingSearchIndex,
} from '../src/lib/firebase/booking-search-index';

it('keeps true name, email and phone substrings as candidates', () => {
  const booking = { visitorName: 'QA தமிழ் 🦜 River 07', email: 'RIVER@example.invalid', phone: '+91-000-0000' };
  const grams = makeBookingSearchGrams(booking);
  for (const term of ['  River 07 ', 'IVER', 'example.in', '00', '91-0', 'தமிழ்', ' 🦜 ', 'A 🦜'.slice(-2)]) {
    expect(matchesBookingSearch(booking, term)).toBe(true);
    expect(grams).toContain(getBookingSearchCandidateGram(term));
  }
  expect(getBookingSearchCandidateGram('r')).toBeNull();
});

it('rejects partial-index false positives and does not join fields', () => {
  const booking = { visitorName: 'Different 07', email: 'mail@example.invalid', phone: null };
  expect(makeBookingSearchGrams(booking)).toContain(getBookingSearchCandidateGram('River 07'));
  expect(matchesBookingSearch(booking, 'River 07')).toBe(false);
  expect(matchesBookingSearch(booking, '07mail')).toBe(false);
});

it('marks oversized inputs unindexable and keeps internal fields out of booking responses', () => {
  expect(bookingSearchIndexFields({ visitorName: 'a'.repeat(1025) })).toEqual({
    bookingSearchGrams: [],
    bookingSearchIndexVersion: null,
  });
  const booking = { visitorName: 'Test Guest' };
  expect(withoutBookingSearchIndex({ ...booking, ...bookingSearchIndexFields(booking) })).toEqual(booking);
});

it.skipIf(process.env.RUN_BOOKING_SEARCH_EMULATOR_TESTS !== 'true')(
  'compares full scans with indexed candidates using only synthetic data',
  async () => {
    vi.stubEnv('FIRESTORE_EMULATOR_HOST', '127.0.0.1:7003');
    const suffix = randomUUID().slice(0, 8);
    const app = initializeApp({ projectId: `demo-booking-search-${suffix}` }, `booking-search-${suffix}`);
    try {
      const db = getFirestore(app);
      const bookings = db.collection('booking-search-fixtures');
      const batch = db.batch();
      for (let i = 1; i <= 32; i++) {
        const booking = {
          visitorName: i === 16 ? 'Different 07' : `Dashboard QA River ${String(i).padStart(2, '0')}`,
          email: `qa-${i}@example.invalid`,
          phone: `00000000${String(i).padStart(2, '0')}`,
        };
        batch.create(bookings.doc(String(i).padStart(2, '0')), {
          ...booking,
          grams: makeBookingSearchGrams(booking),
        });
      }
      await batch.commit();
      const fullScan = await bookings.get();
      for (const term of ['River 07', 'QA-12@EXAMPLE', '0000000021', 'qa', 'not present']) {
        const gram = getBookingSearchCandidateGram(term);
        if (!gram) throw new Error('Fixture must be eligible for indexed search');
        const indexed = await bookings.where('grams', 'array-contains', gram).get();
        const exact = (snapshot: typeof fullScan) => snapshot.docs
          .filter((doc) => matchesBookingSearch(doc.data(), term))
          .map((doc) => doc.id).sort();
        expect(exact(indexed)).toEqual(exact(fullScan));
        if (term === 'River 07') {
          expect(fullScan.size).toBe(32);
          expect(indexed.size).toBe(2);
          expect(exact(indexed)).toEqual(['07']);
        }
        if (term === 'QA-12@EXAMPLE' || term === '0000000021') {
          expect(indexed.size).toBe(1);
        }
        console.info('Booking search prototype:', term, {
          fullScan: fullScan.size, candidates: indexed.size, matches: exact(indexed).length,
        });
      }
    } finally {
      await deleteApp(app);
      vi.unstubAllEnvs();
    }
  },
  30_000,
);
