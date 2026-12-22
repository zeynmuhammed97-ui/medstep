import { test } from "node:test";
import assert from "node:assert/strict";
import { createPreferenceSync, normalizePreferences, preferencePatch, writeAppearance } from "./account-preferences.mjs";

const tick = () => new Promise(resolve => setImmediate(resolve));
function storage() {
  const entries = new Map();
  return { getItem: key => entries.get(key) ?? null, setItem: (key, value) => entries.set(key, String(value)) };
}
test("account appearance syncs across devices without overwriting unrelated fields or sharing notification permissions", async () => {
  const server = new Map(), listeners = new Map();
  function device(uid, initial) {
    const local = storage(); writeAppearance(local, initial);
    local.setItem("medstep_preferences", JSON.stringify({ ...JSON.parse(local.getItem("medstep_preferences")), notifications: true }));
    let applied;
    const callbacks = listeners.get(uid) ?? new Set(); listeners.set(uid, callbacks);
    const sync = createPreferenceSync({
      uid, storage: local, active: () => true, apply: value => { applied = value; },
      subscribe(cb) { callbacks.add(cb); queueMicrotask(() => cb(server.get(uid) ?? null)); return () => callbacks.delete(cb); },
      async commit(patch, seed) {
        const next = normalizePreferences({ ...(server.get(uid) ?? seed), ...patch });
        server.set(uid, next); for (const cb of callbacks) cb(next);
        return next;
      }
    });
    sync.connect();
    return { sync, local, get applied() { return applied; }, change(patch) {
      writeAppearance(local, { ...applied, ...patch }); sync.changed();
    } };
  }
  const phone = device("student-a", { theme: "light", palette: "bold", fontSize: 18, focusBackground: "study" });
  await tick();
  const pc = device("student-a", { theme: "dark", palette: "violet", fontSize: 14, focusBackground: "forest" });
  const other = device("student-b", { theme: "dark", palette: "violet" });
  await tick();
  assert.deepEqual(pc.applied, phone.applied);
  assert.equal(pc.applied.theme, "light");
  assert.equal(pc.applied.palette, "bold");
  assert.equal(pc.applied.fontSize, 18);
  assert.equal(pc.applied.focusBackground, "study");
  pc.change({ palette: "violet", focusBackground: "coast" }); await tick();
  assert.equal(phone.applied.palette, "violet");
  assert.equal(phone.applied.focusBackground, "coast");
  assert.equal(phone.applied.theme, "light");
  phone.sync.disconnect();
  phone.change({ fontSize: 20 });
  pc.change({ theme: "dark" }); await tick();
  phone.sync.connect(); await tick(); await tick();
  assert.equal(phone.applied.theme, "dark");
  assert.equal(pc.applied.fontSize, 20);
  assert.equal(other.applied.palette, "violet");
  assert.equal(other.applied.fontSize, 16);
  assert.equal(other.applied.focusBackground, "mountains");
  assert.equal(JSON.parse(pc.local.getItem("medstep_preferences")).notifications, true);
  assert.equal(server.get("student-a").notifications, undefined);
  phone.sync.disconnect(); pc.sync.disconnect(); other.sync.disconnect();
});
test("invalid values, secrets and arbitrary data cannot enter the appearance document", () => {
  assert.deepEqual(preferencePatch({ theme: "light", palette: "invalid", fontSize: 999, apiKey: "private", notifications: true, focusBackground: "https://example.invalid/image" }), { theme: "light" });
});
test("the next account on a shared device does not inherit the previous account theme", () => {
  const local = storage();
  writeAppearance(local, { theme: "light", palette: "bold" });
  local.setItem("medstep_account_appearance_owner", "student-a");
  let applied;
  const sync = createPreferenceSync({ uid: "student-b", storage: local, active: () => true, apply: value => { applied = value; } });
  assert.equal(applied.theme, "dark"); assert.equal(applied.palette, "vibrant");
  sync.disconnect();
});
