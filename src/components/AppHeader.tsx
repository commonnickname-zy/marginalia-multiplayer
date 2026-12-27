import { useRef, type ReactNode } from 'react';
import { ErrorMessage } from './ErrorMessage';
import { IconButton } from './IconButton';
import { addIcon, backIcon } from './icons';

export interface AppHeaderProps {
  /** The book being read, if any. Importing is only offered on the shelf. */
  reading?: { title: string };
  onBackToShelf?: () => void;
  importing: boolean;
  onFile: (file: File) => void;
  /** Reader controls shown in the header while reading. */
  controls?: ReactNode;
  /** Who is signed in. `name` opens the choice of colour; `tools` are on every screen. */
  account?: { tools: ReactNode; name: ReactNode; signOut: ReactNode };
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
          {reading?.title ?? 'Marginalia Multiplayer'}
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
            {account.tools}
            <span>Signed in as {account.name}</span>
            {account.signOut}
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
  footer,
  children,
}: {
  header: ReactNode;
  notice: string | null;
  /** Stays at the bottom of the window while the page scrolls. */
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="app-shell app-shell--single">
      {header}
      <main className="app-single">
        {notice && <ErrorMessage text={notice} />}
        {children}
      </main>
      {footer}
    </div>
  );
}
