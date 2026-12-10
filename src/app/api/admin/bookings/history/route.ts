import type { NextRequest } from 'next/server';
import { getBookingList } from '@/lib/firebase/booking-list';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const response = await getBookingList(request, 'history');
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}
