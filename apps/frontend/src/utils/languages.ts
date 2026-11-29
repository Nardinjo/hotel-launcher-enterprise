import { GUEST_LANGUAGES } from '@hle/shared';

/** Display name for a guest language code, falling back to the code itself. */
export const languageName = (code: string): string => GUEST_LANGUAGES[code] ?? code;

/** Today's date (YYYY-MM-DD) in the hotel's time zone, which is what check-in dates are compared against. */
export const hotelToday = (timeZone: string): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
