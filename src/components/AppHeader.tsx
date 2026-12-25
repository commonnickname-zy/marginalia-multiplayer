import { useRef, type ReactNode } from 'react';
import { Button } from './Button';

export interface AppHeaderProps {
  /** The book being read, if any. */
  reading?: { title: string; fileSha256: string };
  onBackToShelf?: () => void;
  importing: boolean;
  onFile: (file: File) => void;
  /** Who is signed in. `onMembers` is only provided to the owner. */
  account?: { pseudonym: string; onMembers?: () => void; onSignOut: () => void };
}

export function AppHeader({ reading, onBackToShelf, importing, onFile, account }: AppHeaderProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  return (
    <header className="app-header">
      <div className="app-file">
        {onBackToShelf && (
          <Button variant="quiet" onClick={onBackToShelf}>
            ← Shelf
          </Button>
        )}
        <h1 className="app-title">Shared Marginalia</h1>
      </div>
      <div className="app-file">
        {reading && (
          <span className="app-file__info">
            {reading.title} · SHA-256 <code data-testid="file-sha256">{reading.fileSha256}</code>
          </span>
        )}
        <input
          ref={fileInputRef}
          type="file"
          accept=".epub,application/epub+zip"
          aria-label="EPUB file"
          hidden
          onChange={(e) => {
            const file = e.currentTarget.files?.[0];
            e.currentTarget.value = ''; // allow re-importing the same file
            if (file) onFile(file);
          }}
        />
        <Button disabled={importing} onClick={() => fileInputRef.current?.click()}>
          {importing ? 'Reading file…' : 'Add EPUB'}
        </Button>
        {account && (
          <span className="account">
            <span>
              Signed in as <strong data-testid="account-pseudonym">{account.pseudonym}</strong>
            </span>
            {account.onMembers && (
              <Button variant="quiet" onClick={account.onMembers}>
                Members
              </Button>
            )}
            <Button variant="quiet" onClick={account.onSignOut}>
              Sign out
            </Button>
          </span>
        )}
      </div>
    </header>
  );
}

/** Page frame for screens that are not the three-column reader. */
export function SingleColumnShell({
  header,
  notice,
  children,
}: {
  header: ReactNode;
  notice: string | null;
  children: ReactNode;
}) {
  return (
    <div className="app-shell app-shell--single">
      {header}
      <main className="app-single">
        {notice && (
          <p role="alert" className="alert">
            {notice}
          </p>
        )}
        {children}
      </main>
    </div>
  );
}
