import { TOKEN_PATTERN } from '../../shared/api';

/** `invite` makes a new member; `signin` brings back the one it was made for. */
export type LinkKind = 'invite' | 'signin';

export interface AccessLink {
  kind: LinkKind;
  token: string;
}

export const accessLinkUrl = ({ kind, token }: AccessLink): string =>
  `${window.location.origin}/join#${kind}=${token}`;

/**
 * Reads `#invite=<token>` or `#signin=<token>` from the address bar. Pure, so it is safe inside
 * state initializers.
 */
export function readLinkFromLocation(): AccessLink | null {
  const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  for (const kind of ['invite', 'signin'] as const) {
    const token = params.get(kind);
    if (token && TOKEN_PATTERN.test(token)) return { kind, token };
  }
  return null;
}

/** Removes the fragment so the secret does not linger in the address bar or history entry. */
export function clearLocationFragment(): void {
  if (window.location.hash) {
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }
}
