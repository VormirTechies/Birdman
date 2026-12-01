export const calendarStatuses = {
  open: { label: 'Open', background: 'bg-[#e4f5e8]' },
  filling: { label: 'Filling up', background: 'bg-[#f5edce]' },
  full: { label: 'Fully booked', background: 'bg-red-100' },
  unavailable: { label: 'Closed / Past', background: 'bg-gray-200' },
} as const;

export function getCalendarDayStatus({ bookingCount, maxCapacity, isOpen, isPast }: {
  bookingCount: number;
  maxCapacity: number;
  isOpen: boolean;
  isPast: boolean;
}) {
  const availableSeats = isOpen && !isPast ? Math.max(0, maxCapacity - bookingCount) : 0;
  const key = !isOpen || isPast ? 'unavailable' : availableSeats === 0 ? 'full' : bookingCount > 0 ? 'filling' : 'open';
  const style = calendarStatuses[key];
  return {
    key,
    ...style,
    availableSeats,
    label: !isOpen ? 'Closed' : isPast ? 'Past' : style.label,
    capacityUsed: maxCapacity > 0 ? Math.min(100, Math.max(0, bookingCount / maxCapacity * 100)) : 0,
  };
}

export function seatsLeftLabel(count: number) {
  return `${count} ${count === 1 ? 'seat' : 'seats'} left`;
}
