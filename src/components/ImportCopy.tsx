import { useRef, useState } from 'react';
import type { ImportResult } from '../library/useLibrary';
import { describeError } from '../errors';
import { Button } from './Button';
import { ErrorMessage } from './ErrorMessage';

export interface ImportCopyProps {
  bookTitle: string;
  /** Resolves 'mismatch' when the chosen file is not exactly this book's file. */
  onImport: (file: File) => Promise<ImportResult>;
}

/** Non-destructive "bring your own file" flow for a book this device does not hold. */
export function ImportCopy({ bookTitle, onImport }: ImportCopyProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const choose = async (file: File) => {
    setBusy(true);
    setMessage(null);
    try {
      const result = await onImport(file);
      if (result.status === 'mismatch') {
        setMessage(
          'That file is a different edition from this book, so it cannot be used with its notes. Choose the exact file you used before.',
        );
      }
    } catch (cause) {
      setMessage(describeError(cause, 'Could not store that file in this browser.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="import-copy">
      <input
        ref={inputRef}
        type="file"
        accept=".epub,application/epub+zip"
        aria-label={`Your copy of ${bookTitle}`}
        hidden
        onChange={(e) => {
          const file = e.currentTarget.files?.[0];
          e.currentTarget.value = '';
          if (file) void choose(file);
        }}
      />
      <Button disabled={busy} onClick={() => inputRef.current?.click()}>
        {busy ? 'Checking file…' : 'Import your copy'}
      </Button>
      {message && <ErrorMessage text={message} />}
    </div>
  );
}
