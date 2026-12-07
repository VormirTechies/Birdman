import { NextRequest, NextResponse } from 'next/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const { collection, requireAdmin } = vi.hoisted(() => ({ collection: vi.fn(), requireAdmin: vi.fn() }));
vi.mock('@/lib/firebase/admin', () => ({ getAdminDb: () => ({ collection }) }));
vi.mock('@/lib/require-admin', () => ({ requireAdmin }));
import { GET } from './route';

const request = (query = '') => new NextRequest(`http://localhost/api/admin/bookings/dashboard${query}`);
const date = '2026-12-06';
function doc(id: string) {
  return { id, get: () => date, data: () => ({ bookingDate: date, visitorName: id }) };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.setSystemTime(new Date('2026-12-05T06:00:00Z'));
  requireAdmin.mockResolvedValue({ user: { uid: 'test-admin' } });
});
afterEach(() => vi.useRealTimers());

it('keeps the Dashboard endpoint private and rejects invalid filters before querying', async () => {
  requireAdmin.mockResolvedValueOnce({ user: null, response: NextResponse.json({}, { status: 403 }) });
  expect((await GET(request())).status).toBe(403);
  expect((await GET(request('?date=2026-02-31'))).status).toBe(400);
  expect((await GET(request('?cursor=invalid'))).status).toBe(400);
  expect(collection).not.toHaveBeenCalled();
});

it('limits reads to six and uses date and document ID as the cursor without a lookup', async () => {
  const query = {
    where: vi.fn().mockReturnThis(), orderBy: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(),
    startAfter: vi.fn().mockReturnThis(), get: vi.fn(),
  };
  collection.mockReturnValue(query);
  query.get.mockResolvedValueOnce({ size: 6, docs: ['a', 'b', 'c', 'd', 'e', 'f'].map(doc) })
    .mockResolvedValueOnce({ size: 1, docs: [doc('f')] });

  const res = await GET(request());
  const first = await res.json();
  expect(res.headers.get('cache-control')).toBe('private, no-store');
  expect(query.where).toHaveBeenCalledWith('status', '==', 'confirmed');
  expect(query.where).toHaveBeenCalledWith('bookingDate', '>=', '2026-12-05');
  expect(query.orderBy).toHaveBeenNthCalledWith(1, 'bookingDate', 'asc');
  expect(query.orderBy).toHaveBeenCalledTimes(2);
  expect(first.bookings.map((row: { id: string }) => row.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
  expect(first.total).toBeUndefined();

  const second = await (await GET(request(`?date=${date}&cursor=${first.nextCursor}`))).json();
  expect(query.where).toHaveBeenCalledWith('bookingDate', '==', date);
  expect(query.startAfter).toHaveBeenCalledOnce();
  expect(query.startAfter).toHaveBeenCalledWith(date, 'e');
  expect(query.limit.mock.calls).toEqual([[6], [6]]);
  expect(query.get).toHaveBeenCalledTimes(2);
  expect(second.bookings).toEqual([{ id: 'f', bookingDate: date, visitorName: 'f' }]);
  expect(second.nextCursor).toBeNull();
});
