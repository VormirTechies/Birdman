import { useEffect, useState } from 'react';
import { authenticatedFetch } from '@/lib/firebase/authenticated-fetch';
import { CalendarCell } from './CalendarCell';
import { getCalendarDayStatus, seatsLeftLabel } from './calendar-status';

interface DayData {
  date: string;
  bookingCount: number;
  maxCapacity: number;
  isOpen: boolean;
}

const weekDays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const monthFormatter = new Intl.DateTimeFormat('en-IN', { month: 'long', day: 'numeric', year: 'numeric' });

function dateKey(date: Date) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
}

export function CalendarGrid({ currentMonth, selectedDate, onSelectDate, onDayClick }: {
  currentMonth: Date;
  selectedDate?: string | null;
  onSelectDate?: (date: string) => void;
  onDayClick: (date: string) => void;
}) {
  const [result, setResult] = useState<{ days: Map<string, DayData> } | { error: true } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const year = currentMonth.getFullYear();
  const month = currentMonth.getMonth() + 1;
  const leading = new Date(year, month - 1, 1).getDay();
  const count = new Date(year, month, 0).getDate();
  const slots = Math.ceil((leading + count) / 7) * 7;
  const today = dateKey(new Date());
  const days = result && 'days' in result ? result.days : null;
  const selectedDay = days?.get(selectedDate ?? today) ?? days?.values().next().value;
  const selectedStatus = selectedDay && getCalendarDayStatus({ ...selectedDay, isPast: selectedDay.date < today });
  const selectDay = (key: string) => {
    onSelectDate?.(key);
    if (!window.matchMedia?.('(width < 40rem)').matches) onDayClick(key);
  };

  useEffect(() => {
    const controller = new AbortController();
    // Defer dispatch so the discarded Strict Mode effect never sends a request.
    queueMicrotask(async () => {
      if (controller.signal.aborted) return;
      try {
        const response = await authenticatedFetch(`/api/calendar/month?year=${year}&month=${month}`, {
          cache: 'no-store',
          signal: controller.signal,
        });
        if (!response.ok) throw new Error('Calendar request failed');
        const data: { success: boolean; days: DayData[] } = await response.json();
        if (!data.success || !Array.isArray(data.days)) throw new Error('Invalid calendar response');
        if (!controller.signal.aborted) setResult({ days: new Map(data.days.map(day => [day.date, day])) });
      } catch {
        if (!controller.signal.aborted) setResult({ error: true });
      }
    });
    return () => controller.abort();
  }, [year, month, attempt]);

  return (
    <div aria-busy={result === null}>
      <div className="grid grid-cols-7 gap-1 px-2 pt-1 sm:px-4">
        {weekDays.map((day, index) => (
          <div key={day} className={`py-2.5 text-center text-[0.68rem] font-semibold uppercase tracking-wider sm:text-xs ${index === 0 || index === 6 ? 'text-green-800' : 'text-[#263f35]'}`}>
            <abbr title={day} className="no-underline">{day.slice(0, 3)}</abbr>
          </div>
        ))}
      </div>
      {result && 'error' in result ? (
        <div className="grid min-h-56 place-content-center gap-2 px-4 text-center">
          <p role="alert" className="text-sm font-medium text-red-800">Couldn’t load this month’s calendar.</p>
          <button type="button" className="mx-auto min-h-10 rounded px-3 text-sm font-semibold text-green-800 underline" onClick={() => {
            setResult(null);
            setAttempt(value => value + 1);
          }}>Retry</button>
        </div>
      ) : (
        <div className="grid grid-cols-7 gap-1 px-2 pb-3 sm:px-4">
          {Array.from({ length: slots }, (_, index) => {
            const day = index - leading + 1;
            if (day < 1 || day > count) return <div key={`blank-${index}`} aria-hidden="true" className="min-h-11 rounded-lg bg-stone-50 sm:min-h-[5.25rem]" />;
            const date = new Date(year, month - 1, day);
            const key = dateKey(date);
            const data = result?.days.get(key);
            if (!data) return <div key={key} className="grid min-h-11 place-items-center bg-white text-sm text-stone-500 sm:block sm:min-h-20 sm:p-3 sm:text-xs">
              {day}<span className="sr-only">{result ? ' — availability unavailable' : ' — loading'}</span>
            </div>;
            return <CalendarCell key={key} day={day} label={monthFormatter.format(date)} bookingCount={data.bookingCount}
              maxCapacity={data.maxCapacity} isOpen={data.isOpen} isPast={key < today} isToday={key === today}
              isSelected={selectedDate === key} onClick={() => selectDay(key)} />;
          })}
        </div>
      )}
      {selectedDay && selectedStatus && (
        <section aria-label="Selected day" className="mx-2 mb-3 rounded-xl border border-stone-200 bg-stone-50 p-3 sm:hidden">
          <div aria-live="polite" className="flex flex-wrap items-start justify-between gap-2">
            <h3 className="font-serif text-base font-bold text-[#123127]">
              {monthFormatter.format(new Date(`${selectedDay.date}T12:00:00`))}
            </h3>
            <span className={`rounded-md px-2 py-1 text-xs font-semibold text-[#123127] ${selectedStatus.background}`}>
              {selectedStatus.label}
            </span>
            <p className="w-full font-serif text-2xl font-bold leading-tight text-green-900">{seatsLeftLabel(selectedStatus.availableSeats)}</p>
            <p className="w-full text-sm text-stone-700">{selectedDay.bookingCount} of {selectedDay.maxCapacity} seats booked</p>
          </div>
          <button type="button" onClick={() => onDayClick(selectedDay.date)}
            className="mt-3 min-h-11 w-full rounded-lg bg-green-800 px-3 text-sm font-semibold text-white hover:bg-green-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-800">
            View day details
          </button>
        </section>
      )}
    </div>
  );
}
