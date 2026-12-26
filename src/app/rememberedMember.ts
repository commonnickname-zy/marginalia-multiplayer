import type { MeResponse } from '../../shared/api';

const KEY = 'marginalia-member';

/**
 * Who was last signed in on this device, so that books held here still open when the server cannot
 * be reached. It is a name tag, not a credential: the server never sees or trusts it, and it is
 * forgotten on signing out or when the server ends the session. Storage failures are ignored.
 */
export function rememberMember(me: MeResponse): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(me));
  } catch {
    // Only costs offline reading.
  }
}

export function forgetMember(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing was stored either.
  }
}

export function recallMember(): MeResponse | null {
  try {
    const me = JSON.parse(localStorage.getItem(KEY) ?? 'null') as MeResponse | null;
    return me?.member?.id && me.member.pseudonym && me.library?.id ? me : null;
  } catch {
    return null;
  }
}
