// Reads an ADE CQR form (CQR Form 34-18) into plain data.
// Fields are found by their printed labels rather than fixed cell addresses,
// so small layout changes between CQR versions don't break it.
import type { Cell, Sheet } from './xlsxRead';
import { isFullPartNumber, partNumberFor } from './partNumber';

export interface CqrCustomer {
  contact: string;
  company: string;
  street: string;
  /** "Suite 200", "Unit 7", "#12": printed on its own line under the street */
  suite: string;
  cityStZip: string;
  phone: string;
  officePhone: string;
  email: string;
}

export interface ReleaseRow {
  qty: number | null;
  terms: string;
}

export interface CqrOption {
  /** 1-based position among the CQR's 6 option columns */
  index: number;
  col: number;
  itemName: string;
  film: string;
  dimensions: string;
  caseId: string;
  board: string;
  piecesLabel: string;
  pieces: string;
  /** The two rows under pieces (pallet dims / notes, or weight / cases-per-pallet) */
  extra: { label: string; value: string }[];
  customerPart: string;
  inventoryNo: string;
  /** Product style from the option's Revision Comments, e.g. "2 Piece Suspension" */
  style: string;
  /** Part number for the quote: the CQR's own if it's a full one, else built by partNumberFor */
  partNumber: string;
  /** Prices per release row; null where blank */
  amortized: (number | null)[];
  notAmortized: (number | null)[];
  printPlate: number;
  setup: number;
  sample: number;
}

export interface CqrData {
  cqrNumber: string;
  quoteDate: string;
  customer: CqrCustomer;
  /** Which side of the CQR the customer details came from */
  customerSource: 'Distributor' | 'User' | '';
  orderType: string;
  blanketQty: string;
  blanketPer: string;
  overages: string;
  shipUnit: string;
  palletized: boolean;
  leadTime: string;
  releases: ReleaseRow[];
  options: CqrOption[];
  /** "Submitted by:" on the CQR, e.g. "Matt LeRoy (MDL)" */
  submittedBy: string;
  /** For the Customer ID: the end customer's (USER) company, else the distributor's */
  customerName: string;
  warnings: string[];
}

const txt = (c: Cell | undefined) => (c ? String(c.value).trim() : '');
const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toUpperCase();
const isLabel = (s: string) => /:\s*$/.test(s);

export function findCqrSheet(sheets: Sheet[]): Sheet {
  const hit = sheets.find((s) => s.cells.some((c) => norm(txt(c)) === "RELEASE QTY'S"));
  if (!hit) {
    throw new Error(
      "This doesn't look like a CQR form: couldn't find the \"RELEASE QTY'S\" pricing section.",
    );
  }
  return hit;
}

