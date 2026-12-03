import type { ReactNode } from 'react';
import { cqrOptionRef, hasPrices, type CqrData } from '../engine/cqr';
import type { OptionChoice, Pricing } from '../engine/quote';
import { money, qty } from '../format';

interface Props {
  cqr: CqrData;
  choices: OptionChoice[];
  onChange: (index: number, patch: Partial<OptionChoice>) => void;
  /** The ticked option's own sheet details (shipping, price add-on, line items), shown in its card */
  sheetEditor?: (index: number) => ReactNode;
}

export function OptionCards({ cqr, choices, onChange, sheetEditor }: Props) {
  const priced = cqr.options.filter((o) => hasPrices(o));
  const hidden = cqr.options.length - priced.length;
  return (
    <div className="options">
      {!priced.length && <div className="warn">None of the options on this CQR have prices filled in yet.</div>}
      {priced.map((o) => {
        const c = choices.find((x) => x.index === o.index)!;
        const radio = (kind: Pricing, label: string) => (
          <label className={!hasPrices(o, kind) ? 'muted' : ''}>
            <input
              type="radio"
              name={`pricing-${o.index}`}
              disabled={!hasPrices(o, kind)}
              checked={c.pricing === kind}
              onChange={() => onChange(o.index, { pricing: kind })}
            />
            {label}
          </label>
        );
        return (
          <div key={o.index} className={`option ${c.include ? 'on' : ''}`}>
            <label className="option-head">
              <input type="checkbox" checked={c.include} onChange={(e) => onChange(o.index, { include: e.target.checked })} />
              <span className="option-num">Option {o.index}</span>
              {cqrOptionRef(cqr.cqrNumber, o) && <span className="option-ref">{cqrOptionRef(cqr.cqrNumber, o)}</span>}
              <span className="option-name">{o.itemName || 'Unnamed item'}</span>
            </label>
            <div className="option-sub">
              {[o.dimensions, o.board, o.film].filter(Boolean).join(' · ')}
            </div>

            <table className="tiers">
              <thead>
                <tr>
                  <th>Qty</th>
                  <th>Die amortized</th>
                  <th>Die not amortized</th>
                </tr>
              </thead>
              <tbody>
                {cqr.releases.map((r, i) => (
                  <tr key={i}>
                    <td>{qty(r.qty)}</td>
                    <td className={c.pricing === 'amortized' ? 'sel' : ''}>{money(o.amortized[i]) || '—'}</td>
                    <td className={c.pricing === 'notAmortized' ? 'sel' : ''}>{money(o.notAmortized[i]) || '—'}</td>
                  </tr>
                ))}
                <tr className="setup">
                  <td>Setup</td>
                  <td className="muted">included</td>
                  <td className={c.pricing === 'notAmortized' ? 'sel' : ''}>{money(o.setup) || '—'}</td>
                </tr>
              </tbody>
            </table>

            {c.include && (
              <div className="option-edit">
                <div className="radios">
                  <span>Pricing:</span>
                  {radio('notAmortized', 'Die not amortized + tooling line')}
                  {radio('amortized', 'Die amortized')}
                </div>
                <label className="field">
                  <span>Part number</span>
                  <input value={c.part} onChange={(e) => onChange(o.index, { part: e.target.value })} />
                </label>
                <label className="field">
                  <span>Customer part #</span>
                  <input
                    value={c.customerPart ?? ''}
                    placeholder="Optional: shown under the part number"
                    onChange={(e) => onChange(o.index, { customerPart: e.target.value })}
                  />
                </label>
                <label className="field">
                  <span>Description (one line per row)</span>
                  <textarea
                    rows={Math.max(3, c.descLines.length)}
                    value={c.descLines.join('\n')}
                    onChange={(e) => onChange(o.index, { descLines: e.target.value.split('\n') })}
                  />
                </label>
              </div>
            )}
            {c.include && sheetEditor?.(o.index)}
          </div>
        );
      })}
      {hidden > 0 && (
        <p className="hint hidden-note">
          {hidden} option{hidden === 1 ? '' : 's'} without prices on the CQR {hidden === 1 ? 'is' : 'are'} not shown.
        </p>
      )}
    </div>
  );
}
