import { FieldPath } from 'firebase-admin/firestore';
import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase/admin';
import { indiaCalendarDate } from '@/lib/firebase/booking-capacity';
import { requireAdmin } from '@/lib/require-admin';

const PAGE_SIZE = 5;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const NO_STORE = { 'Cache-Control': 'private, no-store' };

function isDate(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE_PATTERN.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function decodeCursor(value: string) {
  if (value.length > 2200 || !/^[\w-]+$/.test(value)) return null;
  try {
    const decoded: unknown = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
    if (!Array.isArray(decoded) || decoded.length !== 2) return null;
    const [date, id] = decoded;
    if (!isDate(date) || typeof id !== 'string' || !id || Buffer.byteLength(id) > 1500 || /[/\u0000-\u001f]/.test(id) || id === '.' || id === '..') return null;
    return { date, id };
  } catch {
    return null;
  }
}

export async function GET(request: NextRequest) {
  const auth = await requireAdmin(request);
  if (!auth.user) return auth.response;

  const date = request.nextUrl.searchParams.get('date');
  const cursorParam = request.nextUrl.searchParams.get('cursor');
  const today = indiaCalendarDate(new Date());
  const cursor = cursorParam === null ? null : decodeCursor(cursorParam);
  if ((date !== null && !isDate(date)) || (cursorParam !== null && !cursor) ||
      (cursor && (date ? cursor.date !== date : cursor.date < today))) {
    return NextResponse.json({ success: false, error: 'Invalid date or booking cursor.' }, { status: 400, headers: NO_STORE });
  }

  try {
    let query = getAdminDb().collection('bookings')
      .where('status', '==', 'confirmed')
      .where('bookingDate', date ? '==' : '>=', date ?? today)
      .orderBy('bookingDate', 'asc').orderBy(FieldPath.documentId(), 'asc');
    if (cursor) query = query.startAfter(cursor.date, cursor.id);

    const snapshot = await query.select(
      'visitorName', 'visitor_name', 'phone', 'email', 'bookingDate', 'adults', 'children', 'visitor.id', 'visitor.isVip',
    ).limit(PAGE_SIZE + 1).get();
    console.log('[FIRESTORE READ] GET /api/admin/bookings/dashboard', 'docs:', snapshot.size);
    const page = snapshot.docs.slice(0, PAGE_SIZE);
    const last = page.at(-1);
    const nextCursor = snapshot.size > PAGE_SIZE && last
      ? Buffer.from(JSON.stringify([last.get('bookingDate'), last.id])).toString('base64url')
      : null;
    return NextResponse.json({
      success: true,
      bookings: page.map((doc) => ({ ...doc.data(), id: doc.id })),
      nextCursor,
    }, { headers: NO_STORE });
  } catch (error) {
    console.error('[Dashboard bookings] Fetch failed:', error);
    return NextResponse.json({ success: false, error: 'Unable to load Dashboard bookings.' }, { status: 500, headers: NO_STORE });
  }
}
