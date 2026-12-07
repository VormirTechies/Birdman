import { StrictMode } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { authenticatedFetch } from '@/lib/firebase/authenticated-fetch';
import { RecentBookings } from './RecentBookings';

vi.mock('@/lib/firebase/authenticated-fetch', () => ({ authenticatedFetch: vi.fn() }));
vi.mock('./DatePicker', () => ({ DatePicker: ({ onChange }: { onChange: (date: Date) => void }) => (
  <button onClick={() => onChange(new Date(2026, 11, 6))}>Select December 6</button>
) }));
vi.mock('./SearchBar', () => ({ SearchBar: ({ value, onChange }: { value: string; onChange: (value: string) => void }) => (
  <input aria-label="Booking search" value={value} onChange={(event) => onChange(event.target.value)} />
) }));

it('loads one page at a time and resets cursor pagination for debounced search and date changes', async () => {
  const fetchPage = vi.mocked(authenticatedFetch).mockImplementation(async (input) => {
    const url = new URL(String(input), 'http://localhost');
    return Response.json({
      success: true, bookings: [], nextCursor: url.searchParams.size ? null : 'page-2', total: 0,
    });
  });
  render(<StrictMode><RecentBookings /></StrictMode>);
  const next = screen.getByRole('button', { name: 'Next page' });
  const prev = screen.getByRole('button', { name: 'Previous page' });
  await waitFor(() => expect(next).toBeEnabled());
  expect(fetchPage.mock.calls.map(([url]) => url)).toEqual(['/api/admin/bookings/dashboard']);
  fireEvent.click(next);
  await waitFor(() => expect(prev).toBeEnabled());
  expect(fetchPage.mock.calls[1][0]).toBe('/api/admin/bookings/dashboard?cursor=page-2');
  expect(next).toBeDisabled();

  const search = screen.getByRole('textbox', { name: 'Booking search' });
  fireEvent.change(search, { target: { value: 'Sa' } });
  fireEvent.change(search, { target: { value: 'Sam' } });
  expect(fetchPage).toHaveBeenCalledTimes(2);
  await waitFor(() => expect(fetchPage).toHaveBeenCalledTimes(3));
  expect(String(fetchPage.mock.calls[2][0])).toMatch(/^\/api\/bookings\?search=Sam&status=confirmed&limit=5&offset=0/);

  fireEvent.change(search, { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'Select December 6' }));
  await waitFor(() => expect(fetchPage).toHaveBeenCalledTimes(4));
  expect(fetchPage.mock.calls[3][0]).toBe('/api/admin/bookings/dashboard?date=2026-12-06');
  expect(prev).toBeDisabled();
});
