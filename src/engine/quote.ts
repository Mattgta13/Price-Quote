// Turns CQR data plus the user's option choices into a quote document.
import { addDays, todayIso } from './cells';
import { hasPrices, type CqrData, type CqrOption } from './cqr';
import { salesPersonFor, type SalesPerson } from './sales';

/** Line-item rows available on the quote template (rows 17-34). */
export const LINE_ROWS = 18;
export const EXPIRATION_DAYS = 45;

export const TOOLING_COMMENT =
  'All tooling (cutting die, print plate, etc.) is the property of and proprietary to ADE, Inc.';
export const BLANKET_COMMENT =
  'This quote contains a blanket order commitment for a 6 month period, buyer is responsible for the entire balance of the blanket order at the end of the blanket period. Buyer may release in varying unit load quantities as needed throughout the entirety of the blanket period. Buyer is invoiced for product and shipping per release.';

export type Pricing = 'amortized' | 'notAmortized';

export interface OptionChoice {
  index: number;
  include: boolean;
  pricing: Pricing;
  part: string;
  descLines: string[];
}

export interface QuoteLine {
  part: string;
  unit: string;
  desc: string;
  qty: number | null;
  price: number | null;
  terms: string;
}

export interface QuoteDoc {
  date: string;
  expiration: string;
  cqrNumber: string;
  customerId: string;
  customer: {
    name: string;
    company: string;
    street: string;
    cityStZip: string;
    phone: string;
    email: string;
  };
  terms: {
    orderType: string;
    blanketLength: string;
    releaseQty: string;
    overages: string;
    leadTime: string;
    payment: string;
  };
  shipping: {
    unit: string;
    qtyCase: string;
    qtyPallet: string;
    palletWeight: string;
    freight: string;
    currency: string;
  };
  lines: QuoteLine[];
  comments: string;
  /** Who the customer contacts about the quote */
  sales: SalesPerson;
}

export type Shipping = QuoteDoc['shipping'];

/** Used when the CQR doesn't list a weight for the option. */
export const DEFAULT_PALLET_WEIGHT = '600 lbs';

/** One printed quote sheet: the line items and shipping details for a single CQR option. */
export interface QuoteSheet {
  /** The CQR option (1-6) this sheet quotes */
  option: number;
  lines: QuoteLine[];
  shipping: Shipping;
  /** True once the user has changed the lines by hand */
  edited: boolean;
  /** Highlighter marks: piece of the sheet (see QuotePreview data-hl keys) → colour */
  highlights?: Record<string, string>;
}

export const emptyLine = (): QuoteLine => ({ part: '', unit: '', desc: '', qty: null, price: null, terms: '' });

export const isBlankLine = (l: QuoteLine) =>
  !l.part && !l.unit && !l.desc && l.qty === null && l.price === null && !l.terms;

const DIMS = /\d.*\bx\b.*\d/i;

export function defaultDescLines(o: CqrOption, palletized: boolean): string[] {
  const lines: string[] = [];
  if (o.itemName) lines.push(`${o.itemName} Insert`);
  const material = [o.board, o.film ? `w/ ${o.film} film attached` : ''].filter(Boolean).join(' ');
  if (material) lines.push(material);
  if (o.dimensions) lines.push(`Assembled OD: ${o.dimensions}`);

  const extras = [...o.extra];
  if (o.pieces) {
    if (palletized) {
      let line = `${o.pieces}/Pallet`;
      if (extras[0] && DIMS.test(extras[0].value)) line += ` - Dims: ${extras.shift()!.value}`;
      lines.push(line);
    } else {
      lines.push(`${o.pieces}/Case`);
    }
  }
  for (const e of extras) {
    lines.push(/^NOTES?$/i.test(e.label) || !e.label ? e.value : `${titleCase(e.label)}: ${e.value}`);
  }
  return lines;
}

