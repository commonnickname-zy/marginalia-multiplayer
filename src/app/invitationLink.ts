import { TOKEN_PATTERN } from '../../shared/api';

/** Reads `#invite=<token>` from the address bar. Pure, so it is safe inside state initializers. */
export function readInvitationFromLocation(): string | null {
  const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const token = params.get('invite');
  return token && TOKEN_PATTERN.test(token) ? token : null;
}

/** Removes the fragment so the secret does not linger in the address bar or history entry. */
export function clearLocationFragment(): void {
  if (window.location.hash) {
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }
}
