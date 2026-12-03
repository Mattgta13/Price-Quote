import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { readWorkbook, type Sheet } from '../src/engine/xlsxRead';
import { cqrOptionRef, findCqrSheet, parseCqr, polyFilm, splitAddress, splitSuite } from '../src/engine/cqr';
import { addToPrice, defaultDescLines, doubleStackFrom, buildLines, buildQuote, buildSheets, defaultChoice, orderTypeFor, sheetDoc, shippingFor, TOOLING_COMMENT, type OptionChoice, type QuoteLine } from '../src/engine/quote';
import { fillTemplate } from '../src/engine/fill';
import { splitAddr } from '../src/engine/cells';
import { footerPhone, salesPersonFor, salesPhone } from '../src/engine/sales';
import { partNumberFor } from '../src/engine/partNumber';
import { looksLikeCqrText, sheetFromPaste, splitTsv } from '../src/engine/pastedCells';

const cqrFile = readFileSync('test/fixtures/cqr-sample.xlsx');
const templateFile = readFileSync('src/assets/quote-template.xlsx');

async function loadCqr() {
  return parseCqr(findCqrSheet(await readWorkbook(cqrFile)));
}

function choose(cqr: Awaited<ReturnType<typeof loadCqr>>, picks: (Partial<OptionChoice> & { index: number })[]) {
  return cqr.options.map((o) => {
    const pick = picks.find((p) => p.index === o.index);
    return { ...defaultChoice(o, cqr.palletized), ...(pick ?? {}), include: !!pick };
  });
}

const val = (sheet: Sheet, ref: string) => {
  const { row, col } = splitAddr(ref);
  return sheet.get(row, col)?.value;
};

