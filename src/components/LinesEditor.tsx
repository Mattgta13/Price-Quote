// One quote sheet's own details: its shipping box and its line item rows.
import { LINE_ROWS, emptyLine, usedLines, type QuoteLine, type Shipping } from '../engine/quote';
import { parseNum } from '../format';

interface Props {
  /** e.g. "Option 4 · A350-04" */
  title: string;
  lines: QuoteLine[];
  onChange: (lines: QuoteLine[]) => void;
  onRebuild: () => void;
  shipping: Shipping;
  onShipping: (shipping: Shipping) => void;
}

const SHIPPING_FIELDS: [keyof Shipping, string][] = [
  ['unit', 'Shipping unit'],
  ['qtyCase', 'Quantity/case'],
  ['qtyPallet', 'Quantity/pallet'],
  ['palletWeight', 'Pallet weight'],
  ['freight', 'Freight charge'],
  ['currency', 'Currency'],
];

export function LinesEditor({ title, lines, onChange, onRebuild, shipping, onShipping }: Props) {
  const setLine = (i: number, patch: Partial<QuoteLine>) => onChange(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const insertLine = (i: number) => {
    const next = [...lines];
    next.splice(i, 0, emptyLine());
    onChange(next);
  };
  const removeLine = (i: number) => onChange(lines.filter((_, j) => j !== i));
  const used = usedLines(lines).length;

  return (
      <section className="box sheet-box">
      <h3 className="sheet-title">{title}</h3>
      <div className="subhead">Shipping details</div>
      <div className="grid">
        {SHIPPING_FIELDS.map(([key, label]) => (
          <label key={key} className="field">
            <span>{label}</span>
            <input value={shipping[key]} onChange={(e) => onShipping({ ...shipping, [key]: e.target.value })} />
          </label>
        ))}
      </div>
      <div className="lines-head">
        <div className="subhead">
          Line items <span className={used > LINE_ROWS ? 'over' : 'count'}>{used} of {LINE_ROWS} rows</span>
        </div>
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
