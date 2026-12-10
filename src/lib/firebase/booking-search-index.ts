// Do not query these fields in the live search until historical coverage is verified.
export const BOOKING_SEARCH_INDEX_VERSION = 1;
const MAX_SEARCHABLE_CODE_UNITS = 1024;
const fields = ['visitorName', 'email', 'phone'] as const;
type SearchableBooking = Partial<Record<(typeof fields)[number], unknown>>;

function textFields(booking: SearchableBooking) {
  return fields.map((field) => String(booking[field] ?? '').toLowerCase());
}

export function matchesBookingSearch(booking: SearchableBooking, query: string) {
  const needle = query.trim().toLowerCase();
  return textFields(booking).some((value) => value.includes(needle));
}

// Encode UTF-16 code units so even a gram ending in half a surrogate pair
// survives Firestore's UTF-8 string encoding without changing JS includes().
function encodeGram(value: string) {
  return Buffer.from(value, 'utf16le').toString('hex');
}

export function makeBookingSearchGrams(booking: SearchableBooking) {
  const grams = new Set<string>();
  for (const value of textFields(booking)) {
    for (const size of [2, 3]) {
      for (let i = 0; i + size <= value.length; i++) {
        grams.add(encodeGram(value.slice(i, i + size)));
      }
    }
  }
  return [...grams];
}

export function bookingSearchIndexFields(booking: SearchableBooking) {
  const indexable = textFields(booking).every((value) => value.length <= MAX_SEARCHABLE_CODE_UNITS);
  return {
    bookingSearchGrams: indexable ? makeBookingSearchGrams(booking) : [],
    bookingSearchIndexVersion: indexable ? BOOKING_SEARCH_INDEX_VERSION : null,
  };
}

export function withoutBookingSearchIndex(data: Record<string, unknown>) {
  const result = { ...data };
  delete result.bookingSearchGrams;
  delete result.bookingSearchIndexVersion;
  return result;
}

export function getBookingSearchCandidateGram(query: string) {
  const needle = query.trim().toLowerCase();
  if (needle.length < 2) return null;
  if (needle.length === 2) return encodeGram(needle);

  // Prefer digit-heavy grams for phone numbers and numbered email handles;
  // a generic email domain suffix often matches many unrelated bookings.
  let gram = '';
  let bestScore = -1;
  for (let i = 0; i + 3 <= needle.length; i++) {
    const part = needle.slice(i, i + 3);
    const score = (part.match(/[0-9]/g) ?? []).length;
    if (score >= bestScore) {
      gram = part;
      bestScore = score;
    }
  }
  return encodeGram(gram);
}
