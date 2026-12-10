'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { HistoryToolbar, type VisitedFilter, type SortBy, type SortDir } from './_components/HistoryToolbar';
import { HistoryTable, type HistoryBooking } from './_components/HistoryTable';
import { HistoryCard } from './_components/HistoryCard';
import { format } from 'date-fns';
import { toast } from 'sonner';
import { authenticatedFetch } from '@/lib/firebase/authenticated-fetch';

// ─── Debounce Hook ────────────────────────────────────────────────────────────
function useDebounce<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return debounced;
}

// ─── API Response Shape ───────────────────────────────────────────────────────
const HISTORY_ENDPOINT = '/api/admin/bookings/history';
const DESKTOP_QUERY = '(min-width: 64rem)';
const MOBILE_PAGE_SIZE = 20;
const EMPTY_ROWS: HistoryBooking[] = [];

function subscribeViewport(callback: () => void) {
  const query = window.matchMedia(DESKTOP_QUERY);
  query.addEventListener('change', callback);
  return () => query.removeEventListener('change', callback);
}

function getViewport() {
  return window.matchMedia(DESKTOP_QUERY).matches ? 'desktop' as const : 'mobile' as const;
}

const getServerViewport = (): 'unknown' => 'unknown';

type HistoryResponse = { success: true; bookings: HistoryBooking[]; total: number } | { success: false };
type HistoryResult = {
  scope: string; requestUrl: string; rows: HistoryBooking[]; total: number; hasMore: boolean; failed?: true;
};

// ─── Build URL params ─────────────────────────────────────────────────────────
function buildParams(opts: {
  search: string;
  date: Date | undefined;
  visitedFilter: VisitedFilter;
  sortBy: SortBy;
  sortDir: SortDir;
}): URLSearchParams {
  const p = new URLSearchParams();
  if (opts.search.length >= 2) p.set('search', opts.search);
  if (opts.date) p.set('date', format(opts.date, 'yyyy-MM-dd'));
  if (opts.visitedFilter !== 'all') p.set('visitedFilter', opts.visitedFilter);
  p.set('sortBy', opts.sortBy);
  p.set('sortDir', opts.sortDir);
  return p;
}

const FONT = 'var(--font-work-sans, Work Sans, sans-serif)';

