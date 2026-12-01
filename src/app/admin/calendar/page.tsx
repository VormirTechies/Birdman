'use client';

import { useState } from 'react';
import { CalendarHeader } from './_components/CalendarHeader';
import { CalendarGrid } from './_components/CalendarGrid';
import { DayDetailsModal } from './_components/DayDetailsModal';
import { CalendarLegend } from './_components/CalendarLegend';

function thisMonth() {
  const today = new Date();
  return new Date(today.getFullYear(), today.getMonth(), 1);
}

export default function CalendarPage() {
  const [currentMonth, setCurrentMonth] = useState(thisMonth);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [highlightedDate, setHighlightedDate] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);

  const moveMonth = (delta: number) => {
    setHighlightedDate(null);
    setCurrentMonth(previous => {
      const next = new Date(previous.getFullYear(), previous.getMonth() + delta, 1);
      return next.getFullYear() >= 2000 && next.getFullYear() <= 2100 ? next : previous;
    });
  };

  const goToToday = () => {
    const next = thisMonth();
    setHighlightedDate(null);
    setCurrentMonth(previous => next.getTime() === previous.getTime() ? previous : next);
  };

  return (
    <div className="mx-auto w-full max-w-6xl py-3 sm:px-6 lg:px-8">
      <p className="text-xs font-bold uppercase tracking-[0.18em] text-green-800">Bookings</p>
      <h1 className="mb-5 mt-1 text-3xl font-bold tracking-tight text-[#123127] sm:text-4xl">Calendar</h1>
      <section aria-label="Monthly booking calendar" className="overflow-hidden rounded-xl border border-stone-200 bg-white">
        <CalendarHeader currentMonth={currentMonth} onPreviousMonth={() => moveMonth(-1)}
          onNextMonth={() => moveMonth(1)} onToday={goToToday} />
        <CalendarGrid key={`${currentMonth.getFullYear()}-${currentMonth.getMonth()}-${revision}`}
          currentMonth={currentMonth} selectedDate={highlightedDate} onSelectDate={setHighlightedDate} onDayClick={setSelectedDate} />
        <CalendarLegend />
      </section>
      <DayDetailsModal isOpen={selectedDate !== null} date={selectedDate}
        onClose={() => setSelectedDate(null)} onSave={() => setRevision(value => value + 1)} />
    </div>
  );
}
