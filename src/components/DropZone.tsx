import { useRef, useState } from 'react';

interface Props {
  fileName: string | null;
  onFile: (file: File) => void;
}

export function DropZone({ fileName, onFile }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);

  return (
    <div
      className={`drop ${over ? 'over' : ''} ${fileName ? 'loaded' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const f = e.dataTransfer.files[0];
        if (f) onFile(f);
      }}
      onClick={() => input.current?.click()}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && input.current?.click()}
    >
      <input
        ref={input}
        type="file"
        accept=".xlsx,.xlsm"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFile(f);
          e.target.value = '';
        }}
      />
      {fileName ? (
        <>
          <div className="drop-file">{fileName}</div>
          <div className="drop-hint">Drop or paste another CQR here, or click to replace</div>
        </>
      ) : (
        <>
          <div className="drop-title">Drop or paste the CQR spreadsheet here</div>
          <div className="drop-hint">or click to choose a file (.xlsx). You can also copy the CQR’s cells in Excel and paste them (⌘V).</div>
        </>
      )}
    </div>
  );
}
