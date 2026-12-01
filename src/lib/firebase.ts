import { initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { BOOTSTRAPPED_ADMIN_EMAIL } from '../types/menu';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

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
      userId: auth.currentUser?.uid ?? null,
      email: auth.currentUser?.email ?? null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId ?? null,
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

/**
 * Resolves either a short admin username (e.g., "admin" or "geesha")
 * or a full email address into the Firebase Auth email identifier.
 */
export function resolveAdminEmail(usernameOrEmail: string): string {
  const normalized = usernameOrEmail.trim().toLowerCase();
  if (!normalized) return '';
  if (normalized === 'admin' || normalized === 'geesha') {
    return BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();
  }
  if (normalized.includes('@')) {
    return normalized;
  }
  return `${normalized}@geesha.admin`;
}

export async function signInAdminWithCredentials(
  usernameOrEmail: string,
  password: string
): Promise<User> {
  const email = resolveAdminEmail(usernameOrEmail);
  const result = await signInWithEmailAndPassword(auth, email, password);
  return result.user;
}

export async function registerAdminWithCredentials(
  usernameOrEmail: string,
  password: string
): Promise<User> {
  const email = resolveAdminEmail(usernameOrEmail);
  const result = await createUserWithEmailAndPassword(auth, email, password);
  await sendEmailVerification(result.user);
  return result.user;
}

export async function sendAdminPasswordReset(usernameOrEmail: string): Promise<void> {
  const email = resolveAdminEmail(usernameOrEmail);
  await sendPasswordResetEmail(auth, email);
}

export async function resendAdminVerificationEmail(user: User): Promise<void> {
  await sendEmailVerification(user);
}

export async function refreshAdminSession(): Promise<User | null> {
  const current = auth.currentUser;
  if (!current) return null;
  await reload(current);
  await current.getIdToken(true);
  return auth.currentUser;
}

export async function signOutAdmin(): Promise<void> {
  await firebaseSignOut(auth);
}

export async function testFirestoreConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testFirestoreConnection();
