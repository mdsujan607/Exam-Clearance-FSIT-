import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  setPersistence,
  browserLocalPersistence,
  signInWithPopup,
  GoogleAuthProvider,
  onAuthStateChanged,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export const DEFAULT_ADMIN_GOOGLE_EMAIL = 'deanoffice-fsit@daffodilvarsity.edu.bd';

const SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/gmail.send',
] as const;

const TOKEN_LIFETIME_MS = 55 * 60 * 1000;

const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
const auth = getAuth(app);

// Keep the signed-in Google account remembered across page reloads and browser restarts
const persistenceReady = setPersistence(auth, browserLocalPersistence).catch(() => undefined);

function createGoogleProvider(options?: { forceSelect?: boolean; loginHint?: string }) {
  const p = new GoogleAuthProvider();
  for (const scope of SCOPES) {
    p.addScope(scope);
  }
  const params: Record<string, string> = {
    login_hint: options?.loginHint || DEFAULT_ADMIN_GOOGLE_EMAIL,
  };
  if (options?.forceSelect) {
    params.prompt = 'select_account';
  }
  p.setCustomParameters(params);
  return p;
}

let isSigningIn = false;
let cachedAccessToken: string | null = null;
let cachedTokenExpiresAt = 0;

function hasFreshToken(): boolean {
  return Boolean(cachedAccessToken && Date.now() < cachedTokenExpiresAt);
}

export function initGoogleAuth(
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthSignedOut?: (rememberedUser: User | null) => void,
) {
  let active = true;
  let unsubscribe: (() => void) | null = null;

  void persistenceReady.then(() => {
    if (!active) return;
    unsubscribe = onAuthStateChanged(auth, (user: User | null) => {
      if (user && hasFreshToken() && cachedAccessToken) {
        onAuthSuccess?.(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        cachedTokenExpiresAt = 0;
        onAuthSignedOut?.(user);
      }
    });
  });

  return () => {
    active = false;
    unsubscribe?.();
  };
}

export async function signInWithGoogleSheets(options?: {
  reconnectEmail?: string | null;
  forceSelect?: boolean;
}): Promise<{
  user: User;
  accessToken: string;
  expiresAt: number;
}> {
  isSigningIn = true;
  try {
    await persistenceReady;
    const provider = createGoogleProvider({
      forceSelect: options?.forceSelect ?? !options?.reconnectEmail,
      loginHint: options?.reconnectEmail || DEFAULT_ADMIN_GOOGLE_EMAIL,
    });
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Google Sheets & Gmail access permission was not granted.');
    }
    cachedAccessToken = credential.accessToken;
    cachedTokenExpiresAt = Date.now() + TOKEN_LIFETIME_MS;
    return {
      user: result.user,
      accessToken: cachedAccessToken,
      expiresAt: cachedTokenExpiresAt,
    };
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
    if (code === 'auth/unauthorized-domain') {
      throw new Error(
        `Domain "${host}" is not authorized yet. Add "${host}" in Firebase Console (${firebaseConfig.projectId}) → Authentication → Settings → Authorized domains, then retry.`,
      );
    }
    if (code === 'auth/popup-blocked') {
      throw new Error(
        'Your browser blocked the Google Sign-In popup. Allow popups for this site in your browser address bar, then click Sign in again.',
      );
    }
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      throw new Error(
        `Google Sign-In popup was closed before completing. If you saw "Access blocked: Error 403: access_denied", add ${DEFAULT_ADMIN_GOOGLE_EMAIL} under Test users in Google Cloud OAuth Audience and retry.`,
      );
    }
    if (code === 'auth/operation-not-allowed') {
      throw new Error(
        `Google Sign-In is disabled in Firebase Console (${firebaseConfig.projectId}). Enable Google under Authentication → Sign-in method.`,
      );
    }
    if (code === 'auth/network-request-failed') {
      throw new Error('Network error contacting Google Sign-In. Check your internet connection and retry.');
    }
    throw err;
  } finally {
    isSigningIn = false;
  }
}

export async function signOutGoogleSheets(): Promise<void> {
  cachedAccessToken = null;
  cachedTokenExpiresAt = 0;
  await auth.signOut();
}

export function getCachedGoogleToken(): string | null {
  return hasFreshToken() ? cachedAccessToken : null;
}

export function clearCachedGoogleToken(): void {
  cachedAccessToken = null;
  cachedTokenExpiresAt = 0;
}

export function extractSpreadsheetId(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (match && match[1]) return match[1];
  if (/^[a-zA-Z0-9-_]{20,}$/.test(trimmed)) return trimmed;
  return '';
}

export function extractDriveFolderId(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';
  const match = trimmed.match(/\/folders\/([a-zA-Z0-9-_]+)/);
  if (match && match[1]) return match[1];
  if (/^[a-zA-Z0-9-_]{10,128}$/.test(trimmed)) return trimmed;
  return '';
}
