import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { collection, requireAdmin, aggregateGet, readByStatus, readWindow } = vi.hoisted(() => ({
  collection: vi.fn(), requireAdmin: vi.fn(), aggregateGet: vi.fn(),
  readByStatus: vi.fn(), readWindow: vi.fn(),
}));

vi.mock('@/lib/firebase/admin', () => ({ getAdminDb: () => ({ collection }) }));
vi.mock('@/lib/require-admin', () => ({ requireAdmin }));

import { GET } from './route';

const request = new NextRequest('http://localhost/api/bookings/stats');
const confirmed = { status: 'confirmed', bookingDate: '2026-12-05', numberOfGuests: 3 };
const completed = { status: 'completed', bookingDate: '2026-12-04', numberOfGuests: 2 };
const cancelled = { status: 'cancelled', bookingDate: '2026-12-05', numberOfGuests: 9 };
const snapshot = (...rows: Record<string, unknown>[]) => ({
  size: rows.length, docs: rows.map((row) => ({ data: () => row })),
});

describe('GET /api/bookings/stats', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.setSystemTime(new Date('2026-12-05T06:00:00.000Z'));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    requireAdmin.mockResolvedValue({ user: { uid: 'test-admin' } });
    readWindow.mockResolvedValue(snapshot(confirmed, completed, cancelled));
    const where = (field: string, _operator: string, value: string) => field === 'status'
      ? { aggregate: () => ({ get: () => aggregateGet(value) }), get: () => readByStatus(value) }
      : { where: () => ({ get: readWindow }) };
    collection.mockReturnValue({ where });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('returns the expected totals without scanning status documents when aggregates succeed', async () => {
    aggregateGet.mockImplementation(async (status: string) => ({
      data: () => ({ totalGuests: status === 'confirmed' ? 3 : 2, count: 1 }),
    }));

    const response = await GET(request);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(await response.json()).toEqual({ success: true, stats: {
      todayVisitors: 3, next30Days: 3, last30Days: 2, totalVisitors: 5,
    } });
    expect(aggregateGet.mock.calls).toEqual([['confirmed'], ['completed']]);
    expect(readByStatus).not.toHaveBeenCalled();
  });

  it('keeps the same totals on the compatibility path, including legacy guest counts', async () => {
    aggregateGet.mockRejectedValue(new Error('Missing composite index'));
    readByStatus.mockImplementation(async (status: string) => status === 'confirmed'
      ? snapshot(confirmed) : snapshot({ status: 'completed', adults: 1, children: 1 }));

    const response = await GET(request);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true, stats: {
      todayVisitors: 3, next30Days: 3, last30Days: 2, totalVisitors: 5,
    } });
    expect(readByStatus.mock.calls).toEqual([['confirmed'], ['completed']]);
  });
});
