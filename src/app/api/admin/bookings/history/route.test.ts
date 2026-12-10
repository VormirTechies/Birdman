// @vitest-environment node
import { NextRequest, NextResponse } from 'next/server';
import { beforeEach, expect, it, vi } from 'vitest';
import { getBookingList } from '@/lib/firebase/booking-list';
import { GET } from './route';

const { collection, requireAdmin } = vi.hoisted(() => ({ collection: vi.fn(), requireAdmin: vi.fn() }));
vi.mock('@/lib/firebase/admin', () => ({ getAdminDb: () => ({ collection }) }));
vi.mock('@/lib/require-admin', () => ({ requireAdmin }));

const date = '2026-12-08';
const request = (params = '', path = '/api/admin/bookings/history') =>
  new NextRequest(`http://localhost${path}?${params}`);
const fixture = {
  id: 'embedded-id',
  visitorName: 'QA River 07',
  phone: '0000000007',
  email: 'river07@example.invalid',
  adults: 2,
  children: 1,
  bookingDate: date,
  bookingTime: '16:30:00',
  visited: true,
  numberOfGuests: 3,
  bookingCode: '#000007',
  source: 'migration',
  bookingSearchGrams: ['internal'],
  visitor: { id: 'visitor-1', isVip: true, email: 'private@example.invalid' },
};

function snapshot(rows: Array<[string, Record<string, unknown>]>) {
  return { size: rows.length, docs: rows.map(([id, data]) => ({ id, data: () => data })) };
}

function mockQuery() {
  const query = {
    where: vi.fn().mockReturnThis(), orderBy: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(), offset: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(), get: vi.fn(),
    count: vi.fn().mockReturnValue({ get: vi.fn().mockResolvedValue({ data: () => ({ count: 9 }) }) }),
  };
  collection.mockReturnValue(query);
  return query;
}

beforeEach(() => {
  vi.resetAllMocks();
  requireAdmin.mockResolvedValue({ user: { uid: 'test-admin' } });
});

it.each([401, 403])('rejects unauthorized access (%s) without querying bookings', async (status) => {
  requireAdmin.mockResolvedValueOnce({ user: null, response: NextResponse.json({}, { status }) });
  const res = await GET(request());
  expect(res.status).toBe(status);
  expect(res.headers.get('cache-control')).toBe('private, no-store');
  expect(collection).not.toHaveBeenCalled();
});

it('projects and allowlists history fields while preserving date filtering and pagination', async () => {
  const query = mockQuery();
  query.get.mockResolvedValue(snapshot([['booking-7', fixture]]));
  const res = await GET(request(`date=${date}&visitedFilter=visited&sortBy=date&sortDir=desc&limit=5&offset=5`));
  expect(res.headers.get('cache-control')).toBe('private, no-store');
  expect(query.where.mock.calls).toEqual([['bookingDate', '==', date], ['visited', '==', true]]);
  expect(query.orderBy.mock.calls).toEqual([['bookingDate', 'desc'], ['bookingTime', 'desc']]);
  expect(query.offset).toHaveBeenCalledWith(5);
  expect(query.limit).toHaveBeenCalledWith(5);
  const fields = query.select.mock.calls[0];
  expect(fields).toEqual(expect.arrayContaining(['visitorName', 'visitor.id', 'visitor.isVip', 'numberOfGuests']));
  expect(fields).not.toContain('bookingSearchGrams');
  expect(fields).not.toContain('bookingCode');
  expect(fields).not.toContain('visitor');
  expect(await res.json()).toEqual({
    success: true,
    bookings: [{
      id: 'booking-7', visitorName: fixture.visitorName, phone: fixture.phone, email: fixture.email,
      adults: 2, children: 1, bookingDate: date, bookingTime: '16:30:00', visited: true,
      isVip: true, visitorId: 'visitor-1',
    }],
    total: 9,
    pagination: { limit: 5, offset: 5, page: 1, count: 1 },
  });
});

it('preserves partial search, server-only guest sorting, and offsets without trimming the shared response', async () => {
  const query = mockQuery();
  const data = { ...fixture, id: 'booking-7' };
  query.get.mockResolvedValue(snapshot([
    ['booking-7', data],
    ['booking-8', { ...data, id: 'booking-8', visitorName: 'QA River 08', numberOfGuests: 6 }],
    ['booking-9', { ...data, id: 'booking-9', visitorName: 'Other', numberOfGuests: 8 }],
  ]));
  const params = 'search=rIvEr%200&sortBy=guestCount&sortDir=desc&limit=1&offset=1';
  const history = await (await GET(request(params))).json();
  const shared = await (await getBookingList(request(params, '/api/bookings'), 'shared')).json();
  expect(history.total).toBe(2);
  expect(history.pagination).toEqual(shared.pagination);
  expect(history.bookings[0].id).toBe('booking-7');
  expect(history.bookings[0]).not.toHaveProperty('numberOfGuests');
  expect(shared.bookings[0]).toMatchObject({ id: 'booking-7', bookingCode: '#000007', numberOfGuests: 3 });
  expect(query.select).toHaveBeenCalledOnce();
  expect(query.count).not.toHaveBeenCalled();
});
