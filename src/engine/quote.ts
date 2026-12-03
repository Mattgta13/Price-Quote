// Turns CQR data plus the user's option choices into a quote document.
import { addDays, todayIso } from './cells';
import { hasPrices, type CqrData, type CqrOption } from './cqr';
import { salesLeadTime, salesPersonFor, type SalesPerson } from './sales';
import { isTwoPieceSuspension } from './partNumber';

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
  /** The customer's own part number, printed under ours; '' for none */
  customerPart?: string;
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
    /** Optional line under the street; left out of the sheet when empty */
    suite: string;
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
    currency: string;
  };
  shipping: {
    unit: string;
    qtyCase: string;
    qtyPallet: string;
    palletWeight: string;
    /** "Yes", "No", or '' when the CQR doesn't say */
    doubleStack: string;
    /** e.g. 48" x 40" x 52" */
    palletDims: string;
    freight: string;
  };
  lines: QuoteLine[];
  comments: string;
  /** Who the customer contacts about the quote */
  sales: SalesPerson;
}

export type Shipping = QuoteDoc['shipping'];

/** "Add to Price amount": a percentage and/or a flat amount added to each unit price. */
export interface PriceAdd {
  pct: number | null;
  flat: number | null;
}

const decimals = (n: number) => (String(n).split('.')[1] ?? '').length;

/**
 * A unit price with the add-on: price × (1 + pct/100) + flat. Rounded to cents, or to the base
 * price's own precision (up to 4 places) for prices like $0.0525.
 */
export function addToPrice(price: number, add?: PriceAdd): number {
  const pct = add?.pct ?? 0;
  const flat = add?.flat ?? 0;
  if (!pct && !flat) return price;
  const places = Math.min(4, Math.max(2, decimals(price)));
  const f = 10 ** places;
  // toPrecision trims float noise first, so $1.265 rounds up to $1.27 rather than down from 1.26499…
  return Math.round(Number(((price * (1 + pct / 100) + flat) * f).toPrecision(12))) / f;
}

/** One-time charges (tooling, print plate, samples), which the price add-on leaves alone. */
export const isChargeLine = (l: QuoteLine) => /^(tooling|print plate|samples?)$/i.test(l.part.trim());

/** Every priced product line with the add-on applied; charge lines keep their price. */
export function applyPriceAdd(lines: QuoteLine[], add?: PriceAdd): QuoteLine[] {
  if (!add?.pct && !add?.flat) return lines;
  return lines.map((l) => (l.price === null || isChargeLine(l) ? l : { ...l, price: addToPrice(l.price, add) }));
}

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
  /** Added to every unit price on this sheet */
  priceAdd?: PriceAdd;
}

export const emptyLine = (): QuoteLine => ({ part: '', unit: '', desc: '', qty: null, price: null, terms: '' });

export const isBlankLine = (l: QuoteLine) =>
  !l.part && !l.unit && !l.desc && l.qty === null && l.price === null && !l.terms;

const DIMS = /\d.*\bx\b.*\d/i;