// ─── Main Page ────────────────────────────────────────────────────────────────
export default function HistoryPage() {
  // ─ Shared filter state ─
  const [search, setSearch] = useState('');
  const [date, setDate] = useState<Date | undefined>(undefined);
  const [visitedFilter, setVisitedFilter] = useState<VisitedFilter>('all');
  const [sortBy, setSortBy] = useState<SortBy>('date');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const debouncedSearch = useDebounce(search, 450);

  const viewport = useSyncExternalStore(subscribeViewport, getViewport, getServerViewport);
  const [pageSize, setPageSize] = useState(10);
  const [pageSelection, setPageSelection] = useState({ scope: '', page: 1, offset: 0 });
  const [result, setResult] = useState<HistoryResult | null>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);

  const filters = buildParams({ search: debouncedSearch, date, visitedFilter, sortBy, sortDir });
  const scope = `${viewport}:${filters}`;
  if (pageSelection.scope !== scope) {
    setPageSelection({ scope, page: 1, offset: 0 });
  }
  const page = pageSelection.scope === scope ? pageSelection.page : 1;
  const offset = viewport === 'mobile'
    ? (pageSelection.scope === scope ? pageSelection.offset : 0)
    : (page - 1) * pageSize;
  filters.set('limit', String(viewport === 'mobile' ? MOBILE_PAGE_SIZE : pageSize));
  filters.set('offset', String(offset));
  const requestUrl = `${HISTORY_ENDPOINT}?${filters}`;

  const scopedResult = result?.scope === scope ? result : null;
  const pending = !scopedResult || scopedResult.requestUrl !== requestUrl;
  const total = scopedResult?.total ?? 0;
  const rows = scopedResult?.rows ?? EMPTY_ROWS;
  const mobileRows = viewport === 'mobile' ? rows : EMPTY_ROWS;
  const mobileLoading = viewport === 'unknown' || (pending && offset === 0);
  const mobileLoadingMore = viewport === 'mobile' && pending && offset > 0;
  const canLoadMore = viewport === 'mobile' && !pending && scopedResult?.hasMore === true;

  useEffect(() => {
    if (viewport === 'unknown') return;
    const controller = new AbortController();
    const { signal } = controller;
    // Strict Mode cleans up the first setup before this microtask executes.
    queueMicrotask(async () => {
      if (signal.aborted) return;
      try {
        const response = await authenticatedFetch(requestUrl, { signal });
        const data = await response.json() as HistoryResponse;
        if (!response.ok || !data.success) throw new Error('Unable to load booking history.');
        if (signal.aborted) return;
        setResult((previous) => {
          const existing = viewport === 'mobile' && offset > 0 && previous?.scope === scope
            ? previous.rows : EMPTY_ROWS;
          const seen = new Set(existing.map((row) => row.id));
          return {
            scope, requestUrl, total: data.total,
            hasMore: data.bookings.length === MOBILE_PAGE_SIZE && offset + data.bookings.length < data.total,
            rows: [...existing, ...data.bookings.filter((row) => !seen.has(row.id))],
          };
        });
      } catch (error) {
        if (signal.aborted) return;
        console.error(error);
        setResult((previous) => ({
          scope, requestUrl, failed: true, hasMore: false,
          rows: viewport === 'mobile' && offset > 0 && previous?.scope === scope
            ? previous.rows : EMPTY_ROWS,
          total: previous?.scope === scope ? previous.total : 0,
        }));
      }
    });
    return () => controller.abort();
  }, [viewport, scope, requestUrl, offset]);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!canLoadMore || !sentinel || typeof IntersectionObserver === 'undefined') return;
    let active = true;
    const observer = new IntersectionObserver(([entry]) => {
      if (!active || !entry?.isIntersecting) return;
      // Ignore duplicate notifications and notifications queued by an old observer.
      setPageSelection((previous) => previous.scope === scope && previous.offset === offset
        ? { ...previous, offset: offset + MOBILE_PAGE_SIZE }
        : previous);
    }, { rootMargin: '200px' });
    observer.observe(sentinel);
    return () => {
      active = false;
      observer.disconnect();
    };
  }, [canLoadMore, scope, offset]);

  const setPage = (value: number) => setPageSelection({ scope, page: value, offset: 0 });

  const handleSortChange = (by: SortBy, dir: SortDir) => {
    setSortBy(by);
    setSortDir(dir);
  };

  const handleVipToggle = useCallback(async (visitorId: string, newIsVip: boolean) => {
    const update = (prev: HistoryBooking[]) =>
      prev.map(b => b.visitorId === visitorId ? { ...b, isVip: newIsVip } : b);
    setResult((previous) => previous && { ...previous, rows: update(previous.rows) });
    try {
      const res = await authenticatedFetch(`/api/admin/visitors/${visitorId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isVip: newIsVip }),
      });
      if (!res.ok) throw new Error();
      toast.success(newIsVip ? 'Marked as VIP' : 'VIP removed');
    } catch {
      const revert = (prev: HistoryBooking[]) =>
        prev.map(b => b.visitorId === visitorId ? { ...b, isVip: !newIsVip } : b);
      setResult((previous) => previous && { ...previous, rows: revert(previous.rows) });
      toast.error('Failed to update VIP status');
    }
  }, []);

  return (
    <div className="min-h-full bg-[#F8F8F8]" style={{ fontFamily: FONT }}>
      {/* Desktop Title — scrolls with page, sits above toolbar */}
      <div className="hidden lg:block pb-5">
        <h1
          className="text-2xl font-bold text-[#212121]"
          style={{ fontFamily: FONT }}
        >
          Booking History
        </h1>
        <p className="text-sm text-[#616161] mt-1" style={{ fontFamily: FONT }}>
          Manage and review past reservations.
        </p>
      </div>

      {/* Mobile Title */}
      <div className="lg:hidden pb-2">
        <h1 className="text-lg font-bold text-[#212121]" style={{ fontFamily: FONT }}>
          Booking History
        </h1>
        {!mobileLoading && (
          <p className="text-xs text-[#9E9E9E] mt-0.5" style={{ fontFamily: FONT }}>
            {total} {total === 1 ? 'booking' : 'bookings'}
          </p>
        )}
      </div>

      {/* Sticky Toolbar */}
      <HistoryToolbar
        search={search}
        onSearchChange={setSearch}
        date={date}
        onDateChange={setDate}
        visitedFilter={visitedFilter}
        onVisitedFilterChange={setVisitedFilter}
        sortBy={sortBy}
        sortDir={sortDir}
        onSortChange={handleSortChange}
      />

      {/* ── DESKTOP CONTENT ── */}
      <div className="hidden lg:block pt-6 pb-8">
        <HistoryTable
          bookings={viewport === 'desktop' ? rows : EMPTY_ROWS}
          total={total}
          page={page}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={(s) => { setPageSize(s); setPage(1); }}
          loading={pending}
          onVipToggle={handleVipToggle}
        />
      </div>


      {/* ── MOBILE CONTENT ── */}
      <div className="lg:hidden">
        <div className="py-4 space-y-3">
          {mobileLoading ? (
            Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="bg-white rounded-2xl p-4 border border-[#F0F0F0]">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-full bg-[#F5F5F5] animate-pulse" />
                  <div className="flex-1 space-y-2">
                    <div className="h-4 bg-[#F5F5F5] rounded animate-pulse w-2/3" />
                    <div className="h-3 bg-[#F5F5F5] rounded animate-pulse w-1/2" />
                  </div>
                </div>
              </div>
            ))
          ) : mobileRows.length === 0 ? (
            <div className="py-16 text-center">
              <p className="text-sm text-[#9E9E9E]" style={{ fontFamily: FONT }}>
                No bookings found
              </p>
            </div>
          ) : (
            mobileRows.map((b) => <HistoryCard key={b.id} booking={b} onVipToggle={handleVipToggle} />)
          )}

          {/* Load-more skeletons — inline in list, not pinned to bottom */}
          {mobileLoadingMore && (
            Array.from({ length: 3 }).map((_, i) => (
              <div key={`skeleton-more-${i}`} className="bg-white rounded-2xl p-4 border border-[#F0F0F0]">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-full bg-[#F5F5F5] animate-pulse" />
                  <div className="flex-1 space-y-2">
                    <div className="h-4 bg-[#F5F5F5] rounded animate-pulse w-2/3" />
                    <div className="h-3 bg-[#F5F5F5] rounded animate-pulse w-1/2" />
                  </div>
                </div>
              </div>
            ))
          )}

          {/* End of list — shown when all data is loaded */}
          {!pending && !scopedResult?.failed && mobileRows.length > 0 && !canLoadMore && (
            <p className="py-6 text-center text-xs text-[#BDBDBD]" style={{ fontFamily: FONT }}>
              All {total} {total === 1 ? 'booking' : 'bookings'} loaded
            </p>
          )}

          {/* Sentinel — always rendered, outside conditionals */}
          <div ref={sentinelRef} className="h-1" />
        </div>
      </div>
    </div>
  );
}
