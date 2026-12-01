// Reads an ADE CQR form (CQR Form 34-18) into plain data.
// Fields are found by their printed labels rather than fixed cell addresses,
// so small layout changes between CQR versions don't break it.
import type { Cell, Sheet } from './xlsxRead';

export interface CqrCustomer {
  contact: string;
  company: string;
  street: string;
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
      location: get(dist ? 'DIST. LOCATION:' : 'USER LOCATION:'),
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
  const [street, cityStZip] = splitAddress(who.location);
  const customer: CqrCustomer = {
    contact: who.contact,
    company: who.company,
    street,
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
  const setupRow = rowOf('ONE TIME SET-UP CHARGE');
  const sampleRow = rowOf('SAMPLE CHARGE');

  const at = (row: number | undefined, col: number) => (row ? txt(sheet.get(row, col)) : '');
  const num = (row: number | undefined, col: number) => {
    const c = row ? sheet.get(row, col) : undefined;
    return c && typeof c.value === 'number' ? c.value : null;
  };
  const labelAt = (row: number) => txt(sheet.get(row, 1)).replace(/:\s*$/, '');

  const options: CqrOption[] = [];
  optionCols.forEach((col, i) => {
    const next = optionCols[i + 1] ?? col + 20;
    const notAmCol =
      rowCells(subHeadRow).find((c) => c.col > col && c.col < next && /NOT AMORT/.test(norm(txt(c))))?.col ?? col + 8;
    const opt: CqrOption = {
      index: i + 1,
      col,
      itemName: at(itemRow, col),
      film: at(filmRow, col),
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
      amortized: releaseRows.map((r) => num(r, col)),
      notAmortized: releaseRows.map((r) => num(r, notAmCol)),
      printPlate: num(plateLabel?.row, col) ?? 0,
      setup: num(setupRow, col) ?? 0,
      sample: num(sampleRow, col) ?? 0,
    };
    if (opt.itemName || opt.inventoryNo || opt.dimensions) options.push(opt);
  });

  if (!cqrNumber) warnings.push('No CQR # found on the form.');
  if (!customerSource) warnings.push('No user or distributor details found on the CQR.');
  if (!quoteDate) warnings.push("No quote date found; today's date will be used.");
  if (!options.length) warnings.push('No filled-in product options were found.');

  return {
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

export function hasPrices(o: CqrOption, kind?: 'amortized' | 'notAmortized'): boolean {
  const lists = kind ? [o[kind]] : [o.amortized, o.notAmortized];
  return lists.some((l) => l.some((p) => p !== null));
}

/** "2141 N. Williams Ave.      Portland, OR 97227" -> [street, city/state/zip] */
export function splitAddress(s: string): [string, string] {
  const parts = s
    .split(/\r?\n|\s{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length >= 2) return [parts[0], parts.slice(1).join(' ')];
  const m = /^(.*?),?\s+([A-Za-z .'-]+,\s*[A-Z]{2}\s+\d{5}(?:-\d{4})?)$/.exec(s.trim());
  if (m) return [m[1].replace(/,$/, ''), m[2]];
  return [s.trim(), ''];
}
