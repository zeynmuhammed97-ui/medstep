/* Stable subject references keep changing labels separate from study records. */
(() => {
  const key = "medstep_subject_catalog";
  const uncategorized = "غير مصنف";
  const reserved = new Set(["الكل", uncategorized]);
  const formerPresets = new Set(["تشريح 1", "تشريح 2", "فيزيولوجيا", "نسج", "كيمياء حيوية", "باثولوجيا", "فارماكولوجيا", "عام"]);
  const clean = value => typeof value === "string" ? value.trim() : "";
  const comparable = value => clean(value).normalize("NFKC").replace(/\s+/g, " ").toLocaleLowerCase("ar");
  const parse = (value, fallback) => {
    try { return JSON.parse(value) ?? fallback; } catch { return fallback; }
  };

  function catalog(value) {
    return new Map(Array.isArray(value) ? value.filter(item => Array.isArray(item) && item.length === 2 &&
      typeof item[0] === "string" && typeof item[1] === "string") : []);
  }

  function resolve(value, entries) {
    const reference = clean(value);
    return (entries.has(reference) ? entries.get(reference) : reference) || uncategorized;
  }

  function legacyCatalog(cardNames, lectureNames, aliases) {
    const entries = new Map();
    for (const names of [cardNames, lectureNames]) {
      if (!Array.isArray(names)) continue;
      for (const raw of names) {
        const name = clean(raw);
        if (name && !formerPresets.has(name) && !reserved.has(name)) entries.set(name, name);
      }
    }
    if (aliases && typeof aliases === "object" && !Array.isArray(aliases)) {
      for (const oldName of Object.keys(aliases)) {
        let label = oldName;
        const visited = new Set();
        while (Object.hasOwn(aliases, label) && clean(aliases[label]) && !visited.has(label)) {
          visited.add(label);
          label = clean(aliases[label]);
        }
        if (label !== oldName && !reserved.has(label)) entries.set(oldName, label);
      }
    }
    return entries;
  }

  function fromStorage(read) {
    const saved = read(key);
    if (saved !== null && saved !== undefined) return catalog(parse(saved, []));
    return legacyCatalog(parse(read("medstep_subject_names"), []), parse(read("medstep_lecture_subject_names"), []),
      parse(read("medstep_lecture_subject_aliases"), {}));
  }

  function names(entries, references) {
    return [...new Set([...entries.values(), ...references.map(value => resolve(value, entries))])]
      .filter(name => name && !reserved.has(name)).sort((a, b) => a.localeCompare(b, "ar"));
  }

  function reference(name, entries) {
    if (!name || reserved.has(name)) return "";
    for (const [id, label] of entries) if (label === name) return id;
    // A free-text field can reuse the displayed spelling after an older subject was removed.
    return entries.has(name) ? "" : name;
  }

  function change(entries, { from, to, id, references }) {
    const labels = names(entries, references);
    if (from && !labels.includes(from)) throw new Error("تغيّرت المادة. افتح القائمة مجدداً.");
    if (to && (to.length > 60 || reserved.has(to) || to === "غير مصنّف")) throw new Error("اكتب اسم مادة مختلفاً من 60 حرفاً أو أقل.");
    if (to && labels.some(label => label !== from && comparable(label) === comparable(to))) throw new Error("في مادة بهالاسم بالفعل.");

    const next = new Map(entries);
    if (!from) next.set(id, to);
    else {
      for (const reference of new Set([...entries.keys(), ...references])) {
        if (reference && resolve(reference, entries) === from) next.set(reference, to);
      }
    }
    return [...next];
  }

  window.MedStepSubjects = { key, catalog, resolve, fromStorage, names, reference, change, uncategorized };
})();
