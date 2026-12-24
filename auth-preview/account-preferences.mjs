// Only harmless, account-level appearance settings are shared. Permission and
// notification settings remain local to the device.
export const preferenceRecordId = "account-preferences";
const defaults = Object.freeze({ theme: "dark", palette: "vibrant", fontFamily: "cairo",
  fontSize: 16, lineHeight: 1.7, compact: false, focusMinutes: 25, focusBackground: "mountains" });
const fields = {
  theme: ["dark", "light"], palette: ["vibrant", "violet", "bold"],
  fontFamily: ["cairo", "system", "arial"], fontSize: [14, 15, 16, 18, 20],
  lineHeight: [1.5, 1.7, 1.9, 2.1], compact: [true, false], focusMinutes: [15, 25, 40, 50],
  focusBackground: ["studio", "mountains", "forest", "study", "coast", "legacy", "plain"]
};
export function preferencePatch(raw) {
  return Object.fromEntries(Object.entries(fields).filter(([key, valid]) =>
    valid.includes(raw?.[key])).map(([key]) => [key, raw[key]]));
}
export function normalizePreferences(raw) {
  return { ...defaults, ...preferencePatch(raw) };
}
export function preferenceDifference(before, after) {
  return Object.fromEntries(Object.entries(preferencePatch(after)).filter(([key, value]) => before[key] !== value));
}
function readJson(storage, key) {
  try { return JSON.parse(storage.getItem(key) || "null"); } catch { return null; }
}
export function readAppearance(storage) {
  const prefs = readJson(storage, "medstep_preferences") || {};
  const palette = storage.getItem("medstep_palette");
  return normalizePreferences({ ...prefs, theme: storage.getItem("medstep_theme"),
    palette: ({ professional: "vibrant", elegant: "violet" })[palette] ?? palette,
    focusBackground: storage.getItem("medstep_focus_background") });
}
export function writeAppearance(storage, values) {
  const { theme, palette, focusBackground, ...prefs } = normalizePreferences(values);
  storage.setItem("medstep_theme", theme);
  storage.setItem("medstep_palette", palette);
  storage.setItem("medstep_focus_background", focusBackground);
  storage.setItem("medstep_preferences", JSON.stringify({
    ...prefs, notifications: readJson(storage, "medstep_preferences")?.notifications === true
  }));
}

// The first verified device seeds a missing cloud document. Subsequent devices
// only send fields explicitly changed on that device, never a stale full snapshot.
export function createPreferenceSync({ uid, storage, subscribe, commit, apply, active, report = () => {} }) {
  const key = "medstep_account_appearance:" + uid;
  const ownerKey = "medstep_account_appearance_owner";
  const saved = readJson(storage, key);
  const owner = storage.getItem(ownerKey);
  let server = normalizePreferences(saved?.server || (!owner || owner === uid ? readAppearance(storage) : {}));
  let pending = preferencePatch(saved?.pending);
  let shown = { ...server, ...pending };
  let unsubscribe, running, retry, ready = false, connected = false, generation = 0;

  function cache() {
    try { storage.setItem(key, JSON.stringify({ server, pending })); } catch {}
  }
  function present() {
    shown = { ...server, ...pending };
    cache();
    if (active()) {
      try {
        storage.setItem(ownerKey, uid);
        writeAppearance(storage, shown);
      } catch {}
      apply(shown);
    }
  }
  function flush() {
    if (!connected || !ready || !active() || running !== undefined) return;
    clearTimeout(retry);
    retry = undefined;
    if (!Object.keys(pending).length) return;
    const current = generation;
    const sent = { ...pending };
    running = current;
    Promise.resolve().then(() => commit(sent, server)).then(value => {
      if (current !== generation || !active()) return;
      server = normalizePreferences(value);
      for (const [key, value] of Object.entries(sent)) if (pending[key] === value) delete pending[key];
      present();
      report("");
    }).catch(() => {
      if (current !== generation || !active()) return;
      report("تعذّرت مزامنة إعدادات المظهر. ستُعاد المحاولة تلقائيًا.");
      retry = setTimeout(flush, 5000);
    }).finally(() => {
      if (running === current) running = undefined;
      if (current === generation && !retry) flush();
    });
  }
  function disconnect() {
    ++generation;
    connected = false;
    ready = false;
    running = undefined;
    clearTimeout(retry);
    retry = undefined;
    unsubscribe?.();
    unsubscribe = undefined;
  }
  present();
  return {
    connect() {
      if (connected || !active()) return;
      connected = true;
      const current = generation;
      unsubscribe = subscribe(value => {
        if (current !== generation || !active()) return;
        if (value) {
          server = normalizePreferences(value);
          ready = true;
          present();
          flush();
          return;
        }
        if (ready || running !== undefined) return;
        // The transaction itself reads the document before seeding it.
        running = current;
        Promise.resolve().then(() => commit({}, server)).then(value => {
          if (current !== generation || !active()) return;
          server = normalizePreferences(value);
          ready = true;
          present();
          report("");
        }).catch(() => {
          if (current !== generation || !active()) return;
          report("تعذّرت مزامنة إعدادات المظهر. ستُعاد المحاولة تلقائيًا.");
          disconnect();
          retry = setTimeout(() => { retry = undefined; this.connect(); }, 5000);
        }).finally(() => {
          if (running === current) running = undefined;
          if (current === generation) flush();
        });
      }, () => {
        if (current !== generation || !active()) return;
        disconnect();
        report("تعذّرت مزامنة إعدادات المظهر. ستُعاد المحاولة تلقائيًا.");
        retry = setTimeout(() => { retry = undefined; this.connect(); }, 5000);
      });
    },
    disconnect,
    changed() {
      if (!active()) return;
      const next = readAppearance(storage);
      const changes = preferenceDifference(shown, next);
      pending = { ...pending, ...changes };
      shown = next;
      cache();
      flush();
    },
    resume() { clearTimeout(retry); retry = undefined; if (connected) flush(); else this.connect(); }
  };
}