export function defaultDescLines(o: CqrOption, palletized: boolean): string[] {
  const lines: string[] = [];
  if (o.itemName) {
    const suspension = isTwoPieceSuspension(`${o.style} ${o.itemName}`) ? ' 2 Piece Suspension (Half)' : '';
    lines.push(`${o.itemName} Insert${suspension}`);
  }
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
    // Stacking ("Can Double Stack") is shown under Shipping details, not in the description
    if (doubleStackFrom(`${e.label} ${e.value}`)) continue;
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
    part: o.partNumber,
    // Not repeated when the CQR's customer part is already standing in as our part number
    customerPart: o.customerPart && o.customerPart !== o.partNumber ? o.customerPart : '',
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
    // The customer's part number goes in the Part number column on the row below ours
    const custPart = choice.customerPart?.trim();
    if (custPart) {
      if (lines.length === start + 1) lines.push(emptyLine());
      lines[start + 1].part = custPart;
    }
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

/**
 * "Can Double Stack" → Yes; "Do not double stack", "Single stack only", "Not stackable" → No;
 * '' when the text says nothing about stacking.
 */
export function doubleStackFrom(text: string): string {
  const t = text.replace(/[\s-]+/g, ' ').trim();
  if (/\b(do ?n[o']?t|don't|no|not|cannot|can ?not|can't|never)\b.*\b(double )?stack/i.test(t)) return 'No';
  if (/\b(single stack|non ?stackable|not stackable|unstackable)\b/i.test(t)) return 'No';
  if (/\bdouble stack(able|ing|ed)?\b|\bstackable\b/i.test(t)) return 'Yes';
  return '';
}

/** Shipping details for one option, from what the CQR knows about it. */
export function shippingFor(cqr: CqrData, opt?: CqrOption): Shipping {
  const sh: Shipping = {
    unit: cqr.shipUnit,
    qtyCase: '',
    qtyPallet: '',
    palletWeight: DEFAULT_PALLET_WEIGHT,
    doubleStack: '',
    palletDims: '',
    freight: 'Not Included',
  };
  if (!opt) return sh;
  if (opt.pieces) {
    if (/CASE/i.test(opt.piecesLabel)) sh.qtyCase = opt.pieces;
    else if (/PALLET/i.test(opt.piecesLabel) || cqr.palletized) sh.qtyPallet = opt.pieces;
    else sh.qtyCase = opt.pieces;
  }
  for (const e of opt.extra) {
    const stack = doubleStackFrom(`${e.label} ${e.value}`);
    if (stack) {
      sh.doubleStack ||= stack;
      continue;
    }
    if (/WEIGHT|\bWT\b/i.test(e.label)) sh.palletWeight = withLbs(e.value);
    // Dimensions in the notes are the pallet's on a palletized CQR (as on the "400/Pallet - Dims" line)
    else if (!sh.palletDims && DIMS.test(e.value) && (cqr.palletized || /PALLET|DIM/i.test(e.label)))
      sh.palletDims = e.value;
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

export const RELEASE_AS_NEEDED = 'As Needed';
/** Blanket length on a blanket sheet when none is typed in (matches BLANKET_COMMENT) */
export const BLANKET_LENGTH_DEFAULT = '6 Months';

/** The comments without the tooling-ownership sentence (for a sheet with the die amortized). */
export const withoutToolingComment = (comments: string) =>
  comments
    .split('\n')
    .filter((line) => line.trim() !== TOOLING_COMMENT)
    .join('\n');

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
export function sheetDoc(
  doc: QuoteDoc,
  sheet: Pick<QuoteSheet, 'lines' | 'shipping' | 'priceAdd'>,
  cqrOrderType = '',
  /** The sheet's option has the die amortized: no tooling-ownership comment */
  dieAmortized = false,
): QuoteDoc {
  const orderType = doc.terms.orderType.trim() || orderTypeFor(sheet.lines) || cqrOrderType;
  const blanket = isBlanket(orderType);
  // A sheet with a blanket price releases "As Needed" over 6 months unless typed in otherwise
  const releaseQty = doc.terms.releaseQty.trim() || (blanket ? RELEASE_AS_NEEDED : '');
  const blanketLength = doc.terms.blanketLength.trim() || (blanket ? BLANKET_LENGTH_DEFAULT : '');
  const lines = applyPriceAdd(sheet.lines, sheet.priceAdd);
  const comments = dieAmortized ? withoutToolingComment(doc.comments) : doc.comments;
  return {
    ...doc,
    lines,
    comments,
    shipping: sheet.shipping,
    terms: { ...doc.terms, orderType, releaseQty, blanketLength },
  };
}

export function defaultComments(cqr: CqrData): string {
  const parts = [TOOLING_COMMENT];
  if (hasBlanket(cqr)) parts.push(BLANKET_COMMENT);
  return parts.join('\n');
}

/** customerId: one typed in earlier for this company, if any; otherwise the CQR's customer name. */
export function buildQuote(cqr: CqrData, choices: OptionChoice[], customerId = ''): QuoteDoc {
  const date = cqr.quoteDate || todayIso();
  return {
    date,
    expiration: addDays(date, EXPIRATION_DAYS),
    cqrNumber: cqr.cqrNumber,
    customerId: customerId || cqr.customerName,
    customer: {
      name: cqr.customer.contact,
      company: cqr.customer.company,
      street: cqr.customer.street,
      suite: cqr.customer.suite,
      cityStZip: cqr.customer.cityStZip,
      phone: cqr.customer.phone,
      email: cqr.customer.email,
    },
    terms: {
      // Empty = worked out per sheet from its pricing (see sheetDoc)
      orderType: '',
      blanketLength: '',
      releaseQty: '',
      overages: cqr.overages,
      leadTime: salesLeadTime(cqr.submittedBy) || cqr.leadTime,
      payment: 'TBD',
      currency: 'USD',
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
