import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { CalendarCell } from '@/app/admin/calendar/_components/CalendarCell';
import { CalendarLegend } from '@/app/admin/calendar/_components/CalendarLegend';

const props = {
  day: 8, label: '8 December 2026', bookingCount: 0, maxCapacity: 100,
  isOpen: true, isToday: false, isPast: false, onClick: vi.fn(),
};

it.each([
  [0, 'Open', 100, null], [25, 'Filling up', 75, 25], [100, 'Fully booked', 0, null], [110, 'Fully booked', 0, null],
])('labels %i bookings as %s with the remaining capacity', (bookingCount, status, available, percent) => {
  render(<CalendarCell {...props} bookingCount={bookingCount} />);
  const cell = screen.getByRole('button', { name: `8 December 2026, ${status}, ${bookingCount} of 100 seats booked, ${available} seats left` });
  expect(screen.getByText(`${available} seats left`).parentElement).toHaveClass('hidden', 'sm:grid');
  const bar = cell.querySelector('[style]');
  if (percent === null) expect(bar).toBeNull();
  else expect(bar).toHaveStyle({ width: `${percent}%` });
});

it('marks today and keeps closed dates available for admin editing', () => {
  const onClick = vi.fn();
  render(<CalendarCell {...props} isToday isOpen={false} onClick={onClick} />);
  const cell = screen.getByRole('button', { name: /Closed/ });
  expect(cell).toHaveAttribute('aria-current', 'date');
  expect(cell).toHaveTextContent('Closed');
  fireEvent.click(cell);
  expect(onClick).toHaveBeenCalledOnce();
});

it('labels past dates and preserves historical occupancy', () => {
  render(<CalendarCell {...props} isPast bookingCount={25} />);
  expect(screen.getByRole('button', { name: /Past, 25 of 100 seats booked, 0 seats left/ })).toHaveTextContent('0 seats left');
});

it.each([
  [0, true, 'Open', 'bg-[#e4f5e8]'],
  [25, true, 'Filling up', 'bg-[#f5edce]'],
  [100, true, 'Fully booked', 'bg-red-100'],
  [0, false, 'Closed', 'bg-gray-200'],
] as const)('matches the full tile and legend colors for %i bookings (open: %s)', (bookingCount, isOpen, status, color) => {
  render(<><CalendarCell {...props} bookingCount={bookingCount} isOpen={isOpen} isSelected /><CalendarLegend /></>);
  const cell = screen.getByRole('button', { name: new RegExp(`, ${status},`) });
  expect(cell).toHaveClass(color);
  expect(cell).toHaveClass('ring-stone-800');
  expect(cell).not.toHaveTextContent(/[○▲■×]/);
  expect(screen.getByText(isOpen ? status : 'Closed / Past', { selector: 'li' })).toHaveClass(color);
});