describe('CQR reader', () => {
  it('reads the header, customer and order details', async () => {
    const cqr = await loadCqr();
    expect(cqr.cqrNumber).toBe('A350');
    expect(cqr.quoteDate).toBe('2026-12-01');
    expect(cqr.customer).toMatchObject({
      contact: 'Pat Sample',
      company: 'Sample Packaging Co',
      street: '100 Main St.',
      cityStZip: 'Springfield, IL 62701',
      phone: '555-010-0001',
      email: 'pat@example.com',
    });
    expect(cqr.orderType).toBe('Spot');
    expect(cqr.overages).toBe('+/- 10%');
    expect(cqr.shipUnit).toBe('Pallet');
    expect(cqr.leadTime).toBe('6-8 Weeks');
    expect(cqr.releases).toEqual([
      { qty: 400, terms: 'Spot' },
      { qty: 800, terms: 'Spot' },
      { qty: 1600, terms: 'Spot' },
    ]);
  });

  it('finds the four filled option columns and their prices', async () => {
    const cqr = await loadCqr();
    expect(cqr.options.map((o) => o.inventoryNo)).toEqual(['A350-01', '115-SS-A35002', 'A350-03', 'A350-04']);
    const o4 = cqr.options[3];
    expect(o4.itemName).toBe('Storque™ Pack');
    expect(o4.amortized).toEqual([8.2, 4.2, 2.25]);
    expect(o4.notAmortized).toEqual([3.85, 2.05, 1.15]);
    expect(o4.setup).toBe(1200);
  });

  it('reads tooling charges in either price column, as text, under other labels', async () => {
    const sheet = findCqrSheet(await readWorkbook(cqrFile));
    // Row 61 "ONE TIME SET-UP CHARGE" becomes "DIE CHARGE"; option 4 moves its die charge to the
    // not-amortized column as text; option 3 gets a print plate charge in its not-amortized column.
    const cells = sheet.cells
      .filter((c) => !(c.row === 61 && c.col === 76))
      .map((c) => (c.row === 61 && c.col === 1 ? { ...c, value: 'DIE CHARGE:' } : c));
    cells.push({ row: 61, col: 84, value: '$1,350.00' }, { row: 60, col: 67, value: 175 });
    cells.sort((x, y) => x.row - y.row || x.col - y.col);
    const byKey = new Map(cells.map((c) => [`${c.row}:${c.col}`, c]));
    const cqr = parseCqr({ name: sheet.name, cells, get: (r, c) => byKey.get(`${r}:${c}`) });
    expect(cqr.options[3].setup).toBe(1350);
    expect(cqr.options[2].setup).toBe(1250);
    expect(cqr.options[2].printPlate).toBe(175);

    const sheets = buildSheets(cqr, choose(cqr, [{ index: 3 }, { index: 4 }]));
    const tooling = (n: number) => sheets[n].lines.filter((l) => l.part === 'Tooling').map((l) => [l.desc, l.price]);
    expect(tooling(0)).toEqual([
      ['One time setup charge for 116-SS-A35003', 1250],
      ['One time print plate charge for 116-SS-A35003', 175],
    ]);
    expect(tooling(1)).toEqual([['One time setup charge for 115-SP-A35004', 1350]]);
  });

  it('fills Customer ID with the customer company, else the distributor', async () => {
    const cqr = await loadCqr();
    expect(cqr.customerName).toBe('Sample Packaging Co'); // no USER company on the sample: the distributor
    expect(buildQuote(cqr, choose(cqr, [{ index: 4 }])).customerId).toBe('Sample Packaging Co');
    expect(buildQuote({ ...cqr, customerName: 'End User Inc' }, choose(cqr, [{ index: 4 }])).customerId).toBe('End User Inc');
    expect(buildQuote(cqr, choose(cqr, [{ index: 4 }]), 'SAMP01').customerId).toBe('SAMP01');
  });

  it('names the end customer for the Customer ID even when a distributor fills the Customer box', async () => {
    const sheet = findCqrSheet(await readWorkbook(cqrFile));
    const cells = [...sheet.cells, { ...splitAddr('I5'), value: 'End User Inc' }].sort((x, y) => x.row - y.row || x.col - y.col);
    const byKey = new Map(cells.map((c) => [`${c.row}:${c.col}`, c]));
    const cqr = parseCqr({ name: sheet.name, cells, get: (r, c) => byKey.get(`${r}:${c}`) });
    expect(cqr.customer.company).toBe('Sample Packaging Co');
    expect(cqr.customerName).toBe('End User Inc');
  });

  it('uses the distributor when one is listed', async () => {
    const cqr = await loadCqr();
    expect(cqr.customerSource).toBe('Distributor');
    expect(cqr.customer.company).toBe('Sample Packaging Co');
  });

  it('falls back to the user details when no distributor is listed', async () => {
    const sheet = findCqrSheet(await readWorkbook(cqrFile));
    // Clear the distributor values and fill the user side instead
    const distCells = ['BO5', 'BZ7', 'BV10', 'BS11', 'CX11', 'BQ12'];
    const userCells: [string, string][] = [
      ['I5', 'End User Inc'],
      ['S7', '9 Oak Rd.          Dayton, OH 45402'],
      ['P10', 'Lee User'],
      ['L11', '555-020-0001'],
      ['AN11', '555-020-0002'],
      ['J12', 'lee@enduser.example'],
    ];
    const drop = new Set(distCells.map((a) => { const { row, col } = splitAddr(a); return `${row}:${col}`; }));
    const cells = sheet.cells.filter((c) => !drop.has(`${c.row}:${c.col}`));
    for (const [a, value] of userCells) cells.push({ ...splitAddr(a), value });
    cells.sort((x, y) => x.row - y.row || x.col - y.col);
    const byKey = new Map(cells.map((c) => [`${c.row}:${c.col}`, c]));
    const cqr = parseCqr({ name: sheet.name, cells, get: (r, c) => byKey.get(`${r}:${c}`) });

    expect(cqr.customerSource).toBe('User');
    expect(cqr.customerName).toBe('End User Inc');
    expect(cqr.customer).toMatchObject({
      contact: 'Lee User',
      company: 'End User Inc',
      street: '9 Oak Rd.',
      cityStZip: 'Dayton, OH 45402',
      phone: '555-020-0001',
      officePhone: '555-020-0002',
      email: 'lee@enduser.example',
    });
  });

  it.each([
    ['2141 N. Williams Ave.        Portland, OR 97227', '2141 N. Williams Ave.', 'Portland, OR 97227'],
    ['12 Elm St, Chicago, IL 60601', '12 Elm St', 'Chicago, IL 60601'],
    ['2141 N. Williams Ave. Portland, OR 97227', '2141 N. Williams Ave.', 'Portland, OR 97227'],
    ['2141 N Williams Ave Portland OR 97227', '2141 N Williams Ave', 'Portland, OR 97227'],
    ['1430 E. 130th Street Chicago, IL 60633-2399', '1430 E. 130th Street', 'Chicago, IL 60633-2399'],
    ['100 Industrial Pkwy Suite 200 Elk Grove Village IL 60007', '100 Industrial Pkwy Suite 200', 'Elk Grove Village, IL 60007'],
    ['55 Commerce Dr. Ste. 4B, Fort Worth, TX 76102', '55 Commerce Dr. Ste. 4B', 'Fort Worth, TX 76102'],
    ['900 Main St NE Minneapolis MN 55413', '900 Main St NE', 'Minneapolis, MN 55413'],
    ['PO Box 512 Springfield IL 62701', 'PO Box 512', 'Springfield, IL 62701'],
    ['7 Harbor Way, San Diego, California 92101', '7 Harbor Way', 'San Diego, California 92101'],
    ['44 King St W Toronto ON M5H 1A1', '44 King St W', 'Toronto, ON M5H 1A1'],
    ['100 Main St.\nSpringfield, IL 62701', '100 Main St.', 'Springfield, IL 62701'],
    ['Acme Plaza\n100 Main St.\nSpringfield, IL 62701', 'Acme Plaza, 100 Main St.', 'Springfield, IL 62701'],
    ['100 Main St.\nSpringfield\nIL 62701', '100 Main St.', 'Springfield, IL 62701'],
    ['3500 W. 26th St. Cicero IL. 60804', '3500 W. 26th St.', 'Cicero, IL 60804'],
    ['100 Main St.', '100 Main St.', ''],
    ['100 Oak Ave St. Louis MO 63101', '100 Oak Ave', 'St. Louis, MO 63101'],
    ['100 Court St Springfield IL 62701', '100 Court St', 'Springfield, IL 62701'],
    ['250 Center St Center Point AL 35215', '250 Center St', 'Center Point, AL 35215'],
  ])('splits "%s"', (input, street, city) => {
    expect(splitAddress(input)).toEqual([street, city]);
  });
});

