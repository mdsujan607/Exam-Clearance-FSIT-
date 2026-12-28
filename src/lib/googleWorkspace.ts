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
export const SUPER_ADMIN_EMAILS = [
  'deanoffice-fsit@daffodilvarsity.edu.bd',
  'mdsujan607@gmail.com',
] as const;

const GMAIL_SEND_SCOPE = 'https://www.googleapis.com/auth/gmail.send';
const SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  GMAIL_SEND_SCOPE,
] as const;

const TOKEN_LIFETIME_MS = 55 * 60 * 1000;

const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
const auth = getAuth(app);

// Keep the signed-in Google account remembered across page reloads and browser restarts
const persistenceReady = setPersistence(auth, browserLocalPersistence).catch(() => undefined);

function createGoogleProvider(options?: {
  forceSelect?: boolean;
  loginHint?: string;
  scopeMode?: 'none' | 'gmail' | 'all';
}) {
  const p = new GoogleAuthProvider();
  const mode = options?.scopeMode ?? 'all';
  if (mode === 'all') {
    for (const scope of SCOPES) {
      p.addScope(scope);
    }
  } else if (mode === 'gmail') {
    p.addScope(GMAIL_SEND_SCOPE);
  }
  const params: Record<string, string> = {};
  if (options?.loginHint) {
    params.login_hint = options.loginHint;
  }
  if (options?.forceSelect) {
    params.prompt = 'select_account';
  }
  if (Object.keys(params).length > 0) {
    p.setCustomParameters(params);
  }
  return p;
}

function mapFirebaseAuthError(err: unknown): Error {
  const code = (err as { code?: string } | null)?.code;
  const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
  if (code === 'auth/unauthorized-domain') {
    return new Error(
      `Domain "${host}" is not authorized yet. Add "${host}" in Firebase Console (${firebaseConfig.projectId}) → Authentication → Settings → Authorized domains, then retry.`,
    );
  }
  if (code === 'auth/popup-blocked') {
    return new Error(
      'Your browser blocked the Google Sign-In popup. Allow popups for this site in your browser address bar, then click Sign in again.',
    );
  }
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return new Error(
      'Google Sign-In popup was closed before completing. Please try again and choose an authorized Google account.',
    );
  }
  if (code === 'auth/operation-not-allowed') {
    return new Error(
      `Google Sign-In is disabled in Firebase Console (${firebaseConfig.projectId}). Enable Google under Authentication → Sign-in method.`,
    );
  }
  if (code === 'auth/network-request-failed') {
    return new Error(
      'Network error contacting Google Sign-In. Check your internet connection and retry.',
    );
  }
  const rawMsg = err instanceof Error ? err.message : '';
  if (/access_denied|403|testing/i.test(rawMsg)) {
    return new Error(
      'Google blocked Gmail access (403: access_denied) because this app is still in Testing mode in Google Cloud Console. Add this departmental email under OAuth consent screen → Test users (or publish the app) and retry.',
    );
  }
  return err instanceof Error ? err : new Error('Google Sign-In failed. Please try again.');
}

let isSigningIn = false;
let cachedAccessToken: string | null = null;
let cachedTokenExpiresAt = 0;
let cachedScopeMode: 'gmail' | 'all' | null = null;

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

/**
 * Standard Google email verification login for Admin Console access control.
 * Does NOT require Gmail/Sheets write scopes, so delegated viewers and department
 * staff can sign in seamlessly with any authorized Google email.
 */
export async function signInWithGoogleLogin(options?: {
  forceSelect?: boolean;
  loginHint?: string;
}): Promise<{
  user: User;
  idToken: string;
}> {
  isSigningIn = true;
  try {
    await persistenceReady;
    const provider = createGoogleProvider({
      forceSelect: options?.forceSelect ?? true,
      loginHint: options?.loginHint,
      scopeMode: 'none',
    });
    const result = await signInWithPopup(auth, provider);
    const idToken = await result.user.getIdToken(true);
    return {
      user: result.user,
      idToken,
    };
  } catch (err) {
    throw mapFirebaseAuthError(err);
  } finally {
    isSigningIn = false;
  }
}

/**
 * Gmail-only OAuth flow for departmental admins so they can send approval
 * and follow-up emails directly from their own Google account.
 */
export async function signInWithGoogleGmail(options?: {
  loginHint?: string | null;
  forceSelect?: boolean;
}): Promise<{
  user: User;
  accessToken: string;
  idToken: string;
  expiresAt: number;
  scopeMode: 'gmail';
}> {
  isSigningIn = true;
  try {
    await persistenceReady;
    const provider = createGoogleProvider({
      forceSelect: options?.forceSelect ?? true,
      loginHint: options?.loginHint || undefined,
      scopeMode: 'gmail',
    });
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Gmail send permission was not granted.');
    }
    const idToken = await result.user.getIdToken(true);
    cachedAccessToken = credential.accessToken;
    cachedTokenExpiresAt = Date.now() + TOKEN_LIFETIME_MS;
    cachedScopeMode = 'gmail';
    return {
      user: result.user,
      accessToken: cachedAccessToken,
      idToken,
      expiresAt: cachedTokenExpiresAt,
      scopeMode: 'gmail',
    };
  } catch (err) {
    throw mapFirebaseAuthError(err);
  } finally {
    isSigningIn = false;
  }
}

export async function signInWithGoogleSheets(options?: {
  reconnectEmail?: string | null;
  forceSelect?: boolean;
}): Promise<{
  user: User;
  accessToken: string;
  idToken: string;
  expiresAt: number;
  scopeMode: 'all';
}> {
  isSigningIn = true;
  try {
    await persistenceReady;
    const provider = createGoogleProvider({
      forceSelect: options?.forceSelect ?? !options?.reconnectEmail,
      loginHint: options?.reconnectEmail || undefined,
      scopeMode: 'all',
    });
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Google Sheets & Gmail access permission was not granted.');
    }
    const idToken = await result.user.getIdToken(true);
    cachedAccessToken = credential.accessToken;
    cachedTokenExpiresAt = Date.now() + TOKEN_LIFETIME_MS;
    cachedScopeMode = 'all';
    return {
      user: result.user,
      accessToken: cachedAccessToken,
      idToken,
      expiresAt: cachedTokenExpiresAt,
      scopeMode: 'all',
    };
  } catch (err) {
    throw mapFirebaseAuthError(err);
  } finally {
    isSigningIn = false;
  }
}

export async function getCurrentGoogleIdToken(forceRefresh = false): Promise<string | null> {
  await persistenceReady;
  const user = auth.currentUser;
  if (!user) return null;
  try {
    return await user.getIdToken(forceRefresh);
  } catch {
    return null;
  }
}

export async function signOutGoogleSheets(): Promise<void> {
  cachedAccessToken = null;
  cachedTokenExpiresAt = 0;
  cachedScopeMode = null;
  await auth.signOut();
}

export function getCachedGoogleToken(): string | null {
  return hasFreshToken() ? cachedAccessToken : null;
}

export function getCachedGoogleScopeMode(): 'gmail' | 'all' | null {
  return hasFreshToken() ? cachedScopeMode : null;
}

export function clearCachedGoogleToken(): void {
  cachedAccessToken = null;
  cachedTokenExpiresAt = 0;
  cachedScopeMode = null;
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
