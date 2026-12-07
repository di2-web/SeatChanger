import { initializeApp, getApps, type FirebaseApp } from 'firebase/app'
import { initializeFirestore, getFirestore, type Firestore } from 'firebase/firestore'
import { firebaseConfig } from './firebaseConfig'

export function isFirebaseConfigured(): boolean {
  return Boolean(firebaseConfig.apiKey && firebaseConfig.projectId)
}

let firestoreInstance: Firestore | null = null

if (isFirebaseConfigured()) {
  const app: FirebaseApp = getApps().length === 0 ? initializeApp(firebaseConfig) : getApps()[0]
  try {
    firestoreInstance = initializeFirestore(app, {
      ignoreUndefinedProperties: true,
    })
  } catch {
    firestoreInstance = getFirestore(app)
  }
}

export const db: Firestore | null = firestoreInstance

export function getFirebaseDb(): Firestore | null {
  return db
}