describe('option reference', () => {
  it("shows the CQR's own number for the option, or builds CQR-option", () => {
    expect(cqrOptionRef('A350', { index: 3, inventoryNo: 'A350-03' })).toBe('A350-03');
    expect(cqrOptionRef('A350', { index: 3, inventoryNo: '116-SS-A35003' })).toBe('116-SS-A35003');
    expect(cqrOptionRef('A350', { index: 3, inventoryNo: '' })).toBe('A350-03');
    expect(cqrOptionRef('', { index: 3, inventoryNo: '' })).toBe('');
  });
});

describe('pasted cells', () => {
  /** The sample CQR as Excel puts it on the clipboard: shown text, tabs, quoted multi-line cells. */
  async function clipboardText() {
    const sheet = findCqrSheet(await readWorkbook(cqrFile));
    const maxRow = Math.max(...sheet.cells.map((c) => c.row));
    const maxCol = Math.max(...sheet.cells.map((c) => c.col));
    const shown = (c?: { value: string | number; date?: string }) => {
      if (!c) return '';
      if (c.date) {
        const [y, m, d] = c.date.split('-').map(Number);
        return `${m}/${d}/${y}`;
      }
      if (typeof c.value === 'number') return Number.isInteger(c.value) ? c.value.toLocaleString('en-US') : `$${c.value.toFixed(2)}`;
      return /[\t\n"]/.test(c.value) ? `"${c.value.replace(/"/g, '""')}"` : c.value;
    };
    const lines: string[] = [];
    for (let r = 1; r <= maxRow; r++) {
      const row: string[] = [];
      for (let c = 1; c <= maxCol; c++) row.push(shown(sheet.get(r, c)));
      lines.push(row.join('\t'));
    }
    return lines.join('\r\n');
  }

  it('splits quoted cells with tabs and line breaks', () => {
    const q = '"';
    const text = `a\t${q}two\nlines${q}\tc\r\n${q}say ${q}${q}hi${q}${q}${q}\t\t1`;
    expect(splitTsv(text)).toEqual([
      ['a', 'two\nlines', 'c'],
      ['say "hi"', '', '1'],
    ]);
  });

  it('reads pasted Excel cells the same as the file', async () => {
    const fromFile = await loadCqr();
    const text = await clipboardText();
    expect(looksLikeCqrText(text)).toBe(true);
    const pasted = parseCqr(findCqrSheet([sheetFromPaste(text)]));
    expect(pasted.cqrNumber).toBe(fromFile.cqrNumber);
    expect(pasted.quoteDate).toBe(fromFile.quoteDate);
    expect(pasted.customer).toEqual(fromFile.customer);
    expect(pasted.releases).toEqual(fromFile.releases);
    expect(pasted.options.map((o) => [o.partNumber, o.amortized, o.notAmortized, o.setup, o.film])).toEqual(
      fromFile.options.map((o) => [o.partNumber, o.amortized, o.notAmortized, o.setup, o.film]),
    );
  });

  it('copes with a copy that starts a few columns in', async () => {
    const fromFile = await loadCqr();
    const shifted = (await clipboardText()).split('\r\n').map((l) => '\t\t' + l).join('\r\n');
    const pasted = parseCqr(findCqrSheet([sheetFromPaste(shifted)]));
    expect(pasted.options.map((o) => o.partNumber)).toEqual(fromFile.options.map((o) => o.partNumber));
    expect(pasted.customer.company).toBe(fromFile.customer.company);
  });

  it('ignores text that is not a CQR', () => {
    expect(looksLikeCqrText('just some words')).toBe(false);
    expect(looksLikeCqrText('a\tb\tc')).toBe(false);
  });
});

describe('part numbers', () => {
  const p = (itemName: string, style: string, board: string, option = 1, cqrNumber = 'A345') =>
    partNumberFor({ cqrNumber, option, itemName, style, board });
  it.each([
    ['SlipNShip™', '2 Piece Suspension', '275# B Kraft', '160-SS-A34501'],
    ['Storque™ Pack', '2 Piece              Suspension', '275# B/C Kraft', '160-SP-A34501'],
    ['SlipNShip', 'Two-piece suspension', '', '160-SS-A34501'],
    ['Storque Pack', 'UniPack', '275# B Kraft', '153-SP-A34501'],
    ['SlipNShip', 'Uni-Pack', '', '153-SS-A34501'],
    ['SlipNShip™', 'Korrvu Replacement', '275# B Kraft', '115-SS-A34501'],
    ['Storque™ Pack', '', '275# B/C Kraft', '116-SP-A34501'],
    ['SlipNShip', '', '200# E Flute', '115-SS-A34501'],
    ['SlipNShip', '', 'Plastic corrugated 4mm', '114-SS-A34501'],
    ['RSC', '', '275# C Kraft', '115-A4-A34501'],
    ['Box', 'RETT roll end', '275# B/C Kraft', '116-A4-A34501'],
    ['SlingSpring™', '', '275# B Kraft', '115-04-A34501'],
    ['SlingSpring', '', '275# B/C', '116-04-A34501'],
    ['Foam insert', '', '275# B Kraft', ''],
    ['2 Piece Suspension', '', '275# B Kraft', ''],
    ['SlipNShip', '', '', ''],
  ])('%s / %s / %s → %j', (item, style, board, out) => expect(p(item, style, board)).toBe(out));

  it('adds "2 Piece Suspension (Half)" after Insert in the description', async () => {
    const cqr = await loadCqr();
    const first = (i: number) => defaultChoice(cqr.options[i], cqr.palletized).descLines[0];
    expect(first(0)).toBe('SlipNShip™ Insert 2 Piece Suspension (Half)');
    expect(first(2)).toBe('SlipNShip™ Insert');
    expect(first(3)).toBe('Storque™ Pack Insert');
  });

  it("puts the customer's part number under ours when there is one", async () => {
    const cqr = await loadCqr();
    const opt = { ...cqr.options[3], customerPart: 'CUST-778' };
    const c = defaultChoice(opt, cqr.palletized);
    expect(c.customerPart).toBe('CUST-778');
    const lines = buildLines({ ...cqr, options: cqr.options.map((o) => (o.index === 4 ? opt : o)) }, [{ ...c, include: true }]);
    expect(lines.slice(0, 2).map((l) => [l.part, l.unit])).toEqual([['115-SP-A35004', 'Each'], ['CUST-778', '']]);
    expect(lines[1].desc).not.toBe('');
    const none = buildLines(cqr, [{ ...defaultChoice(cqr.options[3], cqr.palletized), include: true }]);
    expect(none[1].part).toBe('');
    // Not repeated when the customer part is what stands in as our part number
    expect(defaultChoice({ ...opt, partNumber: 'CUST-778' }, cqr.palletized).customerPart).toBe('');
  });

  it('uses the CQR number without its hyphen plus the two-digit option', () => {
    expect(p('SlipNShip', '2 Piece Suspension', '', 4, 'A-345')).toBe('160-SS-A34504');
  });

  it('numbers the sample CQR options, keeping a full part number already on it', async () => {
    const cqr = await loadCqr();
    expect(cqr.options.map((o) => [o.style, o.partNumber])).toEqual([
      ['2 Piece Suspension', '160-SS-A35001'],
      ['Korrvu Replacement Opportunity', '115-SS-A35002'],
      ['', '116-SS-A35003'],
      ['Korrvu Replacement Opportunity', '115-SP-A35004'],
    ]);
  });
});

describe('suite', () => {
  it.each([
    ['100 Industrial Pkwy Suite 200', '100 Industrial Pkwy', 'Suite 200'],
    ['100 Industrial Pkwy, Ste. 4B', '100 Industrial Pkwy', 'Ste. 4B'],
    ['2141 N Williams Ave Unit 7', '2141 N Williams Ave', 'Unit 7'],
    ['55 Oak St #12', '55 Oak St', '#12'],
    ['9 Elm Rd Bldg 3', '9 Elm Rd', 'Bldg 3'],
    ['100 Main St.', '100 Main St.', ''],
    ['PO Box 77', 'PO Box 77', ''],
    ['', '', ''],
  ])('%j → %j + %j', (input, street, suite) => expect(splitSuite(input)).toEqual([street, suite]));

  it('puts the suite on its own Excel line under the street, and leaves no gap without one', async () => {
    const cqr = await loadCqr();
    const q = sheetDoc(buildQuote(cqr, choose(cqr, [{ index: 4 }])), buildSheets(cqr, choose(cqr, [{ index: 4 }]))[0]);
    const withSuite = (await readWorkbook(await fillTemplate(templateFile, { ...q, customer: { ...q.customer, suite: 'Suite 200' } }))).find((s) => s.name === 'Quote')!;
    expect(['A11', 'A12', 'A13', 'A15'].map((a) => val(withSuite, a))).toEqual(['100 Main St.', 'Suite 200', 'Springfield, IL 62701', 'pat@example.com']);
    const without = (await readWorkbook(await fillTemplate(templateFile, q))).find((s) => s.name === 'Quote')!;
    expect(['A11', 'A12', 'A14'].map((a) => val(without, a))).toEqual(['100 Main St.', 'Springfield, IL 62701', 'pat@example.com']);
    expect(val(without, 'A15') ?? '').toBe('');
  });
});

describe('double stack', () => {
  it('is left out of the default description (it shows under Shipping details)', () => {
    const o = {
      itemName: 'SlipNShip™', style: '', board: '275# B Kraft', film: '', dimensions: '', pieces: '650',
      extra: [
        { label: 'NOTES', value: '40" x 30" x 52"' },
        { label: 'NOTES', value: 'Can Double Stack' },
        { label: 'NOTES', value: 'Ships flat' },
      ],
    } as unknown as Parameters<typeof defaultDescLines>[0];
    expect(defaultDescLines(o, true)).toEqual(['SlipNShip™ Insert', '275# B Kraft', '650/Pallet - Dims: 40" x 30" x 52"', 'Ships flat']);
  });

  it.each([
    ['Can Double Stack', 'Yes'],
    ['Double stackable', 'Yes'],
    ['Stackable', 'Yes'],
    ['Do not double stack', 'No'],
    ['DO NOT DOUBLE-STACK', 'No'],
    ["Don't stack", 'No'],
    ['No double stacking', 'No'],
    ['Single stack only', 'No'],
    ['Not stackable', 'No'],
    ['Cannot double stack', 'No'],
    ['48" x 40" x 52"', ''],
    ['', ''],
  ])('%j → %j', (text, out) => expect(doubleStackFrom(text)).toBe(out));
});

describe('type of order', () => {
  const row = (price: number | null, terms: string): QuoteLine => ({ part: '', unit: '', desc: '', qty: 100, price, terms });
  it.each([
    [['Spot', 'Spot', 'Spot'], 'Spot'],
    [['Blanket', 'Blanket'], 'Blanket'],
    [['Spot', 'Blanket'], 'Spot/Blanket'],
    [['SPOT', 'Blkt'], 'Spot/Blanket'],
    [[''], ''],
  ])('%j → %j', (terms, out) => expect(orderTypeFor(terms.map((t) => row(1, t)))).toBe(out));

  it('ignores rows without a price, like the tooling line', () => {
    expect(orderTypeFor([row(1, 'Spot'), row(null, 'Blanket')])).toBe('Spot');
  });

  it('is worked out per sheet unless typed in, falling back to the CQR box', async () => {
    const cqr = await loadCqr();
    const q = buildQuote(cqr, choose(cqr, [{ index: 4 }]));
    expect(q.terms.orderType).toBe('');
    const [sheet] = buildSheets(cqr, choose(cqr, [{ index: 4 }]));
    expect(sheetDoc(q, sheet).terms.orderType).toBe('Spot');
    const last = sheet.lines.map((l) => l.price !== null && l.terms === 'Spot').lastIndexOf(true);
    const mixed = { ...sheet, lines: sheet.lines.map((l, i) => (i === last ? { ...l, terms: 'Blanket' } : l)) };
    expect(sheetDoc(q, mixed).terms.orderType).toBe('Spot/Blanket');
    expect(sheetDoc({ ...q, terms: { ...q.terms, orderType: 'Contract' } }, mixed).terms.orderType).toBe('Contract');
    expect(sheetDoc(q, { ...sheet, lines: [] }, 'Blanket').terms.orderType).toBe('Blanket');
  });

  it('sets Release Quantity to As Needed when the sheet has a blanket price, unless typed in', async () => {
    const cqr = await loadCqr();
    const q = buildQuote(cqr, choose(cqr, [{ index: 4 }]));
    const [sheet] = buildSheets(cqr, choose(cqr, [{ index: 4 }]));
    expect(sheetDoc(q, sheet).terms.releaseQty).toBe('');
    const blanket = { ...sheet, lines: sheet.lines.map((l) => (l.price !== null && l.terms === 'Spot' ? { ...l, terms: 'Blanket' } : l)) };
    expect(sheetDoc(q, blanket).terms.releaseQty).toBe('As Needed');
    expect(sheetDoc({ ...q, terms: { ...q.terms, releaseQty: '2,000/mo' } }, blanket).terms.releaseQty).toBe('2,000/mo');
    expect(sheetDoc({ ...q, terms: { ...q.terms, orderType: 'Spot/Blanket' } }, sheet).terms.releaseQty).toBe('As Needed');
  });

  it('sets Blanket length to 6 Months when the sheet has a blanket price, unless typed in', async () => {
    const cqr = await loadCqr();
    const q = buildQuote(cqr, choose(cqr, [{ index: 4 }]));
    const [sheet] = buildSheets(cqr, choose(cqr, [{ index: 4 }]));
    expect(q.terms.blanketLength).toBe('');
    expect(sheetDoc(q, sheet).terms.blanketLength).toBe('');
    const blanket = { ...sheet, lines: sheet.lines.map((l) => (l.price !== null && l.terms === 'Spot' ? { ...l, terms: 'Blanket' } : l)) };
    expect(sheetDoc(q, blanket).terms.blanketLength).toBe('6 Months');
    expect(sheetDoc({ ...q, terms: { ...q.terms, blanketLength: '12 Months' } }, blanket).terms.blanketLength).toBe('12 Months');
  });

  it('leaves the tooling comment off a sheet with the die amortized', async () => {
    const cqr = await loadCqr();
    const q = buildQuote(cqr, choose(cqr, [{ index: 4 }]));
    const [sheet] = buildSheets(cqr, choose(cqr, [{ index: 4 }]));
    const other = q.comments.split('\n').filter((l) => l !== TOOLING_COMMENT);
    expect(q.comments).toContain(TOOLING_COMMENT);
    expect(sheetDoc(q, sheet).comments).toBe(q.comments);
    expect(sheetDoc(q, sheet, '', true).comments).toBe(other.join('\n'));
    // Other comments, typed or default, stay
    const typed = { ...q, comments: `${TOOLING_COMMENT}\nNet 30 on approval` };
    expect(sheetDoc(typed, sheet, '', true).comments).toBe('Net 30 on approval');
  });
});

describe('add to price amount', () => {
  it.each([
    [3.85, { pct: 10, flat: null }, 4.24],
    [3.85, { pct: null, flat: 0.25 }, 4.1],
    [3.85, { pct: 10, flat: 0.25 }, 4.49],
    [1200, { pct: 5, flat: null }, 1260],
    [0.0525, { pct: 10, flat: null }, 0.0578],
    [3.85, { pct: null, flat: null }, 3.85],
    [3.85, { pct: -10, flat: null }, 3.47],
    [1.15, { pct: 10, flat: null }, 1.27],
    [2.05, { pct: 10, flat: null }, 2.26],
  ])('%d with %j → %d', (price, add, out) => expect(addToPrice(price, add)).toBe(out));

  it('raises every product price on that sheet only, keeping the base prices and tooling', async () => {
    const cqr = await loadCqr();
    const q = buildQuote(cqr, choose(cqr, [{ index: 3 }, { index: 4 }]));
    const [s3, s4] = buildSheets(cqr, choose(cqr, [{ index: 3 }, { index: 4 }]));
    const marked = sheetDoc(q, { ...s4, priceAdd: { pct: 10, flat: null } });
    const prices = (lines: typeof s4.lines) => lines.filter((l) => l.price !== null).map((l) => l.price);
    expect(prices(marked.lines)).toEqual([4.24, 2.26, 1.27, 1200]); // tooling unchanged
    expect(prices(s4.lines)).toEqual([3.85, 2.05, 1.15, 1200]);
    expect(prices(sheetDoc(q, s3).lines)).toEqual(prices(s3.lines));
  });
});

describe('film', () => {
  it('reads every option film as Poly', async () => {
    const cqr = await loadCqr();
    expect(cqr.options.every((o) => !o.film || / ?Poly$/.test(o.film))).toBe(true);
    expect(cqr.options[3].film).toBe('3 MIL Poly');
  });
  it.each([
    ['3 MIL Argotec', '3 MIL Poly'],
    ['4 MIL Innerleaf', '4 MIL Poly'],
    ['2mil clear polyurethane', '2 MIL Poly'],
    ['1.5 Mil LDPE', '1.5 MIL Poly'],
    ['3-mil Argotec', '3 MIL Poly'],
    ['75 gauge PET', '75 GA Poly'],
    ['Argotec', 'Poly'],
    ['None', ''],
    ['N/A', ''],
    ['', ''],
  ])('%j → %j', (raw, out) => expect(polyFilm(raw)).toBe(out));
});

describe('sales person', () => {
  it('reads Submitted by from the CQR', async () => {
    const cqr = await loadCqr();
    expect(cqr.submittedBy).toBe('Matt LeRoy (MDL)');
    expect(buildQuote(cqr, choose(cqr, [{ index: 4 }])).sales).toEqual({ name: 'Matt LeRoy', ext: '245', phone: '', email: 'mleroy@ade-usa.com' });
  });
  it.each([
    ['Matt LeRoy (MDL)', 'Matt LeRoy', '245', '', 'mleroy@ade-usa.com'],
    ['Mike Jones (MJ)', 'Mike Jones', '', '773-587-6836', 'mjones@ade-usa.com'],
    ['Michael Jones', 'Michael Jones', '', '773-587-6836', 'mjones@ade-usa.com'],
    ['Mike', 'Mike', '', '773-587-6836', ''],
    ['Pat Other', 'Pat Other', '', '', 'pother@ade-usa.com'],
    ['', 'Matt LeRoy', '245', '', 'mleroy@ade-usa.com'],
  ])('%j → %s ext %s phone %s', (by, name, ext, phone, email) => {
    expect(salesPersonFor(by)).toEqual({ name, ext, phone, email });
  });
  it("uses Mike's own lead time, otherwise the CQR's", async () => {
    const cqr = await loadCqr();
    expect(cqr.leadTime).not.toBe('');
    expect(buildQuote(cqr, choose(cqr, [{ index: 4 }])).terms.leadTime).toBe(cqr.leadTime);
    const mike = { ...cqr, submittedBy: 'Mike Jones (MJ)' };
    expect(buildQuote(mike, choose(mike, [{ index: 4 }])).terms.leadTime).toBe('25-35 Business Days');
  });
  it('shows a direct number alone, else the main line with any extension', () => {
    expect(salesPhone(salesPersonFor('Mike Jones'))).toBe('773-587-6836');
    expect(salesPhone(salesPersonFor('Matt LeRoy'))).toBe('773-646-3400 Ext. 245');
    expect(salesPhone(salesPersonFor('Pat Other'))).toBe('773-646-3400');
    expect(footerPhone(salesPersonFor('Mike Jones'))).toBe('1-773-587-6836');
    expect(footerPhone(salesPersonFor('Matt LeRoy'))).toBe('1-773-646-3400');
  });
});

describe('quote builder', () => {
  it('lays out option 4 like the Portland example', async () => {
    const cqr = await loadCqr();
    const q = buildQuote(cqr, choose(cqr, [{ index: 4 }]), 'Sample Pkg');
    expect(q.expiration).toBe('2027-01-15');
    const rows = q.lines.map((l) => [l.part, l.unit, l.desc, l.qty, l.price, l.terms]);
    expect(rows).toEqual([
      ['115-SP-A35004', 'Each', 'Storque™ Pack Insert', null, null, ''],
      ['', '', '275# B Kraft w/ 3 MIL Poly film attached', null, null, ''],
      ['', '', 'Assembled OD: 7.875" x 7.875" x 2.625"', null, null, ''],
      ['', '', '400/Pallet - Dims: 48" x 40" x 52"', 400, 3.85, 'Spot'],
      ['', '', '', 800, 2.05, 'Spot'],
      ['', '', '', 1600, 1.15, 'Spot'],
      ['', '', '', null, null, ''],
      ['Tooling', 'Each', 'One time setup charge for 115-SP-A35004', 1, 1200, ''],
    ]);
    expect(q.comments).toContain('All tooling (cutting die, print plate, etc.)');
  });

  it('uses amortized prices with no tooling line when asked', async () => {
    const cqr = await loadCqr();
    const q = buildQuote(cqr, choose(cqr, [{ index: 4, pricing: 'amortized' }]));
    expect(q.lines.map((l) => l.price).filter((p) => p !== null)).toEqual([8.2, 4.2, 2.25]);
    expect(q.lines.some((l) => l.part === 'Tooling')).toBe(false);
  });

  it('stacks several options with a blank row between them', async () => {
    const cqr = await loadCqr();
    const q = buildQuote(cqr, choose(cqr, [{ index: 2 }, { index: 4 }]));
    expect(q.lines[0].part).toBe('115-SS-A35002');
    expect(q.lines.filter((l) => l.part === '115-SP-A35004')).toHaveLength(1);
    expect(q.lines.filter((l) => l.part === 'Tooling')).toHaveLength(2);
  });
});

describe('quote sheets', () => {
  it('makes one sheet per chosen option, each with only its own lines', async () => {
    const cqr = await loadCqr();
    const sheets = buildSheets(cqr, choose(cqr, [{ index: 4 }, { index: 1 }]));
    expect(sheets.map((s) => s.option)).toEqual([1, 4]);
    expect(sheets[1].lines[0].part).toBe('115-SP-A35004');
    expect(sheets[1].lines.some((l) => l.part === 'Tooling')).toBe(true);
    expect(sheets[0].lines.some((l) => l.part === '115-SP-A35004')).toBe(false);
    expect(sheets.every((s) => !s.edited)).toBe(true);
  });
});

describe('per-sheet shipping', () => {
  it('fills each sheet from its own option, with 600 lbs when no weight is listed', async () => {
    const cqr = await loadCqr();
    const sheets = buildSheets(cqr, choose(cqr, [{ index: 1 }, { index: 4 }]));
    expect(sheets[0].shipping).toMatchObject({ unit: 'Pallet', qtyPallet: '650', palletWeight: '600 lbs', doubleStack: 'Yes', palletDims: '40" x 30" x 52"', freight: 'Not Included' });
    expect(sheets[1].shipping).toMatchObject({ qtyPallet: '400', palletWeight: '600 lbs', doubleStack: '', palletDims: '48" x 40" x 52"' });
  });

  it('uses the weight from the CQR when there is one', async () => {
    const cqr = await loadCqr();
    const opt = { ...cqr.options[3], extra: [{ label: 'PALLET WEIGHT', value: '850' }] };
    expect(shippingFor(cqr, opt).palletWeight).toBe('850 lbs');
    expect(shippingFor(cqr, { ...opt, extra: [{ label: 'WEIGHT', value: '720 lbs' }] }).palletWeight).toBe('720 lbs');
  });
});

describe('template filler', () => {
  it('writes the quote into the template and keeps the logo', async () => {
    const cqr = await loadCqr();
    const q = buildQuote(cqr, choose(cqr, [{ index: 4 }]), 'Sample Pkg');
    const out = await fillTemplate(templateFile, sheetDoc(q, q, cqr.orderType));

    const zip = await JSZip.loadAsync(out);
    expect(zip.file('xl/media/image1.jpeg')).toBeTruthy();
    expect(zip.file('xl/calcChain.xml')).toBeNull();
    expect(await zip.file('xl/workbook.xml')!.async('string')).toContain('fullCalcOnLoad="1"');

    const sheet = (await readWorkbook(out)).find((s) => s.name === 'Quote')!;
    const { row, col } = splitAddr('K2');
    expect(sheet.get(row, col)?.date).toBe('2026-12-01');
    expect(sheet.get(3, 11)?.date).toBe('2027-01-15');
    expect(val(sheet, 'K4')).toBe('A350');
    expect(val(sheet, 'K5')).toBe('Sample Pkg');
    expect(val(sheet, 'A9')).toBe('Pat Sample');
    expect(val(sheet, 'A14')).toBe('pat@example.com');
    expect(val(sheet, 'F9')).toBe('Spot');
    expect(val(sheet, 'D11')).toBe('Release Quantity:');
    expect(val(sheet, 'F12')).toBe('+/- 10%');
    expect(val(sheet, 'F13')).toBe('6-8 Weeks');
    expect(val(sheet, 'K9')).toBe('Pallet');
    expect(val(sheet, 'K11')).toBe('400');
    expect(val(sheet, 'I13')).toBe('Pallet Dims:');
    expect(val(sheet, 'K13')).toBe('48" x 40" x 52"');
    expect(val(sheet, 'I14')).toBe('Double Stack:');
    expect(val(sheet, 'I15')).toBe('Freight Charge:');
    expect(val(sheet, 'K15')).toBe('Not Included');
    expect(val(sheet, 'D15')).toBe('Currency:');
    expect(val(sheet, 'F15')).toBe('USD');
    expect(val(sheet, 'J16')).toBe('TERMS');
    expect(val(sheet, 'A17')).toBe('115-SP-A35004');
    expect(val(sheet, 'C20')).toBe('400/Pallet - Dims: 48" x 40" x 52"');
    expect(val(sheet, 'H20')).toBe(400);
    expect(val(sheet, 'I20')).toBe(3.85);
    expect(val(sheet, 'K20')).toBe(1540);
    expect(val(sheet, 'K22')).toBe(1840);
    expect(val(sheet, 'A24')).toBe('Tooling');
    expect(val(sheet, 'K24')).toBe(1200);
    // Template's sample tooling row and stray "[42]" are cleared
    expect(val(sheet, 'A31')).toBeUndefined();
    expect(val(sheet, 'I31')).toBeUndefined();
    expect(val(sheet, 'H35')).toBeUndefined();
    expect(String(val(sheet, 'A37'))).toContain('All tooling');
  });

  it('puts the sales person in the contact line and footer email', async () => {
    const cqr = await loadCqr();
    const q = buildQuote(cqr, choose(cqr, [{ index: 4 }]));
    q.sales = salesPersonFor('Mike Jones');
    const sheet = (await readWorkbook(await fillTemplate(templateFile, q))).find((s) => s.name === 'Quote')!;
    expect(val(sheet, 'A49')).toBe('Should you have any questions concerning this quote, please contact Mike Jones 773-587-6836');
    expect(val(sheet, 'A52')).toBe('Tel: 1-773-587-6836    Fax: 1-773-646-3919  Email: mjones@ade-usa.com  Website: www.ade-usa.com');
  });

  it('refuses quotes longer than the template', async () => {
    const cqr = await loadCqr();
    const q = buildQuote(cqr, choose(cqr, [{ index: 1 }, { index: 2 }, { index: 3 }, { index: 4 }]));
    await expect(fillTemplate(templateFile, q)).rejects.toThrow(/only has 18/);
  });
});
