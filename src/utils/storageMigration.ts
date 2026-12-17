/**
 * src/utils/storageMigration.ts
 * Safely and automatically migrates all localStorage and sessionStorage keys
 * from the legacy prefix (wcg_*) to the current prefix (pine_*):
 * - Reads legacy key
 * - Writes to the new key if the new key does not already exist
 * - Removes the legacy key
 * Ensures users and admins stay signed in without losing cached state.
 */

export function migrateStoragePrefixes(): void {
  if (typeof window === 'undefined') return;

  try {
    // 1. LocalStorage
    const localKeys = Object.keys(localStorage);
    for (const key of localKeys) {
      if (key.startsWith('wcg_')) {
        const newKey = 'pine_' + key.slice(4);
        const val = localStorage.getItem(key);
        if (val !== null) {
          if (localStorage.getItem(newKey) === null) {
            localStorage.setItem(newKey, val);
          }
          localStorage.removeItem(key);
        }
      }
    }

    // 2. SessionStorage
    const sessionKeys = Object.keys(sessionStorage);
    for (const key of sessionKeys) {
      if (key.startsWith('wcg_')) {
        const newKey = 'pine_' + key.slice(4);
        const val = sessionStorage.getItem(key);
        if (val !== null) {
          if (sessionStorage.getItem(newKey) === null) {
            sessionStorage.setItem(newKey, val);
          }
          sessionStorage.removeItem(key);
        }
      }
    }
  } catch (err) {
    console.warn('[StorageMigration] Warning:', err);
  }
}
