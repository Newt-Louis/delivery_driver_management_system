// sessionStorage survives a reload and is scoped to this tab. The second
// marker lives on the browsing context so an opened link cannot inherit a
// copied sessionStorage grant from its opener.
const key = (code: string) => 'dqm_track_access_' + code.trim().toUpperCase();
const contextKey = 'dqm_track_context';

function ownContext() {
  return window.name.startsWith('dqm-track-') && sessionStorage.getItem(contextKey) === window.name;
}

export function trackToken(code: string) {
  try { return ownContext() ? sessionStorage.getItem(key(code)) : null; }
  catch { return null; }
}

export function rememberTrackToken(code: string, token: string) {
  if (!ownContext()) {
    for (const item of Object.keys(sessionStorage)) {
      if (item.startsWith('dqm_track_access_')) sessionStorage.removeItem(item);
    }
    window.name = 'dqm-track-' + crypto.getRandomValues(new Uint32Array(4)).join('-');
    sessionStorage.setItem(contextKey, window.name);
  }
  sessionStorage.setItem(key(code), token);
}

export function forgetTrackToken(code: string) {
  sessionStorage.removeItem(key(code));
}
