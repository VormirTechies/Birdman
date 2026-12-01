import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { CalendarGrid } from '@/app/admin/calendar/_components/CalendarGrid';
import { authenticatedFetch } from '@/lib/firebase/authenticated-fetch';

vi.mock('@/lib/firebase/authenticated-fetch', () => ({ authenticatedFetch: vi.fn() }));

it('aligns the weekday header and renders only dates belonging to the requested month', async () => {
  vi.mocked(authenticatedFetch).mockResolvedValueOnce(Response.json({
    success: true,
    days: Array.from({ length: 29 }, (_, index) => ({
      date: `2028-02-${String(index + 1).padStart(2, '0')}`, bookingCount: 0, maxCapacity: 100, isOpen: true,
    })),
  }));
  const onDayClick = vi.fn();
  const { container } = render(<CalendarGrid currentMonth={new Date(2028, 1, 1)} onDayClick={onDayClick} />);
  expect(container.firstElementChild).toHaveAttribute('aria-busy', 'true');
  expect(screen.getByText('Sun')).toHaveAttribute('title', 'Sunday');
  expect(screen.getByText('Sat')).toHaveAttribute('title', 'Saturday');
  const last = await screen.findByRole('button', { name: /^29 February 2028,/ });
  expect(screen.getAllByRole('button', { name: /seats booked/ })).toHaveLength(29);
  expect(container.querySelectorAll('.gap-1 > div[aria-hidden="true"]')).toHaveLength(6);
  fireEvent.click(last);
  expect(onDayClick).toHaveBeenCalledWith('2028-02-29');
  expect(authenticatedFetch).toHaveBeenCalledOnce();
  expect(authenticatedFetch).toHaveBeenCalledWith('/api/calendar/month?year=2028&month=2', expect.objectContaining({ cache: 'no-store' }));
});

it('does not represent missing data as zero seats booked', async () => {
  vi.mocked(authenticatedFetch).mockResolvedValueOnce(Response.json({ success: true, days: [] }));
  render(<CalendarGrid currentMonth={new Date(2028, 1, 1)} onDayClick={vi.fn()} />);
  expect(await screen.findAllByText('— availability unavailable')).toHaveLength(29);
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});
