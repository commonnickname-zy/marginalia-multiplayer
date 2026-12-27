import { useState } from 'react';
import { Button } from './Button';

export interface SignOutProps {
  isOwner: boolean;
  onSignOut: () => Promise<void>;
  onCancel: () => void;
}

/** Asks first: there is no password to come back with. */
export function SignOut({ isOwner, onSignOut, onCancel }: SignOutProps) {
  const [busy, setBusy] = useState(false);
  const signOut = async () => {
    setBusy(true);
    await onSignOut();
    setBusy(false); // still here if the server could not be reached
  };
  return (
    <div className="sign-out">
      <p>
        <strong>Do you want to sign out?</strong>
      </p>
      <p>
        To come back you will need a sign-in link.{' '}
        {isOwner
          ? 'Make one for yourself in Members first, or ask another owner.'
          : 'The owner of the reading room can make you one.'}
      </p>
      <p className="muted">Your books stay in this browser.</p>
      <div className="panel__actions">
        <Button variant="quiet" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
        <Button disabled={busy} onClick={() => void signOut()}>
          Yes, sign out
        </Button>
      </div>
    </div>
  );
}