export function parseCqr(sheet: Sheet): CqrData {
  const warnings: string[] = [];
  const rows = new Map<number, Cell[]>();
  for (const c of sheet.cells) {
    if (!rows.has(c.row)) rows.set(c.row, []);
    rows.get(c.row)!.push(c);
  }
  const rowCells = (r: number) => rows.get(r) ?? [];

  const find = (test: (s: string) => boolean, from?: { minCol?: number; maxCol?: number; col?: number }) =>
    sheet.cells.find((c) => {
      if (from?.col !== undefined && c.col !== from.col) return false;
      if (from?.minCol !== undefined && c.col < from.minCol) return false;
      if (from?.maxCol !== undefined && c.col > from.maxCol) return false;
      return test(norm(txt(c)));
    });
  const findLabel = (label: string, range?: { minCol?: number; maxCol?: number; col?: number }) =>
    find((s) => s === norm(label), range);

  /** First value to the right of a label, stopping at the next label. */
  const valueRight = (label: Cell | undefined, maxCol = Infinity): Cell | undefined => {
    if (!label) return undefined;
    for (const c of rowCells(label.row)) {
      if (c.col <= label.col || c.col > maxCol) continue;
      return isLabel(txt(c)) ? undefined : c;
    }
    return undefined;
  };
  const textRight = (label: Cell | undefined, maxCol = Infinity) => txt(valueRight(label, maxCol));
  /** Every value right of a label up to the next label, one per line (e.g. street and city in separate cells). */
  const allRight = (label: Cell | undefined, maxCol = Infinity) => {
    if (!label) return '';
    const out: string[] = [];
    for (const c of rowCells(label.row)) {
      if (c.col <= label.col || c.col > maxCol) continue;
      if (isLabel(txt(c))) break;
      if (txt(c)) out.push(txt(c));
    }
    return out.join('\n');
  };

  /** For checkbox rows: the label sitting just left of each "x" mark. */
  const checked = (row: number): string[] => {
    const cells = rowCells(row);
    const out: string[] = [];
    for (const c of cells) {
      if (norm(txt(c)) !== 'X') continue;
      const left = cells.filter((o) => o.col < c.col && norm(txt(o)) !== 'X').pop();
      if (left) out.push(norm(txt(left)));
    }
    return out;
  };

  // ---- Header ----
  const cqrNumber = textRight(findLabel('CQR #'));
  const dateCell = valueRight(findLabel('QUOTE DATE'));
  const quoteDate = dateCell?.date ?? '';

  // ---- Customer: prefer the distributor side when it is filled in ----
  const distLabel = findLabel('DIST:');
  const split = distLabel?.col ?? Infinity;
  const side = (dist: boolean) => {
    const range = dist ? { minCol: split } : { maxCol: split - 1 };
    const get = (l: string) => textRight(findLabel(l, range), dist ? Infinity : split - 1);
    return {
      company: get(dist ? 'DIST:' : 'USER:'),
      location: allRight(findLabel(dist ? 'DIST. LOCATION:' : 'USER LOCATION:', range), dist ? Infinity : split - 1),
      contact: get('CONTACT:'),
      mobile: get('MOBILE:'),
      office: get('OFFICE:'),
      email: get('EMAIL:'),
    };
  };
  const dist = side(true);
  const user = side(false);
  // A distributor counts as listed when any of its fields is filled in.
  const distListed = Object.values(dist).some(Boolean);
  const who = distListed ? dist : user;
  const customerSource: CqrData['customerSource'] = distListed ? 'Distributor' : Object.values(user).some(Boolean) ? 'User' : '';
  const [fullStreet, cityStZip] = splitAddress(who.location);
  const [street, suite] = splitSuite(fullStreet);
  const customer: CqrCustomer = {
    contact: who.contact,
    company: who.company,
    street,
    suite,
    cityStZip,
    phone: who.mobile || who.office,
    officePhone: who.office,
    email: who.email,
  };

  // ---- Order details ----
  const orderRow = findLabel('ORDER TYPE:')?.row;
  const orderMarks = orderRow ? checked(orderRow) : [];
  const orderType = orderMarks.some((m) => m.startsWith('BLKT'))
    ? 'Blanket'
    : orderMarks.some((m) => m.startsWith('SPOT'))
      ? 'Spot'
      : '';
  const blanketQty = textRight(findLabel('BLANKET QTY:'));
  const blanketPer = textRight(findLabel('BLANKET PER:'));

  const qtyRow = findLabel('ORDER QTY:')?.row;
  const qtyMarks = qtyRow ? checked(qtyRow) : [];
  const overages = qtyMarks.some((m) => m.includes('10%'))
    ? '+/- 10%'
    : qtyMarks.some((m) => m.includes('EXACT'))
      ? 'Exact Qty'
      : '';

  const shipLabel = findLabel('SHIP UNIT:');
  const shipMarks = shipLabel ? checked(shipLabel.row) : [];
  let shipUnit = '';
  if (shipMarks.includes('PALLETIZED')) shipUnit = 'Pallet';
  else if (shipMarks.includes('IND CASES')) shipUnit = 'Case Packed';
  else {
    const other = textRight(findLabel('OTHER SPECIFY:'));
    if (other && norm(other) !== 'X') shipUnit = other;
  }
  const palletized = shipUnit === 'Pallet';

  const leadTime = textRight(findLabel('INITIAL ORDER:'));

  // ---- Options and pricing ----
  const releaseLabel = find((s) => s === "RELEASE QTY'S")!;
  const priceRow = releaseLabel.row;
  const optionCols = rowCells(priceRow)
    .filter((c) => norm(txt(c)) === 'PRICE')
    .map((c) => c.col);
  const firstOptCol = optionCols[0] ?? Infinity;
  const subHeadRow = priceRow + 1;
  const plateLabel = findLabel('PRINT PLATE CHARGE', { col: releaseLabel.col });
  const endRow = plateLabel?.row ?? subHeadRow + 6;

  const releaseRows: number[] = [];
  const releases: ReleaseRow[] = [];
  for (let r = subHeadRow + 1; r < endRow; r++) {
    const cells = rowCells(r);
    const qtyCell = cells.find((c) => c.col === releaseLabel.col);
    const qty = qtyCell && typeof qtyCell.value === 'number' ? qtyCell.value : null;
    const terms = txt(cells.find((c) => c.col > releaseLabel.col && c.col < firstOptCol));
    const anyPrice = cells.some((c) => c.col >= firstOptCol && typeof c.value === 'number');
    if (qty === null && !terms && !anyPrice) continue;
    releaseRows.push(r);
    releases.push({ qty, terms });
  }

  const rowOf = (label: string) => findLabel(label, { col: 1 })?.row ?? find((s) => s.startsWith(norm(label)), { col: 1 })?.row;
  const itemRow = rowOf('ITEM DESCRIPTION:');
  const filmRow = rowOf('FILM TYPE:');
  const dimsRow = rowOf('DIMENSIONS:');
  const caseRow = rowOf('SHIPPING CASE I.D.');
  const boardRow = rowOf('BOARD MATERIAL:');
  const custPartRow = rowOf('CUSTOMER PART :') ?? rowOf('CUSTOMER PART:');
  const invRow = rowOf('ADE INVENTORY #:');
  // Charge rows, found by any label that names them (first match wins)
  const labelRow = (re: RegExp) =>
    [...new Set(sheet.cells.filter((c) => c.col <= 3 && re.test(norm(txt(c)))).map((c) => c.row))].sort((a, b) => a - b);
  const setupRows = labelRow(/SET-?\s?UP CHARGE|DIE CHARGE|TOOLING CHARGE|CUTTING DIE|^TOOLING\b/);
  const plateRows = labelRow(/PRINT(ING)? PLATE/);
  const sampleRows = labelRow(/SAMPLE CHARGE/);

  const at = (row: number | undefined, col: number) => (row ? txt(sheet.get(row, col)) : '');
  const num = (row: number | undefined, col: number) => {
    const c = row ? sheet.get(row, col) : undefined;
    return c && typeof c.value === 'number' ? c.value : null;
  };
  const labelAt = (row: number) => txt(sheet.get(row, 1)).replace(/:\s*$/, '');
  /** A money amount anywhere in the option's columns (amortized or not-amortized side), number or "$1,250.00" text. */
  const money = (v: unknown) => {
    if (typeof v === 'number') return v;
    const m = /^\s*\$?\s*([\d,]+(?:\.\d+)?)\s*$/.exec(String(v ?? ''));
    return m ? Number(m[1].replace(/,/g, '')) : null;
  };
  const charge = (rows: number[], from: number, to: number) => {
    for (const r of rows) {
      for (const c of rowCells(r)) {
        if (c.col < from || c.col >= to) continue;
        const v = money(c.value);
        if (v) return v;
      }
    }
    return 0;
  };

  // Each option's product style sits in the rows under its "Revision Comments" heading
  const revRow = find((s) => s === 'REVISION COMMENTS')?.row;
  const styleAt = (from: number, to: number) =>
    revRow
      ? [revRow + 1, revRow + 2, revRow + 3]
          .flatMap((r) => rowCells(r).filter((c) => c.col >= from && c.col < to).map(txt))
          .filter(Boolean)
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim()
      : '';

  const options: CqrOption[] = [];
  optionCols.forEach((col, i) => {
    const next = optionCols[i + 1] ?? col + 20;
    const notAmCol =
      rowCells(subHeadRow).find((c) => c.col > col && c.col < next && /NOT AMORT/.test(norm(txt(c))))?.col ?? col + 8;
    const opt: CqrOption = {
      index: i + 1,
      col,
      itemName: at(itemRow, col),
      film: polyFilm(at(filmRow, col)),
      dimensions: at(dimsRow, col),
      caseId: at(caseRow, col),
      board: at(boardRow, col),
      piecesLabel: boardRow ? labelAt(boardRow + 1) : '',
      pieces: boardRow ? at(boardRow + 1, col) : '',
      extra: boardRow
        ? [boardRow + 2, boardRow + 3]
            .map((r) => ({ label: labelAt(r), value: at(r, col) }))
            .filter((e) => e.value)
        : [],
      customerPart: at(custPartRow, col),
      inventoryNo: at(invRow, col),
      style: styleAt(col, next),
      partNumber: '',
      amortized: releaseRows.map((r) => num(r, col)),
      notAmortized: releaseRows.map((r) => num(r, notAmCol)),
      printPlate: charge(plateRows, col, next),
      setup: charge(setupRows, col, next),
      sample: charge(sampleRows, col, next),
    };
    opt.partNumber = isFullPartNumber(opt.inventoryNo)
      ? opt.inventoryNo
      : partNumberFor({ cqrNumber, option: opt.index, itemName: opt.itemName, style: opt.style, board: opt.board }) ||
        opt.inventoryNo ||
        opt.customerPart;
    if (opt.itemName || opt.inventoryNo || opt.dimensions) options.push(opt);
  });

  if (!cqrNumber) warnings.push('No CQR # found on the form.');
  if (!customerSource) warnings.push('No user or distributor details found on the CQR.');
  if (!quoteDate) warnings.push("No quote date found; today's date will be used.");
  if (!options.length) warnings.push('No filled-in product options were found.');

  return {
    submittedBy: textRight(findLabel('SUBMITTED BY:')),
    customerName: user.company || dist.company,
    cqrNumber,
    quoteDate,
    customer,
    customerSource,
    orderType,
    blanketQty,
    blanketPer,
    overages,
    shipUnit,
    palletized,
    leadTime,
    releases,
    options,
    warnings,
  };
}

