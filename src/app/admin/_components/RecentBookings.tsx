'use client';

import { useState, useEffect, useCallback } from 'react';
import { ChevronLeft, ChevronRight, X, User, Baby, Star, StarOff, Crown } from 'lucide-react';
import { toast } from 'sonner';
import { SearchBar } from './SearchBar';
import { DatePicker } from './DatePicker';
import { BookingsList } from './BookingsList';
import type { Booking } from './BookingsTable';
import { formatLocalDate } from '@/lib/utils';
import { authenticatedFetch } from '@/lib/firebase/authenticated-fetch';

interface RecentBookingsProps {
  refreshKey?: number;
}

const ITEMS_PER_PAGE = 5;
const FIRST_PAGE = { page: 1, cursors: [null] as (string | null)[] };

export function RecentBookings({ refreshKey }: RecentBookingsProps = {}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDate, setSelectedDate] = useState<Date | null>(null);
  const [navigation, setNavigation] = useState({ ...FIRST_PAGE, search: '' });
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [pagination, setPagination] = useState({ hasMore: false, nextCursor: null as string | null });
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [retry, setRetry] = useState(0);
  const { page: currentPage, search, cursors } = navigation;
  const date = selectedDate ? formatLocalDate(selectedDate) : null;
  const cursor = cursors[currentPage - 1];
  const searchPending = searchQuery.trim() !== search;
  const loading = isLoading || searchPending;

  useEffect(() => {
    const timer = setTimeout(() => {
      const trimmed = searchQuery.trim();
      setNavigation((previous) => previous.search === trimmed ? previous : { ...FIRST_PAGE, search: trimmed });
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Fetch bookings from API with server-side pagination
  useEffect(() => {
    if (searchPending) return;
    const controller = new AbortController();
    const { signal } = controller;
    queueMicrotask(async () => {
      if (signal.aborted) return;
      setIsLoading(true);
      setLoadError(false);
      try {
        // Preserve the shared endpoint's existing substring search behavior.
        const params = search ? new URLSearchParams({
          search, status: 'confirmed', limit: String(ITEMS_PER_PAGE),
          offset: String((currentPage - 1) * ITEMS_PER_PAGE),
        }) : new URLSearchParams();
        if (date) params.set('date', date);
        else if (search) params.set('minDate', formatLocalDate(new Date()));
        if (!search && cursor) params.set('cursor', cursor);
        const path = search ? '/api/bookings' : '/api/admin/bookings/dashboard';
        const response = await authenticatedFetch(`${path}${params.size ? `?${params}` : ''}`, { cache: 'no-store', signal });

        const data = await response.json();

        if (signal.aborted) return;
        if (response.ok && data.success && Array.isArray(data.bookings)) {
          // Transform API data to match Booking interface
          const transformedBookings: Booking[] = data.bookings.map(
            (booking: Record<string, unknown>) => {
              const visitor = booking.visitor as Record<string, unknown> | undefined;
              const guestName = String(
                booking.visitor_name ?? booking.visitorName ?? ''
              );

              return {
                id: String(booking.id),
                guestName,
                mobile: String(booking.phone ?? ''),
                email: String(booking.email ?? ''),
                checkInDate: new Date(
                  `${String(booking.booking_date ?? booking.bookingDate ?? '')}T00:00:00`
                ),
                adults: Number(booking.adults ?? 1),
                children: Number(booking.children ?? 0),
                initials: (guestName || 'XX')
                  .split(' ')
                  .map((name) => name[0])
                  .join('')
                  .toUpperCase()
                  .slice(0, 2),
                avatarColor: ['green', 'orange', 'pink', 'blue', 'purple'][
                  Math.floor(Math.random() * 5)
                ] as 'green' | 'orange' | 'pink' | 'blue' | 'purple',
                isVip: Boolean(visitor?.isVip),
                visitorId: typeof visitor?.id === 'string' ? visitor.id : undefined,
              };
            }
          );

          setBookings(transformedBookings);
          const nextCursor = typeof data.nextCursor === 'string' ? data.nextCursor : null;
          setPagination({ nextCursor, hasMore: search ? Number(data.total) > currentPage * ITEMS_PER_PAGE : nextCursor !== null });
        } else throw new Error('Invalid bookings response');
      } catch (error) {
        if (!signal.aborted) {
          console.error('[RecentBookings] Error fetching bookings:', error);
          setLoadError(true);
        }
      } finally {
        if (!signal.aborted) setIsLoading(false);
      }
    });
    return () => controller.abort();
  }, [currentPage, cursor, date, refreshKey, retry, search, searchPending]);

  const handleVipToggle = useCallback(async (visitorId: string, newIsVip: boolean) => {
    setBookings(prev => prev.map(b => b.visitorId === visitorId ? { ...b, isVip: newIsVip } : b));
    try {
      const res = await authenticatedFetch(`/api/admin/visitors/${visitorId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isVip: newIsVip }),
      });
      if (!res.ok) throw new Error();
      toast.success(newIsVip ? 'Marked as VIP' : 'VIP removed');
    } catch {
      setBookings(prev => prev.map(b => b.visitorId === visitorId ? { ...b, isVip: !newIsVip } : b));
      toast.error('Failed to update VIP status');
    }
  }, []);

  const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
  const paginatedBookings = bookings;

  function selectDate(value: Date | null) {
    const nextDate = value ? formatLocalDate(value) : null;
    if (nextDate === date) return;
    setIsLoading(true);
    setSelectedDate(value);
    setNavigation((previous) => ({ ...previous, ...FIRST_PAGE }));
  }

  function changePage(direction: -1 | 1) {
    if (loading || (direction === -1 ? currentPage === 1 : loadError || !pagination.hasMore)) return;
    setIsLoading(true);
    setNavigation((previous) => ({
      ...previous, page: previous.page + direction,
      cursors: direction === 1 && !search
        ? [...previous.cursors.slice(0, previous.page), pagination.nextCursor]
        : previous.cursors,
    }));
  }

  const renderTableSkeleton = () => (
    <>
      {[...Array(ITEMS_PER_PAGE)].map((_, i) => (
        <tr key={i} className="border-b border-[#E0E0E0] last:border-0">
          <td className="py-3 px-4">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-full bg-[#F5F5F5] animate-pulse" />
              <div className="space-y-2">
                <div className="h-4 w-32 bg-[#F5F5F5] rounded animate-pulse" />
                <div className="h-3 w-40 bg-[#F5F5F5] rounded animate-pulse" />
              </div>
            </div>
          </td>
          <td className="py-3 px-4">
            <div className="h-4 w-16 bg-[#F5F5F5] rounded animate-pulse" />
          </td>
          <td className="py-3 px-4">
            <div className="h-4 w-24 bg-[#F5F5F5] rounded animate-pulse" />
          </td>
        </tr>
      ))}
    </>
  );

  return (
    <div className="max-w-5xl mx-auto">
      {/* Section header */}
      <h2
        className="text-xl font-bold text-[#212121] mb-4"
        style={{ fontFamily: 'var(--font-work-sans, Work Sans, sans-serif)' }}
      >
        Recent Bookings
      </h2>

      {/* Card wrapper */}
      <div className="bg-white rounded-2xl shadow-sm p-6">
        {/* Search + Date Picker row */}
        <div className="flex items-center gap-3 mb-4">
          <SearchBar value={searchQuery} onChange={setSearchQuery} />
          <div className="flex items-center gap-1">
          <DatePicker value={selectedDate || new Date()} onChange={selectDate} />
            {selectedDate && (
              <button
                onClick={() => selectDate(null)}
                className="p-1 text-[#9E9E9E] hover:text-[#616161] transition-colors"
                aria-label="Clear date filter"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {loadError && !loading ? (
          <div role="alert" className="py-8 text-center text-sm">
            <p>Unable to load bookings.</p>
            <button type="button" className="mt-2 font-semibold text-green-800 underline" onClick={() => {
              setIsLoading(true);
              setNavigation((previous) => ({ ...previous, ...FIRST_PAGE }));
              setRetry((value) => value + 1);
            }}>Retry from first page</button>
          </div>
        ) : paginatedBookings.length === 0 && !loading ? (
          <div className="text-center py-12">
            <p className="text-[#616161]">No upcoming bookings found</p>
          </div>
        ) : (
          <>
            {/* Desktop: Table */}
            <div className="hidden lg:block">
              <div className="overflow-hidden">
                <table className="w-full">
                  <thead>
                    <tr className="border-b border-[#E0E0E0]">
                      <th
                        className="text-left px-6 py-3.5 text-xs font-semibold text-[#616161] uppercase tracking-wider"
                        style={{ fontFamily: 'var(--font-work-sans, Work Sans, sans-serif)' }}
                      >
                        Guest Name
                      </th>
                      <th
                        className="text-left px-6 py-3.5 text-xs font-semibold text-[#616161] uppercase tracking-wider"
                        style={{ fontFamily: 'var(--font-work-sans, Work Sans, sans-serif)' }}
                      >
                        Guests
                      </th>
                      <th
                        className="text-left px-6 py-3.5 text-xs font-semibold text-[#616161] uppercase tracking-wider"
                        style={{ fontFamily: 'var(--font-work-sans, Work Sans, sans-serif)' }}
                      >
                        Check-in Date
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {loading ? (
                      renderTableSkeleton()
                    ) : (
                      paginatedBookings.map((booking) => {
                        const avatarColors: Record<string, { bg: string; text: string }> = {
                          green: { bg: '#C8E6C9', text: '#2E7D32' },
                          orange: { bg: '#FFE0B2', text: '#E65100' },
                          pink: { bg: '#F8BBD0', text: '#C2185B' },
                          blue: { bg: '#BBDEFB', text: '#1976D2' },
                          purple: { bg: '#E1BEE7', text: '#7B1FA2' },
                        };
                        const colors = avatarColors[booking.avatarColor] || avatarColors.green;

                        return (
                          <tr key={booking.id} className="border-b border-[#E0E0E0] last:border-0 hover:bg-[#F5F5F5] transition-colors">
                            <td className="py-3 px-4">
                              <div className="flex items-center gap-3">
                                <div
                                  className="w-9 h-9 rounded-full flex items-center justify-center text-sm font-semibold"
                                  style={{ backgroundColor: colors.bg, color: colors.text }}
                                >
                                  {booking.initials}
                                </div>
                              <div className="flex items-center gap-2">
                                  <p className="font-medium text-[#212121]" style={{ fontFamily: 'var(--font-work-sans, Work Sans, sans-serif)' }}>
                                    {booking.guestName}
                                  </p>
                                  {booking.isVip && (
                                    <Crown className="w-3.5 h-3.5 shrink-0" style={{ color: '#FF8C00' }} />
                                  )}
                                  <button
                                    onClick={() => booking.visitorId && handleVipToggle(booking.visitorId, !booking.isVip)}
                                    disabled={!booking.visitorId}
                                    title={booking.isVip ? 'Remove VIP' : 'Mark as VIP'}
                                    className="p-0.5 rounded hover:bg-gray-100 transition-colors disabled:opacity-30"
                                  >
                                    {booking.isVip
                                      ? <Star className="w-3.5 h-3.5 fill-[#FF8C00] text-[#FF8C00]" />
                                      : <StarOff className="w-3.5 h-3.5 text-gray-300" />
                                    }
                                  </button>
                                </div>
                                  <p className="text-sm text-[#616161]">{booking.email}</p>
                              </div>
                            </td>
                            <td className="py-3 px-4">
                              <div className="flex items-center gap-3">
                                <div className="flex items-center gap-1.5">
                                  <User className="w-4 h-4 text-[#616161]" />
                                  <span className="text-sm font-medium text-[#212121]" style={{ fontFamily: 'var(--font-work-sans, Work Sans, sans-serif)' }}>
                                    {booking.adults}
                                  </span>
                                </div>
                                {booking.children > 0 && (
                                  <div className="flex items-center gap-1.5">
                                    <Baby className="w-4 h-4 text-[#616161]" />
                                    <span className="text-sm font-medium text-[#212121]" style={{ fontFamily: 'var(--font-work-sans, Work Sans, sans-serif)' }}>
                                      {booking.children}
                                    </span>
                                  </div>
                                )}
                              </div>
                            </td>
                            <td className="py-3 px-4">
                              <p className="text-sm text-[#212121]" style={{ fontFamily: 'var(--font-work-sans, Work Sans, sans-serif)' }}>
                                {booking.checkInDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                              </p>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Mobile: List/Cards */}
            <div className="lg:hidden">
              {loading ? (
                <div className="space-y-3">
                  {[...Array(ITEMS_PER_PAGE)].map((_, i) => (
                    <div key={i} className="p-4 border border-[#E0E0E0] rounded-xl">
                      <div className="flex items-center gap-3 mb-2">
                        <div className="w-10 h-10 rounded-full bg-[#F5F5F5] animate-pulse" />
                        <div className="flex-1 space-y-2">
                          <div className="h-4 w-32 bg-[#F5F5F5] rounded animate-pulse" />
                          <div className="h-3 w-40 bg-[#F5F5F5] rounded animate-pulse" />
                        </div>
                      </div>
                      <div className="h-3 w-24 bg-[#F5F5F5] rounded animate-pulse" />
                    </div>
                  ))}
                </div>
              ) : (
                <BookingsList data={paginatedBookings} onVipToggle={handleVipToggle} />
              )}
            </div>
          </>
        )}

        {/* Pagination */}
        <div className="flex items-center justify-between mt-4 pt-4 border-t border-[#E0E0E0]">
        <p
          className="text-xs md:text-sm font-medium text-[#424242]"
          style={{ fontFamily: 'var(--font-work-sans, Work Sans, sans-serif)' }}
        >
          {!loading && !loadError && bookings.length > 0 ? `${startIndex + 1} to ${startIndex + bookings.length}` : `Page ${currentPage}`}
        </p>

        <div className="flex items-center gap-1">
          <button
            onClick={() => changePage(-1)}
            disabled={loading || currentPage === 1}
            className="p-2 rounded-lg hover:bg-white disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
            aria-label="Previous page"
            suppressHydrationWarning
          >
            <ChevronLeft className="w-5 h-5 text-[#616161]" />
          </button>

          <span aria-current="page" className="px-3 text-sm font-semibold">{currentPage}</span>

          <button
            onClick={() => changePage(1)}
            disabled={loading || loadError || !pagination.hasMore}
            className="p-2 rounded-lg hover:bg-white disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
            aria-label="Next page"
            suppressHydrationWarning
          >
            <ChevronRight className="w-5 h-5 text-[#616161]" />
          </button>
        </div>
        </div>
      </div>
    </div>
  );
}
