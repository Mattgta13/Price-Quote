// Fills the ADE quote template (.xlsx) by editing its sheet XML in place.
// Only cell values change, so the logo, fonts, borders, merged cells,
// formulas and print settings stay exactly as they are in the template.
import JSZip from 'jszip';
import { addDays, attr, encodeXml, isoToSerial, splitAddr } from './cells';
import { EXPIRATION_DAYS, LINE_ROWS, lineTotal, usedLines, type QuoteDoc } from './quote';
import { footerPhone, salesPhone } from './sales';

const FIRST_LINE_ROW = 17;
const FMT_DATE = 14; // m/d/yyyy
const FMT_THOUSANDS = 3; // #,##0

type Content =
  | { kind: 'empty' }
  | { kind: 'text'; text: string }
  | { kind: 'number'; n: number }
  | { kind: 'formula'; f: string; n: number | null };

const text = (s: string | null | undefined): Content => (s ? { kind: 'text', text: s } : { kind: 'empty' });
const number = (n: number | null | undefined): Content => (n === null || n === undefined ? { kind: 'empty' } : { kind: 'number', n });

class SheetXml {
  constructor(public xml: string) {}

  private cellRe(ref: string) {
    return new RegExp(`<c r="${ref}"(?=[\\s/>])([^>]*?)(?:\\/>|>[\\s\\S]*?<\\/c>)`);
  }

  styleOf(ref: string): number | undefined {
    const m = this.cellRe(ref).exec(this.xml);
    const s = m ? attr(m[1], 's') : undefined;
    return s === undefined ? undefined : Number(s);
  }

  set(ref: string, content: Content, style?: number) {
    const s = style ?? this.styleOf(ref);
    const sAttr = s !== undefined ? ` s="${s}"` : '';
    let cell: string;
    switch (content.kind) {
      case 'empty':
        cell = `<c r="${ref}"${sAttr}/>`;
        break;
      case 'text':
        cell = `<c r="${ref}"${sAttr} t="inlineStr"><is><t xml:space="preserve">${encodeXml(content.text)}</t></is></c>`;
        break;
      case 'number':
        cell = `<c r="${ref}"${sAttr}><v>${content.n}</v></c>`;
        break;
      case 'formula':
        cell =
          content.n === null
            ? `<c r="${ref}"${sAttr} t="str"><f>${encodeXml(content.f)}</f><v></v></c>`
            : `<c r="${ref}"${sAttr}><f>${encodeXml(content.f)}</f><v>${content.n}</v></c>`;
        break;
    }
    const re = this.cellRe(ref);
    if (re.test(this.xml)) {
      this.xml = this.xml.replace(re, () => cell);
      return;
    }
    this.insert(ref, cell);
  }

  setColWidth(col: number, width: number) {
    const re = new RegExp(`(<col min="${col}" max="${col}"[^>]*?\\swidth=")[^"]*(")`);
    this.xml = this.xml.replace(re, `$1${width}$2`);
  }

  /** Adds a cell that the template doesn't have yet, keeping column order. */
  private insert(ref: string, cell: string) {
    const { row, col } = splitAddr(ref);
    const rowRe = new RegExp(`<row r="${row}"(?=[\\s>/])([^>]*?)(\\/>|>([\\s\\S]*?)<\\/row>)`);
    const m = rowRe.exec(this.xml);
    if (!m) {
      // Insert a new row in order
      const newRow = `<row r="${row}">${cell}</row>`;
      const rows = [...this.xml.matchAll(/<row r="(\d+)"/g)];
      const after = rows.find((r) => Number(r[1]) > row);
      if (after?.index !== undefined) this.xml = this.xml.slice(0, after.index) + newRow + this.xml.slice(after.index);
      else this.xml = this.xml.replace('</sheetData>', `${newRow}</sheetData>`);
      return;
    }
    const inner = m[3] ?? '';
    const cells = [...inner.matchAll(/<c r="([A-Z]+)\d+"/g)];
    const before = cells.find((c) => splitAddr(`${c[1]}${row}`).col > col);
    const newInner =
      before?.index !== undefined ? inner.slice(0, before.index) + cell + inner.slice(before.index) : inner + cell;
    this.xml = this.xml.replace(rowRe, () => `<row r="${row}"${m[1]}>${newInner}</row>`);
  }
}