/**
 * Quotes never name the film brand or type: "3 MIL Argotec" → "3 MIL Poly", "Innerleaf" → "Poly".
 * The thickness is kept; "None" / "N/A" means there's no film.
 */
export function polyFilm(raw: string): string {
  const s = raw.replace(/\s+/g, ' ').trim();
  if (!s || /^(none|no|n\/?a|-+|—)$/i.test(s)) return '';
  const m = /(\d+(?:\.\d+)?|\.\d+)\s*-?\s*(mils?|mm|microns?|µm|ga|gauge)\b/i.exec(s);
  if (!m) return 'Poly';
  const unit = /^mil/i.test(m[2]) ? 'MIL' : /^(ga|gauge)$/i.test(m[2]) ? 'GA' : m[2].toLowerCase();
  return `${m[1]} ${unit} Poly`;
}

/**
 * The option as the CQR names it: its inventory # cell (a part number, or a placeholder like
 * "A350-03"), else the CQR number and option, e.g. "A350-03".
 */
export function cqrOptionRef(cqrNumber: string, o: Pick<CqrOption, 'index' | 'inventoryNo'>): string {
  if (o.inventoryNo.trim()) return o.inventoryNo.trim();
  const cqr = cqrNumber.trim();
  return cqr ? `${cqr}-${String(o.index).padStart(2, '0')}` : '';
}

