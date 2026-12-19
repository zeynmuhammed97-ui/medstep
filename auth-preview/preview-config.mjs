export const PROJECT_ID = "demo-medstep-auth";
export const EMULATOR_ORIGIN = "http://127.0.0.1:9099";
export const FIRESTORE_HOST = "127.0.0.1";
export const FIRESTORE_PORT = 8080;
export const FIRESTORE_ORIGIN = "http://" + FIRESTORE_HOST + ":" + FIRESTORE_PORT;

export function matchesAccountOrigin(location, staging) {
  if (staging) return location.origin === staging.origin;
  return ["127.0.0.1", "localhost"].includes(location.hostname);
}
