import { useCallback, useEffect, useState } from 'react';
import type { MeResponse } from '../../shared/api';
import { createApiClient, isApiError, type ApiClient } from '../api/client';
import { ErrorMessage } from '../components/ErrorMessage';
import { describeError } from '../errors';
import { App, type AppProps } from './App';
import { clearLocationFragment, readLinkFromLocation } from './invitationLink';
import { Fermat } from '../components/Fermat';
import { JoinPage } from './JoinPage';
import { unavailable } from '../library/apiShelf';
import { forgetMember, recallMember, rememberMember } from './rememberedMember';

type Auth =
  | { status: 'loading' }
  | { status: 'anonymous' }
  | { status: 'unreachable'; message: string }
  | { status: 'ready'; me: MeResponse };

export type RootProps = Partial<Pick<AppProps, 'createReader' | 'library'>> & {
  /** Defaults to a real client for this origin; tests inject a fake. */
  api?: ApiClient;
};

const onJoinRoute = () => window.location.pathname === '/join';

/**
 * Everything shared sits behind an invitation: the app only renders for a signed-in member. Local
 * reading data (EPUB copies, positions, typography, notes) is never touched by signing in or out.
 * When the server cannot be reached, the member last signed in here can still read what this device
 * holds; the first request the server answers settles whether the session is still good.
 */
export function Root({ api: injected, ...appProps }: RootProps) {
  const [auth, setAuth] = useState<Auth>({ status: 'loading' });
  const [joining, setJoining] = useState(() => onJoinRoute());
  const [link] = useState(() => (onJoinRoute() ? readLinkFromLocation() : null));
  const signedOut = useCallback(() => {
    forgetMember();
    setAuth({ status: 'anonymous' });
  }, []);
  const changeMe = useCallback((me: MeResponse) => {
    rememberMember(me);
    setAuth({ status: 'ready', me });
  }, []);
  const [api] = useState<ApiClient>(
    () => injected ?? createApiClient({ onUnauthenticated: signedOut }),
  );

  const checkSession = useCallback(async () => {
    try {
      changeMe(await api.me());
    } catch (cause) {
      if (isApiError(cause, 'unauthenticated')) return signedOut();
      const known = unavailable(cause) ? recallMember() : null;
      setAuth(
        known
          ? { status: 'ready', me: known }
          : {
              status: 'unreachable',
              message: describeError(cause, 'Could not check your session. Please try again.'),
            },
      );
    }
  }, [api, signedOut, changeMe]);

  useEffect(() => {
    if (joining) clearLocationFragment();
    else if (auth.status === 'loading') void checkSession();
  }, [joining, auth.status, checkSession]);

  if (joining && auth.status !== 'ready') {
    return (
      <div className="join-page">
        <div className="join-page__main">
          <JoinPage
            api={api}
            link={link}
            onJoined={(me) => {
              window.history.replaceState(null, '', '/');
              setJoining(false);
              changeMe(me);
            }}
          />
        </div>
        <Fermat />
      </div>
    );
  }

  if (auth.status === 'ready') {
    return (
      <App {...appProps} api={api} me={auth.me} onMeChange={changeMe} onSignedOut={signedOut} />
    );
  }

  if (auth.status === 'loading') {
    return (
      <main className="gate">
        <p className="muted">Checking your invitation…</p>
      </main>
    );
  }

  return (
    <main className="gate">
      <h1 className="gate__title">Marginalia Multiplayer</h1>
      {auth.status === 'unreachable' ? (
        <>
          <ErrorMessage text={auth.message} />
          <button type="button" className="btn btn--primary" onClick={() => void checkSession()}>
            Try again
          </button>
        </>
      ) : (
        <p>
          This is a private reading room. You need an invitation link from its owner to get in. If
          you have been here before, ask for a sign-in link instead: it brings back your name and
          your notes.
        </p>
      )}
    </main>
  );
}
