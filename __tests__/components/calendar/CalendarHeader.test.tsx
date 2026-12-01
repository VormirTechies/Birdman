import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { CalendarHeader } from '@/app/admin/calendar/_components/CalendarHeader';

it('keeps Today enabled and groups all navigation apart from the month title', () => {
  const callbacks = { onPreviousMonth: vi.fn(), onNextMonth: vi.fn(), onToday: vi.fn() };
  const view = render(<CalendarHeader currentMonth={new Date(2001, 11, 1)} {...callbacks} />);
  const group = screen.getByRole('group', { name: 'Month navigation' });
  expect(screen.getByRole('heading', { name: 'December 2001' })).toBeVisible();
  fireEvent.click(within(group).getByRole('button', { name: 'Previous month' }));
  fireEvent.click(within(group).getByRole('button', { name: 'Next month' }));
  fireEvent.click(within(group).getByRole('button', { name: 'Today' }));
  for (const callback of Object.values(callbacks)) expect(callback).toHaveBeenCalledOnce();
  view.rerender(<CalendarHeader currentMonth={new Date()} {...callbacks} />);
  expect(screen.getByRole('button', { name: 'Today' })).toBeEnabled();
});

it.each([
  [new Date(2000, 0, 1), 'Previous month'],
  [new Date(2100, 11, 1), 'Next month'],
])('keeps navigation inside supported API years', (currentMonth, disabled) => {
  render(<CalendarHeader currentMonth={currentMonth} onPreviousMonth={vi.fn()} onNextMonth={vi.fn()} onToday={vi.fn()} />);
  expect(screen.getByRole('button', { name: disabled })).toBeDisabled();
});
