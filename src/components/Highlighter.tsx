// Toolbar highlighter: pick a colour, then click pieces of a quote sheet to mark them.

export const HIGHLIGHT_DEFAULT = '#fff176';
const SWATCHES: [string, string][] = [
  ['#fff176', 'Yellow'],
  ['#b9f6ca', 'Green'],
  ['#ffcce0', 'Pink'],
  ['#b3e5fc', 'Blue'],
  ['#ffd8a8', 'Orange'],
];

interface Props {
  active: boolean;
  onActive: (on: boolean) => void;
  color: string;
  onColor: (c: string) => void;
  canClear: boolean;
  onClear: () => void;
  disabled: boolean;
}

export function Highlighter({ active, onActive, color, onColor, canClear, onClear, disabled }: Props) {
  return (
    <div className={`highlighter ${active ? 'on' : ''}`}>
      <button
        type="button"
        aria-pressed={active}
        disabled={disabled}
        onClick={() => onActive(!active)}
        title={active ? 'Turn the highlighter off' : 'Turn the highlighter on, then click rows on a sheet to highlight them'}
      >
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
          <path d="M4 20h7" stroke={color} strokeWidth="4" strokeLinecap="round" />
          <path
            d="M14.5 3.5l6 6-8 8H9.5l-.5-.5v-3z M12.5 5.5l6 6"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
        </svg>
        Highlighter
      </button>
      <div className="swatches" role="radiogroup" aria-label="Highlight colour">
        {SWATCHES.map(([c, name]) => (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={color.toLowerCase() === c}
            className="swatch"
            style={{ background: c }}
            title={name}
            disabled={disabled}
            onClick={() => onColor(c)}
          />
        ))}
        <label className="swatch custom" title="Pick any colour" style={{ background: color }}>
          <input type="color" value={color} disabled={disabled} onChange={(e) => onColor(e.target.value)} />
        </label>
      </div>
      {canClear && (
        <button type="button" className="link" onClick={onClear} title="Remove every highlight from every sheet">
          Clear
        </button>
      )}
    </div>
  );
}
