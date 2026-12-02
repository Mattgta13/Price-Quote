// Cells copied out of Excel arrive as tab-separated text. This turns that text back into a Sheet
// the CQR reader understands: amounts become numbers and dates become dates, as in the .xlsx.
import { isoToSerial } from './cells';
import type { Cell, CellValue, Sheet } from './xlsxRead';

/** Splits Excel's clipboard text into rows of cells, honouring "quoted" cells with tabs/line breaks. */
export function splitTsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const s = text.replace(/\r\n?/g, '\n');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"' && s[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"' && (s[i + 1] === '\t' || s[i + 1] === '\n' || i + 1 === s.length)) {
        quoted = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"' && cell === '') {
      quoted = true;
    } else if (ch === '\t') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

const MONEY = /^\(?-?\$?\s*\d[\d,]*(\.\d+)?\)?$/;
const DATE = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/;

/** "$1,250.00" → 1250, "1,600" → 1600, "12/1/2026" → a date; anything else stays text. */
function toCell(row: number, col: number, raw: string): Cell | null {
  const t = raw.trim();
  if (!t) return null;
  const d = DATE.exec(t);
  if (d) {
    const y = d[3].length === 2 ? 2000 + Number(d[3]) : Number(d[3]);
    const iso = `${y}-${d[1].padStart(2, '0')}-${d[2].padStart(2, '0')}`;
    return { row, col, value: isoToSerial(iso), date: iso };
  }
  // Keep codes like "032" or "00123" as typed; plain amounts become numbers
  if (MONEY.test(t) && !/^0\d/.test(t)) {
    const n = Number(t.replace(/[$,\s()]/g, ''));
    if (Number.isFinite(n)) return { row, col, value: /^\(.*\)$/.test(t) ? -n : n };
  }
  return { row, col, value: t as CellValue };
}

/**
 * A Sheet from pasted Excel cells. The columns are shifted so the CQR's row labels (like
 * "RELEASE QTY'S") land in column A, as on the form, wherever the copied range started.
 */
export function sheetFromPaste(text: string): Sheet {
  const rows = splitTsv(text);
  const raw: Cell[] = [];
  rows.forEach((cells, r) =>
    cells.forEach((v, c) => {
      const cell = toCell(r + 1, c + 1, v);
      if (cell) raw.push(cell);
    }),
  );
  const anchor = raw.find((c) => /^RELEASE QTY'?S$/i.test(String(c.value).trim()));
  const shift = anchor ? 1 - anchor.col : 0;
  const cells = raw.map((c) => ({ ...c, col: c.col + shift }));
  const byKey = new Map(cells.map((c) => [`${c.row}:${c.col}`, c]));
  return { name: 'Pasted cells', cells, get: (r, c) => byKey.get(`${r}:${c}`) };
}

/** Quick check that pasted text looks like a CQR before trying to read it. */
export const looksLikeCqrText = (text: string) => text.includes('\t') && /RELEASE QTY'?S/i.test(text);
