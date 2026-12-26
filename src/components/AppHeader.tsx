import { useRef, type ReactNode } from 'react';
import { Button } from './Button';

export interface AppHeaderProps {
  /** The book being read, if any. Importing is only offered on the shelf. */
  reading?: { title: string };
  onBackToShelf?: () => void;
  importing: boolean;
  onFile: (file: File) => void;
  /** Reader controls shown in the header while reading. */
  controls?: ReactNode;
  /** Who is signed in. `onMembers` is only provided to the owner. */
  account?: { pseudonym: string; onMembers?: () => void; onSignOut: () => void };
}

/** Builds the header; the reader supplies its own controls so the page has one toolbar. */
export type HeaderRenderer = (controls?: ReactNode) => ReactNode;

export function AppHeader({
  reading,
  onBackToShelf,
  importing,
  onFile,
  controls,
  account,
}: AppHeaderProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  return (
    <header className="app-header">
      <div className="app-file app-file--book">
        {onBackToShelf && (
          <Button variant="quiet" onClick={onBackToShelf}>
            ← Shelf
          </Button>
        )}
        <h1 className="app-title">Shared Marginalia</h1>
        {reading && (
          <span className="app-file__info" title={reading.title}>
            {reading.title}
          </span>
        )}
      </div>
      {controls}
      <div className="app-file">
        {!reading && (
          <>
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
          </>
        )}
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
