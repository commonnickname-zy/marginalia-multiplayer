import { useEffect, useId, useState, type RefObject } from 'react';
import type { ReaderFont, ReaderPreferences } from '../domain/types';
import {
  DEFAULT_PREFERENCES,
  FONT_LABELS,
  FONT_SIZE,
  LINE_HEIGHT,
  TEXT_WIDTH,
} from '../reader/preferences';
import { Button } from './Button';
import { HeaderPanel } from './HeaderPanel';
import { settingsIcon } from './icons';

export interface ReaderSettingsProps {
  preferences: ReaderPreferences;
  onChange: (preferences: ReaderPreferences) => void;
  /** The element the book is shown in; its width is the widest the text can be. */
  surfaceRef: RefObject<HTMLElement | null>;
}

interface SliderProps {
  label: string;
  less: string;
  more: string;
  min: number;
  max: number;
  step: number;
  value: number;
  text: string;
  disabled?: boolean;
  onChange: (value: number) => void;
}

function Slider({
  label,
  less,
  more,
  min,
  max,
  step,
  value,
  text,
  disabled,
  onChange,
}: SliderProps) {
  const id = useId();
  // Rounded because steps of 0.1 do not add up exactly.
  const set = (next: number) =>
    onChange(Math.round(Math.min(max, Math.max(min, next)) * 100) / 100);
  return (
    <div className="setting">
      <label className="setting__label" htmlFor={id}>
        {label}
      </label>
      <Button
        variant="quiet"
        aria-label={less}
        disabled={disabled || value <= min}
        onClick={() => set(value - step)}
      >
        −
      </Button>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-valuetext={text}
        onChange={(event) => set(event.currentTarget.valueAsNumber)}
      />
      <Button
        variant="quiet"
        aria-label={more}
        disabled={disabled || value >= max}
        onClick={() => set(value + step)}
      >
        +
      </Button>
      <output htmlFor={id}>{text}</output>
    </div>
  );
}

/** The header button and the window with the settings. Changes apply at once, to every book. */
export function ReaderSettings(props: ReaderSettingsProps) {
  return (
    <HeaderPanel icon={settingsIcon} label="Reader settings" width={360}>
      <SettingsForm {...props} />
    </HeaderPanel>
  );
}

function SettingsForm({ preferences, onChange, surfaceRef }: ReaderSettingsProps) {
  const fontId = useId();
  const [surface, setSurface] = useState(() => surfaceRef.current?.clientWidth ?? 0);
  // Moving the window to another monitor changes how wide the text can be.
  useEffect(() => {
    const measure = () => setSurface(surfaceRef.current?.clientWidth ?? 0);
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [surfaceRef]);
  const update = (change: Partial<ReaderPreferences>) => onChange({ ...preferences, ...change });

  const { font, fontSizePx, textWidthPx, lineHeight } = preferences;
  const { min, step } = TEXT_WIDTH;
  const widest = Math.max(
    min + step,
    min + Math.floor(((surface || DEFAULT_PREFERENCES.textWidthPx) - min) / step) * step,
  );
  const width = Math.min(textWidthPx, widest);
  const isDefault = (Object.keys(DEFAULT_PREFERENCES) as (keyof ReaderPreferences)[]).every(
    (key) => preferences[key] === DEFAULT_PREFERENCES[key],
  );

  return (
    <>
      <div className="setting setting--font">
        <label className="setting__label" htmlFor={fontId}>
          Font
        </label>
        <select
          id={fontId}
          className="text-input"
          value={font}
          onChange={(event) => update({ font: event.currentTarget.value as ReaderFont })}
        >
          {Object.entries(FONT_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <Slider
        label="Text size"
        less="Smaller text"
        more="Larger text"
        {...FONT_SIZE}
        value={fontSizePx}
        text={`${fontSizePx}px`}
        onChange={(value) => update({ fontSizePx: value })}
      />
      <Slider
        label="Text width"
        less="Narrower text"
        more="Wider text"
        min={min}
        max={widest}
        step={step}
        value={width}
        text={`${width}px`}
        onChange={(value) => update({ textWidthPx: value })}
      />
      <Slider
        label="Line spacing"
        less="Tighter lines"
        more="Looser lines"
        min={LINE_HEIGHT.min}
        max={LINE_HEIGHT.max}
        step={LINE_HEIGHT.step}
        value={lineHeight ?? LINE_HEIGHT.initial}
        text={lineHeight === null ? 'Book’s' : lineHeight.toFixed(1)}
        disabled={lineHeight === null}
        onChange={(value) => update({ lineHeight: value })}
      />
      <label className="setting__check">
        <input
          type="checkbox"
          checked={lineHeight === null}
          onChange={(event) =>
            update({ lineHeight: event.currentTarget.checked ? null : LINE_HEIGHT.initial })
          }
        />
        Keep the book’s own spacing
      </label>
      <footer className="panel__header">
        <span className="muted">Used for all books on this device.</span>
        <Button variant="quiet" disabled={isDefault} onClick={() => onChange(DEFAULT_PREFERENCES)}>
          Reset
        </Button>
      </footer>
    </>
  );
}
