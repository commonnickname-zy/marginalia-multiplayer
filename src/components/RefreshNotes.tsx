import { useRef, useState } from 'react';
import { IconButton } from './IconButton';
import { refreshIcon } from './icons';

/** Header button. Its icon turns while the notes load, and at least once, so a click shows. */
export function RefreshNotes({ onRefresh }: { onRefresh: () => Promise<void> }) {
  const [turning, setTurning] = useState(false);
  const pending = useRef(0);

  async function refresh() {
    pending.current += 1;
    setTurning(true);
    try {
      await onRefresh();
    } finally {
      pending.current -= 1;
    }
  }

  return (
    <span
      className={turning ? 'refresh refresh--turning' : 'refresh'}
      onAnimationIteration={() => {
        if (pending.current === 0) setTurning(false);
      }}
    >
      <IconButton icon={refreshIcon} label="Refresh notes" onClick={() => void refresh()} />
    </span>
  );
}
