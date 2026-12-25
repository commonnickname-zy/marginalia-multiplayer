import { useState, type FormEvent } from 'react';
import { LIMITS, parsePseudonym, type MeResponse } from '../../shared/api';
import { ApiError, type ApiClient } from '../api/client';
import { Button } from '../components/Button';

export interface JoinPageProps {
  api: ApiClient;
  /** Held in memory only; never written to storage. Null when the link had no usable token. */
  token: string | null;
  onJoined: (me: MeResponse) => void;
}

export function JoinPage({ api, token, onJoined }: JoinPageProps) {
  const [pseudonym, setPseudonym] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!token) {
    return (
      <main className="gate">
        <h1 className="gate__title">Shared Marginalia</h1>
        <p role="alert" className="alert">
          This link does not contain a valid invitation. Open the full link you were sent, or ask
          for a new one.
        </p>
      </main>
    );
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = parsePseudonym(pseudonym);
    if (!parsed.ok) {
      setError(parsed.message);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      onJoined(await api.redeemInvitation(token, parsed.value));
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : 'Could not join. Please try again.');
      setBusy(false);
    }
  };

  return (
    <main className="gate">
      <h1 className="gate__title">Shared Marginalia</h1>
      <p>
        You have been invited to a private reading room. Choose a pseudonym; it is the name other
        members will see beside your notes.
      </p>
      <form className="join-form" onSubmit={(event) => void submit(event)}>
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
        {error && (
          <p role="alert" className="alert">
            {error}
          </p>
        )}
        <Button type="submit" disabled={busy}>
          {busy ? 'Joining…' : 'Join'}
        </Button>
      </form>
    </main>
  );
}
