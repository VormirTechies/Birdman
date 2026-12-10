export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import {
  BookingCapacityExceededError,
  BookingCutoffError,
  BookingDateClosedError,
} from '@/lib/firebase/booking-capacity';
import { getAdminDb } from '@/lib/firebase/admin';
import { createFirestoreBooking } from '@/lib/firebase/bookings';
import { getBookingList } from '@/lib/firebase/booking-list';
import { publicBookingSubmissionSchema } from '@/models/firestore/booking';
import { BookingContactLimitError } from '@/lib/booking-policy';
import { bookingContactLimitResponse } from '@/lib/booking-limit-response';
import { limitBookingAttempts } from '@/lib/firebase/booking-attempt-limit';
import { isWithinPublicBookingWindow, PUBLIC_BOOKING_WINDOW_DAYS } from '@/lib/booking-window';

console.log('[api/bookings] module loaded');

type BookingForEmail = {
  id: string;
  bookingNumber: number;
  visitorId: string | null;
  visitorName: string;
  phone: string;
  email: string | null;
  adults: number;
  children: number;
  numberOfGuests: number;
  bookingDate: string;
  bookingTime: string;
  confirmationSent: boolean;
  reminderSent: boolean;
  reminderSentAt: Date | null;
  status: string;
  visited: boolean;
  createdAt: Date;
  updatedAt: Date;
};

function firebaseEnvPresence() {
  return {
    FIREBASE_PROJECT_ID: Boolean(process.env.FIREBASE_PROJECT_ID),
    FIREBASE_CLIENT_EMAIL: Boolean(process.env.FIREBASE_CLIENT_EMAIL),
    FIREBASE_PRIVATE_KEY: Boolean(process.env.FIREBASE_PRIVATE_KEY),
  };
}

function isFirebaseAdminConfigError(error: unknown) {
  if (!(error instanceof Error)) return false;
  return (
    error.message.includes('Missing Firebase Admin credentials') ||
    error.message.includes('Failed to parse private key') ||
    error.message.includes('Invalid PEM formatted message') ||
    error.message.includes('Firebase Admin configuration')
  );
}

function isValidationError(error: unknown) {
  return (
    typeof error === 'object' &&
    error !== null &&
    'issues' in error &&
    Array.isArray((error as { issues?: unknown }).issues)
  );
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Unknown error';
}

function logSafeError(message: string, error: unknown) {
  if (error instanceof Error) {
    console.error(message, {
      name: error.name,
      message: error.message,
    });
    return;
  }

  console.error(message, error);
}

export async function POST(request: NextRequest) {
  const rateLimit = await limitBookingAttempts(request, 'create');
  if (rateLimit) return rateLimit;
  console.log('[api/bookings] POST started');
  console.log('[api/bookings] Firebase env presence', firebaseEnvPresence());

  try {
    console.log('[api/bookings] parsing request body');
    const body = await request.json();
    const normalizedBody: Record<string, unknown> = {
      ...body,
      visitorName: body.visitorName ?? body.visitor_name,
      bookingDate: body.bookingDate ?? body.booking_date,
      bookingTime: body.bookingTime ?? body.booking_time,
    };
    delete normalizedBody.visitor_name;
    delete normalizedBody.booking_date;
    delete normalizedBody.booking_time;
    // Retain backward compatibility while computing the total exclusively
    // from adults + children on the server.
    delete normalizedBody.numberOfGuests;
    delete normalizedBody.number_of_guests;
    const now = new Date();
    const validatedData = publicBookingSubmissionSchema.refine(
      data => isWithinPublicBookingWindow(data.bookingDate, now),
      { path: ['bookingDate'], message: `Booking date must be between today and ${PUBLIC_BOOKING_WINDOW_DAYS} days ahead (India time).` }
    ).parse(normalizedBody);

    console.log('[api/bookings] creating Firestore booking');
    const created = await createFirestoreBooking(validatedData, {
      source: 'public',
      enforceCutoff: true,
      now,
    });

    console.log('[api/bookings] Firestore booking created');
    const booking: BookingForEmail = {
      id: created.id,
      bookingNumber: created.bookingNumber,
      visitorId: null,
      visitorName: created.visitorName,
      phone: created.phone,
      email: created.email,
      adults: created.adults,
      children: created.children,
      numberOfGuests: created.numberOfGuests,
      bookingDate: created.bookingDate,
      bookingTime: created.bookingTime,
      confirmationSent: false,
      reminderSent: false,
      reminderSentAt: null,
      status: 'confirmed',
      visited: false,
      createdAt: now,
      updatedAt: now,
    };

    // Admin alerts are queued atomically by createFirestoreBooking.
    let emailSent = false;
    if (booking.email) {
      try {
        console.log('[api/bookings] loading email sender');
        const { sendBookingConfirmation } = await import('@/lib/email');
        const emailResult = await sendBookingConfirmation(booking);
        emailSent = emailResult.success;

        if (emailResult.success) {
          await getAdminDb().collection('bookings').doc(booking.id).update({
            confirmationSent: true,
            updatedAt: FieldValue.serverTimestamp(),
          });
        } else {
          console.error('[api/bookings] Email sender returned failure, but booking created', {
            error: emailResult.error,
          });
        }
      } catch (emailError) {
        logSafeError('[api/bookings] Email send failed, but booking created', emailError);
      }
    }

    console.log('[api/bookings] POST completed successfully');
    return NextResponse.json(
      {
        success: true,
        booking: {
          id: booking.id,
          bookingNumber: booking.bookingNumber,
          bookingCode: created.bookingCode,
          visitorName: booking.visitorName,
          bookingDate: booking.bookingDate,
          bookingTime: booking.bookingTime,
          adults: booking.adults,
          children: booking.children,
          numberOfGuests: booking.numberOfGuests,
          status: booking.status,
        },
        emailSent,
      },
      { status: 201 }
    );
  } catch (error) {
    if (error instanceof BookingContactLimitError) return bookingContactLimitResponse(error);
    logSafeError('[api/bookings] POST failed', error);

    if (error instanceof BookingCapacityExceededError) {
      const available = error.availableGuests;
      return NextResponse.json(
        {
          success: false,
          code: error.code,
          error: `Only ${available} ${available === 1 ? 'seat is' : 'seats are'} available for this date.`,
          available,
          requested: error.requestedGuests,
          maxCapacity: error.maxCapacity,
        },
        { status: 409 }
      );
    }

    if (error instanceof BookingDateClosedError || error instanceof BookingCutoffError) {
      return NextResponse.json(
        { success: false, code: error.code, error: error.message },
        { status: 409 }
      );
    }

    if (isValidationError(error)) {
      const details = (error as { issues: Array<{ path: Array<string | number>; message: string }> })
        .issues.map((issue) => ({
          field: issue.path.join('.'),
          message: issue.message,
        }));

      return NextResponse.json(
        {
          success: false,
          code: 'BOOKING_VALIDATION_ERROR',
          error: 'Validation failed',
          details,
        },
        { status: 400 }
      );
    }

    if (isFirebaseAdminConfigError(error)) {
      return NextResponse.json(
        {
          success: false,
          code: 'FIREBASE_ADMIN_CONFIG_ERROR',
          error: 'Firebase Admin configuration failed',
        },
        { status: 500 }
      );
    }

    return NextResponse.json(
      {
        success: false,
        code: 'BOOKING_API_ERROR',
        error: errorMessage(error),
      },
      { status: 500 }
    );
  }
}

export async function GET(request: NextRequest) {
  return getBookingList(request, 'shared');
}
