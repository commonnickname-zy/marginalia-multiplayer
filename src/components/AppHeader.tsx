import { useRef, type ReactNode } from 'react';
import { IconButton } from './IconButton';
import { addIcon, backIcon, signOutIcon } from './icons';

export interface AppHeaderProps {
  /** The book being read, if any. Importing is only offered on the shelf. */
  reading?: { title: string };
  onBackToShelf?: () => void;
  importing: boolean;
  onFile: (file: File) => void;
  /** Reader controls shown in the header while reading. */
  controls?: ReactNode;
  /** Who is signed in. `members` is the button for the members window, for the owner only. */
  account?: { pseudonym: string; members?: ReactNode; onSignOut: () => void };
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
          <IconButton icon={backIcon} label="Back to shelf" onClick={onBackToShelf} />
        )}
        <h1 className="app-title" title={reading?.title}>
          {reading?.title ?? 'Shared Marginalia'}
        </h1>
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
            {importing && (
              <span role="status" className="muted">
                Reading file…
              </span>
            )}
            <IconButton
              icon={addIcon}
              label="Add EPUB"
              variant="primary"
              disabled={importing}
              onClick={() => fileInputRef.current?.click()}
            />
          </>
        )}
        {account && (
          <span className="account">
            <span>
              Signed in as <strong data-testid="account-pseudonym">{account.pseudonym}</strong>
            </span>
            {account.members}
            <IconButton icon={signOutIcon} label="Sign out" onClick={account.onSignOut} />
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
