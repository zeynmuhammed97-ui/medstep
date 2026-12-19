import { getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { EMULATOR_ORIGIN, PROJECT_ID } from "./preview-config.mjs";

const appName = "medstep-preview-publisher";
const emulatorHost = new URL(EMULATOR_ORIGIN).host;

export function previewPublisherAuth() {
  if (process.env.FIREBASE_AUTH_EMULATOR_HOST !== emulatorHost) throw new Error("The local Auth emulator is required.");
  const app = getApps().find(candidate => candidate.name === appName) ?? initializeApp({ projectId: PROJECT_ID }, appName);
  return getAuth(app);
}

export async function grantPreviewPublisher(email) {
  if (typeof email !== "string" || !/^[^@\s]+@example\.test$/i.test(email)) throw new Error("Enter a preview email ending in @example.test.");
  const auth = previewPublisherAuth();
  const user = await auth.getUserByEmail(email);
  if (!user.emailVerified || user.disabled) throw new Error("Verify the preview email first.");
  await auth.setCustomUserClaims(user.uid, { ...user.customClaims, medstepPublisher: true });
}
