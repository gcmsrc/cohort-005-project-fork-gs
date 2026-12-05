// ─── Knock recipient ids ───
// Only the Knock adapter knows how Cadence user ids map to Knock's.

export function knockUserId(cadenceUserId: number): string {
  return `cadence-user-${cadenceUserId}`;
}
