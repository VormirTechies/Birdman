import { ChevronLeft, ChevronRight } from 'lucide-react';

interface CalendarHeaderProps {
  currentMonth: Date;
  onPreviousMonth: () => void;
  onNextMonth: () => void;
  onToday: () => void;
}

const controlStyle = 'grid min-h-11 shrink-0 place-items-center rounded-lg text-green-800 hover:bg-green-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-green-700 disabled:opacity-35 disabled:hover:bg-transparent';

export function CalendarHeader({ currentMonth, onPreviousMonth, onNextMonth, onToday }: CalendarHeaderProps) {
  const year = currentMonth.getFullYear();
  const month = currentMonth.getMonth();
  const monthName = currentMonth.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });

  return (
    <div aria-label="Month navigation" role="group" className="mx-2 mt-2 grid grid-cols-[2.75rem_minmax(0,1fr)_auto_2.75rem] items-center rounded-xl border border-stone-200 bg-transparent sm:mx-4 sm:mt-4 sm:flex sm:justify-between sm:gap-4 sm:pl-4">
      <h2 aria-live="polite" className="col-start-2 row-start-1 px-1 text-center font-serif text-sm font-bold leading-tight text-[#123127] sm:p-0 sm:text-left sm:text-xl">
        {monthName}
      </h2>
      <div className="contents sm:flex sm:items-center">
        <button type="button" onClick={onPreviousMonth} disabled={year === 2000 && month === 0} aria-label="Previous month" className={`${controlStyle} col-start-1 row-start-1 w-11`}>
          <ChevronLeft aria-hidden="true" className="size-4" />
        </button>
        <button type="button" onClick={onToday} className={`${controlStyle} col-start-3 row-start-1 px-2 text-sm font-semibold sm:px-3`}>Today</button>
        <button type="button" onClick={onNextMonth} disabled={year === 2100 && month === 11} aria-label="Next month" className={`${controlStyle} col-start-4 row-start-1 w-11`}>
          <ChevronRight aria-hidden="true" className="size-4" />
        </button>
      </div>
    </div>
  );
}
