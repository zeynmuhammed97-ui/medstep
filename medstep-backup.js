/* Local backup archive. Source files stay as binary Blob parts. */
(() => {
  "use strict";

  const SIGNATURE = "MEDSTEP2";
  const HEADER_SIZE = 44;
  const MAX_METADATA_BYTES = 64 * 1024 * 1024;
  const HASH_BLOCK_BYTES = 4 * 1024 * 1024;
  const STORE_KEYS = Object.freeze({
    lecture_sources: "lectureId",
    lecture_meta: "lectureId",
    lecture_chunks: "id",
    chat_conversations: "conversationId"
  });
  const LIST_KEYS = new Set([
    "medstep_cards", "medstep_lectures", "medstep_study_plan",
    "medstep_smart_planner_v1", "medstep_manual_quizzes",
    "medstep_lecture_quiz_results", "medstep_focus_sessions_v1",
    "medstep_approved_quiz_questions"
  ]);
  const MAP_KEYS = new Set(["medstep_pdf_reader_data", "medstep_lecture_steps", "medstep_lecture_summaries"]);
  const TRANSIENT_KEYS = new Set(["medstep_smart_timer_v1", "medstep_focus_engine_v1"]);
  const encoder = new TextEncoder();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let operating = false;

  function invalid() {
    return new Error("الملف تالف أو ليس نسخة MedStep مدعومة.");
  }

  function isRecord(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
  }

  function recordId(value) {
    const id = typeof value === "number" || typeof value === "string" ? String(value) : "";
    if (!/^[A-Za-z0-9_.:~-]{1,256}$/.test(id) || id === "__proto__" || id === "constructor" || id === "prototype") throw invalid();
    return id;
  }

  function backupKey(key) {
    return /^medstep_[a-zA-Z0-9_]+$/.test(key) && !TRANSIENT_KEYS.has(key) &&
      key !== "medstep_device_study_migration" && !key.startsWith("medstep_device_study_paused_");
  }

  function snapshotLocal(storage) {
    const data = Object.create(null);
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key && backupKey(key)) {
        const value = storage.getItem(key);
        if (value !== null) data[key] = value;
      }
    }
    return data;
  }

  function parseDataset(key, value) {
    if (typeof value !== "string") throw invalid();
    if (!LIST_KEYS.has(key) && !MAP_KEYS.has(key)) return value;

    const parsed = JSON.parse(value);
    if (LIST_KEYS.has(key)) {
      if (!Array.isArray(parsed) || parsed.some(item => !isRecord(item))) throw invalid();
      for (const item of parsed) {
        if (key === "medstep_lectures") {
          recordId(item.id);
          // Session URLs belong to the old browser tab.
          delete item.sessionUrl;
          delete item._sourceFile;
          if (item.dataUrl && (typeof item.dataUrl !== "string" || !/^data:[\w.+/-]*;base64,/i.test(item.dataUrl))) throw invalid();
        } else if (item.id != null &&
                   !["string", "number"].includes(typeof item.id)) {
          throw invalid();
        }
      }
      return parsed;
    }
    if (!isRecord(parsed)) throw invalid();
    Object.keys(parsed).forEach(recordId);
    return parsed;
  }

  function normalizeLocal(data) {
    if (!isRecord(data)) throw invalid();
    const normalized = Object.create(null);
    for (const [key, value] of Object.entries(data)) {
      if (!/^medstep_[a-zA-Z0-9_]+$/.test(key) || typeof value !== "string") throw invalid();
      if (backupKey(key)) normalized[key] = parseDataset(key, value);
    }
    return normalized;
  }

  function validateStores(stores) {
    if (!isRecord(stores)) throw invalid();
    for (const [name, key] of Object.entries(STORE_KEYS)) {
      const rows = stores[name];
      if (!Array.isArray(rows)) throw invalid();
      const ids = new Set();
      for (const row of rows) {
        if (!isRecord(row) || typeof row[key] !== "string") throw invalid();
        const id = recordId(row[key]);
        if (ids.has(id)) throw invalid();
        ids.add(id);
        if (name === "lecture_chunks") {
          recordId(row.lectureId);
          if (!Number.isInteger(row.pageNumber) || row.pageNumber < 1 ||
              typeof row.text !== "string" || typeof row.normalized !== "string" ||
              !Array.isArray(row.tokens) || row.tokens.some(token => typeof token !== "string")) throw invalid();
        }
        if (name === "lecture_meta" && (!Number.isInteger(row.pageCount) || row.pageCount < 1 ||
            !Number.isInteger(row.chunkCount) || row.chunkCount < 0)) throw invalid();
        if (name === "chat_conversations" && (!Array.isArray(row.messages) ||
            row.messages.some(message => !["user", "assistant"].includes(message?.role) || typeof message.text !== "string"))) throw invalid();
      }
    }
  }

  async function hash(bytes) {
    return new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  }

  async function fileHashes(blob) {
    const hashes = [];
    for (let offset = 0; offset < blob.size; offset += HASH_BLOCK_BYTES) {
      const digest = await hash(await blob.slice(offset, offset + HASH_BLOCK_BYTES).arrayBuffer());
      hashes.push(Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join(""));
    }
    return hashes;
  }

  async function encodeArchive(data, stores) {
    normalizeLocal(data);
    validateStores(stores);
    const files = [];
    const sources = [];
    let offset = 0;
    for (const { blob, ...source } of stores.lecture_sources) {
      if (!(blob instanceof Blob)) throw invalid();
      sources.push({ ...source, offset, byteLength: blob.size, hashes: await fileHashes(blob) });
      files.push(blob);
      offset += blob.size;
    }
    const manifest = encoder.encode(JSON.stringify({
      app: "MedStep", backupVersion: 2, exportedAt: new Date().toISOString(),
      data, stores: { ...stores, lecture_sources: sources }
    }));
    if (manifest.byteLength > MAX_METADATA_BYTES) throw new Error("بيانات الفهرس أكبر من حد النسخة الحالية؛ الملفات الأصلية لم تتغيّر.");
    const header = new Uint8Array(HEADER_SIZE);
    header.set(encoder.encode(SIGNATURE));
    new DataView(header.buffer).setUint32(8, manifest.byteLength, true);
    header.set(await hash(manifest), 12);
    return new Blob([header, manifest, ...files], { type: "application/octet-stream" });
  }

  async function readArchive(file) {
    const header = new Uint8Array(await file.slice(0, HEADER_SIZE).arrayBuffer());
    const magic = new TextDecoder().decode(header.subarray(0, 8));
    if (magic !== SIGNATURE) {
      if (file.size > MAX_METADATA_BYTES) throw invalid();
      const legacy = JSON.parse(await file.text());
      if (legacy?.app !== "MedStep" || legacy.backupVersion !== 1) throw invalid();
      return {
        version: 1, exportedAt: legacy.exportedAt,
        local: normalizeLocal(legacy.data),
        stores: Object.fromEntries(Object.keys(STORE_KEYS).map(name => [name, []]))
      };
    }
    if (header.byteLength !== HEADER_SIZE) throw invalid();
    const length = new DataView(header.buffer).getUint32(8, true);
    const dataStart = HEADER_SIZE + length;
    if (!length || length > MAX_METADATA_BYTES || dataStart > file.size) throw invalid();
    const bytes = await file.slice(HEADER_SIZE, dataStart).arrayBuffer();
    if (!(await hash(bytes)).every((byte, i) => byte === header[12 + i])) throw invalid();
    const manifest = JSON.parse(decoder.decode(bytes));
    if (manifest?.app !== "MedStep" || manifest.backupVersion !== 2) throw invalid();
    const local = normalizeLocal(manifest.data);
    validateStores(manifest.stores);
    let offset = 0;
    const sources = [];
    for (const { offset: start, byteLength, hashes, ...meta } of manifest.stores.lecture_sources) {
      if (start !== offset || !Number.isSafeInteger(byteLength) || byteLength < 0 ||
          byteLength > file.size - dataStart - offset || !Array.isArray(hashes)) throw invalid();
      const blob = file.slice(dataStart + offset, dataStart + offset + byteLength, meta.type || "");
      const actual = await fileHashes(blob);
      if (actual.length !== hashes.length || !actual.every((hashValue, i) => hashValue === hashes[i])) {
        throw new Error("فشل التحقق من أحد الملفات داخل النسخة. لم تتم الاستعادة.");
      }
      sources.push({ ...meta, size: byteLength, blob });
      offset += byteLength;
    }
    if (dataStart + offset !== file.size) throw invalid();
    return {
      version: 2, exportedAt: manifest.exportedAt, local,
      stores: { ...manifest.stores, lecture_sources: sources }
    };
  }

  function itemKey(item) {
    return item.id == null ? "value:" + JSON.stringify(item) : "id:" + String(item.id);
  }

  function buildPlan(backup, existing, storage) {
    const local = [];
    const conflicts = new Set();
    const skipped = { local: 0, files: 0, indexes: 0, chats: 0 };
    const lectureData = storage.getItem("medstep_lectures");
    const currentLectures = new Map((lectureData === null ? [] : parseDataset("medstep_lectures", lectureData))
      .map(lecture => [String(lecture.id), lecture]));
    for (const lecture of backup.local.medstep_lectures || []) {
      const id = String(lecture.id);
      if (currentLectures.has(id) && JSON.stringify(currentLectures.get(id)) !== JSON.stringify(lecture)) conflicts.add(id);
    }

    const subjectRegistry = window.MedStepSubjects;
    if (subjectRegistry) {
      const key = subjectRegistry.key;
      const current = subjectRegistry.fromStorage(name => storage.getItem(name));
      const imported = subjectRegistry.fromStorage(name => backup.local[name]);
      const merged = new Map(current);
      for (const [id, label] of imported) {
        if (!current.has(id)) merged.set(id, label);
        else if (current.get(id) !== label) skipped.local++;
      }
      if (merged.size > current.size) {
        local.push({ key, previous: storage.getItem(key), next: JSON.stringify([...merged]) });
      }
    }

    for (const [key, imported] of Object.entries(backup.local)) {
      if (key === subjectRegistry?.key) continue;
      let value = imported;
      if (MAP_KEYS.has(key)) {
        value = Object.fromEntries(Object.entries(imported).filter(([id]) => {
          if (!conflicts.has(id)) return true;
          skipped.local++;
          return false;
        }));
      } else if (LIST_KEYS.has(key) && key !== "medstep_lectures") {
        value = imported.filter(item => {
          const links = [item.lectureId];
          if (Array.isArray(item.lectureIds)) links.push(...item.lectureIds);
          if (Array.isArray(item.tasks)) links.push(...item.tasks.map(task => task?.lectureId));
          if (!links.some(id => conflicts.has(String(id)))) return true;
          skipped.local++;
          return false;
        });
      }
      const previous = storage.getItem(key);
      if (previous === null) {
        local.push({ key, previous, next: typeof value === "string" ? value : JSON.stringify(value) });
      } else if (LIST_KEYS.has(key)) {
        const current = parseDataset(key, previous);
        const currentItems = new Map(current.map(item => [itemKey(item), item]));
        const additions = value.filter(item => {
          const present = currentItems.get(itemKey(item));
          if (!present) return true;
          if (JSON.stringify(present) !== JSON.stringify(item)) {
            skipped.local++;
          }
          return false;
        });
        if (additions.length) {
          const merged = current.concat(additions);
          if (key === "medstep_lecture_quiz_results") {
            merged.sort((a, b) => (Date.parse(b.completedAt) || 0) - (Date.parse(a.completedAt) || 0));
          }
          local.push({ key, previous, next: JSON.stringify(merged) });
        }
      } else if (MAP_KEYS.has(key)) {
        const current = parseDataset(key, previous);
        const additions = Object.entries(value).filter(([id, entry]) => {
          if (!Object.hasOwn(current, id)) return true;
          if (JSON.stringify(current[id]) !== JSON.stringify(entry)) skipped.local++;
          return false;
        });
        if (additions.length) local.push({ key, previous, next: JSON.stringify({ ...current, ...Object.fromEntries(additions) }) });
      } else if (previous !== value) {
        skipped.local++;
      }
    }
    const files = new Set(existing.lecture_sources.map(row => row.lectureId));
    const indexes = new Set([...existing.lecture_meta, ...existing.lecture_chunks].map(row => row.lectureId));
    const preserveIndexes = new Set([...indexes, ...conflicts, ...files]);
    const incomingIndexIds = new Set([...backup.stores.lecture_meta, ...backup.stores.lecture_chunks].map(row => row.lectureId));
    skipped.indexes = Array.from(incomingIndexIds).filter(id => preserveIndexes.has(id)).length;
    const chats = new Set(existing.chat_conversations.map(row => row.conversationId));
    return {
      local, skipped,
      stores: {
        lecture_sources: backup.stores.lecture_sources.filter(row => {
          if (!files.has(row.lectureId) && !conflicts.has(row.lectureId) && !indexes.has(row.lectureId)) return true;
          skipped.files++;
          return false;
        }),
        lecture_meta: backup.stores.lecture_meta.filter(row => !preserveIndexes.has(row.lectureId)),
        lecture_chunks: backup.stores.lecture_chunks.filter(row => !preserveIndexes.has(row.lectureId)),
        chat_conversations: backup.stores.chat_conversations.filter(row => {
          if (!chats.has(row.conversationId) && !conflicts.has(row.conversationId)) return true;
          skipped.chats++;
          return false;
        })
      }
    };
  }

  function applyLocal(changes, storage) {
    const written = [];
    const rollback = () => {
      for (const { key, previous, next } of written.slice().reverse()) {
        if (storage.getItem(key) !== next) continue;
        if (previous === null) storage.removeItem(key);
        else storage.setItem(key, previous);
      }
    };
    try {
      for (const change of changes) {
        if (storage.getItem(change.key) !== change.previous) {
          throw new Error("تغيّرت البيانات أثناء الاستعادة. أغلق علامات MedStep الأخرى ثم أعد المحاولة.");
        }
        storage.setItem(change.key, change.next);
        written.push(change);
      }
    } catch (error) {
      rollback();
      throw error;
    }
    return rollback;
  }

  function previewMessage(backup, plan) {
    const date = new Date(backup.exportedAt);
    const lines = [];
    if (Number.isFinite(date.getTime())) lines.push("تاريخ النسخة: " + date.toLocaleString("ar"));
    lines.push(
      "البطاقات في النسخة: " + (backup.local.medstep_cards?.length || 0),
      "ملفات المحاضرات التي ستُضاف: " + plan.stores.lecture_sources.length,
      "محادثات نُوى التي ستُضاف: " + plan.stores.chat_conversations.length,
      "مجموعات البيانات المحلية التي ستتلقى إضافات: " + plan.local.length,
      "السجلات أو التعارضات التي تم تجاوزها: " + Object.values(plan.skipped).reduce((sum, count) => sum + count, 0)
    );
    if (backup.version === 1) lines.push("هذه نسخة JSON قديمة. لا تحتوي ملفات IndexedDB أو محادثات نُوى كمرفقات.");
    lines.push("ستبقى بيانات هذا الجهاز، وتُضاف السجلات الجديدة فقط.");
    return lines.join("\n");
  }

  function planSignature(plan) {
    return JSON.stringify({
      local: plan.local,
      skipped: plan.skipped,
      indexes: Object.entries(plan.stores).map(([name, rows]) => [name, rows.map(row => row[STORE_KEYS[name]])])
    });
  }

  function setStatus(message) {
    const status = document.getElementById("medstepBackupStatus");
    if (status) status.textContent = message;
  }

  function setBusy(busy) {
    operating = busy;
    for (const id of ["medstepBackupExport", "medstepBackupChoose", "medstepBackupImport"]) {
      const button = document.getElementById(id);
      if (button) button.disabled = busy;
    }
  }

  function studyRecords(local) {
    const registry = window.MedStepSubjects;
    const entries = registry?.fromStorage(key => local[key]);
    const portable = items => (items ?? []).map(item => entries?.has(item.subject)
      ? { ...item, subject: registry.resolve(item.subject, entries) } : item);
    return {
      cards: portable(local.medstep_cards),
      lectureNotes: local.medstep_pdf_reader_data ?? {},
      quizzes: portable(local.medstep_manual_quizzes),
      results: portable(local.medstep_lecture_quiz_results),
      smartPlans: portable(local.medstep_smart_planner_v1),
      legacyTasks: portable(local.medstep_study_plan),
      lectureSteps: local.medstep_lecture_steps ?? {},
      lectureSummaries: local.medstep_lecture_summaries ?? {},
      lectures: portable(local.medstep_lectures).map(({ id, name, subject }) => ({ id: String(id), name, subject }))
    };
  }

  window.MedStepBackupFile = Object.freeze({
    async readStudyRecords(file) {
      const { local } = await readArchive(file);
      return studyRecords(local);
    },
    readDeviceStudyRecords() {
      // An unrelated damaged setting or cached AI result must not block the
      // migration of intact lecture files and study records.
      const local = Object.create(null);
      let unreadable = 0;
      for (const key of ["medstep_lectures", "medstep_cards", "medstep_pdf_reader_data",
        "medstep_manual_quizzes", "medstep_lecture_quiz_results", "medstep_smart_planner_v1",
        "medstep_study_plan", "medstep_lecture_steps", "medstep_lecture_summaries"]) {
        const raw = localStorage.getItem(key);
        if (raw === null) continue;
        try { local[key] = parseDataset(key, raw); }
        catch {
          // Keep valid records from a partially corrupt list without altering
          // the original copy stored on this device.
          try {
            const parsed = JSON.parse(raw);
            if (!Array.isArray(parsed) || !LIST_KEYS.has(key)) { unreadable++; continue; }
            local[key] = parsed.flatMap(item => {
              try { return parseDataset(key, JSON.stringify([item])); }
              catch { unreadable++; return []; }
            });
          } catch { unreadable++; }
        }
      }
      // Retain the subject catalog backing fields without parsing unrelated caches.
      for (const [key, value] of Object.entries(snapshotLocal(localStorage))) {
        if (key.startsWith("medstep_subject")) local[key] = value;
      }
      return { ...studyRecords(local), unreadable };
    },
    async readDeviceLecturePdf(id) {
      const stored = await window.MedStepAIEngine?.getLectureSource(id);
      if (stored?.blob) return stored.blob;
      const local = localStorage.getItem("medstep_lectures");
      let old;
      try { old = local && JSON.parse(local).find(item => String(item?.id) === id); } catch {}
      const prefix = /^data:application\/pdf;base64,/i.exec(old?.dataUrl || "");
      if (!prefix) return null;
      const decoded = atob(old.dataUrl.slice(prefix[0].length));
      const bytes = new Uint8Array(decoded.length);
      for (let index = 0; index < bytes.length; index++) bytes[index] = decoded.charCodeAt(index);
      return new Blob([bytes], { type: "application/pdf" });
    }
  });

  window.exportFullMedStepBackup = async function () {
    if (operating) return;
    setBusy(true);
    setStatus("جارٍ جمع البيانات والتحقق من ملفات المحاضرات…");
    try {
      await Promise.allSettled(Array.from(medStepAIConversationSaveQueues.values()));
      const local = snapshotLocal(localStorage);
      const stores = await window.MedStepAIEngine.readBackupStores();
      const archive = await encodeArchive(local, stores);
      const url = URL.createObjectURL(archive);
      const link = document.createElement("a");
      link.href = url;
      link.download = "medstep-backup-" + new Date().toISOString().slice(0, 10) + ".medstep";
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      setStatus("تم تجهيز النسخة مع الملفات المحفوظة ومحادثات نُوى. احتفظ بها في مكان خاص.");
    } catch (error) {
      setStatus(error?.message || "تعذّر تجهيز النسخة الاحتياطية.");
    } finally {
      setBusy(false);
    }
  };

  window.importFullMedStepBackup = async function (event) {
    const input = event.target;
    const file = input?.files?.[0];
    if (!file || operating) return;
    setBusy(true);
    setStatus("جارٍ فحص النسخة والتحقق من سلامة الملفات…");
    try {
      const backup = await readArchive(file);
      const plan = buildPlan(backup, await window.MedStepAIEngine.readBackupStores(), localStorage);
      if (!(await medStepConfirm(previewMessage(backup, plan), "معاينة استعادة نسخة MedStep"))) {
        setStatus("تم إلغاء الاستعادة.");
        return;
      }
      const restored = await window.MedStepAIEngine.mergeBackupStores(
        current => {
          const updated = buildPlan(backup, current, localStorage);
          if (planSignature(updated) !== planSignature(plan)) {
            throw new Error("تغيّرت بيانات MedStep بعد المعاينة. أعد اختيار الملف لعرض معاينة محدّثة.");
          }
          return updated;
        },
        changes => applyLocal(changes, localStorage)
      );
      if (!restored.local.length && !Object.values(restored.stores).some(rows => rows.length)) {
        setStatus("السجلات الموجودة في النسخة متوفرة مسبقاً أو تتعارض مع بياناتك الحالية.");
        return;
      }
      setStatus("تمت إضافة البيانات الجديدة. جارٍ تحديث الصفحة…");
      await medStepAlert("تمت الاستعادة مع إبقاء سجلات هذا الجهاز.", "النسخ الاحتياطي");
      window.location.reload();
    } catch (error) {
      if (error?.name === "SyntaxError") setStatus(invalid().message);
      else if (error?.name === "QuotaExceededError") setStatus("مساحة المتصفح غير كافية لإضافة محتويات النسخة.");
      else setStatus(error?.message || "تعذّرت استعادة النسخة الاحتياطية.");
    } finally {
      input.value = "";
      setBusy(false);
    }
  };
})();
