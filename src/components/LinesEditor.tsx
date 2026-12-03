// One quote sheet's own details, shown in its option's card: shipping, price add-on, line item rows.
import { LINE_ROWS, addToPrice, emptyLine, isChargeLine, usedLines, type PriceAdd, type QuoteLine, type Shipping } from '../engine/quote';
import { money, parseNum } from '../format';

interface Props {
  lines: QuoteLine[];
  onChange: (lines: QuoteLine[]) => void;
  onRebuild: () => void;
  shipping: Shipping;
  onShipping: (shipping: Shipping) => void;
  priceAdd?: PriceAdd;
  onPriceAdd: (add: PriceAdd) => void;
}

const SHIPPING_FIELDS: [keyof Shipping, string][] = [
  ['unit', 'Shipping unit'],
  ['qtyCase', 'Quantity / Case'],
  ['qtyPallet', 'Quantity / Pallet'],
  ['palletWeight', 'Pallet weight'],
  ['palletDims', 'Pallet dims'],
  ['doubleStack', 'Double stack'],
  ['freight', 'Freight charge'],
];

export function LinesEditor({ lines, onChange, onRebuild, shipping, onShipping, priceAdd, onPriceAdd }: Props) {
  const add: PriceAdd = priceAdd ?? { pct: null, flat: null };
  const adding = !!(add.pct || add.flat);
  const setLine = (i: number, patch: Partial<QuoteLine>) => onChange(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const insertLine = (i: number) => {
    const next = [...lines];
    next.splice(i, 0, emptyLine());
    onChange(next);
  };
  const removeLine = (i: number) => onChange(lines.filter((_, j) => j !== i));
  const used = usedLines(lines).length;

  return (
    <div className="option-sheet">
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
        <button type="button" className="link" onClick={onRebuild} title="Replace these rows with fresh ones from the pricing, part numbers and description above">
          Rebuild from above
        </button>
      </div>
      <div className="price-add">
        <span className="label">Add to Price amount</span>
        <label className="unit-box" title="Percentage added to every product unit price on this sheet (not tooling)">
          <NumInput value={add.pct} onChange={(pct) => onPriceAdd({ ...add, pct })} />
          <span>%</span>
        </label>
        <label className="unit-box pre" title="Flat amount added to every product unit price on this sheet (not tooling)">
          <span>$</span>
          <NumInput value={add.flat} onChange={(flat) => onPriceAdd({ ...add, flat })} />
        </label>
        {adding && (
          <button type="button" className="link" onClick={() => onPriceAdd({ pct: null, flat: null })}>
            Clear
          </button>
        )}
      </div>
      {adding && <p className="hint price-add-hint">Product prices below are before the add-on; the sheet shows them with it. Tooling is not changed.</p>}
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
                  {adding && l.price !== null && !isChargeLine(l) && <div className="with-add">→ {money(addToPrice(l.price, add))}</div>}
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
    </div>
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
