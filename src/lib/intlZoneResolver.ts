import { IIntlZone } from '../models/internationalRateCardModel';

/**
 * Canonicalize a country name for matching across partner sheets that spell the
 * same country differently (e.g. "Antigua & Barbuda" vs "Antigua And Barbuda").
 * Lowercases, maps & → and, and collapses punctuation/whitespace.
 */
export const canonicalCountry = (s: string): string =>
  s.trim().toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * Resolve a destination country to a zone within a single rate card.
 * Explicit country match wins; otherwise the card's fallback zone is used.
 * Returns null if the country isn't mapped and there's no fallback zone.
 */
export function resolveIntlZone(country: string, zones: IIntlZone[]): IIntlZone | null {
  const target = canonicalCountry(country);

  for (const zone of zones) {
    if (zone.countries.some(c => canonicalCountry(c) === target)) return zone;
  }

  return zones.find(z => z.isFallback) ?? null;
}
