export interface BookingHistoryRow {
  id: string;
  visitorName: string;
  phone: string;
  email: string | null;
  adults: number;
  children: number;
  bookingDate: string;
  bookingTime: string;
  visited: boolean;
  isVip: boolean;
  visitorId?: string;
}
