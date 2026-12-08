import { SITE } from "./site";

type Gtag = (...args: unknown[]) => void;

/**
 * Tells Google Ads a client finished a booking. Safe to call anywhere: it does
 * nothing when the Google tag has not loaded (ad blockers, admin pages).
 */
export function trackBooking(booking: { id?: unknown; value?: unknown }): void {
  if (typeof window === "undefined") return;
  const gtag = (window as unknown as { gtag?: Gtag }).gtag;
  if (typeof gtag !== "function") return;
  const value = typeof booking.value === "number" && booking.value > 0 ? booking.value : undefined;
  const details = { value, currency: "EGP", transaction_id: booking.id ? String(booking.id) : undefined };
  gtag("event", "book_appointment", details);
  if (SITE.googleAdsBookingLabel) {
    gtag("event", "conversion", { send_to: `${SITE.googleAdsId}/${SITE.googleAdsBookingLabel}`, ...details });
  }
}
