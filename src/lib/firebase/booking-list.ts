import { NextRequest, NextResponse } from 'next/server';
import type { Query } from 'firebase-admin/firestore';
import { indiaCalendarDate } from '@/lib/firebase/booking-capacity';
import { withoutBookingSearchIndex } from '@/lib/firebase/booking-search-index';
import type { BookingHistoryRow } from '@/lib/booking-history-row';

// Include fields used by shared filters and sort logic even when not sent to the UI.
const HISTORY_FIELDS = [
  'visitorName', 'visitor_name', 'phone', 'email', 'adults', 'children',
  'bookingDate', 'booking_date', 'bookingTime', 'booking_time', 'visited', 'status',
  'numberOfGuests', 'createdAt', 'visitor.id', 'visitor.isVip',
] as const;

function historyRow(id: string, data: Record<string, unknown>): BookingHistoryRow {
  const visitor = data.visitor as { id?: unknown; isVip?: unknown } | null | undefined;
  const stringOr = (value: unknown, fallback: string) => typeof value === 'string' ? value : fallback;
  return {
    id,
    visitorName: stringOr(data.visitor_name ?? data.visitorName, ''),
    phone: stringOr(data.phone, ''),
    email: typeof data.email === 'string' ? data.email : null,
    adults: typeof data.adults === 'number' ? data.adults : 1,
    children: typeof data.children === 'number' ? data.children : 0,
    bookingDate: stringOr(data.booking_date ?? data.bookingDate, ''),
    bookingTime: stringOr(data.booking_time ?? data.bookingTime, '00:00'),
    visited: data.visited === true,
    isVip: visitor?.isVip === true,
    visitorId: typeof visitor?.id === 'string' ? visitor.id : undefined,
  };
}

function serializeValue(value: unknown): unknown {
  if (
    value &&
    typeof value === 'object' &&
    'toDate' in value &&
    typeof (value as { toDate?: unknown }).toDate === 'function'
  ) {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(serializeValue);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, nestedValue]) => [key, serializeValue(nestedValue)])
    );
  }
  return value;
}

