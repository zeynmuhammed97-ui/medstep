/* MedStep AI local lecture index and retrieval engine.
   No external AI APIs, paid services, analytics, or network requests. */
(function () {
  "use strict";

  const DB_NAME = "medstep_ai_local";
  const DB_VERSION = 1;
  const CHUNK_STORE = "lecture_chunks";
  const META_STORE = "lecture_meta";
  const MAX_CHUNK_CHARS = 1100;
  const CHUNK_OVERLAP = 140;

  let dbPromise = null;

  const STOP_WORDS = new Set([
    "من", "في", "على", "الى", "إلى", "عن", "مع", "هذا", "هذه", "ذلك",
    "تلك", "هو", "هي", "هم", "هن", "كان", "كانت", "يكون", "تكون",
    "ما", "ماذا", "متى", "اين", "أين", "كيف", "هل", "لم", "لن", "لا",
    "ثم", "او", "أو", "و", "ف", "ب", "ل", "الذي", "التي", "الذين",
    "اللاتي", "كل", "بعض", "أي", "اي", "كما", "قد", "بعد", "قبل",
    "بين", "عند", "حتى", "اذا", "إذا", "أن", "إن", "ان", "there",
    "where", "when", "what", "which", "with", "from", "into", "that",
    "this", "are", "was", "were", "the", "and", "for", "has", "have"
  ]);

  function normalizeText(value) {
    return String(value || "")
      .toLocaleLowerCase("ar")
      .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
      .replace(/[أإآٱ]/g, "ا")
      .replace(/[ىئ]/g, "ي")
      .replace(/ة/g, "ه")
      .replace(/[^\p{L}\p{N}\s]/gu, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function tokenize(value) {
    return normalizeText(value)
      .split(" ")
      .filter(function (word) {
        return word.length > 1 && !STOP_WORDS.has(word);
      });
  }

  function openDatabase() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      if (!("indexedDB" in window)) {
        reject(new Error("هذا المتصفح لا يدعم التخزين المحلي المطلوب."));
        return;
      }
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = function () {
        const database = request.result;
        if (!database.objectStoreNames.contains(CHUNK_STORE)) {
          const chunks = database.createObjectStore(CHUNK_STORE, { keyPath: "id" });
          chunks.createIndex("lectureId", "lectureId", { unique: false });
          chunks.createIndex("lecturePage", ["lectureId", "pageNumber"], { unique: false });
        }
        if (!database.objectStoreNames.contains(META_STORE)) {
          database.createObjectStore(META_STORE, { keyPath: "lectureId" });
        }
      };
      request.onsuccess = function () {
        const database = request.result;
        database.onversionchange = function () {
          database.close();
          dbPromise = null;
        };
        resolve(database);
      };
      request.onerror = function () {
        reject(request.error || new Error("تعذّر فتح قاعدة بيانات الفهرسة."));
      };
      request.onblocked = function () {
        reject(new Error("أغلق علامات MedStep الأخرى ثم أعد المحاولة."));
      };
    });
    return dbPromise;
  }

  function transactionDone(transaction) {
    return new Promise(function (resolve, reject) {
      transaction.oncomplete = function () { resolve(); };
      transaction.onerror = function () {
        reject(transaction.error || new Error("تعذّر حفظ الفهرس."));
      };
      transaction.onabort = function () {
        reject(transaction.error || new Error("تم إلغاء حفظ الفهرس."));
      };
    });
  }

  function readDataUrl(dataUrl) {
    const comma = String(dataUrl).indexOf(",");
    if (comma < 0) throw new Error("صيغة الملف المحفوظ غير صالحة.");
    const header = String(dataUrl).slice(0, comma);
    const payload = String(dataUrl).slice(comma + 1);
    if (/;base64/i.test(header)) {
      const binary = atob(payload);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      return bytes;
    }
    return new TextEncoder().encode(decodeURIComponent(payload));
  }

  async function toPdfBytes(source) {
    if (source instanceof ArrayBuffer) return new Uint8Array(source);
    if (source instanceof Uint8Array) return source;
    if (typeof source === "string" && source.startsWith("data:")) return readDataUrl(source);
    if (source && typeof source.arrayBuffer === "function") {
      return new Uint8Array(await source.arrayBuffer());
    }
    if (typeof source === "string" && source.startsWith("blob:")) {
      const response = await fetch(source);
      if (!response.ok) throw new Error("تعذّر الوصول إلى ملف المحاضرة الحالي. أعد اختياره من جهازك.");
      return new Uint8Array(await response.arrayBuffer());
    }
    throw new Error("لم يتم توفير ملف PDF صالح للفهرسة.");
  }

  function extractPageText(items) {
    const positioned = (items || [])
      .filter(function (item) {
        return item && typeof item.str === "string" && item.str.trim();
      })
      .map(function (item, index) {
        return {
          text: item.str,
          x: Number(item.transform && item.transform[4]) || 0,
          y: Number(item.transform && item.transform[5]) || 0,
          width: Math.abs(Number(item.width)) || 0,
          height: Math.abs(Number(item.transform && item.transform[3])) || Number(item.height) || 10,
          dir: item.dir === "rtl" ? "rtl" : "ltr",
          index: index
        };
      });

    const lines = [];
    positioned.forEach(function (item) {
      const tolerance = Math.max(1.5, Math.min(4, item.height * 0.24));
      let line = lines.find(function (candidate) {
        return Math.abs(candidate.y - item.y) <= tolerance;
      });
      if (!line) {
        line = { y: item.y, items: [] };
        lines.push(line);
      }
      line.items.push(item);
      line.y = line.items.reduce(function (sum, part) { return sum + part.y; }, 0) / line.items.length;
    });

    lines.sort(function (a, b) { return b.y - a.y; });
    const renderedLines = lines.map(function (line) {
      // Preserve PDF.js run order. Keep Arabic runs intact, while using
      // geometry only to restore missing separators between complete items.
      const ordered = line.items.slice().sort(function (a, b) { return a.index - b.index; });
      let output = "";
      let previous = null;

      ordered.forEach(function (item) {
        const part = item.text;
        if (!part) return;
        if (!previous) {
          output = part;
          previous = item;
          return;
        }

        const leftChar = output.slice(-1);
        const rightChar = part.charAt(0);
        const hasBoundarySpace = /\s$/.test(output) || /^\s/.test(part);
        const trimmedPart = part.trim();
        const punctuationOnly = /^[،؛.!?:)\]}»]+$/.test(trimmedPart);
        let needsSpace = false;

        if (!hasBoundarySpace && leftChar && rightChar) {
          const leftIsWord = /[\p{L}\p{N}]$/u.test(leftChar);
          const rightIsWord = /^[\p{L}\p{N}]/u.test(rightChar);
          const threshold = Math.max(1.2, Math.min(3.5, Math.max(previous.height, item.height) * 0.22));

          if (/[:：]$/.test(output) && rightIsWord) {
            needsSpace = true;
          } else if (!punctuationOnly && previous.dir === "ltr" && item.dir === "ltr") {
            const gap = item.x - (previous.x + previous.width);
            needsSpace = leftIsWord && rightIsWord && Math.abs(gap) > threshold;
          } else if (!punctuationOnly && previous.dir === "rtl" && item.dir === "rtl") {
            const gap = previous.x - (item.x + item.width);
            needsSpace = leftIsWord && rightIsWord && Math.abs(gap) > threshold;
          } else if (!punctuationOnly) {
            // Mixed Arabic/Latin boundaries, numbers, percentages and brackets.
            needsSpace =
              (leftIsWord && rightIsWord) ||
              (leftIsWord && /^[([{«]/.test(rightChar)) ||
              (/%|٪/.test(leftChar) && rightIsWord) ||
              (/:$/.test(output) && rightIsWord) ||
              (/[+−=]$/.test(output) && rightIsWord);
          }
        }

        output += (needsSpace ? " " : "") + part;
        previous = item;
      });

      return {
        text: output
          .replace(/[ \t]+/g, " ")
          .replace(/([،؛])(?=[\p{L}\p{N}])/gu, "$1 ")
          .trim(),
        y: line.y,
        height: line.items.reduce(function (max, item) { return Math.max(max, item.height); }, 0) || 10
      };
    }).filter(function (line) { return Boolean(line.text); });

    let result = "";
    renderedLines.forEach(function (line, index) {
      if (index > 0) {
        const previous = renderedLines[index - 1];
        const verticalGap = previous.y - line.y;
        result += verticalGap > Math.max(previous.height, line.height) * 1.05 ? "\n\n" : "\n";
      }
      result += line.text;
    });
    return result.trim();
  }

  function splitIntoChunks(text, lectureId, pageNumber) {
    const source = String(text || "").trim();
    if (!source) return [];
    const paragraphs = source.split(/\n{2,}/).map(function (part) {
      return part.replace(/\s+/g, " ").trim();
    }).filter(Boolean);
    const units = paragraphs.length ? paragraphs : [source.replace(/\s+/g, " ").trim()];
    const chunks = [];
    let current = "";

    function pushCurrent() {
      const value = current.trim();
      if (!value) return;
      chunks.push({
        id: String(lectureId) + ":" + pageNumber + ":" + chunks.length,
        lectureId: String(lectureId),
        pageNumber: pageNumber,
        text: value,
        normalized: normalizeText(value),
        tokens: tokenize(value),
        length: tokenize(value).length
      });
      current = "";
    }

    units.forEach(function (unit) {
      if (unit.length > MAX_CHUNK_CHARS) {
        if (current) pushCurrent();
        let offset = 0;
        while (offset < unit.length) {
          const end = Math.min(unit.length, offset + MAX_CHUNK_CHARS);
          const part = unit.slice(offset, end).trim();
          if (part) {
            chunks.push({
              id: String(lectureId) + ":" + pageNumber + ":" + chunks.length,
              lectureId: String(lectureId),
              pageNumber: pageNumber,
              text: part,
              normalized: normalizeText(part),
              tokens: tokenize(part),
              length: tokenize(part).length
            });
          }
          if (end >= unit.length) break;
          offset = Math.max(offset + 1, end - CHUNK_OVERLAP);
        }
        return;
      }
      if (current && current.length + unit.length + 2 > MAX_CHUNK_CHARS) pushCurrent();
      current = current ? current + "\n\n" + unit : unit;
    });
    if (current) pushCurrent();
    return chunks;
  }

  async function indexPdf(lectureId, source, metadata) {
    const id = String(lectureId || "").trim();
    if (!id) throw new Error("معرّف المحاضرة غير صالح.");
    if (!window.pdfjsLib) throw new Error("مكتبة PDF غير جاهزة. أعد تحميل الصفحة وحاول مجدداً.");

    const bytes = await toPdfBytes(source);
    const loadingTask = window.pdfjsLib.getDocument({ data: bytes });
    const pdf = await loadingTask.promise;
    const pageCount = pdf.numPages;
    const allChunks = [];
    let extractedCharacters = 0;

    try {
      for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
        const page = await pdf.getPage(pageNumber);
        const content = await page.getTextContent();
        const layout = window.MedStepAILayoutEngine && window.MedStepAILayoutEngine.extractPageLayout
          ? window.MedStepAILayoutEngine.extractPageLayout(
              content.items,
              content.styles,
              page.getViewport({ scale: 1 }).width
            )
          : null;
        const pageText = layout && layout.text ? layout.text : extractPageText(content.items);
        extractedCharacters += pageText.length;
        allChunks.push.apply(allChunks, splitIntoChunks(pageText, id, pageNumber));
        if (page.cleanup) page.cleanup();
      }
    } finally {
      try { await pdf.destroy(); } catch (error) {}
    }

    if (!extractedCharacters) {
      throw new Error("لم يُعثر على نص قابل للاستخراج. قد تكون المحاضرة صوراً ممسوحة ضوئياً، ولا يدعم الإصدار الحالي OCR.");
    }

    const database = await openDatabase();
    const transaction = database.transaction([CHUNK_STORE, META_STORE], "readwrite");
    const chunkStore = transaction.objectStore(CHUNK_STORE);
    const metaStore = transaction.objectStore(META_STORE);
    const existingRequest = chunkStore.index("lectureId").openCursor(IDBKeyRange.only(id));

    existingRequest.onsuccess = function () {
      const cursor = existingRequest.result;
      if (cursor) {
        cursor.delete();
        cursor.continue();
      } else {
        allChunks.forEach(function (chunk) { chunkStore.put(chunk); });
        metaStore.put({
          lectureId: id,
          name: String((metadata && metadata.name) || ""),
          subject: String((metadata && metadata.subject) || ""),
          pageCount: pdf.numPages,
          chunkCount: allChunks.length,
          characterCount: extractedCharacters,
          sourceName: String((metadata && metadata.sourceName) || ""),
          sourceSize: bytes.byteLength,
          indexedAt: new Date().toISOString(),
          engineVersion: 37
        });
      }
    };

    await transactionDone(transaction);
    return {
      lectureId: id,
      pageCount: pageCount,
      chunkCount: allChunks.length,
      characterCount: extractedCharacters,
      indexedAt: new Date().toISOString()
    };
  }

  async function getLectureStatus(lectureId) {
    const database = await openDatabase();
    return new Promise(function (resolve, reject) {
      const transaction = database.transaction(META_STORE, "readonly");
      const request = transaction.objectStore(META_STORE).get(String(lectureId));
      request.onsuccess = function () { resolve(request.result || null); };
      request.onerror = function () { reject(request.error || new Error("تعذّر قراءة حالة الفهرسة.")); };
    });
  }

  async function getIndexedLectureIds() {
    const database = await openDatabase();
    return new Promise(function (resolve, reject) {
      const transaction = database.transaction(META_STORE, "readonly");
      const request = transaction.objectStore(META_STORE).getAll();
      request.onsuccess = function () {
        resolve((request.result || []).map(function (item) { return item.lectureId; }));
      };
      request.onerror = function () { reject(request.error || new Error("تعذّر قراءة قائمة المحاضرات المفهرسة.")); };
    });
  }

  async function deleteLectureIndex(lectureId) {
    const id = String(lectureId);
    const database = await openDatabase();
    const transaction = database.transaction([CHUNK_STORE, META_STORE], "readwrite");
    const chunkStore = transaction.objectStore(CHUNK_STORE);
    const request = chunkStore.index("lectureId").openCursor(IDBKeyRange.only(id));
    request.onsuccess = function () {
      const cursor = request.result;
      if (cursor) {
        cursor.delete();
        cursor.continue();
      }
    };
    transaction.objectStore(META_STORE).delete(id);
    await transactionDone(transaction);
    return true;
  }

  function mergeChunkSequence(chunks) {
    let output = "";
    chunks.forEach(function (chunk) {
      const next = String(chunk.text || "").trim();
      if (!next) return;
      if (!output) {
        output = next;
        return;
      }

      // Long chunks created from a single oversized paragraph overlap by
      // CHUNK_OVERLAP characters. Remove only a strong exact overlap; otherwise
      // preserve the source text rather than risk deleting meaningful content.
      const maxOverlap = Math.min(CHUNK_OVERLAP, output.length, next.length);
      let overlap = 0;
      for (let size = maxOverlap; size >= 24; size--) {
        if (output.slice(-size) === next.slice(0, size)) {
          overlap = size;
          break;
        }
      }
      const remainder = next.slice(overlap).trim();
      if (!remainder) return;
      if (overlap > 0) {
        const previousChar = output.slice(-1);
        const nextChar = remainder.charAt(0);
        const needsSpace = previousChar && nextChar &&
          !/\s/.test(previousChar) && !/\s/.test(nextChar) &&
          !/[،؛:.(\[{«]$/.test(previousChar) &&
          !/^[،؛:.)\]}»]/.test(nextChar);
        output += (needsSpace ? " " : "") + remainder;
      } else {
        output += "\n\n" + remainder;
      }
    });
    return output.trim();
  }

  async function getLectureContent(lectureId) {
    const id = String(lectureId || "").trim();
    if (!id) throw new Error("معرّف المحاضرة غير صالح.");
    const database = await openDatabase();

    const result = await new Promise(function (resolve, reject) {
      const transaction = database.transaction([CHUNK_STORE, META_STORE], "readonly");
      const chunkRequest = transaction.objectStore(CHUNK_STORE)
        .index("lectureId").getAll(IDBKeyRange.only(id));
      const metaRequest = transaction.objectStore(META_STORE).get(id);
      let chunks;
      let metadata;
      let chunksReady = false;
      let metadataReady = false;

      function finishIfReady() {
        if (!chunksReady || !metadataReady) return;
        const pageCount = Number(metadata && metadata.pageCount) || 0;
        const byPage = new Map();
        (chunks || []).forEach(function (chunk) {
          const page = Number(chunk.pageNumber) || 1;
          if (!byPage.has(page)) byPage.set(page, []);
          byPage.get(page).push(chunk);
        });

        const pages = [];
        for (let pageNumber = 1; pageNumber <= pageCount; pageNumber++) {
          const pageChunks = (byPage.get(pageNumber) || []).slice().sort(function (a, b) {
            const aIndex = Number(String(a.id || "").split(":").pop()) || 0;
            const bIndex = Number(String(b.id || "").split(":").pop()) || 0;
            return aIndex - bIndex;
          });
          pages.push({
            pageNumber: pageNumber,
            text: mergeChunkSequence(pageChunks),
            chunkCount: pageChunks.length
          });
        }

        const fullText = pages.map(function (page) {
          return "— الصفحة " + page.pageNumber + " —\n" + (page.text || "");
        }).join("\n\n");

        resolve({
          lectureId: id,
          name: String((metadata && metadata.name) || ""),
          subject: String((metadata && metadata.subject) || ""),
          pageCount: pageCount,
          chunkCount: (chunks || []).length,
          characterCount: fullText.length,
          pages: pages,
          text: fullText
        });
      }

      chunkRequest.onsuccess = function () {
        chunks = chunkRequest.result || [];
        chunksReady = true;
        finishIfReady();
      };
      metaRequest.onsuccess = function () {
        metadata = metaRequest.result || null;
        metadataReady = true;
        finishIfReady();
      };
      chunkRequest.onerror = function () {
        reject(chunkRequest.error || new Error("تعذّر قراءة مقاطع المحاضرة."));
      };
      metaRequest.onerror = function () {
        reject(metaRequest.error || new Error("تعذّر قراءة بيانات المحاضرة."));
      };
      transaction.onerror = function () {
        reject(transaction.error || new Error("تعذّر استرجاع المحاضرة كاملة."));
      };
    });

    if (!result.pageCount || !result.chunkCount) {
      throw new Error("لا توجد محاضرة مفهرسة بهذا المعرّف. افهرس المحاضرة أولاً.");
    }
    return result;
  }

  function organizeText(sourceText) {
    const source = String(sourceText || "").replace(/\r/g, "").replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, "").replace(/(\d)\s*[،,]\s*(\d+)\s*%/g, "$1.$2%").replace(/(\d+)\.(?=%)/g, "$1").replace(/^\s*[•●▪◦✓✔➢➤❖◆►]+\s*$/gm, "").trim();
    if (!source) return { text: "", pageCount: 0, headingCount: 0, bulletCount: 0, paragraphCount: 0 };

    const pagePattern = /(?:^|\n)\s*[—–-]\s*الصفحة\s+(\d+)\s*[—–-]\s*(?:\n|$)/g;
    const pageStarts = [];
    let pageMatch;
    while ((pageMatch = pagePattern.exec(source)) !== null) {
      pageStarts.push({ number: Number(pageMatch[1]), start: pageMatch.index, bodyStart: pagePattern.lastIndex });
    }

    const pages = pageStarts.length
      ? pageStarts.map(function (entry, index) {
          return {
            pageNumber: entry.number,
            text: source.slice(entry.bodyStart, index + 1 < pageStarts.length ? pageStarts[index + 1].start : source.length).trim()
          };
        })
      : [{ pageNumber: 0, text: source }];

    // Join a sentence split by a page boundary when the previous page
    // clearly ends with a connecting word. Keep the next page marker for
    // the remaining content on that page.
    for (let pageIndex = 0; pageIndex < pages.length - 1; pageIndex++) {
      const previousPage = pages[pageIndex];
      const nextPage = pages[pageIndex + 1];
      const previousParts = previousPage.text.split(/\n{2,}/).map(function (part) { return part.trim(); }).filter(Boolean);
      const nextParts = nextPage.text.split(/\n{2,}/).map(function (part) { return part.trim(); }).filter(Boolean);
      if (!previousParts.length || !nextParts.length) continue;
      const lastPart = previousParts[previousParts.length - 1];
      let firstPart = nextParts[0];
      const lastPartNormalized = lastPart
        .replace(/[\p{Cf}\u200B-\u200D\uFEFF\u064B-\u065F\u0670]/gu, "")
        .replace(/[،,؛:]+$/u, "")
        .trim();
      const lastToken = lastPartNormalized.split(/\s+/u).pop() || "";
      const pageConnectors = new Set(["من","في","على","إلى","الى","عن","مع","ب","ل","و","أو","او","أن","إن","الذي","التي","بسبب","نتيجة","حتى","كما","فبعد","وبعد","وعند","فإذا","وإذا","فإن","وبالتالي","فمن","ومن"]);
      const nextLooksLikeHeading = /^(?:(?:I|II|III|IV|V)\\s*[-–—]|[^:]{2,65}\\s*:\\s*[A-Z])/u.test(firstPart);
      const endsWithConnector = (pageConnectors.has(lastToken) || /[,،]\s*$/u.test(lastPart)) &&
        !/[.!؟؛:]$/.test(lastPart) && !nextLooksLikeHeading;
      if (endsWithConnector) {
        if (pageConnectors.has(lastToken) && firstPart.startsWith(lastToken + " ")) {
          firstPart = firstPart.slice(lastToken.length).trimStart();
        }
        previousParts[previousParts.length - 1] = lastPart + " " + firstPart;
        nextParts.shift();
        previousPage.text = previousParts.join("\n\n");
        nextPage.text = nextParts.join("\n\n");
      }
    }

    const headingPattern = /^(?:تعريف|مفهوم|أهمية|اهمية|أسباب|الاسباب|الأسباب|الآلية|الاليه|آلية|الاعراض|الأعراض|أعراض|انواع|أنواع|مراحل|تشخيص|العلاج|علاج|الوقاية|مضاعفات|ملاحظة|مثال|خصائص|وظائف|التركيب|التصنيف|الفرق بين|أولاً|اولا|ثانياً|ثانيا|ثالثاً|ثالثا|رابعاً|رابعا|خامساً|خامسا)\b/i;
    const bulletPattern = /^(?:[•●▪◦✓✔➢➤❖◆►]|[-–—](?=\s*\S)|\d+[.)]\s|[أ-ي][.)]\s)/;
    let headingCount = 0;
    let bulletCount = 0;
    let paragraphCount = 0;
    const renderedPages = [];

    pages.forEach(function (page) {
      const knownHeadingPattern = /(?:فرط\s+الحساسية\s+(?:العاجل|السام\s+للخلايا|بالمعقد\s+المناعي|المتأخر)|التأق|خضاب\s+ليبور|الاضطرابات\s+المشتركة)\s*:\s*(?:Hemoglobin\s+Lepore|Combind\s+Disorders|Allergy\s*&\s*Hypersensitivity|Immediate\s+Reaction\s+Hypersensitivity|Anaphylaxis|Cytotoxic\s+Hypersensitivity|Immune-Complex\s+Hypersensitivity|Delayed\s+Reaction\s+Hypersensitivity)/giu;
      const pageText = page.text.split("\n").filter(function (line, index, lines) {
        if (line.trim() !== "ت") return true;
        for (let previous = index - 1; previous >= 0; previous--) {
          const value = lines[previous].trim();
          if (!value) continue;
          return value !== "ينتج عن";
        }
        return true;
      }).join("\n");
      const rawLines = pageText.split("\n").flatMap(function (sourceLine) {
        let line = sourceLine.replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, "").trim();
        line = line.replace(/^\\#\s*/, "#");
        if (!line) return [""];
        // Remove decorative bullet-only lines and a stray glyph after "ينتج عن".
        if (/^[•●▪◦✓✔➢➤❖◆►]+$/u.test(line)) return [];
        if (line === "ت" && /ينتج\s+عن\s*$/.test(page.text.slice(0, page.text.indexOf(sourceLine)))) return [];
        // Split inline list items and repeated HbS pattern labels even when
        // PDF.js placed several visual lines inside one extracted text line.
        const inlineParts = line
          .split(/(?=(?:فرط\s+الحساسية\s+و?الأرج|فرط\s+الحساسية\s+(?:العاجل|السام\s+للخلايا|بالمعقد\s+المناعي|المتأخر)|التأق|خضاب\s+ليبور|الاضطرابات\s+المشتركة|النمط\s+HbS\s*\/\s*β|توقف\s+إنتاج\s+في\s+السلسلتين|زيادة\s+في\s+إنتاج\s+السلس(?:لة|ة)|تختلف\s+هذه\s+الحالة|يكون\s+الشكل\s+متماثل|الشكل\s+متخالف\s+الأمشاج))/u)
          .map(function (part) { return part.trim(); })
          .filter(Boolean);
        const expanded = [];
        inlineParts.forEach(function (part) {
          const dashParts = part.split(/(?=\s+[-–—]\s*(?:توقف\s+إنتاج|زيادة\s+في\s+إنتاج))/u)
            .map(function (value) { return value.trim(); })
            .filter(Boolean);
          dashParts.forEach(function (dashPart) {
            const cleaned = dashPart.replace(/^[-–—]\s*/, "").replace(/\s*[-–—]\s*$/, "").trim();
            if (cleaned) expanded.push(cleaned);
          });
        });
        return expanded;
      });
      // Join a wrapped English heading even when PDF.js inserted an empty line.
      for (let lineIndex = 1; lineIndex < rawLines.length; lineIndex++) {
        if (!/^Reaction$/i.test(rawLines[lineIndex])) continue;
        let previousIndex = lineIndex - 1;
        while (previousIndex >= 0 && !rawLines[previousIndex].trim()) previousIndex--;
        if (previousIndex >= 0 && /Transfusion\s*$/i.test(rawLines[previousIndex])) {
          rawLines[previousIndex] += " Reaction";
          rawLines.splice(previousIndex + 1, lineIndex - previousIndex);
          lineIndex = previousIndex;
        }
      }

      const blocks = [];
      let current = [];

      function flushCurrent() {
        const value = current.join(" ").replace(/\s+/g, " ").trim();
        if (value) blocks.push({ type: "paragraph", text: value });
        current = [];
      }

      rawLines.forEach(function (line) {
        if (!line) {
          flushCurrent();
          return;
        }
        if (/^(?:تختلف\s+هذه\s+الحالة|يكون\s+الشكل|الشكل\s+متخالف|أما\s+الشكل|يجب\s+أن\s+ننوه|أشيع\s+هذه\s+الاضطرابات|وجود\s+طفرة|من\s+الأمثلة\s+الأخرى)/u.test(line)) {
          flushCurrent();
        }
        const normalizedListLine = line.replace(/[أإآٱ]/g, "ا").replace(/\s+/g, " ").trim();
        if (/^نقل\s+الدم\s+من\s+.*الدرجة\s+.*ولى/u.test(normalizedListLine) ||
            /^نقل\s+الدم\s+الى\s+المرضى\s+المثبطين\s+مناعيا/u.test(normalizedListLine) ||
            /^نقل\s+الدم\s+لمرضى\s+اللمفومات/u.test(normalizedListLine)) {
          flushCurrent();
          blocks.push({ type: "bullet", text: line });
          return;
        }
        if (/^(?:النمط\s+HbS\s*\/\s*β[0+]?|توقف\s+إنتاج\s+في\s+السلسلتين|زيادة\s+في\s+إنتاج\s+السلس(?:لة|ة))/u.test(line)) {
          flushCurrent();
          const bulletText = line;
          blocks.push({ type: "bullet", text: bulletText });
          return;
        }
        if (bulletPattern.test(line)) {
          flushCurrent();
          blocks.push({ type: "bullet", text: line.replace(bulletPattern, "").trim() });
          return;
        }
        const shortLine = line.length <= 78;
        const headingKey = line.replace(/^#\s*/, "").normalize("NFKC")
          .replace(/[\p{Cf}\u200B-\u200D\uFEFF\u064B-\u065F\u0670]/gu, "")
          .replace(/[أإآٱ]/g, "ا").replace(/ـ/g, "").replace(/\s*[:：]\s*/g, ":").replace(/\s+/g, " ").trim();
        const knownMedicalHeadings = [
          "فرط الحساسية العاجل",
          "فرط الحساسية السام للخلايا",
          "فرط الحساسية بالمعقد المناعي",
          "فرط الحساسية المتأخر",
          "فرط الحساسية والارج",
          "التاق",
          "خضاب ليبور",
          "الاضطرابات المشتركة"
        ];
        const transfusionHeadings = [
          "االختالطات المناعية", "الاختلاطات المناعية",
          "االختالطات غير المناعية", "االختاالطات غير المناعية", "الاختلاطات غير المناعية",
          "االختالطات االنتانية", "االختالطات اإلنتانية", "الاختلاطات الإنتانية",
          "االنحالل الحاد", "االنحالل المتأخر", "الانحلال الحاد", "الانحلال المتأخر",
          "االرتكاس الحموي غير االنحاللي", "االرتكاس االليرجائي", "االرتكاس التأقي",
          "األذية الرئوية الحادة المرتبطة بنقل الدم", "االذية الرئوية الحادة المرتبطة بنقل الدم",
          "متالزمة الطعم ضد الثوي", "الفرفرية بعد نقل الدم",
          "زيادة العبء الحجمي", "انخفاض حرارة الجسم", "اضطراب الشوارد", "فرط حمل الحديد",
          "هبوط الضغط", "العدوى الفيروسية", "العدوى الجرثومية",
          "ماذا نقصد بالتمنيع األليلي", "ماذا نقصد بالتمنيع الاليلي"
        ];
        const normalizeHeadingLabel = value => value.normalize("NFKC")
          .replace(/[\p{Cf}\u200B-\u200D\uFEFF\u064B-\u065F\u0670]/gu, "")
          .replace(/[أإآٱ]/g, "ا").replace(/ـ/g, "").replace(/\s*[:：]\s*/g, ":").replace(/\s+/g, " ").trim();
        const matchesHeading = heading => {
          const normalized = normalizeHeadingLabel(heading);
          return headingKey === normalized || headingKey.startsWith(normalized + ":");
        };
        const knownMedicalHeading = knownMedicalHeadings.some(matchesHeading) ||
          transfusionHeadings.some(matchesHeading) || /^(?:I|II|III|IV|V)\s*[-–—]\s*\S/iu.test(line);
        const knownParagraphLead = /^(?:يحدث\s+عند\s+أشخاص\s+مؤهبين|تؤدي\s+الاستجابة\s+المناعية\s+غير\s+الملائمة|ويصادف\s+أكثر\s+عند|ويزداد\s+حدوثه\s+عند)/u.test(line);
        const looksLikeHeading = !knownParagraphLead && (
          knownMedicalHeading ||
          (shortLine && (
            headingPattern.test(line) ||
            /^\d+[.)]\s*\S.{0,65}$/.test(line)
          ))
        );
        if (looksLikeHeading) {
          flushCurrent();
          blocks.push({ type: "heading", text: line.replace(/[:：]\s*$/, "").trim() });
          return;
        }
        current.push(line);
      });
      flushCurrent();

      const formatted = blocks.map(function (block) {
        if (block.type === "heading") {
          headingCount++;
          return "## " + block.text.replace(/^#\s*/, "");
        }
        if (block.type === "bullet") {
          bulletCount++;
          return "• " + block.text;
        }
        paragraphCount++;
        return block.text;
      }).join("\n\n");

      renderedPages.push((page.pageNumber ? "— الصفحة " + page.pageNumber + " —\n\n" : "") + formatted);
    });

    return {
      text: renderedPages.join("\n\n"),
      pageCount: pages.length,
      headingCount: headingCount,
      bulletCount: bulletCount,
      paragraphCount: paragraphCount
    };
  }

  function searchTermForms(term) {
    const forms = new Set([term]);
    if (term.length > 4 && term.startsWith("ال")) forms.add(term.slice(2));
    if (term.length > 5 && term.endsWith("ات")) forms.add(term.slice(0, -2) + "ه");
    if (term.length > 5 && /ون$|ين$/.test(term)) forms.add(term.slice(0, -2));
    return Array.from(forms).filter(Boolean);
  }

  async function searchLecture(lectureId, query, options) {
    const id = String(lectureId);
    const terms = tokenize(query);
    if (!terms.length) return [];
    const topK = Math.max(1, Math.min(20, Number(options && options.limit) || 6));
    const database = await openDatabase();

    const chunks = await new Promise(function (resolve, reject) {
      const transaction = database.transaction(CHUNK_STORE, "readonly");
      const request = transaction.objectStore(CHUNK_STORE).index("lectureId").getAll(IDBKeyRange.only(id));
      request.onsuccess = function () { resolve(request.result || []); };
      request.onerror = function () { reject(request.error || new Error("تعذّر البحث في فهرس المحاضرة.")); };
    });
    if (!chunks.length) return [];

    // Re-tokenize the stored text so improvements to Arabic normalization also
    // apply to indexes created before this engine version.
    const prepared = chunks.map(function (chunk) {
      const tokens = tokenize(chunk.text || "");
      return Object.assign({}, chunk, { tokens: tokens, length: tokens.length });
    });

    const documentFrequency = new Map();
    prepared.forEach(function (chunk) {
      const unique = new Set(chunk.tokens);
      unique.forEach(function (term) {
        documentFrequency.set(term, (documentFrequency.get(term) || 0) + 1);
      });
    });

    const averageLength = prepared.reduce(function (sum, chunk) { return sum + chunk.length; }, 0) / prepared.length || 1;
    const totalDocuments = prepared.length;
    const scored = [];

    prepared.forEach(function (chunk) {
      const tokenCounts = new Map();
      chunk.tokens.forEach(function (term) {
        tokenCounts.set(term, (tokenCounts.get(term) || 0) + 1);
      });
      let score = 0;
      const matched = new Set();

      terms.forEach(function (queryTerm) {
        const forms = searchTermForms(queryTerm);
        let bestFrequency = 0;
        let bestTerm = "";

        forms.forEach(function (form) {
          tokenCounts.forEach(function (frequency, indexedTerm) {
            const closeMatch = indexedTerm === form ||
              (form.length >= 4 && indexedTerm.length >= 4 &&
                (indexedTerm.startsWith(form) || form.startsWith(indexedTerm)));
            if (closeMatch && frequency > bestFrequency) {
              bestFrequency = frequency;
              bestTerm = indexedTerm;
            }
          });
        });

        if (!bestFrequency) return;
        matched.add(queryTerm);
        const docsWithTerm = documentFrequency.get(bestTerm) || 0;
        const inverseFrequency = Math.log(1 + (totalDocuments - docsWithTerm + 0.5) / (docsWithTerm + 0.5));
        const k1 = 1.2;
        const b = 0.75;
        const length = chunk.length || 1;
        score += inverseFrequency * ((bestFrequency * (k1 + 1)) / (bestFrequency + k1 * (1 - b + b * length / averageLength)));
      });

      // If stemming/prefix matching did not score a chunk, use a conservative
      // normalized phrase/substring fallback for Arabic compound word forms.
      if (score === 0) {
        const normalizedChunk = normalizeText(chunk.text || "");
        const normalizedTerms = terms.map(function (term) {
          return searchTermForms(term).find(function (form) {
            return normalizedChunk.includes(form);
          });
        }).filter(Boolean);
        if (normalizedTerms.length) {
          score = normalizedTerms.length / terms.length;
          normalizedTerms.forEach(function (term) { matched.add(term); });
        }
      }

      if (score > 0) {
        scored.push({
          pageNumber: chunk.pageNumber,
          text: chunk.text,
          score: Number(score.toFixed(4)),
          matchedTerms: Array.from(matched)
        });
      }
    });

    scored.sort(function (a, b) {
      return b.score - a.score || a.pageNumber - b.pageNumber;
    });
    return scored.slice(0, topK);
  }


  async function diagnosePdfPage(source, pageNumber) {
    if (!window.pdfjsLib) throw new Error("مكتبة PDF غير جاهزة.");
    const requestedPage = Math.max(1, Math.floor(Number(pageNumber) || 1));
    const bytes = await toPdfBytes(source);
    const loadingTask = window.pdfjsLib.getDocument({ data: bytes });
    const pdf = await loadingTask.promise;
    try {
      if (requestedPage > pdf.numPages) throw new Error("رقم الصفحة أكبر من عدد صفحات الملف (" + pdf.numPages + ").");
      const page = await pdf.getPage(requestedPage);
      const content = await page.getTextContent();
      const items = (content.items || []).filter(function (item) {
        return item && typeof item.str === "string" && item.str.trim();
      });
      const rawText = items.map(function (item) { return item.str; }).join(" | ");
      const extractedText = extractPageText(content.items || []);
      const organized = organizeText(extractedText);
      const layoutResult = window.MedStepAILayoutEngine && window.MedStepAILayoutEngine.extractPageLayout
        ? window.MedStepAILayoutEngine.extractPageLayout(
            content.items || [],
            content.styles || {},
            page.getViewport({ scale: 1 }).width
          )
        : null;
      const itemDetails = items.slice(0, 100).map(function (item, index) {
        return {
          n: index + 1,
          str: item.str,
          dir: item.dir || "",
          x: Number(item.transform && item.transform[4]) || 0,
          y: Number(item.transform && item.transform[5]) || 0,
          width: Number(item.width) || 0,
          height: Number(item.height) || 0,
          fontName: item.fontName || ""
        };
      });
      return {
        pageNumber: requestedPage,
        pageCount: pdf.numPages,
        itemCount: items.length,
        rawText: rawText,
        extractedText: extractedText,
        organizedText: organized.text,
        layoutText: layoutResult ? layoutResult.text : "",
        layoutLines: layoutResult ? layoutResult.lines : [],
        layoutStats: layoutResult ? layoutResult.stats : null,
        itemDetails: itemDetails,
        omittedItems: Math.max(0, items.length - itemDetails.length)
      };
    } finally {
      try { await pdf.destroy(); } catch (error) {}
    }
  }

  window.MedStepAIEngine = Object.freeze({
    version: 1,
    normalizeText: normalizeText,
    tokenize: tokenize,
    indexPdf: indexPdf,
    getLectureStatus: getLectureStatus,
    getIndexedLectureIds: getIndexedLectureIds,
    deleteLectureIndex: deleteLectureIndex,
    getLectureContent: getLectureContent,
    organizeText: organizeText,
    diagnosePdfPage: diagnosePdfPage,
    searchLecture: searchLecture
  });
})();