function titleCase(s: string) {
  return s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

export function defaultChoice(o: CqrOption, palletized: boolean): OptionChoice {
  const pricing: Pricing =
    hasPrices(o, 'notAmortized') || !hasPrices(o, 'amortized') ? 'notAmortized' : 'amortized';
  return {
    index: o.index,
    include: false,
    pricing,
    part: o.inventoryNo || o.customerPart,
    descLines: defaultDescLines(o, palletized),
  };
}

/** Lays out the line-item rows for the chosen options, in the example quote's style. */
export function buildLines(cqr: CqrData, choices: OptionChoice[]): QuoteLine[] {
  const lines: QuoteLine[] = [];
  const chosen = choices.filter((c) => c.include);
  chosen.forEach((choice, n) => {
    const opt = cqr.options.find((o) => o.index === choice.index);
    if (!opt) return;
    if (n > 0) lines.push(emptyLine());

    const desc = choice.descLines.length ? choice.descLines : [''];
    const prices = opt[choice.pricing];
    const tiers = cqr.releases
      .map((r, i) => ({ qty: r.qty, terms: r.terms, price: prices[i] ?? null }))
      .filter((t) => t.qty !== null || t.price !== null);

    // Description fills down; the price tiers start on the last description line.
    const start = lines.length;
    const tierStart = Math.max(0, desc.length - 1);
    const height = Math.max(desc.length, tierStart + tiers.length);
    for (let i = 0; i < height; i++) lines.push(emptyLine());
    lines[start].part = choice.part;
    lines[start].unit = 'Each';
    desc.forEach((d, i) => (lines[start + i].desc = d));
    tiers.forEach((t, i) => {
      const l = lines[start + tierStart + i];
      l.qty = t.qty;
      l.price = t.price;
      l.terms = t.terms;
    });

    const charges: QuoteLine[] = [];
    if (choice.pricing === 'notAmortized' && opt.setup > 0) {
      charges.push({
        part: 'Tooling',
        unit: 'Each',
        desc: `One time setup charge${choice.part ? ` for ${choice.part}` : ''}`,
        qty: 1,
        price: opt.setup,
        terms: '',
      });
    }
    if (opt.printPlate > 0) {
      charges.push({ part: 'Tooling', unit: 'Each', desc: `One time print plate charge${choice.part ? ` for ${choice.part}` : ''}`, qty: 1, price: opt.printPlate, terms: '' });
    }
    if (opt.sample > 0) {
      charges.push({ part: 'Samples', unit: 'Each', desc: `Sample charge${choice.part ? ` for ${choice.part}` : ''}`, qty: 1, price: opt.sample, terms: '' });
    }
    if (charges.length) lines.push(emptyLine(), ...charges);
  });
  return lines;
}

const withLbs = (v: string) => (/^\d[\d,.]*$/.test(v.trim()) ? `${v.trim()} lbs` : v.trim());

/** Shipping details for one option, from what the CQR knows about it. */
export function shippingFor(cqr: CqrData, opt?: CqrOption): Shipping {
  const sh: Shipping = {
    unit: cqr.shipUnit,
    qtyCase: '',
    qtyPallet: '',
    palletWeight: DEFAULT_PALLET_WEIGHT,
    freight: 'Not Included',
    currency: 'USD',
  };
  if (!opt) return sh;
  if (opt.pieces) {
    if (/CASE/i.test(opt.piecesLabel)) sh.qtyCase = opt.pieces;
    else if (/PALLET/i.test(opt.piecesLabel) || cqr.palletized) sh.qtyPallet = opt.pieces;
    else sh.qtyCase = opt.pieces;
  }
  for (const e of opt.extra) {
    if (/WEIGHT|\bWT\b/i.test(e.label)) sh.palletWeight = withLbs(e.value);
    else if (/PALLET/i.test(e.label) && !sh.qtyPallet) sh.qtyPallet = e.value;
  }
  return sh;
}

/** One sheet per included option, in option order. */
export function buildSheets(cqr: CqrData, choices: OptionChoice[]): QuoteSheet[] {
  return choices
    .filter((c) => c.include)
    .sort((a, b) => a.index - b.index)
    .map((c) => ({
      option: c.index,
      lines: buildLines(cqr, [c]),
      shipping: shippingFor(cqr, cqr.options.find((o) => o.index === c.index)),
      edited: false,
    }));
}

const isBlanket = (terms: string) => /BLANKET|BLKT/i.test(terms);
const isSpot = (terms: string) => /SPOT/i.test(terms);

/** True if the CQR is a blanket order or any of its price tiers is quoted as Blanket. */
function hasBlanket(cqr: CqrData): boolean {
  return cqr.orderType === 'Blanket' || cqr.releases.some((r) => isBlanket(r.terms));
}

/**
 * Type of order for one sheet, from the Terms of its priced rows: "Spot", "Blanket" or
 * "Spot/Blanket" when it has both. '' if no priced row says either.
 */
export function orderTypeFor(lines: QuoteLine[]): string {
  const priced = lines.filter((l) => l.price !== null);
  const spot = priced.some((l) => isSpot(l.terms));
  const blanket = priced.some((l) => isBlanket(l.terms));
  return spot && blanket ? 'Spot/Blanket' : blanket ? 'Blanket' : spot ? 'Spot' : '';
}

/**
 * The document one sheet prints: the shared details with that sheet's lines and shipping. An empty
 * Type of order means "automatic": it comes from the sheet's pricing, else the CQR's order type box.
 */
export function sheetDoc(doc: QuoteDoc, sheet: Pick<QuoteSheet, 'lines' | 'shipping'>, cqrOrderType = ''): QuoteDoc {
  const orderType = doc.terms.orderType.trim() || orderTypeFor(sheet.lines) || cqrOrderType;
  return { ...doc, lines: sheet.lines, shipping: sheet.shipping, terms: { ...doc.terms, orderType } };
}

export function defaultComments(cqr: CqrData): string {
  const parts = [TOOLING_COMMENT];
  if (hasBlanket(cqr)) parts.push(BLANKET_COMMENT);
  return parts.join('\n');
}

export function buildQuote(cqr: CqrData, choices: OptionChoice[], customerId = ''): QuoteDoc {
  const date = cqr.quoteDate || todayIso();
  const blanket = hasBlanket(cqr);
  return {
    date,
    expiration: addDays(date, EXPIRATION_DAYS),
    cqrNumber: cqr.cqrNumber,
    customerId,
    customer: {
      name: cqr.customer.contact,
      company: cqr.customer.company,
      street: cqr.customer.street,
      cityStZip: cqr.customer.cityStZip,
      phone: cqr.customer.phone,
      email: cqr.customer.email,
    },
    terms: {
      // Empty = worked out per sheet from its pricing (see sheetDoc)
      orderType: '',
      blanketLength: blanket ? cqr.blanketPer : '',
      releaseQty: '',
      overages: cqr.overages,
      leadTime: cqr.leadTime,
      payment: 'TBD',
    },
    shipping: shippingFor(cqr, cqr.options.find((o) => choices.some((c) => c.include && c.index === o.index))),
    lines: buildLines(cqr, choices),
    comments: defaultComments(cqr),
    sales: salesPersonFor(cqr.submittedBy),
  };
}

/** Lines with trailing blank rows dropped. */
export function usedLines(lines: QuoteLine[]): QuoteLine[] {
  let end = lines.length;
  while (end > 0 && isBlankLine(lines[end - 1])) end--;
  return lines.slice(0, end);
}

export function lineTotal(l: QuoteLine): number | null {
  if (l.price === null) return null;
  return Math.round(l.price * (l.qty ?? 0) * 100) / 100;
}

/** e.g. "Sample Packaging Co A350 A350-04 Quote 12-1-26.xlsx"; `label` names one sheet's part. */
export function quoteFileName(q: QuoteDoc, ext: string, label = ''): string {
  const [y, m, d] = q.date.split('-').map(Number);
  const date = y ? `${m}-${d}-${String(y).slice(2)}` : '';
  const name = [q.customer.company, q.cqrNumber, label, 'Quote', date].filter(Boolean).join(' ');
  return `${name.replace(/[\\/:*?"<>|]+/g, '-')}.${ext}`;
}