export async function getBookingList(request: NextRequest, mode: 'shared' | 'history') {
  const isHistory = mode === 'history';
  const endpoint = isHistory ? '/api/admin/bookings/history' : '/api/bookings';
  const project = (query: Query) => isHistory ? query.select(...HISTORY_FIELDS) : query;
  const resultRow = (id: string, data: Record<string, unknown>) => isHistory
    ? historyRow(id, data)
    : serializeValue({ id, ...withoutBookingSearchIndex(data) });
  try {
    const [{ requireAdmin }, { getAdminDb }] = await Promise.all([
      import('@/lib/require-admin'),
      import('@/lib/firebase/admin'),
    ]);
    const authResult = await requireAdmin(request);
    if (!authResult.user) return authResult.response;

    const searchParams = request.nextUrl.searchParams;
    const status = searchParams.get('status') as 'confirmed' | 'cancelled' | 'completed' | null;
    const date = searchParams.get('date');
    const minDate = searchParams.get('minDate');
    const search = searchParams.get('search');
    const sort = searchParams.get('sort') as 'checklist' | null;
    const visitedParam = searchParams.get('visited');
    const visitedFilter = searchParams.get('visitedFilter') as
      | 'visited'
      | 'not-visited'
      | 'yet-to-visit'
      | null;
    const sortBy = searchParams.get('sortBy') as 'name' | 'email' | 'date' | 'guestCount' | null;
    const sortDir = searchParams.get('sortDir') as 'asc' | 'desc' | null;
    const limit = parseInt(searchParams.get('limit') || '50');
    const page = parseInt(searchParams.get('page') || '1');
    const offset = searchParams.has('offset')
      ? parseInt(searchParams.get('offset') || '0')
      : (page - 1) * limit;

    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      return NextResponse.json({ success: false, error: 'Limit must be between 1 and 100' }, { status: 400 });
    }
    if (!Number.isInteger(page) || page < 1) {
      return NextResponse.json({ success: false, error: 'Page must be a positive integer' }, { status: 400 });
    }
    if (!Number.isInteger(offset) || offset < 0) {
      return NextResponse.json({ success: false, error: 'Offset must be non-negative' }, { status: 400 });
    }
    if (status && !['confirmed', 'cancelled', 'completed'].includes(status)) {
      return NextResponse.json(
        { success: false, error: 'Invalid status. Must be: confirmed, cancelled, or completed' },
        { status: 400 }
      );
    }
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return NextResponse.json(
        { success: false, error: 'Invalid date format. Use YYYY-MM-DD' },
        { status: 400 }
      );
    }
    if (visitedParam && !['true', 'false'].includes(visitedParam)) {
      return NextResponse.json({ success: false, error: 'Visited must be true or false' }, { status: 400 });
    }

    const today = indiaCalendarDate(new Date());
    const searchLower = search?.trim().toLowerCase();
    const database = getAdminDb();
    let query: Query = database.collection('bookings');
    let hasBookingDateRange = false;

    // Replaced full bookings scan with Firestore-side filters where possible.
    if (status) query = query.where('status', '==', status);
    if (date) {
      query = query.where('bookingDate', '==', date);
    } else if (minDate) {
      query = query.where('bookingDate', '>=', minDate);
      hasBookingDateRange = true;
    }
    if (visitedParam) {
      query = query.where('visited', '==', visitedParam === 'true');
    }
    if (visitedFilter === 'visited') {
      query = query.where('visited', '==', true);
    } else if (visitedFilter === 'not-visited') {
      query = query.where('visited', '==', false).where('bookingDate', '<', today);
      hasBookingDateRange = true;
    } else if (visitedFilter === 'yet-to-visit') {
      query = query.where('visited', '==', false).where('bookingDate', '>=', today);
      hasBookingDateRange = true;
    }

    const hasSearch = Boolean(searchLower);
    const usesInMemoryOnlySort =
      sort === 'checklist' || sortBy === 'name' || sortBy === 'email' || sortBy === 'guestCount';
    const defaultCreatedAtSort = !sort && !sortBy;
    const canPageInFirestore =
      !hasSearch &&
      !usesInMemoryOnlySort &&
      !(defaultCreatedAtSort && hasBookingDateRange) &&
      !(date && minDate);

    const countQuery = query;

    if (canPageInFirestore) {
      if (sortBy === 'date') {
        const direction = sortDir === 'asc' ? 'asc' : 'desc';
        query = query.orderBy('bookingDate', direction).orderBy('bookingTime', direction);
      } else {
        query = query.orderBy('createdAt', 'desc');
      }

      const countSnapshot = await countQuery.count().get();
      const total = countSnapshot.data().count;
      console.log('[FIRESTORE READ]', `GET ${endpoint}:count`, 'docs:', total);

      const snapshot = await project(query.offset(offset).limit(limit)).get();
      console.log('[FIRESTORE READ]', `GET ${endpoint}`, 'docs:', snapshot.size);

      return NextResponse.json({
        success: true,
        bookings: snapshot.docs.map((doc) => resultRow(doc.id, doc.data())),
        total,
        pagination: {
          limit,
          offset,
          page,
          count: snapshot.size,
        },
      });
    }

    const snapshot = await project(query).get();
    console.log('[FIRESTORE READ]', `GET ${endpoint}`, 'docs:', snapshot.size);

    let bookings: Array<Record<string, unknown> & { id: string }> = snapshot.docs.map((doc) => ({
      id: doc.id,
      ...withoutBookingSearchIndex(doc.data()),
      ...(isHistory ? { id: doc.id } : {}),
    }));

    bookings = bookings.filter((booking) => {
      const bookingStatus = String(booking.status ?? '');
      const bookingDate = String(booking.bookingDate ?? '');
      const visited = booking.visited === true;

      if (status && bookingStatus !== status) return false;
      if (date && bookingDate !== date) return false;
      if (minDate && bookingDate < minDate) return false;
      if (visitedParam && visited !== (visitedParam === 'true')) return false;
      if (visitedFilter === 'visited' && !visited) return false;
      if (visitedFilter === 'not-visited' && (visited || bookingDate >= today)) return false;
      if (visitedFilter === 'yet-to-visit' && (visited || bookingDate < today)) return false;

      if (searchLower) {
        // TODO: Replace reduced-set in-memory search with indexed normalized fields:
        // visitorNameLowercase, phoneNormalized, emailLowercase, bookingNumberString.
        const searchable = [booking.visitorName, booking.email, booking.phone].map((value) =>
          String(value ?? '').toLowerCase()
        );
        if (!searchable.some((value) => value.includes(searchLower))) return false;
      }

      return true;
    });

    const direction = sortDir === 'asc' ? 1 : -1;
    const compareText = (left: unknown, right: unknown) =>
      String(left ?? '').localeCompare(String(right ?? ''));
    const toMillis = (value: unknown) => {
      if (
        value &&
        typeof value === 'object' &&
        'toMillis' in value &&
        typeof (value as { toMillis?: unknown }).toMillis === 'function'
      ) {
        return (value as { toMillis: () => number }).toMillis();
      }
      if (value instanceof Date) return value.getTime();
      if (typeof value === 'string') return Date.parse(value) || 0;
      return 0;
    };

    bookings.sort((left, right) => {
      if (sort === 'checklist') {
        const visitedDifference = Number(left.visited === true) - Number(right.visited === true);
        return visitedDifference || compareText(left.visitorName, right.visitorName);
      }
      if (sortBy === 'name') return direction * compareText(left.visitorName, right.visitorName);
      if (sortBy === 'email') return direction * compareText(left.email, right.email);
      if (sortBy === 'guestCount') {
        return direction * (Number(left.numberOfGuests ?? 0) - Number(right.numberOfGuests ?? 0));
      }
      if (sortBy === 'date') {
        const dateDifference = compareText(left.bookingDate, right.bookingDate);
        return direction * (dateDifference || compareText(left.bookingTime, right.bookingTime));
      }

      return toMillis(right.createdAt) - toMillis(left.createdAt);
    });

    const total = bookings.length;
    const paginatedBookings = bookings.slice(offset, offset + limit).map((booking) => isHistory ? historyRow(booking.id, booking) : serializeValue(booking));

    return NextResponse.json({
      success: true,
      bookings: paginatedBookings,
      total,
      pagination: {
        limit,
        offset,
        page,
        count: paginatedBookings.length,
      },
    });
  } catch (error) {
    console.error(`[${endpoint}] GET failed`, error instanceof Error
      ? { name: error.name, message: error.message }
      : error);
    return NextResponse.json(
      {
        success: false,
        error: 'Failed to fetch bookings',
        code: 'BOOKINGS_FETCH_ERROR',
      },
      { status: 500 }
    );
  }
}
