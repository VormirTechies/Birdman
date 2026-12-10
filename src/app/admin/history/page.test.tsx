import { StrictMode } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { authenticatedFetch } from '@/lib/firebase/authenticated-fetch';
import HistoryPage from './page';

vi.mock('@/lib/firebase/authenticated-fetch', () => ({ authenticatedFetch: vi.fn() }));
vi.mock('./_components/HistoryToolbar', () => ({
  HistoryToolbar: ({ onSearchChange }: { onSearchChange: (value: string) => void }) =>
    <input aria-label="Search history" onChange={(e) => onSearchChange(e.target.value)} />,
}));
vi.mock('./_components/HistoryTable', () => ({
  HistoryTable: ({ loading, onPageChange }: { loading: boolean; onPageChange: (page: number) => void }) =>
    <button disabled={loading} onClick={() => onPageChange(2)}>Page two</button>,
}));
vi.mock('./_components/HistoryCard', () => ({
  HistoryCard: ({ booking }: { booking: { visitorName: string } }) => <p>{booking.visitorName}</p>,
}));

const fetchPage = vi.mocked(authenticatedFetch);
let desktop: boolean;
let listeners: Set<() => void>;
let intersect: () => void;
const params = (index: number) => new URL(String(fetchPage.mock.calls[index][0]), 'http://localhost').searchParams;
const response = (ids: string[] = [], total = ids.length) => Response.json({
  success: true, total, bookings: ids.map((id) => ({ id, visitorName: id })),
});

beforeEach(() => {
  desktop = true;
  listeners = new Set();
  intersect = () => {};
  vi.stubGlobal('matchMedia', () => ({
    matches: desktop,
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
  }));
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback: IntersectionObserverCallback) {
      intersect = () => callback([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
    }
    observe() {}
    disconnect() {}
  });
  fetchPage.mockReset().mockImplementation(async () => response());
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('fetches one desktop request and resets search to page one without fetching the old offset', async () => {
  render(<StrictMode><HistoryPage /></StrictMode>);
  const next = screen.getByRole('button', { name: 'Page two' });
  await waitFor(() => expect(next).toBeEnabled());
  expect(fetchPage).toHaveBeenCalledTimes(1);
  expect(params(0).get('limit')).toBe('10');
  fireEvent.click(next);
  await waitFor(() => expect(fetchPage).toHaveBeenCalledTimes(2));
  expect(params(1).get('offset')).toBe('10');
  fireEvent.change(screen.getByRole('textbox', { name: 'Search history' }), { target: { value: 'River' } });
  expect(fetchPage).toHaveBeenCalledTimes(2);
  await waitFor(() => expect(fetchPage).toHaveBeenCalledTimes(3));
  expect(params(2).get('search')).toBe('River');
  expect(params(2).get('offset')).toBe('0');
});

it('uses only the mobile page size and loads the next batch once when the sentinel intersects', async () => {
  desktop = false;
  fetchPage.mockResolvedValueOnce(response(Array.from({ length: 20 }, (_, i) => `Guest ${i + 1}`), 21))
    .mockResolvedValueOnce(response(['Guest 21'], 21));
  render(<StrictMode><HistoryPage /></StrictMode>);
  await screen.findByText('Guest 20');
  expect(fetchPage).toHaveBeenCalledTimes(1);
  expect(params(0).get('limit')).toBe('20');
  act(() => { intersect(); intersect(); });
  await screen.findByText('Guest 21');
  expect(params(1).get('offset')).toBe('20');
  expect(screen.getByText('Guest 1')).toBeInTheDocument();
  act(() => intersect());
  expect(fetchPage).toHaveBeenCalledTimes(2);
});

it('cancels an in-flight desktop request when switching to mobile', async () => {
  let resolveDesktop!: (value: Response) => void;
  fetchPage.mockImplementationOnce(() => new Promise((resolve) => { resolveDesktop = resolve; }))
    .mockResolvedValueOnce(response(['Mobile result']));
  render(<HistoryPage />);
  await waitFor(() => expect(fetchPage).toHaveBeenCalledTimes(1));
  const desktopSignal = fetchPage.mock.calls[0][1]?.signal;
  act(() => {
    desktop = false;
    listeners.forEach((listener) => listener());
  });
  await screen.findByText('Mobile result');
  await act(async () => { resolveDesktop(response(['Old desktop result'])); });
  expect(desktopSignal?.aborted).toBe(true);
  expect(screen.getByText('Mobile result')).toBeInTheDocument();
  expect(screen.queryByText('Old desktop result')).not.toBeInTheDocument();
  expect(fetchPage).toHaveBeenCalledTimes(2);
});
