// Firebase project configuration, read from environment variables.
// Set these in a local .env file (see .env.example) and in your Vercel project's
// Environment Variables settings before deploying.
//
// These VITE_FIREBASE_* values are safe to expose in the browser — that's how every
// Firebase web app works. Your data is protected by Firestore Security Rules
// (see README.md), not by keeping this config secret.

import { initializeApp } from "firebase/app";
import { getFirestore } from "firebase/firestore";

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

if (!firebaseConfig.projectId) {
  // Fails loudly at startup instead of silently failing on the first data load —
  // much easier to diagnose than a blank screen.
  console.error(
    "Firebase config is missing. Did you set the VITE_FIREBASE_* environment variables? See .env.example and README.md."
  );
}

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
