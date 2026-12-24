/**
 * Checks that every dollar figure in an answer came from data we retrieved.
 * Anything else is flagged to the reader rather than silently trusted.
 */
const MONEY = /(?:C|CA|US)?\$\s?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?/g;

export function moneyIn(text: string): number[] {
  return [...text.matchAll(MONEY)].map((m) => Number(m[1].replace(/,/g, "")) * 100 + (m[2] ? Number(m[2].padEnd(2, "0")) : 0));
}

export function ungroundedAmounts(answer: string, sources: string[]): number[] {
  const known = [...new Set(sources.flatMap(moneyIn))];
  const near = (a: number, b: number) => Math.abs(a - b) <= 1 || (a % 100 === 0 && Math.abs(a - b) < 100); // "$189.99" said as "$190"
  return [...new Set(moneyIn(answer))].filter((a) => {
    if (known.some((k) => near(a, k))) return false;
    // A stated saving is fine when it is the difference between two known prices.
    return !known.some((x) => known.some((y) => x > y && near(a, x - y)));
  });
}
