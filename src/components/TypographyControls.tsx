import type { ReaderPreferences } from '../reader/ReaderAdapter';

export const FONT_SIZE_RANGE = { min: 14, max: 28, step: 1 } as const;
export const TEXT_WIDTH_RANGE = { min: 480, max: 900, step: 20 } as const;

export interface TypographyControlsProps {
  preferences: ReaderPreferences;
  onChange: (preferences: ReaderPreferences) => void;
}

export function TypographyControls({ preferences, onChange }: TypographyControlsProps) {
  return (
    <div className="typography" role="group" aria-label="Typography">
      <label className="typography__field">
        Text size
        <input
          type="range"
          {...FONT_SIZE_RANGE}
          value={preferences.fontSizePx}
          onChange={(e) => onChange({ ...preferences, fontSizePx: e.currentTarget.valueAsNumber })}
        />
        <output>{preferences.fontSizePx}px</output>
      </label>
      <label className="typography__field">
        Text width
        <input
          type="range"
          {...TEXT_WIDTH_RANGE}
          value={preferences.textWidthPx}
          onChange={(e) => onChange({ ...preferences, textWidthPx: e.currentTarget.valueAsNumber })}
        />
        <output>{preferences.textWidthPx}px</output>
      </label>
    </div>
  );
}
