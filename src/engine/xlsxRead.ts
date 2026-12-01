// Minimal .xlsx reader: pulls cell values (including cached formula results)
// out of every worksheet. Enough to read a filled-in CQR form.
import JSZip from 'jszip';
import { attr, decodeXml, serialToIso, splitAddr, textRuns } from './cells';

export type CellValue = string | number;

export interface Cell {
  row: number;
  col: number;
  value: CellValue;
  /** ISO date when the cell is a number formatted as a date. */
  date?: string;
}

export interface Sheet {
  name: string;
  cells: Cell[];
  get(row: number, col: number): Cell | undefined;
}

const BUILTIN_DATE_FMTS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 30, 36, 45, 46, 47, 50, 57]);

function isDateFormat(code: string): boolean {
  const cleaned = code.replace(/"[^"]*"/g, '').replace(/\[[^\]]*\]/g, '').replace(/\\./g, '');
  return /[dmy]/i.test(cleaned) && !/^general$/i.test(cleaned);
}

function resolvePath(target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  return 'xl/' + target.replace(/^\.\//, '');
}

export async function readWorkbook(data: ArrayBuffer | Uint8Array): Promise<Sheet[]> {
  const zip = await JSZip.loadAsync(data);
  const read = async (p: string) => (await zip.file(p)?.async('string')) ?? '';

  const workbook = await read('xl/workbook.xml');
  if (!workbook) throw new Error('This file is not an Excel workbook (.xlsx).');
  const rels = await read('xl/_rels/workbook.xml.rels');
  const relTargets = new Map<string, string>();
  for (const m of rels.matchAll(/<Relationship\b([^>]*)\/?>/g)) {
    const id = attr(m[1], 'Id');
    const target = attr(m[1], 'Target');
    if (id && target) relTargets.set(id, resolvePath(target));
  }

  const shared: string[] = [];
  const ss = await read('xl/sharedStrings.xml');
  for (const m of ss.matchAll(/<si>([\s\S]*?)<\/si>/g)) shared.push(textRuns(m[1]));

  // Which style indexes are date formats
  const styles = await read('xl/styles.xml');
  const customFmts = new Map<number, string>();
  for (const m of styles.matchAll(/<numFmt\b([^>]*)\/>/g)) {
    const id = Number(attr(m[1], 'numFmtId'));
    customFmts.set(id, decodeXml(attr(m[1], 'formatCode') ?? ''));
  }
  const dateStyles = new Set<number>();
  const xfsBlock = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(styles)?.[1] ?? '';
  let i = 0;
  for (const m of xfsBlock.matchAll(/<xf\b([^>]*?)(\/>|>)/g)) {
    const id = Number(attr(m[1], 'numFmtId') ?? 0);
    const code = customFmts.get(id);
    if (BUILTIN_DATE_FMTS.has(id) || (code && isDateFormat(code))) dateStyles.add(i);
    i++;
  }

  const sheets: Sheet[] = [];
  for (const m of workbook.matchAll(/<sheet\b([^>]*)\/>/g)) {
    const name = decodeXml(attr(m[1], 'name') ?? '');
    const rid = attr(m[1], 'r:id');
    const path = rid ? relTargets.get(rid) : undefined;
    if (!path) continue;
    const xml = await read(path);
    sheets.push(parseSheet(name, xml, shared, dateStyles));
  }
  return sheets;
}

function parseSheet(name: string, xml: string, shared: string[], dateStyles: Set<number>): Sheet {
  const cells: Cell[] = [];
  const byKey = new Map<string, Cell>();
  const re = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const attrs = m[1];
    const inner = m[2];
    if (!inner) continue;
    const ref = attr(attrs, 'r');
    if (!ref) continue;
    const t = attr(attrs, 't');
    const s = Number(attr(attrs, 's') ?? 0);
    const vRaw = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1];
    let value: CellValue | undefined;
    let date: string | undefined;
    if (t === 's') value = vRaw !== undefined ? shared[Number(vRaw)] : undefined;
    else if (t === 'inlineStr') value = textRuns(/<is>([\s\S]*?)<\/is>/.exec(inner)?.[1] ?? '');
    else if (t === 'str') value = vRaw !== undefined ? decodeXml(vRaw) : undefined;
    else if (t === 'b') value = vRaw === '1' ? 'TRUE' : 'FALSE';
    else if (t === 'e') value = undefined;
    else if (vRaw !== undefined && vRaw !== '') {
      value = Number(vRaw);
      if (dateStyles.has(s)) date = serialToIso(value);
    }
    if (value === undefined || value === '') continue;
    const { row, col } = splitAddr(ref);
    const cell: Cell = { row, col, value, date };
    cells.push(cell);
    byKey.set(`${row}:${col}`, cell);
  }
  cells.sort((a, b) => a.row - b.row || a.col - b.col);
  return { name, cells, get: (row, col) => byKey.get(`${row}:${col}`) };
}
