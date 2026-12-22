import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { UserProfile } from '../types/store';
import {
  auth,
  BOOTSTRAPPED_ADMIN_EMAIL,
  createOrGetAuthUserWithoutSwitchingSession,
  db,
  extractUsernameFromEmail,
  formatFirebaseAuthErrorAr,
  PRIMARY_ADMIN_EMAIL,
  PRIMARY_ADMIN_USERNAME,
  usernameToAuthEmail,
} from '../lib/firebase';
import { GENERATED_ASSETS } from '../lib/formatters';
import { DEFAULT_PROFIT_RATES, DEFAULT_RAGHED_OWNER_RATES } from '../services/firestoreService';

interface AuthContextValue {
  adminUsername: string;
  needsAdminSetup: boolean;
  authNeedsConsoleSetup: boolean;
  isOwnerRecoverySession: boolean;
  profile: UserProfile | null;
  authReady: boolean;
  authError: string | null;
  login: (username: string, password: string) => Promise<boolean>;
  setupAdmin: (password: string) => Promise<boolean>;
  recoverWithGoogle: () => Promise<boolean>;
  restorePrimaryAdmin: (newPassword: string) => Promise<void>;
  changeOwnPassword: (newPassword: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  clearAuthError: () => void;
}

const AuthContext = createContext<AuthContextValue>({
  adminUsername: PRIMARY_ADMIN_USERNAME,
  needsAdminSetup: false,
  authNeedsConsoleSetup: false,
  isOwnerRecoverySession: false,
  profile: null,
  authReady: false,
  authError: null,
  login: async () => false,
  setupAdmin: async () => false,
  recoverWithGoogle: async () => false,
  restorePrimaryAdmin: async () => {},
  changeOwnPassword: async () => {},
  logout: async () => {},
  refreshProfile: async () => {},
  clearAuthError: () => {},
});

function isOperationNotAllowed(err: unknown): boolean {
  return Boolean(
    err &&
      typeof err === 'object' &&
      'code' in err &&
      String((err as { code: unknown }).code) === 'auth/operation-not-allowed'
  );
}

async function checkBootstrapPending(): Promise<boolean> {
  try {
    const lockSnap = await getDoc(doc(db, 'admins_bootstrap', 'lock'));
    return !lockSnap.exists();
  } catch (err) {
    console.warn('Bootstrap check warning:', err);
    return false;
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [adminUsername] = useState(PRIMARY_ADMIN_USERNAME);
  const [needsAdminSetup, setNeedsAdminSetup] = useState(false);
  const [authNeedsConsoleSetup, setAuthNeedsConsoleSetup] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const loadUserProfileDoc = useCallback(async (uid: string): Promise<UserProfile | null> => {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    const data = snap.data() as UserProfile;
    if (!data.active) return null;
    return {
      ...data,
      uid: data.uid || uid,
      username: data.username || extractUsernameFromEmail(data.email || ''),
    };
  }, []);

  useEffect(() => {
    let active = true;

    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      try {
        if (!fbUser) {
          const pending = await checkBootstrapPending();
          if (!active) return;
          setProfile(null);
          setNeedsAdminSetup(pending);
          setAuthReady(true);
          return;
        }

        let loaded = await loadUserProfileDoc(fbUser.uid);
        if (!active) return;
        if (!loaded) {
          const isOwnerGoogle =
            fbUser.emailVerified &&
            fbUser.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();

          if (isOwnerGoogle) {
            const ownerEmail = fbUser.email!.toLowerCase();
            const ownerName = (fbUser.displayName || 'المالك').slice(0, 80);
            const batch = writeBatch(db);
            batch.set(doc(db, 'admins', fbUser.uid), {
              uid: fbUser.uid,
              grantedBy: 'owner_recovery',
              createdAt: serverTimestamp(),
            });
            batch.set(doc(db, 'users', fbUser.uid), {
              uid: fbUser.uid,
              username: ownerEmail.split('@')[0].slice(0, 40),
              displayName: ownerName,
              email: ownerEmail,
              role: 'admin',
              partnerKey: 'bashar',
              active: true,
              isPrimaryAdmin: false,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            await batch.commit();
            loaded = await loadUserProfileDoc(fbUser.uid);
          }
        }
        if (!active) return;
        if (!loaded) {
          // Signed-in account is either mid-bootstrap, deleted, or disabled.
          const pending = await checkBootstrapPending();
          if (pending && fbUser.email?.toLowerCase() === PRIMARY_ADMIN_EMAIL) {
            setProfile(null);
            setNeedsAdminSetup(true);
            setAuthReady(true);
            return;
          }
          await signOut(auth).catch(() => undefined);
          setProfile(null);
          setNeedsAdminSetup(pending);
          setAuthError('هذا الحساب غير مفعّل أو تم إيقافه من قِبل المدير.');
          setAuthReady(true);
          return;
        }

        setProfile(loaded);
        setNeedsAdminSetup(false);
        setAuthNeedsConsoleSetup(false);
        setAuthError(null);
        setAuthReady(true);
      } catch (err) {
        console.error('Auth state load error:', err);
        if (!active) return;
        setProfile(null);
        setAuthReady(true);
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [loadUserProfileDoc]);

  const login = async (username: string, password: string): Promise<boolean> => {
    setAuthError(null);
    setAuthNeedsConsoleSetup(false);
    const trimmed = username.trim();
    if (!trimmed || !password) {
      setAuthError('يرجى إدخال اسم المستخدم وكلمة المرور.');
      return false;
    }

    try {
      const email = usernameToAuthEmail(trimmed);
      const cred = await signInWithEmailAndPassword(auth, email, password);
      const loaded = await loadUserProfileDoc(cred.user.uid);
      if (!loaded) {
        await signOut(auth).catch(() => undefined);
        setAuthError('هذا الحساب غير موجود في النظام أو تم إيقافه. يرجى مراجعة المدير.');
        return false;
      }
      setProfile(loaded);
      setNeedsAdminSetup(false);
      return true;
    } catch (err) {
      if (isOperationNotAllowed(err)) {
        setAuthNeedsConsoleSetup(true);
      }
      setAuthError(formatFirebaseAuthErrorAr(err));
      return false;
    }
  };

  const setupAdmin = async (password: string): Promise<boolean> => {
    setAuthError(null);
    setAuthNeedsConsoleSetup(false);
    if (password.length < 6) {
      setAuthError('كلمة المرور يجب أن تكون 6 أحرف على الأقل.');
      return false;
    }

    try {
      const pending = await checkBootstrapPending();
      if (!pending) {
        setNeedsAdminSetup(false);
        setAuthError('تم تفعيل حساب المدير مسبقاً. يرجى تسجيل الدخول.');
        return false;
      }

      let uid: string;
      const existingFbUser = auth.currentUser;
      if (existingFbUser && existingFbUser.email?.toLowerCase() === PRIMARY_ADMIN_EMAIL) {
        uid = existingFbUser.uid;
      } else {
        try {
          const cred = await createUserWithEmailAndPassword(auth, PRIMARY_ADMIN_EMAIL, password);
          uid = cred.user.uid;
        } catch (createErr) {
          const code =
            createErr && typeof createErr === 'object' && 'code' in createErr
              ? String((createErr as { code: unknown }).code)
              : '';
          // If the Auth account already existed from a prior attempt before Firestore bootstrap committed, sign in instead.
          if (code === 'auth/email-already-in-use') {
            const cred = await signInWithEmailAndPassword(auth, PRIMARY_ADMIN_EMAIL, password);
            uid = cred.user.uid;
          } else {
            throw createErr;
          }
        }
      }

      // Force fresh ID token so Firestore immediately sees the authenticated raghed@candyzone.local identity
      if (auth.currentUser) {
        await auth.currentUser.getIdToken(true);
      }

      const batch = writeBatch(db);
      batch.set(doc(db, 'admins_bootstrap', 'lock'), {
        initialized: true,
        createdAt: serverTimestamp(),
      });
      batch.set(doc(db, 'admins', uid), {
        uid,
        grantedBy: 'bootstrap',
        createdAt: serverTimestamp(),
      });
      batch.set(doc(db, 'users', uid), {
        uid,
        username: PRIMARY_ADMIN_USERNAME,
        displayName: PRIMARY_ADMIN_USERNAME,
        email: PRIMARY_ADMIN_EMAIL,
        role: 'admin',
        partnerKey: 'abu_assem',
        active: true,
        isPrimaryAdmin: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'settings', 'store'), {
        storeName: 'Candy Zone',
        logoUrl: GENERATED_ASSETS.logoMark,
        currency: 'USD',
        currencySymbol: '$',
        defaultMinStock: 3,
        reportScheduleTime: '22:00',
        invoicePrefix: 'INV',
        invoiceFooter: 'شكراً لزيارتكم Candy Zone! الاستبدال والاسترجاع خلال 7 أيام مع إحضار الفاتورة.',
        notificationsEnabled: true,
        activeProfitRuleId: 'rule_candy_zone_thirds_halves',
        profitRates: { ...DEFAULT_PROFIT_RATES },
        raghedOwnerRates: { ...DEFAULT_RAGHED_OWNER_RATES },
        profitRuleHistory: [],
        updatedBy: uid,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();

      try {
        const auditBatch = writeBatch(db);
        auditBatch.set(doc(db, 'auditLogs', `aud_setup_${Date.now().toString(36)}`), {
          actorUid: uid,
          actorName: PRIMARY_ADMIN_USERNAME,
          actorRole: 'admin',
          action: 'setup_admin',
          entityType: 'users',
          entityId: uid,
          summary: `تفعيل حساب المدير الأساسي (${PRIMARY_ADMIN_USERNAME}) وربط قاعدة البيانات الدائمة`,
          createdAt: serverTimestamp(),
        });
        await auditBatch.commit();
      } catch (auditErr) {
        console.warn('Setup audit log warning:', auditErr);
      }

      const loaded = await loadUserProfileDoc(uid);
      if (loaded) {
        setProfile(loaded);
        setNeedsAdminSetup(false);
        return true;
      }
      return false;
    } catch (err) {
      console.error('Setup admin failed:', err, {
        uid: auth.currentUser?.uid,
        email: auth.currentUser?.email,
      });
      if (isOperationNotAllowed(err)) {
        setAuthNeedsConsoleSetup(true);
      }
      setAuthError(formatFirebaseAuthErrorAr(err));
      return false;
    }
  };

  const recoverWithGoogle = async (): Promise<boolean> => {
    setAuthError(null);
    setAuthNeedsConsoleSetup(false);
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      const cred = await signInWithPopup(auth, provider);
      const email = cred.user.email?.toLowerCase() || '';
      if (!cred.user.emailVerified || email !== BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()) {
        await signOut(auth).catch(() => undefined);
        setAuthError(
          `استعادة حساب المدير متاحة فقط عبر حساب Google المالك (${BOOTSTRAPPED_ADMIN_EMAIL}).`
        );
        return false;
      }

      await cred.user.getIdToken(true);
      let loaded = await loadUserProfileDoc(cred.user.uid);
      if (!loaded) {
        const batch = writeBatch(db);
        batch.set(doc(db, 'admins', cred.user.uid), {
          uid: cred.user.uid,
          grantedBy: 'owner_recovery',
          createdAt: serverTimestamp(),
        });
        batch.set(doc(db, 'users', cred.user.uid), {
          uid: cred.user.uid,
          username: email.split('@')[0].slice(0, 40),
          displayName: (cred.user.displayName || 'المالك').slice(0, 80),
          email,
          role: 'admin',
          partnerKey: 'bashar',
          active: true,
          isPrimaryAdmin: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
        loaded = await loadUserProfileDoc(cred.user.uid);
      }

      if (loaded) {
        setProfile(loaded);
        setNeedsAdminSetup(false);
        return true;
      }
      return false;
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err ? String((err as { code: unknown }).code) : '';
      if (code === 'auth/popup-closed-by-user') {
        return false;
      }
      setAuthError(formatFirebaseAuthErrorAr(err));
      return false;
    }
  };

  const restorePrimaryAdmin = async (newPassword: string): Promise<void> => {
    if (!auth.currentUser || auth.currentUser.email?.toLowerCase() !== BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()) {
      throw new Error('استعادة حساب المدير متاحة فقط لحساب المالك الموثّق.');
    }
    if (newPassword.length < 6) {
      throw new Error('كلمة المرور يجب أن تكون 6 أحرف على الأقل.');
    }

    let uid: string;
    try {
      const result = await createOrGetAuthUserWithoutSwitchingSession(PRIMARY_ADMIN_EMAIL, newPassword);
      uid = result.uid;
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err ? String((err as { code: unknown }).code) : '';
      if (code === 'auth/invalid-credential' || code === 'auth/wrong-password') {
        throw new Error(
          'حساب Raghed ما يزال موجوداً في Firebase Authentication بكلمة مرور مختلفة. أدخل كلمة المرور السابقة له، أو احذفه من Firebase Authentication ثم أعد المحاولة.'
        );
      }
      throw new Error(formatFirebaseAuthErrorAr(err));
    }

    const adminRef = doc(db, 'admins', uid);
    const userRef = doc(db, 'users', uid);
    const [adminSnap, userSnap] = await Promise.all([getDoc(adminRef), getDoc(userRef)]);

    const batch = writeBatch(db);
    if (!adminSnap.exists()) {
      batch.set(adminRef, {
        uid,
        grantedBy: auth.currentUser.uid,
        createdAt: serverTimestamp(),
      });
    }
    if (!userSnap.exists()) {
      batch.set(userRef, {
        uid,
        username: PRIMARY_ADMIN_USERNAME,
        displayName: PRIMARY_ADMIN_USERNAME,
        email: PRIMARY_ADMIN_EMAIL,
        role: 'admin',
        partnerKey: 'abu_assem',
        active: true,
        isPrimaryAdmin: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.update(userRef, {
        displayName: PRIMARY_ADMIN_USERNAME,
        role: 'admin',
        partnerKey: 'abu_assem',
        active: true,
        updatedAt: serverTimestamp(),
      });
    }
    batch.set(doc(db, 'auditLogs', `aud_recover_${Date.now().toString(36)}`), {
      actorUid: auth.currentUser.uid,
      actorName: (auth.currentUser.displayName || 'المالك').slice(0, 80),
      actorRole: 'admin',
      action: 'restore_primary_admin',
      entityType: 'users',
      entityId: uid,
      summary: `استعادة وتفعيل حساب المدير الأساسي (${PRIMARY_ADMIN_USERNAME})`,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  };

  const changeOwnPassword = async (newPassword: string): Promise<void> => {
    const user = auth.currentUser;
    if (!user) throw new Error('يرجى تسجيل الدخول أولاً.');
    try {
      await updatePassword(user, newPassword);
    } catch (err) {
      throw new Error(formatFirebaseAuthErrorAr(err));
    }
  };

  const logout = async () => {
    try {
      await signOut(auth);
    } finally {
      setProfile(null);
      setAuthError(null);
      const pending = await checkBootstrapPending();
      setNeedsAdminSetup(pending);
    }
  };

  const refreshProfile = async () => {
    const user = auth.currentUser;
    if (!user) return;
    try {
      const loaded = await loadUserProfileDoc(user.uid);
      if (!loaded) {
        await logout();
        return;
      }
      setProfile(loaded);
    } catch (err) {
      console.error('Refresh profile error:', err);
    }
  };

  const clearAuthError = () => {
    setAuthError(null);
    setAuthNeedsConsoleSetup(false);
  };

  const isOwnerRecoverySession = Boolean(
    profile && profile.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()
  );

  return (
    <AuthContext.Provider
      value={{
        adminUsername,
        needsAdminSetup,
        authNeedsConsoleSetup,
        isOwnerRecoverySession,
        profile,
        authReady,
        authError,
        login,
        setupAdmin,
        recoverWithGoogle,
        restorePrimaryAdmin,
        changeOwnPassword,
        logout,
        refreshProfile,
        clearAuthError,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
