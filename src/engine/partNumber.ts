// ADE part numbers: PREFIX-MIDDLE-SUFFIX, e.g. 160-SS-A34501.
//
// The suffix is the CQR number without its hyphen plus the two-digit option number
// (CQR A345, option 1 → A34501). The prefix and middle come from the product:
//
//   2 Piece Suspension      160-(SS|SP)    by brand: SlipNShip = SS, Storque Pack = SP
//   UniPack                 153-(SS|SP)
//   RSC box / RETT roll end 115|116-A4     by corrugate (below)
//   SlingSpring             115|116-04
//   SlipNShip / Storque     115|116-(SS|SP)
//
// Corrugate: single wall (E, C or B flute) = 115, double wall (B/C) = 116, plastic = 114.
// Other, less common products have their own rules, not yet set up: those get no number.

export interface PartInputs {
  /** CQR number, e.g. "A345" */
  cqrNumber: string;
  /** Option column, 1-6 */
  option: number;
  /** Item description, e.g. "SlipNShip™" */
  itemName: string;
  /** Product style, e.g. "2 Piece Suspension" (the option's Revision Comments on the CQR) */
  style: string;
  /** Board material, e.g. "275# B/C Kraft" */
  board: string;
}

const flat = (s: string) => s.replace(/[™®©]/g, '').replace(/\s+/g, ' ').trim();

/** "2 Piece Suspension", "Two-piece suspension", "2pc Suspension", ... */
export const isTwoPieceSuspension = (text: string) =>
  /\b(2|two)\s*-?\s*(pc|pcs|piece|pieces)\b.*suspension/i.test(flat(text));

/** SS for SlipNShip, SP for Storque Pack, '' if neither */
export function brandCode(text: string): string {
  const t = flat(text);
  if (/slip\s*-?\s*n\s*-?\s*ship/i.test(t)) return 'SS';
  if (/storque/i.test(t)) return 'SP';
  return '';
}

/** 114 plastic, 116 double wall (B/C), 115 single wall (E, C or B flute); '' when it can't tell */
export function corrugateCode(board: string): string {
  const b = flat(board);
  if (!b) return '';
  if (/plastic|coroplast|polypropylene|\bpp\b/i.test(b)) return '114';
  if (/\b[A-F]\s*\/\s*[A-F]\b|\bBC\b|double\s*wall|\bDW\b/i.test(b)) return '116';
  if (/\b[EBC]\b|\b[EBC][\s-]*flute|single\s*wall|\bSW\b/i.test(b)) return '115';
  return '';
}

/** "A345", option 1 → "A34501" */
export function partSuffix(cqrNumber: string, option: number): string {
  const cqr = cqrNumber.replace(/[\s-]+/g, '').toUpperCase();
  return cqr ? `${cqr}${String(option).padStart(2, '0')}` : '';
}

/** The ADE part number for an option, or '' when no rule covers the product (yet). */
export function partNumberFor(p: PartInputs): string {
  const suffix = partSuffix(p.cqrNumber, p.option);
  if (!suffix) return '';
  const all = flat(`${p.style} ${p.itemName}`);
  const brand = brandCode(all);
  const corr = corrugateCode(p.board);
  const make = (prefix: string, middle: string) => (prefix && middle ? `${prefix}-${middle}-${suffix}` : '');

  if (isTwoPieceSuspension(all)) return make('160', brand);
  if (/\buni\s*-?\s*pack\b/i.test(all)) return make('153', brand);
  if (/\bRSC\b|\bRETT\b|roll\s*-?\s*end/i.test(all)) return make(corr, 'A4');
  if (/sling\s*-?\s*spring/i.test(all)) return make(corr, '04');
  if (brand) return make(corr, brand);
  return '';
}

/** True for a finished part number like "115-SS-A35002", as opposed to the "A350-02" placeholder. */
export const isFullPartNumber = (s: string) => /^\d{3}-[A-Z0-9]{2}-[A-Z0-9]+$/i.test(s.trim());
