import { useState } from 'react';
import { Button } from './Button';

export interface SignOutProps {
  isOwner: boolean;
  onSignOut: () => Promise<void>;
}

/** Asks first: there is no password to come back with. */
export function SignOut({ isOwner, onSignOut }: SignOutProps) {
  const [busy, setBusy] = useState(false);
  const signOut = async () => {
    setBusy(true);
    await onSignOut();
    setBusy(false); // still here if the server could not be reached
  };
  return (
    <div className="sign-out">
      <p>
        To come back you will need a sign-in link.{' '}
        {isOwner
          ? 'Make one for yourself in Members first, or ask another owner.'
          : 'The owner of the reading room can make you one.'}
      </p>
      <p className="muted">Your books and private notes stay in this browser.</p>
      <Button disabled={busy} onClick={() => void signOut()}>
        Yes, sign out
      </Button>
    </div>
  );
}
