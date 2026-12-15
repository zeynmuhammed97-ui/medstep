import { EMULATOR_ORIGIN } from "./preview-config.mjs";
import { grantPreviewPublisher } from "./preview-publisher-auth.mjs";

process.env.FIREBASE_AUTH_EMULATOR_HOST ??= new URL(EMULATOR_ORIGIN).host;
const [email, ...extra] = process.argv.slice(2);
if (extra.length) throw new Error("Usage: node grant-preview-publisher.mjs manager@example.test");
await grantPreviewPublisher(email);
console.log("Preview publication access granted. Sign in again to refresh the account.");
