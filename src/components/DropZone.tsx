import { useRef, useState } from 'react';

// Chrome / Edge file picker that can open in the Downloads folder (not in every browser's typings)
type OpenPicker = (options: {
  id?: string;
  startIn?: string;
  types?: { description: string; accept: Record<string, string[]> }[];
  excludeAcceptAllOption?: boolean;
}) => Promise<{ getFile: () => Promise<File> }[]>;

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

interface Props {
  fileName: string | null;
  onFile: (file: File) => void;
}

export function DropZone({ fileName, onFile }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);

  /**
   * Opens the file chooser. Where the browser allows it (Chrome, Edge) it starts in Downloads,
   * where email attachments land, then remembers the last folder used.
   */
  const choose = async () => {
    const picker = (window as unknown as { showOpenFilePicker?: OpenPicker }).showOpenFilePicker;
    if (!picker) {
      input.current?.click();
      return;
    }
    try {
      const [handle] = await picker({
        id: 'cqr',
        startIn: 'downloads',
        types: [{ description: 'Excel CQR', accept: { [XLSX_TYPE]: ['.xlsx', '.xlsm'] } }],
      });
      if (handle) onFile(await handle.getFile());
    } catch (e) {
      // Cancelled: nothing to do. Anything else: fall back to the plain chooser.
      if (!(e instanceof DOMException && e.name === 'AbortError')) input.current?.click();
    }
  };

  return (
    <div
      className={`drop ${over ? 'over' : ''} ${fileName ? 'loaded' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      // The window-wide drop handler reads the file (or explains why there isn't one)
      onDrop={() => setOver(false)}
      onClick={() => void choose()}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && void choose()}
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