export function hasPrices(o: CqrOption, kind?: 'amortized' | 'notAmortized'): boolean {
  const lists = kind ? [o[kind]] : [o.amortized, o.notAmortized];
  return lists.some((l) => l.some((p) => p !== null));
}

const STATES: Record<string, string> = {
  ALABAMA: 'AL', ALASKA: 'AK', ARIZONA: 'AZ', ARKANSAS: 'AR', CALIFORNIA: 'CA', COLORADO: 'CO',
  CONNECTICUT: 'CT', DELAWARE: 'DE', 'DISTRICT OF COLUMBIA': 'DC', FLORIDA: 'FL', GEORGIA: 'GA',
  HAWAII: 'HI', IDAHO: 'ID', ILLINOIS: 'IL', INDIANA: 'IN', IOWA: 'IA', KANSAS: 'KS', KENTUCKY: 'KY',
  LOUISIANA: 'LA', MAINE: 'ME', MARYLAND: 'MD', MASSACHUSETTS: 'MA', MICHIGAN: 'MI', MINNESOTA: 'MN',
  MISSISSIPPI: 'MS', MISSOURI: 'MO', MONTANA: 'MT', NEBRASKA: 'NE', NEVADA: 'NV', 'NEW HAMPSHIRE': 'NH',
  'NEW JERSEY': 'NJ', 'NEW MEXICO': 'NM', 'NEW YORK': 'NY', 'NORTH CAROLINA': 'NC', 'NORTH DAKOTA': 'ND',
  OHIO: 'OH', OKLAHOMA: 'OK', OREGON: 'OR', PENNSYLVANIA: 'PA', 'RHODE ISLAND': 'RI',
  'SOUTH CAROLINA': 'SC', 'SOUTH DAKOTA': 'SD', TENNESSEE: 'TN', TEXAS: 'TX', UTAH: 'UT', VERMONT: 'VT',
  VIRGINIA: 'VA', WASHINGTON: 'WA', 'WEST VIRGINIA': 'WV', WISCONSIN: 'WI', WYOMING: 'WY',
  // Canada
  ALBERTA: 'AB', 'BRITISH COLUMBIA': 'BC', MANITOBA: 'MB', 'NEW BRUNSWICK': 'NB', 'NOVA SCOTIA': 'NS',
  ONTARIO: 'ON', QUEBEC: 'QC', SASKATCHEWAN: 'SK',
};
const STATE_CODES = new Set(Object.values(STATES));
const STATE_NAMES = Object.keys(STATES).sort((a, b) => b.length - a.length);

