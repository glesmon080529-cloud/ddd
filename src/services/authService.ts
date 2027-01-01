import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  runTransaction,
  serverTimestamp,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  ADMIN_EMAIL,
  handleFirestoreError,
  OperationType,
} from '../firebase';
import type { UserProfile } from '../types';
import {
  normalizeUsername,
  usernameToAuthEmail,
  SYNTHETIC_EMAIL_DOMAIN,
} from '../utils/validation';
import {
  clearAllFirestoreCaches,
  getCachedAdminStatus,
  getCachedUserProfile,
  setCachedAdminStatus,
  setCachedUserProfile,
} from './firestoreCache';

const inflightProfiles = new Map<string, Promise<UserProfile>>();

export async function ensureUserProfile(
  user: User,
  preferredUsername?: string,
  options?: { forceRefresh?: boolean }
): Promise<UserProfile> {
  if (!options?.forceRefresh) {
    const cached = getCachedUserProfile(user.uid);
    if (cached) {
      return cached;
    }
  }

  const existingPromise = inflightProfiles.get(user.uid);
  if (existingPromise) {
    return existingPromise;
  }

  const promise = (async () => {
    const userRef = doc(db, 'users', user.uid);
    let snap;
    try {
      snap = await getDoc(userRef);
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `users/${user.uid}`);
    }

    if (snap.exists()) {
      const profile = snap.data() as UserProfile;
      setCachedUserProfile(profile);
      return profile;
    }

    const derived =
      preferredUsername ??
      (user.email?.endsWith(`@${SYNTHETIC_EMAIL_DOMAIN}`)
        ? user.email.split('@')[0]
        : `user_${user.uid.slice(0, 6).toLowerCase()}`);

    const username = normalizeUsername(derived);
    const usernameRef = doc(db, 'usernames', username);

    try {
      await runTransaction(db, async (tx) => {
        const existingUsername = await tx.get(usernameRef);
        const existingUser = await tx.get(userRef);
        if (existingUser.exists()) return;
        if (existingUsername.exists() && existingUsername.data().uid !== user.uid) {
          throw new Error('USERNAME_TAKEN');
        }
        tx.set(usernameRef, {
          uid: user.uid,
          username,
          createdAt: serverTimestamp(),
        });
        tx.set(userRef, {
          uid: user.uid,
          username,
          requestCount: 0,
          lastRequestId: null,
          lastRequestAt: null,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
    } catch (err) {
      if (err instanceof Error && err.message === 'USERNAME_TAKEN') {
        throw err;
      }
      // If another tab or concurrent call just created the profile, read it cleanly
      const retrySnap = await getDoc(userRef).catch(() => null);
      if (retrySnap && retrySnap.exists()) {
        const profile = retrySnap.data() as UserProfile;
        setCachedUserProfile(profile);
        return profile;
      }
      handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}`);
    }

    try {
      const createdSnap = await getDoc(userRef);
      if (!createdSnap.exists()) {
        throw new Error('사용자 정보를 저장하지 못했어요.');
      }
      const profile = createdSnap.data() as UserProfile;
      setCachedUserProfile(profile);
      return profile;
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `users/${user.uid}`);
    }
  })().finally(() => {
    inflightProfiles.delete(user.uid);
  });

  inflightProfiles.set(user.uid, promise);
  return promise;
}

export async function signInOrCreateWithId(
  rawId: string,
  password: string
): Promise<{ user: User; profile: UserProfile; isNewAccount: boolean }> {
  const username = normalizeUsername(rawId);
  const email = usernameToAuthEmail(username);

  let user: User | null = null;
  let isNewAccount = false;

  try {
    const cred = await signInWithEmailAndPassword(auth, email, password);
    user = cred.user;
  } catch (signInErr) {
    const code = (signInErr as { code?: string })?.code ?? '';
    if (
      code === 'auth/user-not-found' ||
      code === 'auth/invalid-credential' ||
      code === 'auth/invalid-login-credentials'
    ) {
      try {
        const created = await createUserWithEmailAndPassword(auth, email, password);
        user = created.user;
        isNewAccount = true;
      } catch (createErr) {
        const createCode = (createErr as { code?: string })?.code ?? '';
        if (createCode === 'auth/email-already-in-use') {
          const wrongPwError = new Error('WRONG_PASSWORD') as Error & { code: string };
          wrongPwError.code = 'auth/wrong-password';
          throw wrongPwError;
        }
        throw createErr;
      }
    } else {
      throw signInErr;
    }
  }

  try {
    const profile = await ensureUserProfile(user, username);
    return { user, profile, isNewAccount };
  } catch (err) {
    if (err instanceof Error && err.message === 'USERNAME_TAKEN') {
      await signOut(auth).catch(() => undefined);
    }
    throw err;
  }
}

export async function checkIsAdmin(user: User | null): Promise<boolean> {
  if (!user) return false;
  const cached = getCachedAdminStatus(user.uid);
  if (cached !== undefined) {
    return cached;
  }
  if (user.emailVerified && user.email === ADMIN_EMAIL) {
    setCachedAdminStatus(user.uid, true);
    return true;
  }
  // Synthetic ID/password users cannot be admins — avoid unnecessary admins/{uid} read
  if (user.email?.endsWith(`@${SYNTHETIC_EMAIL_DOMAIN}`)) {
    setCachedAdminStatus(user.uid, false);
    return false;
  }
  try {
    const adminSnap = await getDoc(doc(db, 'admins', user.uid));
    const isAdmin = adminSnap.exists();
    setCachedAdminStatus(user.uid, isAdmin);
    return isAdmin;
  } catch {
    return false;
  }
}

export async function signInAdminWithGoogle(): Promise<{ user: User; isAdmin: boolean }> {
  const cred = await signInWithPopup(auth, googleProvider);
  const admin = await checkIsAdmin(cred.user);
  if (!admin) {
    await signOut(auth);
  }
  return { user: cred.user, isAdmin: admin };
}

export async function signOutUser(): Promise<void> {
  clearAllFirestoreCaches();
  await signOut(auth);
}

export async function fetchUserProfile(uid: string): Promise<UserProfile | null> {
  const cached = getCachedUserProfile(uid);
  if (cached) return cached;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    const profile = snap.data() as UserProfile;
    setCachedUserProfile(profile);
    return profile;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `users/${uid}`);
  }
}
