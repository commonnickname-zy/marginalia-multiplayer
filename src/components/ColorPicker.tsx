import { useEffect, useRef } from 'react';
import { AUTHOR_COLORS, useReadableColor } from '../annotations/authorColors';
import type { UseOwnColor } from '../app/useOwnColor';

/** Choice of the colour that goes with the member's name. Shown and saved as it is made. */
export function ColorPicker({ color, error, preview, save }: UseOwnColor) {
  const toReadable = useReadableColor();
  const customRef = useRef<HTMLInputElement>(null);
  const named = AUTHOR_COLORS.some((choice) => choice.color === color);

  // The browser's own picker reports every movement as `input`, which is what React calls a change,
  // and the final choice as `change`. Only that one is saved.
  useEffect(() => {
    const input = customRef.current!;
    const onChosen = () => void save(input.value);
    input.addEventListener('change', onChosen);
    return () => input.removeEventListener('change', onChosen);
  }, [save]);
  useEffect(() => () => preview(null), [preview]);

  return (
    <>
      <fieldset className="colors" aria-label="Color">
        {AUTHOR_COLORS.map((choice) => (
          <label
            key={choice.color}
            className="color"
            title={choice.name}
            style={{ background: toReadable(choice.color) }}
          >
            <input
              type="radio"
              name="author-color"
              className="visually-hidden"
              aria-label={choice.name}
              checked={choice.color === color}
              onChange={() => void save(choice.color)}
            />
          </label>
        ))}
      </fieldset>
      <label className="color-custom" data-chosen={!named}>
        Any other color
        <input
          ref={customRef}
          type="color"
          value={color}
          onChange={(event) => preview(event.currentTarget.value)}
        />
      </label>
      {error && (
        <p role="alert" className="alert">
          {error}
        </p>
      )}
      <p className="muted">
        Everyone here sees your name, your notes and your marks in this color. Each theme makes it
        lighter or darker where it could not be read.
      </p>
    </>
  );
}
