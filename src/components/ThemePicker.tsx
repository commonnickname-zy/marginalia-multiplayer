import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { paletteOf } from '../theme/palette';
import { loadThemeOrder, saveThemeOrder, sortThemes, type ThemeOrder } from '../theme/sortThemes';
import { fetchThemes, type Theme } from '../theme/themes';
import { describeError } from '../errors';
import { Button } from './Button';
import { ErrorMessage } from './ErrorMessage';
import { HeaderPanel } from './HeaderPanel';
import { themeIcon } from './icons';

export interface ThemePickerProps {
  /** Null is the default theme. */
  current: Theme | null;
  onChoose: (theme: Theme | null) => void;
}

const ORDERS: [ThemeOrder, string][] = [
  ['name', 'A–Z'],
  ['color', 'Color'],
];

/** The header button and the window with the themes. A choice applies at once. */
export function ThemePicker(props: ThemePickerProps) {
  return (
    <HeaderPanel icon={themeIcon} label="Theme" width={448}>
      <ThemeList {...props} />
    </HeaderPanel>
  );
}

function ThemeList({ current, onChoose }: ThemePickerProps) {
  const [themes, setThemes] = useState<Theme[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [order, setOrder] = useState(loadThemeOrder);
  const sorted = useMemo(() => themes && sortThemes(themes, order), [themes, order]);
  const listRef = useRef<HTMLDivElement>(null);
  const latest = useRef({ current, onChoose });
  latest.current = { current, onChoose };

  useEffect(() => {
    let cancelled = false;
    setError(null);
    fetchThemes()
      .then((list) => {
        if (cancelled) return;
        setThemes(list);
        // This device keeps a copy of the chosen theme; the server may have a newer version of it.
        const kept = latest.current.current;
        const fresh = list.find(({ id }) => id === kept?.id);
        if (fresh && JSON.stringify(fresh) !== JSON.stringify(kept)) latest.current.onChoose(fresh);
      })
      .catch((cause: unknown) => {
        if (!cancelled) setError(describeError(cause, 'Could not load the other themes.'));
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  useEffect(() => {
    const chosen = listRef.current?.querySelector(':checked')?.closest('label');
    if (sorted) chosen?.scrollIntoView?.({ block: 'center' });
  }, [sorted]);

  const group = (type: Theme['type'], label: string) => (
    <fieldset className="themes">
      <legend className="section-label">{label}</legend>
      {sorted
        ?.filter((theme) => theme.type === type)
        .map((theme) => (
          <ThemeOption
            key={theme.id}
            theme={theme}
            checked={theme.id === current?.id}
            onChoose={onChoose}
          />
        ))}
    </fieldset>
  );

  return (
    <>
      <div className="themes__order" role="group" aria-label="Sort themes">
        <span className="muted">Sort</span>
        {ORDERS.map(([value, label]) => (
          <Button
            key={value}
            variant={value === order ? 'primary' : 'quiet'}
            aria-pressed={value === order}
            onClick={() => {
              setOrder(value);
              saveThemeOrder(value);
            }}
          >
            {label}
          </Button>
        ))}
      </div>
      <div ref={listRef} className="themes__list">
        <div className="themes">
          <ThemeOption theme={null} checked={current === null} onChoose={onChoose} />
        </div>
        {error && (
          <div className="themes__failed">
            <ErrorMessage text={error} />
            <Button variant="quiet" onClick={() => setAttempt((n) => n + 1)}>
              Try again
            </Button>
          </div>
        )}
        {!themes && !error && <p className="muted">Loading themes…</p>}
        {themes && (
          <>
            {group('light', 'Light')}
            {group('dark', 'Dark')}
            <p className="muted">
              Kept on this device. These are VS Code themes by their authors:{' '}
              <a href="/themes/LICENSES.txt" target="_blank" rel="noreferrer">
                credits and licenses
              </a>
              .
            </p>
          </>
        )}
      </div>
    </>
  );
}

/** One theme, shown in its own colours. */
function ThemeOption({
  theme,
  checked,
  onChoose,
}: {
  theme: Theme | null;
  checked: boolean;
  onChoose: (theme: Theme | null) => void;
}) {
  // Without a theme the tile must show the default's colours, whichever theme the page has.
  const colors = useMemo(() => (theme ? paletteOf(theme).properties : null), [theme]);
  return (
    <label className={theme ? 'theme' : 'theme theme--default'} style={colors as CSSProperties}>
      <input
        type="radio"
        name="theme"
        className="visually-hidden"
        checked={checked}
        onChange={() => onChoose(theme)}
      />
      <span className="theme__name">{theme?.name ?? 'Default'}</span>
      <span className="theme__accent" aria-hidden="true" />
    </label>
  );
}
