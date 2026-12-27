import { useCallback, useRef, useState } from 'react';
import type { MeResponse } from '../../shared/api';
import { defaultColor } from '../annotations/authorColors';
import type { ApiClient } from '../api/client';
import { describeError } from '../errors';

export interface UseOwnColor {
  /** What to show now: the colour being tried or saved, else the one the server has. */
  color: string;
  error: string | null;
  /** Shows a colour on this page only. Null ends it. */
  preview: (color: string | null) => void;
  save: (color: string) => Promise<void>;
}

/** The signed-in member's colour. A choice shows at once and is taken back if it is not saved. */
export function useOwnColor(
  api: Pick<ApiClient, 'setColor'>,
  me: MeResponse,
  onMeChange: (me: MeResponse) => void,
): UseOwnColor {
  const [previewed, setPreviewed] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Identifies the newest choice; the answers to older ones are dropped. */
  const latest = useRef(0);

  const save = useCallback(
    async (color: string) => {
      const mine = ++latest.current;
      setPreviewed(null);
      setSaving(color);
      setError(null);
      try {
        const next = await api.setColor(color);
        if (mine === latest.current) onMeChange(next);
      } catch (cause) {
        if (mine === latest.current) {
          setError(describeError(cause, 'Your color could not be saved. Try again.'));
        }
      } finally {
        if (mine === latest.current) setSaving(null);
      }
    },
    [api, onMeChange],
  );

  const { id, color: stored } = me.member;
  return {
    color: previewed ?? saving ?? stored ?? defaultColor(id),
    error,
    preview: setPreviewed,
    save,
  };
}
