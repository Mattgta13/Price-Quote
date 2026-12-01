export const money = (n: number | null | undefined) =>
  n === null || n === undefined
    ? ''
    : '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const qty = (n: number | null | undefined) =>
  n === null || n === undefined ? '' : n.toLocaleString('en-US', { maximumFractionDigits: 4 });

/** "" -> null, "1,600" -> 1600, "$3.85" -> 3.85 */
export function parseNum(s: string): number | null {
  const t = s.replace(/[$,\s]/g, '');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

const KEY = 'price-quote.customerIds';

function loadIds(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}');
  } catch {
    return {};
  }
}

export function savedCustomerId(company: string): string {
  return company ? (loadIds()[company.trim().toLowerCase()] ?? '') : '';
}

export function saveCustomerId(company: string, id: string) {
  if (!company.trim()) return;
  try {
    const ids = loadIds();
    ids[company.trim().toLowerCase()] = id;
    localStorage.setItem(KEY, JSON.stringify(ids));
  } catch {
    /* storage unavailable: nothing to remember */
  }
}
