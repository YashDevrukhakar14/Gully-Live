export function validateNumbers(generated: string, facts: number[]): boolean {
  const allowed = new Set(facts.map((n) => String(n)));
  return [...generated.matchAll(/\b\d+(?:\.\d+)?\b/g)].every((match) => allowed.has(match[0]));
}
export function safeSummary(generated: string, fallback: string, facts: number[]): string {
  return validateNumbers(generated, facts) ? generated : fallback;
}
