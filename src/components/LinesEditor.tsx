// Line item rows for one quote sheet.
import { LINE_ROWS, emptyLine, usedLines, type QuoteLine } from '../engine/quote';
import { parseNum } from '../format';

interface Props {
  /** e.g. "Option 4 · A350-04" */
  title: string;
  lines: QuoteLine[];
  onChange: (lines: QuoteLine[]) => void;
  onRebuild: () => void;
}

export function LinesEditor({ title, lines, onChange, onRebuild }: Props) {
  const setLine = (i: number, patch: Partial<QuoteLine>) => onChange(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const insertLine = (i: number) => {
    const next = [...lines];
    next.splice(i, 0, emptyLine());
    onChange(next);
  };
  const removeLine = (i: number) => onChange(lines.filter((_, j) => j !== i));
  const used = usedLines(lines).length;

  return (
      <section className="box">
      <div className="lines-head">
        <h3>
          Line items · {title} <span className={used > LINE_ROWS ? 'over' : 'count'}>{used} of {LINE_ROWS} rows</span>
        </h3>
        <button type="button" className="link" onClick={onRebuild}>
          Rebuild from options
        </button>
      </div>
      <div className="lines-wrap">
        <table className="lines">
          <thead>
            <tr>
              <th>Part #</th>
              <th>Unit</th>
              <th>Description</th>
              <th>Qty</th>
              <th>Unit price</th>
              <th>Terms</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={i} className={i >= LINE_ROWS ? 'overflow' : ''}>
                <td>
                  <input value={l.part} onChange={(e) => setLine(i, { part: e.target.value })} />
                </td>
                <td>
                  <input value={l.unit} onChange={(e) => setLine(i, { unit: e.target.value })} />
                </td>
                <td>
                  <input value={l.desc} onChange={(e) => setLine(i, { desc: e.target.value })} />
                </td>
                <td>
                  <NumInput value={l.qty} onChange={(n) => setLine(i, { qty: n })} />
                </td>
                <td>
                  <NumInput value={l.price} onChange={(n) => setLine(i, { price: n })} />
                </td>
                <td>
                  <input value={l.terms} onChange={(e) => setLine(i, { terms: e.target.value })} />
                </td>
                <td className="row-btns">
                  <button type="button" title="Insert a row above" onClick={() => insertLine(i)}>
                    +
                  </button>
                  <button type="button" title="Delete this row" onClick={() => removeLine(i)}>
                    ×
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button type="button" className="link" onClick={() => insertLine(lines.length)}>
        + Add row
      </button>
      </section>
  );
}

/** Number box that keeps what you type (e.g. "3." mid-entry) until it parses. */
function NumInput({ value, onChange }: { value: number | null; onChange: (n: number | null) => void }) {
  return (
    <input
      inputMode="decimal"
      className="num"
      defaultValue={value ?? ''}
      key={value ?? 'empty'}
      onBlur={(e) => {
        const n = parseNum(e.target.value);
        if (n !== value) onChange(n);
      }}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  );
}