/** Adds cell formats (cloned from existing ones) with a different number format. */
class Styles {
  private added = new Map<string, number>();
  constructor(public xml: string) {}

  withNumFmt(base: number | undefined, numFmtId: number): number {
    const key = `${base ?? 0}:${numFmtId}`;
    const hit = this.added.get(key);
    if (hit !== undefined) return hit;
    const block = /<cellXfs\b([^>]*)>([\s\S]*?)<\/cellXfs>/.exec(this.xml);
    if (!block) throw new Error('Template styles are missing cellXfs.');
    const xfs = [...block[2].matchAll(/<xf\b[^>]*?(?:\/>|>[\s\S]*?<\/xf>)/g)].map((m) => m[0]);
    let xf = xfs[base ?? 0] ?? xfs[0];
    xf = xf.replace(/\snumFmtId="\d+"/, '').replace(/\sapplyNumberFormat="\d"/, '');
    xf = xf.replace(/^<xf\b/, `<xf numFmtId="${numFmtId}" applyNumberFormat="1"`);
    const index = xfs.length;
    const newBlock = `<cellXfs count="${index + 1}">${block[2]}${xf}</cellXfs>`;
    this.xml = this.xml.replace(block[0], () => newBlock);
    this.added.set(key, index);
    return index;
  }
}

async function findQuoteSheetPath(zip: JSZip): Promise<string> {
  const wb = (await zip.file('xl/workbook.xml')?.async('string')) ?? '';
  const rels = (await zip.file('xl/_rels/workbook.xml.rels')?.async('string')) ?? '';
  const sheets = [...wb.matchAll(/<sheet\b([^>]*)\/>/g)].map((m) => ({ name: attr(m[1], 'name'), rid: attr(m[1], 'r:id') }));
  const quote = sheets.find((s) => s.name === 'Quote') ?? sheets[sheets.length - 1];
  const rel = [...rels.matchAll(/<Relationship\b([^>]*)\/>/g)].find((m) => attr(m[1], 'Id') === quote.rid);
  const target = rel ? attr(rel[1], 'Target') : undefined;
  if (!target) throw new Error('Could not find the Quote sheet in the template.');
  return target.startsWith('/') ? target.slice(1) : `xl/${target}`;
}