// Words that end the street part of an address ("... Main St", "... Industrial Pkwy")
const STREET_TYPES =
  'ST|STREET|AVE|AV|AVENUE|RD|ROAD|BLVD|BOULEVARD|DR|DRIVE|LN|LANE|WAY|CT|COURT|PL|PLACE|PKWY|PARKWAY|' +
  'HWY|HIGHWAY|CIR|CIRCLE|TER|TERRACE|TRL|TRAIL|LOOP|SQ|SQUARE|PLZ|PLAZA|PIKE|XING|CROSSING|' +
  'EXPY|EXPRESSWAY|FWY|FREEWAY|TPKE|TURNPIKE|ALY|ALLEY|CTR|BYP|BYPASS|RTE';
// "St." that starts a city name, not a street ("... Oak Ave St. Louis, MO")
const SAINT_CITY =
  /^ST\.?\s+(LOUIS|PAUL|PETERS|PETERSBURG|CHARLES|CLOUD|JOSEPH|GEORGE|AUGUSTINE|JOHNS|JOHNSBURY|CLAIR|CLAIRSVILLE|MARYS|ALBANS|HELENS|ANN|ANTHONY|FRANCIS|JAMES|MATTHEWS|SIMONS|CATHARINES|ALBERT|JEROME|LAURENT|JOHN'S|THOMAS|IGNACE|CHARLES)\b/i;
const DIRS = 'N|S|E|W|NE|NW|SE|SW|NORTH|SOUTH|EAST|WEST';
// Unit / suite designators and the number that follows ("Suite 200", "Unit B-4", "# 12", "Bldg 3")
const UNIT = String.raw`(?:SUITE|STE|UNIT|APT|BLDG|BUILDING|FL|FLOOR|DOCK|DEPT|RM|ROOM|#)\.?\s*#?\s*[A-Z0-9-]+`;

/** Where the street part of a comma-less "street city" string ends, or -1. */
function streetEnd(s: string): number {
  const re = new RegExp(
    String.raw`\b(?:${STREET_TYPES})\b\.?(?:\s+(?:${DIRS})\b\.?)?(?:,?\s+${UNIT}\b\.?)*` +
      String.raw`|\bP\.?\s*O\.?\s*BOX\s+\d+\b(?:,?\s+${UNIT}\b\.?)*` +
      String.raw`|${UNIT}\b\.?`,
    'gi',
  );
  let end = -1;
  for (const m of s.matchAll(re)) {
    // Must leave something for the city, not be the very first word, and not start "St. Louis"
    if (SAINT_CITY.test(s.slice(m.index!))) continue;
    if (m.index! > 0 && m.index! + m[0].length < s.trim().length) end = m.index! + m[0].length;
  }
  return end;
}

/** Splits "... City, ST 12345" off the end of an address; null when there's no state at the end. */
function tailCityStateZip(s: string): { before: string; state: string; zip: string } | null {
  const t = s.trim().replace(/[.,;]+$/, '');
  const zipRe = String.raw`(\d{5}(?:-\d{4})?|[A-Z]\d[A-Z]\s?\d[A-Z]\d)`;
  // Two-letter code: "..., IL 60601", "... IL. 60601", "... IL"
  let m = new RegExp(String.raw`^(?:(.*?)[\s,]+)?([A-Z]{2})\.?(?:[\s,]+${zipRe})?$`, 'i').exec(t);
  if (m && STATE_CODES.has(m[2].toUpperCase())) return { before: m[1] ?? '', state: m[2].toUpperCase(), zip: m[3] ?? '' };
  // Full state name: "..., Illinois 60601"
  for (const name of STATE_NAMES) {
    m = new RegExp(String.raw`^(?:(.*?)[\s,]+)?(${name.replace(/ /g, '\\s+')})(?:[\s,]+${zipRe})?$`, 'i').exec(t);
    if (m) return { before: m[1] ?? '', state: m[2].replace(/\s+/g, ' '), zip: m[3] ?? '' };
  }
  return null;
}

const tidy = (s: string) => s.replace(/\s+/g, ' ').replace(/[\s,]+$/, '').trim();

/**
 * Splits a one-cell address into [street, "City, ST ZIP"]. Handles line breaks, wide gaps,
 * commas, no commas at all ("2141 N Williams Ave Portland OR 97227"), suites, PO boxes, full
 * state names and ZIP+4 / Canadian postal codes.
 */
/** "100 Industrial Pkwy Suite 200" → ["100 Industrial Pkwy", "Suite 200"]; no suite → [street, ""]. */
export function splitSuite(street: string): [string, string] {
  const m = new RegExp(String.raw`^(.*?\S)[\s,]+(${UNIT})\s*$`, 'i').exec(street.trim());
  // Keep "#" etc. on the street when nothing but the unit is there
  if (!m || !/\d|[A-Z]{2}/i.test(m[1])) return [street.trim(), ''];
  return [m[1].replace(/[\s,]+$/, ''), m[2]];
}

export function splitAddress(s: string): [string, string] {
  const text = s.replace(/\r/g, '').trim();
  if (!text) return ['', ''];

  // Separate lines / cells / wide gaps: the city line is the last part that ends in a state
  const parts = text
    .split(/\n|\s{2,}|\t/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length >= 2) {
    const last = parts.pop()!;
    const tail = tailCityStateZip(last);
    if (!tail) return [tidy(parts.join(', ')), tidy(last)];
    const before = tidy(tail.before);
    if (/\d/.test(before)) {
      // The last line still holds part of the street ("Bldg 2" / "100 Main St Springfield, IL ...")
      const [st, city] = splitAddress(last);
      return [tidy([...parts, st].filter(Boolean).join(', ')), city];
    }
    if (before) return [tidy(parts.join(', ')), formatCity(before, tail.state, tail.zip)];
    // "ST ZIP" alone on the last line: the city is the line before it, if that isn't the street
    if (parts.length >= 2) {
      const city = parts.pop()!;
      return [tidy(parts.join(', ')), formatCity(city, tail.state, tail.zip)];
    }
    return splitAddress(`${parts.join(' ')} ${last}`);
  }

  const tail = tailCityStateZip(text);
  if (!tail) return [tidy(text), ''];
  const before = tidy(tail.before);
  // "street, City" -> cut at the last comma
  const comma = before.lastIndexOf(',');
  if (comma > 0) return [tidy(before.slice(0, comma)), formatCity(before.slice(comma + 1), tail.state, tail.zip)];
  // No comma: cut after the street type / suite / PO box
  const end = streetEnd(before);
  if (end > 0) return [tidy(before.slice(0, end)), formatCity(before.slice(end), tail.state, tail.zip)];
  // Last resort: the last word is the city
  const sp = before.lastIndexOf(' ');
  if (sp > 0) return [tidy(before.slice(0, sp)), formatCity(before.slice(sp + 1), tail.state, tail.zip)];
  return ['', formatCity(before, tail.state, tail.zip)];
}

function formatCity(city: string, state: string, zip: string): string {
  const c = tidy(city.replace(/^[\s,]+/, ''));
  return `${c ? `${c}, ` : ''}${state}${zip ? ` ${zip.toUpperCase()}` : ''}`;
}
