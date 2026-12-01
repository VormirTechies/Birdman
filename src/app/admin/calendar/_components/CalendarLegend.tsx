import { calendarStatuses } from './calendar-status';

const statuses = Object.values(calendarStatuses);

export function CalendarLegend() {
  return (
    <ul aria-label="Calendar status legend" className="flex flex-wrap gap-x-4 gap-y-2 border-t border-stone-200 px-3 py-3 text-xs text-stone-700 sm:px-5 sm:text-sm">
      {statuses.map(({ background, label }) => (
        <li key={label} className={`rounded-md px-2.5 py-1 ${background}`}>
          {label}
        </li>
      ))}
    </ul>
  );
}
