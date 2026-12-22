import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  initializeAuth,
  inMemoryPersistence,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  browserLocalPersistence,
  browserPopupRedirectResolver,
} from 'firebase/auth';
import { getFirestore, initializeFirestore, doc, getDocFromServer, enableNetwork } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().some((a) => a.name === '[DEFAULT]') ? getApp() : initializeApp(firebaseConfig);

export const db = (() => {
  try {
    return initializeFirestore(
      app,
      { experimentalAutoDetectLongPolling: true },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
})();

export function isFirestoreOfflineError(err: unknown): boolean {
  if (!err) return false;
  const msg = err instanceof Error ? err.message : String(err);
  const code = typeof err === 'object' && 'code' in err ? String((err as { code: unknown }).code) : '';
  return (
    code === 'unavailable' ||
    msg.includes('the client is offline') ||
    msg.includes('Failed to get document because the client is offline') ||
    msg.includes('network')
  );
}

export async function ensureFirestoreOnline(): Promise<void> {
  try {
    await enableNetwork(db);
  } catch {
    // Ignore if already enabled or blocked by browser offline state
  }
}

export const auth = (() => {
  try {
    return initializeAuth(app, {
      persistence: browserLocalPersistence,
      popupRedirectResolver: browserPopupRedirectResolver,
    });
  } catch {
    return getAuth(app);
  }
})();
export const storage = getStorage(app);

export const PRIMARY_ADMIN_USERNAME = 'Raghed';
export const INTERNAL_AUTH_DOMAIN = 'candyzone.local';
export const PRIMARY_ADMIN_EMAIL = `${PRIMARY_ADMIN_USERNAME.toLowerCase()}@${INTERNAL_AUTH_DOMAIN}`;

export function usernameToAuthEmail(rawInput: string): string {
  const cleaned = rawInput.trim().toLowerCase();
  if (cleaned.includes('@')) return cleaned;
  return `${cleaned}@${INTERNAL_AUTH_DOMAIN}`;
}

export function extractUsernameFromEmail(email: string): string {
  const lower = email.trim().toLowerCase();
  if (lower.endsWith(`@${INTERNAL_AUTH_DOMAIN}`)) {
    return lower.slice(0, -(`@${INTERNAL_AUTH_DOMAIN}`).length);
  }
  return email;
}

/**
 * Creates a Firebase Auth email/password user using an isolated secondary app
 * instance with in-memory persistence so the currently logged-in admin is never signed out.
 */
export async function createAuthUserWithoutSwitchingSession(
  email: string,
  password: string
): Promise<string> {
  const secondaryName = 'candyzone-user-creator';
  const secondaryApp = getApps().some((a) => a.name === secondaryName)
    ? getApp(secondaryName)
    : initializeApp(firebaseConfig, secondaryName);
  const secondaryAuth = (() => {
    try {
      return initializeAuth(secondaryApp, { persistence: inMemoryPersistence });
    } catch {
      return getAuth(secondaryApp);
    }
  })();

  try {
    const cred = await createUserWithEmailAndPassword(secondaryAuth, email, password);
    return cred.user.uid;
  } finally {
    await signOut(secondaryAuth).catch(() => undefined);
  }
}

/**
 * Creates the Auth account, or if it already exists in Firebase Auth (e.g. only
 * the Firestore profile was deleted), signs in via the isolated secondary app to
 * retrieve its UID without disturbing the currently signed-in owner session.
 */
export async function createOrGetAuthUserWithoutSwitchingSession(
  email: string,
  password: string
): Promise<{ uid: string; created: boolean }> {
  const secondaryName = 'candyzone-user-creator';
  const secondaryApp = getApps().some((a) => a.name === secondaryName)
    ? getApp(secondaryName)
    : initializeApp(firebaseConfig, secondaryName);
  const secondaryAuth = (() => {
    try {
      return initializeAuth(secondaryApp, { persistence: inMemoryPersistence });
    } catch {
      return getAuth(secondaryApp);
    }
  })();

  try {
    try {
      const cred = await createUserWithEmailAndPassword(secondaryAuth, email, password);
      return { uid: cred.user.uid, created: true };
    } catch (err) {
      const code = err && typeof err === 'object' && 'code' in err ? String((err as { code: unknown }).code) : '';
      if (code === 'auth/email-already-in-use') {
        const cred = await signInWithEmailAndPassword(secondaryAuth, email, password);
        return { uid: cred.user.uid, created: false };
      }
      throw err;
    }
  } finally {
    await signOut(secondaryAuth).catch(() => undefined);
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function formatFirebaseAuthErrorAr(err: unknown): string {
  const code =
    err && typeof err === 'object' && 'code' in err ? String((err as { code: unknown }).code) : '';
  switch (code) {
    case 'auth/operation-not-allowed':
      return 'تسجيل الدخول باسم المستخدم وكلمة المرور (Email/Password) غير مفعّل بعد في Firebase Console. افتح Authentication > Sign-in method وفعّل Email/Password ثم أعد المحاولة.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'اسم المستخدم أو كلمة المرور غير صحيحة.';
    case 'auth/email-already-in-use':
      return 'اسم المستخدم مسجّل بالفعل.';
    case 'auth/weak-password':
      return 'كلمة المرور يجب أن تكون 6 أحرف على الأقل.';
    case 'auth/invalid-email':
      return 'اسم المستخدم غير صالح. استخدم حروفاً إنجليزية أو أرقاماً بدون مسافات.';
    case 'auth/too-many-requests':
      return 'تم حظر المحاولات مؤقتاً لكثرة الإدخال الخاطئ. يرجى الانتظار قليلاً.';
    case 'auth/network-request-failed':
      return 'تعذّر الاتصال بالإنترنت. يرجى التحقق من الشبكة والمحاولة مجدداً.';
    case 'auth/requires-recent-login':
      return 'يرجى تسجيل الخروج ثم الدخول مجدداً لتأكيد تغيير كلمة المرور.';
    default:
      return err instanceof Error ? err.message : 'حدث خطأ أثناء الاتصال بخدمة المصادقة.';
  }
}

export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return false;
    }
    return true;
  }
}

if (typeof window !== 'undefined') {
  void testConnection();
}

export const BOOTSTRAPPED_ADMIN_EMAIL = 'bashar66629@gmail.com';
export const FIREBASE_CONFIG_META = {
  projectId: firebaseConfig.projectId,
  databaseId: firebaseConfig.firestoreDatabaseId,
  storageBucket: firebaseConfig.storageBucket,
};