export async function fillTemplate(template: ArrayBuffer | Uint8Array, q: QuoteDoc): Promise<Uint8Array> {
  const lines = usedLines(q.lines);
  if (lines.length > LINE_ROWS) {
    throw new Error(`The quote has ${lines.length} line rows but the template only has ${LINE_ROWS}.`);
  }

  const zip = await JSZip.loadAsync(template);
  const sheetPath = await findQuoteSheetPath(zip);
  const sheet = new SheetXml(await zip.file(sheetPath)!.async('string'));
  const styles = new Styles(await zip.file('xl/styles.xml')!.async('string'));

  // ---- Header ----
  if (q.date) {
    const dateSerial = isoToSerial(q.date);
    sheet.set('K2', number(dateSerial), styles.withNumFmt(sheet.styleOf('K2'), FMT_DATE));
    const expStyle = styles.withNumFmt(sheet.styleOf('K3'), FMT_DATE);
    if (q.expiration === addDays(q.date, EXPIRATION_DAYS)) {
      sheet.set('K3', { kind: 'formula', f: `K2+${EXPIRATION_DAYS}`, n: dateSerial + EXPIRATION_DAYS }, expStyle);
    } else {
      sheet.set('K3', q.expiration ? number(isoToSerial(q.expiration)) : { kind: 'empty' }, expStyle);
    }
  } else {
    sheet.set('K2', { kind: 'empty' });
    sheet.set('K3', q.expiration ? number(isoToSerial(q.expiration)) : { kind: 'empty' }, styles.withNumFmt(sheet.styleOf('K3'), FMT_DATE));
  }
  sheet.set('K4', text(q.cqrNumber));
  sheet.set('K5', text(q.customerId));

  // ---- Customer / Terms / Shipping boxes ----
  const c = q.customer;
  // Suite gets its own line under the street only when filled in; row 15 takes the overflow
  const custLines = [c.name, c.company, c.street, ...(c.suite.trim() ? [c.suite.trim()] : []), c.cityStZip, c.phone, c.email];
  for (let i = 0; i < 7; i++) sheet.set(`A${9 + i}`, text(custLines[i]), i === 6 ? sheet.styleOf('A14') : undefined);
  const t = q.terms;
  sheet.set('D11', text('Release Quantity:'));
  sheet.set('D13', text('Initial Lead Time:'));
  [t.orderType, t.blanketLength, t.releaseQty, t.overages, t.leadTime, t.payment].forEach((v, i) =>
    sheet.set(`F${9 + i}`, text(v)),
  );
  // Currency moved from Shipping to Terms: a seventh terms row in the blank row 15
  sheet.set('D15', text('Currency:'), sheet.styleOf('D14'));
  sheet.set('E15', { kind: 'empty' }, sheet.styleOf('E14'));
  sheet.set('F15', text(t.currency), sheet.styleOf('F14'));
  const s = q.shipping;
  const ship: [string, string][] = [
    ['Shipping Unit:', s.unit],
    ['Quantity / Case:', s.qtyCase],
    ['Quantity / Pallet:', s.qtyPallet],
    ['Pallet Weight:', s.palletWeight],
    ['Pallet Dims:', s.palletDims],
    ['Double Stack:', s.doubleStack],
    ['Freight Charge:', s.freight],
  ];
  ship.forEach(([label, v], i) => {
    sheet.set(`I${9 + i}`, text(label), sheet.styleOf('I13'));
    sheet.set(`K${9 + i}`, text(v), sheet.styleOf('K13'));
  });

  // ---- Line items ----
  // Same widths as the finished example: narrower Qty/Unit Price, wider Terms so "TERMS" fits.
  sheet.setColWidth(8, 11.85546875);
  sheet.setColWidth(9, 9.85546875);
  sheet.setColWidth(10, 8.7109375);
  sheet.set('J16', text('TERMS'));
  for (let i = 0; i < LINE_ROWS; i++) {
    const r = FIRST_LINE_ROW + i;
    const l = lines[i];
    sheet.set(`A${r}`, text(l?.part));
    sheet.set(`B${r}`, text(l?.unit));
    sheet.set(`C${r}`, text(l?.desc));
    sheet.set(`H${r}`, number(l?.qty), styles.withNumFmt(sheet.styleOf(`H${r}`), FMT_THOUSANDS));
    sheet.set(`I${r}`, number(l?.price));
    sheet.set(`J${r}`, text(l?.terms));
    sheet.set(`K${r}`, { kind: 'formula', f: `IF(I${r}="","",(I${r}*H${r}))`, n: l ? lineTotal(l) : null });
  }
  sheet.set('H35', { kind: 'empty' }); // stray "[42]" in the template

  // ---- Comments ----
  sheet.set('A37', text(q.comments));

  // ---- Sales contact (the template has Matt LeRoy's details baked in) ----
  const who = q.sales.name || 'ADE, Inc.';
  sheet.set('A49', text(`Should you have any questions concerning this quote, please contact ${who} ${salesPhone(q.sales)}`));
  sheet.set(
    'A52',
    text(
      `Tel: ${footerPhone(q.sales)}    Fax: 1-773-646-3919  ${q.sales.email ? `Email: ${q.sales.email}  ` : ''}Website: www.ade-usa.com`,
    ),
  );

  zip.file(sheetPath, sheet.xml);
  zip.file('xl/styles.xml', styles.xml);
  await dropCalcChain(zip);
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

/** Formulas were rewritten, so drop the cached calc order and have Excel recalc on open. */
async function dropCalcChain(zip: JSZip) {
  zip.remove('xl/calcChain.xml');
  const relsPath = 'xl/_rels/workbook.xml.rels';
  const rels = (await zip.file(relsPath)?.async('string')) ?? '';
  zip.file(relsPath, rels.replace(/<Relationship\b[^>]*calcChain[^>]*\/>/g, ''));
  const ctPath = '[Content_Types].xml';
  const ct = (await zip.file(ctPath)?.async('string')) ?? '';
  zip.file(ctPath, ct.replace(/<Override\b[^>]*calcChain[^>]*\/>/g, ''));
  const wbPath = 'xl/workbook.xml';
  const wb = (await zip.file(wbPath)?.async('string')) ?? '';
  zip.file(
    wbPath,
    /<calcPr\b[^>]*fullCalcOnLoad/.test(wb) ? wb : wb.replace(/<calcPr\b/, '<calcPr fullCalcOnLoad="1"'),
  );
}
