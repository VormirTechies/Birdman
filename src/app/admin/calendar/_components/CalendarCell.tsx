import { cn } from '@/lib/utils';
import { getCalendarDayStatus, seatsLeftLabel } from './calendar-status';

interface CalendarCellProps {
  day: number;
  label: string;
  bookingCount: number;
  maxCapacity: number;
  isOpen: boolean;
  isToday: boolean;
  isPast: boolean;
  isSelected?: boolean;
  onClick: () => void;
}

export function CalendarCell({ day, label, bookingCount, maxCapacity, isOpen, isToday, isPast, isSelected, onClick }: CalendarCellProps) {
  const status = getCalendarDayStatus({ bookingCount, maxCapacity, isOpen, isPast });
  const seatsLeft = seatsLeftLabel(status.availableSeats);

  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={isToday ? 'date' : undefined}
      aria-label={`${label}, ${status.label}, ${bookingCount} of ${maxCapacity} seats booked, ${seatsLeft}`}
      className={cn(
        'relative flex min-h-11 min-w-0 flex-col items-center justify-center gap-1 rounded-lg text-left text-[#123127] transition-[filter] hover:brightness-95 focus-visible:z-10 focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-stone-800 sm:min-h-[5.25rem] sm:items-start sm:justify-start sm:p-2.5 lg:p-3',
        status.background,
        isSelected && !isToday ? 'ring-2 ring-inset ring-stone-800' : isToday && 'ring-1 ring-inset ring-green-700'
      )}
    >
      <span className="text-sm font-bold tabular-nums sm:text-lg">{day}</span>
      <span aria-hidden="true" className="hidden w-full min-w-0 gap-1 break-words sm:grid">
        <span className="text-xs font-medium tabular-nums lg:text-sm">{seatsLeft}</span>
        {(status.key === 'full' || status.key === 'unavailable') && <span className="text-xs text-stone-700">{status.label}</span>}
        {status.key === 'filling' && <span className="h-1 w-full overflow-hidden rounded-full bg-black/10">
          <span className="block h-full rounded-full bg-green-700" style={{ width: `${status.capacityUsed}%` }} />
        </span>}
      </span>
    </button>
  );
}
