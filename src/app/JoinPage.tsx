import { useState, type FormEvent } from 'react';
import { LIMITS, parsePseudonym, type MeResponse } from '../../shared/api';
import type { ApiClient } from '../api/client';
import { Button } from '../components/Button';
import { ErrorMessage } from '../components/ErrorMessage';
import { describeError } from '../errors';
import type { AccessLink } from './invitationLink';

export interface JoinPageProps {
  api: ApiClient;
  /** Held in memory only; never written to storage. Null when the link had no usable token. */
  link: AccessLink | null;
  onJoined: (me: MeResponse) => void;
}

export function JoinPage({ api, link, onJoined }: JoinPageProps) {
  const [pseudonym, setPseudonym] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!link) {
    return (
      <main className="gate">
        <h1 className="gate__title">Marginalia Multiplayer</h1>
        <p role="alert" className="alert">
          This link does not contain a valid invitation or sign-in code. Open the full link you were
          sent, or ask for a new one.
        </p>
      </main>
    );
  }

  const redeem = async (request: () => Promise<MeResponse>) => {
    setBusy(true);
    setError(null);
    try {
      onJoined(await request());
    } catch (cause) {
      setError(describeError(cause, 'Could not sign in. Please try again.'));
      setBusy(false);
    }
  };

  const problem = error && <ErrorMessage text={error} />;

  if (link.kind === 'signin') {
    // Asks first: the link works once, so merely looking at it must not use it up.
    return (
      <main className="gate">
        <h1 className="gate__title">Marginalia Multiplayer</h1>
        <p>
          This link signs this browser back in to your reading room, under the name you already have
          there. It works once.
        </p>
        {problem}
        <Button disabled={busy} onClick={() => void redeem(() => api.redeemSignInLink(link.token))}>
          {busy ? 'Signing in…' : 'Sign in'}
        </Button>
      </main>
    );
  }

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const parsed = parsePseudonym(pseudonym);
    if (!parsed.ok) setError(parsed.message);
    else void redeem(() => api.redeemInvitation(link.token, parsed.value));
  };

  return (
    <main className="gate">
      <h1 className="gate__title">Marginalia Multiplayer</h1>
      <p>
        You have been invited to a private reading room. Choose a pseudonym; it is the name other
        members will see beside your notes.
      </p>
      <form className="join-form" onSubmit={submit}>
        <label htmlFor="pseudonym">Pseudonym</label>
        <input
          id="pseudonym"
          className="text-input"
          value={pseudonym}
          maxLength={LIMITS.pseudonymMax * 2}
          autoComplete="nickname"
          autoFocus
          onChange={(event) => setPseudonym(event.currentTarget.value)}
        />
        <p className="muted">
          {LIMITS.pseudonymMin}-{LIMITS.pseudonymMax} characters. You cannot change it later.
        </p>
        {problem}
        <Button type="submit" disabled={busy}>
          {busy ? 'Joining…' : 'Join'}
        </Button>
      </form>
    </main>
  );
}
