/**
 * Technician and service lists are always read fresh. They used to be held at
 * the CDN for a minute or more, which made a price or service the salon had
 * just saved look as if it had not been saved.
 */
export const PUBLIC_CATALOG_CACHE = {
  "Cache-Control": "no-store",
} as const;
