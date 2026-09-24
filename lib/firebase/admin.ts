import "server-only";
import { initializeApp, getApps, cert, type App } from "firebase-admin/app";
import { getAuth, type Auth } from "firebase-admin/auth";
import { getMessaging, type Messaging } from "firebase-admin/messaging";

// Server-side Firebase Admin app, used to verify the Firebase ID token produced
// by a successful client-side phone sign-in, and to send Android push
// notifications (lib/push.ts). Reads the service-account creds
// from env (FIREBASE_PROJECT_ID / FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY).
function adminApp(): App {
  const existing = getApps();
  if (existing.length) return existing[0]!;

  const projectId = process.env.FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  // The private key is stored with literal "\n" escapes in env; restore real
  // newlines so the PEM parses.
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");
  if (!projectId || !clientEmail || !privateKey) {
    throw new Error("Firebase Admin not configured (FIREBASE_PROJECT_ID / FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY)");
  }
  return initializeApp({ credential: cert({ projectId, clientEmail, privateKey }) });
}

export function firebaseAdminAuth(): Auth {
  return getAuth(adminApp());
}

export function firebaseMessaging(): Messaging {
  return getMessaging(adminApp());
}
