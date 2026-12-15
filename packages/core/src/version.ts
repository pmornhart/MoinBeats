/*
 * Versionsnummer wie 0.10.0 oder 1.2.3.
 * Matches: "0.10.0", "12.0.3"
 * Rejects: "0.10", "v1.0.0", "1.0.0-beta"
 * https://regex101.com/?regex=%5E%5Cd%2B%5C.%5Cd%2B%5C.%5Cd%2B%24
 */
const VERSION_PATTERN = /^\d+\.\d+\.\d+$/;

export const isVersion = (value: string): boolean => VERSION_PATTERN.test(value.trim());

/** Ist candidate neuer als current? Vergleicht Zahl für Zahl (0.10.0 ist neuer als 0.9.0). */
export function isNewerVersion(candidate: string, current: string): boolean {
  if (!isVersion(candidate) || !isVersion(current)) return false;
  const a = candidate.trim().split('.').map(Number);
  const b = current.trim().split('.').map(Number);
  for (let i = 0; i < a.length; i += 1) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff > 0;
  }
  return false;
}
