import { StrictMode } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { authenticatedFetch } from '@/lib/firebase/authenticated-fetch';
import CalendarPage from './page';

vi.mock('@/lib/firebase/authenticated-fetch', () => ({ authenticatedFetch: vi.fn() }));
vi.mock('./_components/DayDetailsModal', () => ({
  DayDetailsModal: ({ date, onSave }: { date: string | null; onSave: () => void }) =>
    date && <button onClick={onSave}>Save {date}</button>,
}));

const fetchMonth = vi.mocked(authenticatedFetch);
const december = '/api/calendar/month?year=2026&month=12';
const january = '/api/calendar/month?year=2027&month=1';
const response = (prefix: string) => Response.json({
  success: true,
  days: Array.from({ length: 31 }, (_, index) => ({
    date: `${prefix}-${String(index + 1).padStart(2, '0')}`,
    bookingCount: index === 0 ? 100 : 12,
    maxCapacity: 100,
    isOpen: index !== 1,
  })),
});

beforeEach(() => {
  vi.setSystemTime(new Date(2026, 11, 1, 12));
  fetchMonth.mockReset();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('shows a mobile day summary without extra requests until details are opened', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  fetchMonth.mockResolvedValueOnce(response('2026-12'));
  render(<CalendarPage />);
  const day = await screen.findByRole('button', { name: /2 December 2026, Closed/ });
  const summary = screen.getByRole('region', { name: 'Selected day' });
  expect(within(summary).getByRole('heading', { name: '1 December 2026' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /^3 December 2026, Filling up/ }));
  expect(within(summary).getByText('88 seats left')).toBeInTheDocument();
  expect(within(summary).getByText('Filling up')).toHaveClass('bg-[#f5edce]');
  fireEvent.click(screen.getByRole('button', { name: 'Today' }));
  expect(within(summary).getByRole('heading', { name: '1 December 2026' })).toBeInTheDocument();
  fireEvent.click(day);
  expect(within(summary).getByRole('heading', { name: '2 December 2026' })).toBeInTheDocument();
  expect(within(summary).getByText('12 of 100 seats booked')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Save 2026-12-02' })).not.toBeInTheDocument();
  expect(fetchMonth).toHaveBeenCalledOnce();
  fireEvent.click(within(summary).getByRole('button', { name: 'View day details' }));
  expect(screen.getByRole('button', { name: 'Save 2026-12-02' })).toBeInTheDocument();
});

it('requests only the displayed month, even in Strict Mode, and refreshes once after save', async () => {
  fetchMonth.mockImplementation(async url => response(url === january ? '2027-01' : '2026-12'));
  render(<StrictMode><CalendarPage /></StrictMode>);

  const date = await screen.findByRole('button', { name: /1 December 2026, Fully booked/ });
  expect(date).toHaveAttribute('aria-current', 'date');
  expect(screen.getByRole('button', { name: /2 December 2026, Closed/ })).toBeEnabled();
  expect(screen.queryByRole('button', { name: /November 2026,|January 2027,/ })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Today' })).toBeEnabled();
  expect(fetchMonth.mock.calls.map(([url]) => url)).toEqual([december]);

  fireEvent.click(screen.getByRole('button', { name: 'Next month' }));
  expect(await screen.findByRole('button', { name: /1 January 2027, Fully booked/ })).toBeVisible();
  expect(fetchMonth.mock.calls.map(([url]) => url)).toEqual([december, january]);

  fireEvent.click(screen.getByRole('button', { name: 'Today' }));
  fireEvent.click(await screen.findByRole('button', { name: /1 December 2026, Fully booked/ }));
  expect(fetchMonth).toHaveBeenCalledTimes(3);
  fireEvent.click(screen.getByRole('button', { name: 'Save 2026-12-01' }));
  await waitFor(() => expect(fetchMonth.mock.calls.map(([url]) => url)).toEqual([december, january, december, december]));
});

it('cancels stale requests and retries a failed month without rendering false availability', async () => {
  let finishDecember!: (value: Response) => void;
  fetchMonth
    .mockImplementationOnce(() => new Promise(resolve => { finishDecember = resolve; }))
    .mockResolvedValueOnce(new Response(null, { status: 500 }))
    .mockImplementationOnce(async () => response('2027-01'));
  render(<CalendarPage />);
  await waitFor(() => expect(fetchMonth).toHaveBeenCalledTimes(1));
  fireEvent.click(screen.getByRole('button', { name: 'Next month' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t load this month');
  expect(fetchMonth.mock.calls[0][1]?.signal?.aborted).toBe(true);
  finishDecember(response('2026-12'));
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByRole('button', { name: /1 January 2027, Fully booked/ })).toBeVisible();
  expect(screen.queryByRole('button', { name: /December 2026,/ })).not.toBeInTheDocument();
  expect(fetchMonth.mock.calls.map(([url]) => url)).toEqual([december, january, january]);
});
