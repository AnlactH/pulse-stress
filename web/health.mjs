// Google sign-in for the web page. Requests go straight from this device to
// Google. There is no other server.

const SCOPE = 'https://www.googleapis.com/auth/googlehealth.';
const SCOPES = ['health_metrics_and_measurements', 'sleep', 'activity_and_fitness'].map((s) => `${SCOPE}${s}.readonly`);
const TOKEN = 'pulse-stress.token';
const LOGIN = 'pulse-stress.login';
const PENDING = 'pulse-stress.signin';

export const redirectURI = () => location.origin + location.pathname.replace(/index\.html$/, '');

// MARK: Sign-in
//
// With a client secret Google hands out a lasting sign-in, which this page renews
// by itself. Without one, Google only gives access for an hour at a time.

const read = (name) => { try { return JSON.parse(localStorage.getItem(name)); } catch { return null; } };
const write = (name, value) => localStorage.setItem(name, JSON.stringify(value));

/** Access that is still valid right now. */
export function token() {
  const t = read(TOKEN);
  return t && t.expires > Date.now() + 60_000 ? t.value : null;
}
/** {client, secret, refresh?} */
const login = () => read(LOGIN);
export const secret = () => login()?.secret ?? null;
export function setSecret(client, value) {
  localStorage.removeItem(TOKEN);
  write(LOGIN, { client, secret: value });
}
export const staysSignedIn = () => Boolean(login()?.refresh);
/** Whether syncing works without opening Google. */
export const signedIn = () => staysSignedIn() || Boolean(token());
export const forgetToken = () => localStorage.removeItem(TOKEN);
export function signOut() { [TOKEN, LOGIN, PENDING].forEach((k) => localStorage.removeItem(k)); }

const keep = (value, seconds) => write(TOKEN, { value, expires: Date.now() + Number(seconds ?? 3600) * 1000 });

async function askGoogle(values) {
  const { client, secret: hidden } = login();
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({ client_id: client, client_secret: hidden, ...values }),
  });
  const answer = await response.json().catch(() => ({}));
  if (answer.access_token) return answer;
  // A wrong or deleted secret has to be entered again.
  if (answer.error === 'invalid_client') signOut();
  throw Object.assign(new Error(answer.error_description ?? answer.error ?? `HTTP ${response.status}`), { code: answer.error ?? 'unknown' });
}

async function freshToken() {
  const refresh = login()?.refresh;
  if (token() || !refresh) return token();
  try {
    const answer = await askGoogle({ grant_type: 'refresh_token', refresh_token: refresh });
    keep(answer.access_token, answer.expires_in);
    return answer.access_token;
  } catch (e) {
    if (e.code !== 'invalid_grant') throw e;
    // Access was withdrawn at Google. The secret itself is still good.
    const { client, secret: hidden } = login();
    write(LOGIN, { client, secret: hidden });
    return null;
  }
}

/** @param quiet asks Google to skip its screens, for everyone who signed in before */
export function signIn(clientId, quiet) {
  const state = crypto.randomUUID();
  const lasting = Boolean(login());
  write(PENDING, { state, quiet: quiet && !lasting, at: Date.now() });
  const query = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectURI(),
    scope: SCOPES.join(' '),
    state,
    ...(lasting
      ? { response_type: 'code', access_type: 'offline', prompt: 'consent' }
      : { response_type: 'token', ...(quiet && { prompt: 'none' }) }),
  });
  location.assign(`https://accounts.google.com/o/oauth2/v2/auth?${query}`);
}

/**
 * Google's answer in the address, which is cleared. One-hour access comes behind a #.
 * The code for a lasting sign-in comes behind a ?, even when a # is asked for. It works
 * once, for a few minutes, and only together with the client secret.
 */
export function takeAnswer() {
  const answer = [location.search, location.hash].map((part) => Object.fromEntries(new URLSearchParams(part.slice(1)))).find((a) => a.state);
  if (answer) history.replaceState(null, '', location.pathname);
  return answer ?? null;
}

/**
 * Reads Google's answer.
 * @returns null | 'ok' | 'retry' | {error} | {handOver}, a code to paste into the
 *   Home Screen app: iOS can bring people back to a window with its own storage.
 */
export async function finishSignIn(answer = takeAnswer()) {
  if (!answer) return null;
  const pending = read(PENDING);
  if (pending?.state !== answer.state) {
    return answer.code ? { handOver: `stress:${answer.state}:${answer.code}` } : { error: 'Sign-in could not be verified. Please try again.' };
  }
  return complete(pending, answer);
}

/** Whether a lasting sign-in was started here and has not come back yet. */
export const awaitingCode = () => Boolean(login() && !staysSignedIn() && read(PENDING)?.at > Date.now() - 15 * 60_000);

/** Takes the code that another window handed over. */
export async function pasteCode(text) {
  const [, state, code] = text.trim().match(/^stress:([\w-]+):(\S+)$/) ?? [];
  const pending = read(PENDING);
  if (!code) return { error: 'That isn’t the code from the sign-in page. Please copy it again.' };
  if (!login() || pending?.state !== state) return { error: 'This code belongs to an older sign-in. Please sign in again.' };
  return complete(pending, { code });
}

async function complete(pending, answer) {
  localStorage.removeItem(PENDING);
  if (answer.error) {
    if (pending.quiet) return 'retry';
    return { error: answer.error === 'access_denied' ? 'Google sign-in was cancelled.' : `Google sign-in failed (${answer.error}).` };
  }
  let given = answer;
  if (answer.code) {
    try {
      given = await askGoogle({ grant_type: 'authorization_code', code: answer.code, redirect_uri: redirectURI() });
    } catch (e) {
      if (e.code === 'invalid_client') return { error: 'Google didn’t accept the client secret. Please copy it again and check that it belongs to your client ID.' };
      return { error: e.code ? `Google sign-in failed (${e.message}).` : 'No connection to Google. Please try again.' };
    }
  }
  const granted = (given.scope ?? '').split(' ');
  if (SCOPES.some((s) => !granted.includes(s))) return { error: 'Please tick all three boxes on Google’s screen, so stress can be measured.' };
  keep(given.access_token, given.expires_in);
  if (given.refresh_token) write(LOGIN, { ...login(), refresh: given.refresh_token });
  return 'ok';
}

/** Changes when another window signed in or synced. */
export const snapshot = () => [TOKEN, LOGIN, PENDING].map((k) => localStorage.getItem(k)).join('|');

export const api = { token: freshToken, fetch: (...a) => fetch(...a), wait: (ms) => new Promise((r) => setTimeout(r, ms)) };
