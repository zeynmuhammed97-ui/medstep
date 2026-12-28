(function () {
  "use strict";

  const number = new Intl.NumberFormat("en-US", { useGrouping: false });
  function latinDigits(value) {
    return String(value ?? "").replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) % 16)).replace(/(?<=\d)٫(?=\d)/g, ".").replace(/(?<=\d)٬(?=\d)/g, ",");
  }
  const listItem = /^(?:([0-9٠-٩۰-۹]+)[.)،]|([-*•●▪◦✓✔❖]))\s+(.+)$/u;
  const heading = /^(#{1,6})\s+(.+)$/u;
  // Accept labels emitted as a plain line, a bullet, or Markdown emphasis.
  function readCallout(value) {
    const line = value.replace(/^[-*•●▪◦✓✔❖]\s+/u, "");
    const match = line.match(/^(\*\*|__)?(أساسي|تفصيل|استثناء|تعريف|للحفظ|ملاحظة|تنبيه|مخطط)(\*\*|__)?\s*[:：]\s*(.*)$/u);
    if (!match) return null;
    let body = match[4].trim();
    // The model sometimes bolds the label including its colon, or the entire card.
    if (match[1] && !match[3]) {
      if (body.startsWith(match[1])) body = body.slice(match[1].length).trim();
      else if (body.endsWith(match[1])) body = body.slice(0, -match[1].length).trim();
    }
    return [match[0], match[2], body];
  }

  // Only known application-generated diagnostics are shortened. An ordinary
  // scientific warning, exception, or note stays fully visible.
  function technicalNote(line) {
    if (/^تنبيه: هذا (?:شرح|ملخص) للجزء المقروء من الصفحة فقط؛ استخراج النص غير مؤكد، راجع الأصل\.(?: استُخدمت مسودة القراءة الخلفية المطابقة للملف دون اعتمادها\.)?$/u.test(line)) return "قراءة الصفحة غير مؤكدة · راجع الأصل";
    if (line === "تنبيه: مسودة أولية لم تجتز المراجعة المستقلة؛ راجع المعلومات مع الأصل.") return "مسودة غير مدققة · راجع الأصل";
    if (/^تنبيه: (?:صفحات لم يتوفر لها نص صالح في الفهرس:|تعذّر (?:شرح|تلخيص) هذه الصفحات بالكامل:|مسودة غير مدققة في الصفحات:|قراءة OCR غير مؤكدة \(ومنها الصفحات التي تعذّر التحقق من صورتها\) في الصفحات:|الفهرس من إصدار سابق ولم يُعد التحقق منه من الملف الأصلي؛)/u.test(line)) return /نفدت الحصة/u.test(line) ? "تغطية ناقصة · الحصة مستنفدة مؤقتًا" : "تغطية أو قراءة غير مكتملة · راجع التفاصيل";
    if (line === "ملاحظة: ملخص موضوعي من النص المتاح، بفحص آلي للأرقام والارتباط بالمصدر؛ لم يخضع لتدقيق علمي مستقل.") return "ملخص بفحص آلي دون تدقيق مستقل";
    if (/^(?:ملاحظة: )?صفحات مصورة بلا نص دراسي مستخرج \(راجع الصور في الأصل\):/u.test(line)) return "صفحات مصوّرة تحتاج مراجعة الأصل";
    if (/^ملاحظة: استُبعدت صفحات الملاحظات والإرشادات الإدارية بلا نص دراسي:/u.test(line)) return "صفحات إدارية مستبعدة";
    return "";
  }

  const pageTag = /^(?:—\s*الصفحة\s+([0-9٠-٩۰-۹]+)\s*—|\[\[page:([0-9]+)\]\])$/u;
  const pageRefs = /^\[\[refs:([0-9]+(?:,[0-9]+)*)\]\]$/u;
  const formatGuide = "رتّب الإجابة حسب المفاهيم والمواضيع لا حسب الصفحات؛ اجمع المعلومات المتصلة في عنوان واحد، ولا تكرر العناوين أو المقدمة. اكتب كل الأرقام بالإنجليزية (0–9)، حتى أرقام المراجع. حافظ على المصطلح الطبي الإنجليزي إن ورد مع مقابله العربي. استخدم فواصل Markdown رفيعة فقط بين المحاور الطويلة. استخدم ## للعناوين الرئيسية و### للعناوين الفرعية، وفكرة واحدة في كل فقرة. افصل الخصائص والأسباب والأنواع في نقاط مع حفظ الشروط والأرقام العلمية. استخدم جدول Markdown من عمودين أو ثلاثة للمقارنة عند توفر بيانات متقابلة فقط، ولا تملأ الخانات بالتخمين. استخدم النص للمعلومات الأخرى وLaTeX للمعادلات. يمكنك كتابة «تعريف» أو «للحفظ» أو «تنبيه» في أول السطر متبوعاً بنقطتين. أبرز الكلمات المفتاحية المهمة بـ **خط عريض** باعتدال، وحافظ على المسافات داخل المصطلحات الإنجليزية. عند وجود تسلسل واضح ومسنود فقط، يمكن تمثيله بسطر يبدأ بـ «مخطط:» ثم خطوات قصيرة مفصولة بـ ←. لا تضع روابط صور ولا تخترع رسماً أو رقماً أو معلومة من خارج المصدر.";

  // Reorganise the *display*, not the validated/cacheable page records.
  // Exact topic matches (after typographic normalisation) share a heading.
  // Different concepts and different lecture files are never guessed equivalent.
  function organizeTopics(lines) {
    const result = [], run = [];
    let current = null, plain = [];
    const generic = /^(?:الصفحة|صفحة|page)\s*(?:رقم\s*)?\d+\s*[:.،–—-]?$/iu;
    const labelOf = value => latinDigits(value).replace(/\*\*|__/g, "").replace(/^\d+[.)،]\s+/u, "").trim();
    const keyOf = value => labelOf(value).normalize("NFKC").replace(/[\u064B-\u065F\u0670\u0640]/g, "").replace(/\s+/gu, " ").toLowerCase();
    const finishPage = () => {
      if (current) run.push(current);
      current = null;
    };
    function flushRun() {
      if (!run.length) return;
      const groups = new Map();
      for (const { page, body } of run.splice(0)) {
        const matches = body.map(line => line.trim().match(heading));
        const levels = matches.filter(match => match && !generic.test(labelOf(match[2]))).map(match => match[1].length);
        const level = levels.length ? Math.min(...levels) : 0;
        const notes = [];
        let topic = "", content = [], started = false;
        function add() {
          const value = content.join("\n").trim();
          if (!value && !notes.length) return;
          const name = topic || "معلومات إضافية";
          const key = keyOf(name);
          const group = groups.get(key) || { name, entries: new Map() };
          const bodyText = [...notes, value].filter(Boolean).join("\n\n");
          const entry = group.entries.get(bodyText) || { body: bodyText, pages: new Set() };
          entry.pages.add(page);
          group.entries.set(bodyText, entry);
          groups.set(key, group);
        }
        for (let i = 0; i < body.length; i++) {
          const line = body[i], match = matches[i];
          if (match && generic.test(labelOf(match[2]))) continue;
          if (!started && technicalNote(line.trim())) { notes.push(line); continue; }
          if (match && match[1].length === level) {
            if (started || content.some(value => value.trim())) add();
            topic = labelOf(match[2]);
            content = [];
            started = true;
          } else {
            content.push(line);
          }
        }
        if (topic || content.some(value => value.trim()) || notes.length) add();
      }
      for (const group of groups.values()) {
        result.push("## " + group.name);
        for (const entry of group.entries.values()) {
          const pages = [...entry.pages];
          result.push("[[page:" + pages[0] + "]]", "[[topic-pages:" + pages.join(",") + "]]", entry.body, "[[endpage]]");
        }
      }
    }
    function flushPlain() {
      if (!plain.some(line => line.trim())) { plain = []; return; }
      flushRun();
      // The generated preview repeats excerpts from the source sections.
      // Only omit a bounded preview with source markers, never an arbitrary topic.
      const start = plain.findIndex(line => line.trim() === "## محاور مترابطة");
      const end = plain.findIndex((line,i) => i > start && line.trim() === "## أهم النقاط والتفاصيل");
      const preview = start >= 0 && end > start && plain.slice(start+1,end).some(line => /^\[\[refs:[0-9,]+\]\]$/u.test(line.trim()));
      plain.forEach((line,i) => {
        if (preview && i >= start && i < end) return;
        if (line.trim() !== "## أهم النقاط والتفاصيل") result.push(line);
      });
      plain = [];
    }
    for (const line of lines) {
      const match = line.trim().match(pageTag);
      if (match) {
        finishPage();
        flushPlain();
        current = { page: +latinDigits(match[1] || match[2]), body: [] };
      } else if (line.trim() === "[[endpage]]") {
        finishPage();
      } else if (current) current.body.push(line);
      else plain.push(line);
    }
    finishPage();
    flushPlain();
    flushRun();
    return result;
  }

  // Reviewed illustrations with specific topic triggers and source attribution.
  const illustrations = [
    { key: "alveoli-ar", width: 418, height: 312, caption: "بنية الأسناخ الرئوية", credit: "LadyofHats · تعريب علاء",
      url: "https://commons.wikimedia.org/wiki/File:Alveolus_diagram-ar.png",
      topic: /(?:بنيه|بنية|تركيب|تشريح) (?:الاسناخ|الأسناخ|الحويصلات)|alveolar (?:structure|anatomy)|alveoli anatomy/iu },
    { key: "lung-volumes", width: 714, height: 488, caption: "الأحجام والسعات الرئوية", credit: "Vihsadas · CC BY-SA 3.0",
      url: "https://commons.wikimedia.org/wiki/File:Lung_volumes_and_capacities_with_labels.png",
      license: "https://creativecommons.org/licenses/by-sa/3.0/",
      topic: /(?:الاحجام|الأحجام|حجوم|احجام|أحجام) (?:و?السعات )?(?:الرئويه|الرئوية|التنفسيه|التنفسية)|lung volumes|pulmonary volumes|spirometry volumes/iu },
    { key: "respiratory-system", width: 960, height: 1023, caption: "أجزاء الجهاز التنفسي", credit: "LadyofHats",
      url: "https://commons.wikimedia.org/wiki/File:Respiratory_system_complete_en.svg",
      topic: /(?:بنيه|بنية|تركيب|تشريح|اقسام|أقسام|اجزاء|أجزاء) (?:الجهاز التنفسي|الطرق الهوائيه|الطرق الهوائية)|respiratory (?:tract|system) anatomy|anatomy of the respiratory/iu },
    { key: "neuron", width: 960, height: 311, caption: "أجزاء العصبون: ١ التغصّنات، ٢ جسم الخلية، ٣ المحور، ٤ الميالين، ٥ عقد رانفييه، ٦ المشبك",
      credit: "Tomáš Kebert وumimeto.org · CC BY-SA 4.0 · نسخة PNG", url: "https://commons.wikimedia.org/wiki/File:Simple_neuron_scheme.svg",
      license: "https://creativecommons.org/licenses/by-sa/4.0/",
      topic: /(?:بنيه|بنية|تركيب|تشريح|أجزاء|اجزاء|مكونات) (?:العصبون|الخلية العصبية|الخليه العصبيه)|غمد (?:الميالين|النخاعين)|عقد رانفييه|neuron (?:anatomy|structure)|myelin sheath/iu },
    { key: "action-potential", width: 491, height: 485, caption: "مراحل جهد الفعل",
      credit: "Chris 73 وDiberri وtiZom · CC BY-SA 3.0 · نسخة PNG", url: "https://commons.wikimedia.org/wiki/File:Action_potential.svg",
      license: "https://creativecommons.org/licenses/by-sa/3.0/", topic: /جهد الفعل|كمون (?:العمل|الفعل)|action potentials?/iu },
    { key: "chemical-synapse", width: 551, height: 694, caption: "انتقال الإشارة عبر المشبك الكيميائي",
      credit: "Dake وNrets وMouagip · CC BY-SA 3.0 · نسخة PNG", url: "https://commons.wikimedia.org/wiki/File:Synapse_diag1.svg",
      license: "https://creativecommons.org/licenses/by-sa/3.0/",
      topic: /(?:المشبك|مشبك|التشابك|النقل المشبكي|النقل التشابكي) الكيميائي|chemical synap(?:se|tic transmission)/iu }
  ];

  function render(text, { inline, escape, messageIndex, title, sourcePages, withFigures, thematic = false, sourceFooter }) {
    const basicInline = inline, basicEscape = escape;
    inline = value => basicInline(latinDigits(value));
    escape = value => basicEscape(latinDigits(value));
    const originalLines = latinDigits(text).replace(/\r\n?/g, "\n").split("\n");
    thematic = thematic && originalLines.some(line => pageTag.test(line.trim()));
    // Collect diagnostics before grouping topics, so one page cannot repeat
    // the same OCR notice under each of its headings.
    const diagnostics = new Map();
    let currentPage = 0;
    const studyLines = thematic ? originalLines.filter(raw => {
      const line = raw.trim(), tag = line.match(pageTag);
      if (tag) currentPage = Number(tag[1] || tag[2]);
      if (line === "[[endpage]]") currentPage = 0;
      if (!technicalNote(line)) return true;
      if (!diagnostics.has(line)) diagnostics.set(line, new Set());
      if (currentPage) diagnostics.get(line).add(currentPage);
      return false;
    }) : originalLines;
    const lines = (thematic ? organizeTopics(studyLines) : studyLines).flatMap(line => line.split("\n"));
    const allowedPages = new Set(sourcePages || []);
    let pageHeadings = [];
    const replyHeadings = [];
    const blocks = [];
    const contents = [];
    let page = 0;
    let section = 0;
    let gotPage = false;
    let pageOpen = false;
    let topicHeading = "", fragmentTarget = "", fragmentPages = [];
    const pageLabel = value => "الصفحة " + number.format(value);
    const digits = value => Number(latinDigits(value));
    const pageTargets = new Map();
    lines.forEach((value, index) => {
      const tag = value.trim().match(pageTag);
      if (!tag) return;
      const number = digits(tag[1] || tag[2]);
      if (allowedPages.has(number) && !pageTargets.has(number)) {
        pageTargets.set(number, "nuwa-reading-" + messageIndex + "-page-" + index);
      }
    });
    function illustrationSlot(value, headings) {
      if (!withFigures || !allowedPages.has(value) || !headings.length) return "";
      const topics = headings.slice(0, 12).map(heading => heading.slice(0, 160));
      return '<div class="nuwa-page-illustrations" data-nuwa-illustration="' + value + '" data-nuwa-topics="' +
        encodeURIComponent(JSON.stringify(topics)) + '"></div>';
    }

    function openSourceButton(value, label = "عرض الأصل") {
      return withFigures && allowedPages.has(value)
        ? '<button type="button" class="nuwa-open-pdf" data-nuwa-pdf-page="' + value + '" aria-label="فتح ' + pageLabel(value) + ' في PDF">' + label + '</button>' : "";
    }
    function compactRef(value) {
      const label = "ص " + number.format(value);
      return openSourceButton(value, label) || '<span aria-label="' + pageLabel(value) + '">' + label + '</span>';
    }

    let topics = false, gridOpen = false, lead = false;
    function endOverview() {
      if (gridOpen) blocks.push("</section></div>");
      topics = gridOpen = lead = false;
    }

    function closeSourcePage() {
      endOverview();
      if (!pageOpen) return;
      blocks.push("</div>");
      if (thematic) {
        const pages = fragmentPages.length ? fragmentPages : [page];
        blocks.push('<nav class="nuwa-fragment-source" id="' + fragmentTarget + '" tabindex="-1" aria-label="مراجع النص">' +
          pages.map(compactRef).join("") + '</nav>', ...pages.map(value => illustrationSlot(value, pageHeadings)));
      } else blocks.push(illustrationSlot(page, pageHeadings));
      blocks.push("</section>");
      fragmentPages = [];
      pageOpen = false;
      page = 0;
      pageHeadings = [];
    }

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;
      const fragment = thematic && pageOpen && line.match(/^\[\[topic-pages:([0-9]+(?:,[0-9]+)*)\]\]$/u);
      if (fragment) {
        fragmentPages = [...new Set(fragment[1].split(",").map(Number))];
        continue;
      }
      if (/^(-{3,}|\*{3,}|_{3,})$/u.test(line)) {
        blocks.push('<hr class="nuwa-section-divider">');
        continue;
      }
      const refs = line.match(pageRefs);
      if (refs) {
        const links = [...new Set(refs[1].split(",").map(Number))].filter(number => thematic ? allowedPages.has(number) : pageTargets.has(number));
        if (links.length) blocks.push('<nav class="nuwa-page-refs" aria-label="صفحات هذا المحور">' +
          links.map(value => thematic ? compactRef(value) : '<button type="button" data-reading-target="' + pageTargets.get(value) +
            '" aria-label="' + pageLabel(value) + '">ص ' + number.format(value) + '</button>').join("") + '</nav>');
        continue;
      }
      if (line === "[[endpage]]") {
        closeSourcePage();
        continue;
      }
      const source = line.match(pageTag);
      if (source) {
        closeSourcePage();
        page = digits(source[1] || source[2]);
        const target = "nuwa-reading-" + messageIndex + "-page-" + i;
        // A source page remains navigable even when its response lacks a heading.
        const label = pageLabel(page);
        if (!thematic && !contents.some(item => item.page === page && !item.section)) {
          contents.push({ target, label, page });
        }
        gotPage = true;
        pageOpen = true;
        if (thematic) {
          fragmentTarget = target;
          pageHeadings = topicHeading ? [topicHeading] : [];
          blocks.push('<section class="nuwa-source-page nuwa-topic-fragment"><div class="nuwa-page-text">');
        } else blocks.push('<section class="nuwa-source-page"><p class="nuwa-page-label" id="' + target + '" tabindex="-1">' +
          label + openSourceButton(page) + '</p><div class="nuwa-page-text">');
        continue;
      }
      const titleLine = line.match(heading);
      if (titleLine) {
        (pageOpen ? pageHeadings : replyHeadings).push(titleLine[2]);
        if (titleLine[1].length > 2) {
          if (topics && titleLine[1].length === 3) {
            blocks.push(gridOpen ? '</section>' : '<div class="nuwa-topic-grid">');
            gridOpen = true;
            blocks.push('<section class="nuwa-topic-card">');
          }
          blocks.push("<h5>" + inline(titleLine[2]) + "</h5>");
          continue;
        }
        const label = titleLine[2].replace(/\*\*/g, "").replace(/^[0-9٠-٩۰-۹]+[.)،]\s+/u, "");
        if (!pageOpen) topicHeading = label;
        if (title && label.trim() === latinDigits(title).trim()) continue;
        endOverview();
        topics = !pageOpen && label === "محاور مترابطة";
        lead = !pageOpen && label === "الفكرة العامة";
        const target = "nuwa-reading-" + messageIndex + "-section-" + (++section);
        contents.push({ target, label, page, section });
        if (titleLine[1].length === 1 && !title && !pageOpen && !thematic) {
          blocks.push('<h3 id="' + target + '" tabindex="-1">' + inline(label) + '</h3>');
          continue;
        }
        blocks.push('<h4 id="' + target + '" tabindex="-1"><span class="nuwa-section-number">' + number.format(section) + '</span><span class="nuwa-section-title">' + inline(label) + "</span></h4>");
        continue;
      }
      const labeled = value => Boolean(readCallout(value));
      const item = labeled(line) ? null : line.match(listItem);
      if (item) {
        const ordered = Boolean(item[1]);
        const tag = ordered ? "ol" : "ul";
        const items = [];
        let next = item;
        while (next && Boolean(next[1]) === ordered) {
          items.push("<li" + (ordered ? ' value="' + digits(next[1]) + '"' : "") + ">" + inline(next[3]) + "</li>");
          const candidate = lines[++i]?.trim();
          next = candidate && !labeled(candidate) ? candidate.match(listItem) : null;
        }
        i--;
        blocks.push("<" + tag + ">" + items.join("") + "</" + tag + ">");
        continue;
      }
      const cells = value => value.trim().replace(/^\||\|$/g, "").split("|").map(part => part.trim());
      const nextLine = lines[i + 1]?.trim() || "";
      if (line.includes("|") && /^\|?\s*:?-{3,}:?\s*\|/u.test(nextLine) &&
          cells(nextLine).length === cells(line).length && cells(nextLine).every(cell => /^:?-{3,}:?$/.test(cell))) {
        const columns = cells(line);
        const responsive = columns.length >= 2 && columns.length <= 4;
        const row = (values, tag) => '<tr role="row">' + values.map((value, index) => "<" + tag +
          (tag === "th" ? ' scope="col" role="columnheader"' : ' role="cell"') + ">" +
          (tag === "td" && responsive ? '<span class="nuwa-mobile-cell-label" aria-hidden="true">' + inline(columns[index]) + '</span>' : "") +
          '<span class="nuwa-cell-value">' + inline(value) + "</span></" + tag + ">").join("") + "</tr>";
        const rows = [];
        i++;
        while (lines[i + 1]?.includes("|") && cells(lines[i + 1]).length === columns.length) {
          rows.push(row(cells(lines[++i]), "td"));
        }
        blocks.push('<div class="nuwa-table-scroll' + (responsive ? ' nuwa-responsive-table' : '') + '" tabindex="0" role="region" aria-label="جدول المقارنة"><table role="table"><thead role="rowgroup">' +
          row(columns, "th") + '</thead><tbody role="rowgroup">' + rows.join("") + "</tbody></table></div>");
        continue;
      }
      const opening = ["$$", "\\["].find(delimiter => line.startsWith(delimiter));
      if (opening) {
        const closing = opening === "$$" ? "$$" : "\\]";
        let end = i;
        if (!line.slice(opening.length).includes(closing)) {
          end = lines.findIndex((value, index) => index > i && value.trim().endsWith(closing));
        }
        if (end >= i) {
          blocks.push('<div class="nuwa-equation" dir="ltr">' + inline(lines.slice(i, end + 1).join("\n")) + "</div>");
          i = end;
          continue;
        }
      }
      const compactNote = technicalNote(line);
      if (compactNote) {
        blocks.push('<details class="nuwa-technical-note' + (line.startsWith("تنبيه:") ? ' is-caution' : '') +
          '"><summary>' + escape(compactNote) + '</summary><p dir="auto">' + inline(line) + '</p></details>');
        continue;
      }
      const callout = readCallout(line);
      if (callout) {
        // Group consecutive arrows into one separator, without losing any step
        // or guessing a relationship where arrows were not supplied.
        const steps = callout[2].split(/\s*(?:[←→]\s*)+/u).map(step => step.trim()).filter(Boolean);
        if (callout[1] === "مخطط" && /[←→]/u.test(callout[2]) && steps.length >= 2 && steps.length <= 8 && steps.every(step => step.length <= 160)) {
          blocks.push('<figure class="nuwa-flow"><figcaption>مخطط توضيحي</figcaption><ol>' +
            steps.map(step => "<li>" + inline(step) + "</li>").join("") + "</ol></figure>");
        } else {
          const kind = { "أساسي": " is-core", "تفصيل": " is-detail", "استثناء": " is-warning", "للحفظ": " is-review", "تعريف": " is-definition", "تنبيه": " is-warning" }[callout[1]] || "";
          const mark = { "أساسي": "★", "للحفظ": "✦", "تعريف": "◆", "تنبيه": "!", "استثناء": "!", "تفصيل": "↳" }[callout[1]];
          let body = callout[2] ? '<p>' + inline(callout[2]) + '</p>' : "";
          // A heading such as "للحفظ:" may introduce a real list rather than
          // contain inline text. Keep the list inside the labelled card.
          if (!body) {
            let next = i + 1;
            while (next < lines.length && !lines[next].trim()) next++;
            const first = lines[next]?.trim().match(listItem);
            if (first && !readCallout(lines[next].trim())) {
              const ordered = Boolean(first[1]), tag = ordered ? "ol" : "ul";
              const items = [];
              for (; next < lines.length; next++) {
                const value = lines[next].trim(), item = value.match(listItem);
                if (!item || Boolean(item[1]) !== ordered || readCallout(value)) break;
                items.push("<li" + (ordered ? ' value="' + digits(item[1]) + '"' : "") + ">" + inline(item[3]) + "</li>");
              }
              i = next - 1;
              body = "<" + tag + ">" + items.join("") + "</" + tag + ">";
            }
          }
          if (!body) {
            blocks.push('<p dir="auto"><strong>' + escape(callout[1]) + ':</strong></p>');
          } else if (!thematic && kind === " is-detail" && (callout[2].length > 120 || /<(?:ol|ul)>/.test(body))) {
            blocks.push('<details class="nuwa-callout is-detail nuwa-expandable-detail"><summary>تفصيل إضافي</summary><div>' + body + '</div></details>');
          } else {
            blocks.push('<aside class="nuwa-callout' + kind + '"><header>' +
              (mark ? '<span aria-hidden="true">' + mark + '</span>' : "") +
              '<span>' + escape(callout[1]) + '</span></header>' + body + '</aside>');
          }
        }
        continue;
      }
      const sentences = line.length >= 200 && !/[*$\\]/u.test(line)
        ? line.split(/(?<=[.!؟])\s+(?=\p{Script=Arabic})/u) : [line];
      const paragraphs = [];
      for (const sentence of sentences) {
        if (paragraphs.length && paragraphs.at(-1).length + sentence.length < 180) {
          paragraphs[paragraphs.length - 1] += " " + sentence;
        } else paragraphs.push(sentence);
      }
      for (const paragraph of paragraphs) {
        blocks.push('<p dir="auto"' + (lead ? ' class="nuwa-overview-lead"' : '') + '>' + inline(paragraph) + "</p>");
        lead = false;
      }
    }
    closeSourcePage();
    if (withFigures && !gotPage && allowedPages.size) {
      blocks.push('<div class="nuwa-page-refs" aria-label="صفحات المصدر">');
      for (const sourcePage of allowedPages) {
        blocks.push(compactRef(sourcePage));
      }
      blocks.push("</div>");
      if (allowedPages.size === 1) blocks.push(illustrationSlot(allowedPages.values().next().value, replyHeadings));
    }

    const notes = [...diagnostics].map(([line, pages]) =>
      '<p dir="auto">' + (pages.size ? "ص " + [...pages].join("، ") + " · " : "") + escape(line) + "</p>").join("");
    const caution = [...diagnostics.keys()].some(line => line.startsWith("تنبيه:") || line.includes("صفحات مصورة"));
    const footer = thematic && sourceFooter ? sourceFooter(notes, caution) : notes ?
      '<details class="nuwa-source-disclosure"><summary>' + (caution ? "بعض الصفحات تحتاج مراجعة" : "تفاصيل المصدر") + "</summary>" + notes + "</details>" : "";
    const tocLabel = "محاور الرد";
    const toc = !thematic && contents.length > 1
      ? '<details class="nuwa-reading-toc"><summary>' + tocLabel + '</summary><nav aria-label="' + tocLabel + '"><ul>' +
          contents.map(item => '<li' + (item.section && item.page ? ' class="nuwa-toc-subsection"' : "") +
            '><button type="button" data-reading-target="' + item.target + '">' +
            escape((item.section && !thematic ? number.format(item.section) + " · " : "") + item.label) + "</button></li>").join("") +
          "</ul></nav></details>"
      : "";
    return '<article class="nuwa-reading-sheet' + (thematic ? ' is-thematic' : '') + '" dir="rtl">' + (title ? "<h3>" + escape(title) + "</h3>" : "") + toc +
      '<div class="nuwa-reading-body">' + blocks.join("") + "</div>" + footer + "</article>";
  }

  // PDF.js draws raster figures in the transformed unit square. Use the actual
  // page rendering so labels and overlays remain part of the original figure.
  function figureBounds(operators, ops, viewport, multiply) {
    const stack = [];
    const figures = [];
    let matrix = [1, 0, 0, 1, 0, 0];
    const imageOps = new Set([ops.paintImageXObject, ops.paintInlineImageXObject, ops.paintJpegXObject].filter(Number.isInteger));
    operators.fnArray.forEach((op, index) => {
      const args = operators.argsArray[index];
      if (op === ops.save || op === ops.paintFormXObjectBegin) {
        stack.push(matrix);
        if (op === ops.paintFormXObjectBegin && args?.[0]) matrix = multiply(matrix, args[0]);
      } else if (op === ops.restore || op === ops.paintFormXObjectEnd) {
        matrix = stack.pop() || [1, 0, 0, 1, 0, 0];
      } else if (op === ops.transform) {
        matrix = multiply(matrix, args);
      } else if (imageOps.has(op)) {
        const [a, b, c, d, x, y] = matrix;
        const points = [[x, y], [x + a, y + b], [x + c, y + d], [x + a + c, y + b + d]]
          .map(point => viewport.convertToViewportPoint(...point));
        const left = Math.max(0, Math.min(...points.map(point => point[0])) - 5);
        const top = Math.max(0, Math.min(...points.map(point => point[1])) - 5);
        const width = Math.min(viewport.width, Math.max(...points.map(point => point[0])) + 5) - left;
        const height = Math.min(viewport.height, Math.max(...points.map(point => point[1])) + 5) - top;
        if (width < Math.max(85, viewport.width * .15) || height < 63 ||
            width * height < viewport.width * viewport.height * .025 ||
            width * height > viewport.width * viewport.height * .80 ||
            top < viewport.height * .07 || top + height > viewport.height * .95) return;
        if (figures.some(rect => Math.abs(rect.left - left) + Math.abs(rect.top - top) +
          Math.abs(rect.width - width) + Math.abs(rect.height - height) < 8)) return;
        figures.push({ left, top, width, height });
      }
    });
    return figures.sort((a, b) => a.top - b.top || b.left - a.left);
  }

  function topicTerms(value) {
    return [...new Set(String(value || "").normalize("NFKC").toLowerCase()
      .replace(/[أإآٱ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي")
      .replace(/[\u064b-\u065f\u0670ـ]/g, "").split(/[^\p{L}]+/u)
      .map(word => word.replace(/^[وبف]?ال(?=.{3,}$)/u, ""))
      .filter(word => word.length >= 3 && !/^(?:الشكل|شكل|رسم|صوره|يوضح|يبين|توضيحي|بنيه|تركيب|اجزاء|ملخص|التالي|figure|diagram|showing|the|and|from|illustrates)$/u.test(word)))];
  }

  function matchSourceFigure(bounds, lines, viewport, topics) {
    const captionLabel = /^(?:الشكل|شكل|الصورة|صورة|الرسم|رسم|fig(?:ure)?\.?|diagram)(?!\p{L})\s*(?:[([]?\s*[\p{Nd}]+(?:\s*[.،-]\s*[\p{Nd}]+)*\s*[)\]]?\s*)?[:.：—–-]?\s*/iu;
    const decoration = /(?:شعار|لوغو|الجامعة|حقوق النشر|كلية الطب|logo|watermark|copyright|university)/iu;
    const candidates = [];
    const headings = topics.map(topicTerms);
    for (const line of lines) {
      const label = captionLabel.exec(line.text);
      if (!label || decoration.test(line.text) || line.text.length > 180) continue;
      const caption = line.text.slice(label[0].length).trim();
      const terms = topicTerms(caption);
      if (!terms.length) continue;
      const score = Math.max(0, ...headings.map(words => {
        const shared = terms.filter(term => words.includes(term));
        return shared.length >= 2 && shared.length >= Math.ceil(Math.min(terms.length, words.length) / 2) ?
          shared.length : terms.length === 1 && words.length === 1 && shared[0]?.length >= 6 ? 1 : 0;
      }));
      if (!score) continue;
      const [x1, baseline] = viewport.convertToViewportPoint(line.left, line.y);
      const [x2, rightBaseline] = viewport.convertToViewportPoint(line.right, line.y);
      if (Math.abs(rightBaseline - baseline) > 2) continue;
      const left = Math.min(x1, x2);
      const right = Math.max(x1, x2);
      const near = bounds.map(rect => {
        const bottom = rect.top + rect.height;
        const overlaps = Math.min(right, rect.left + rect.width) - Math.max(left, rect.left);
        if (overlaps < Math.min(right - left, rect.width) * .45) return null;
        const gap = baseline >= bottom ? baseline - bottom - line.fontSize : rect.top - baseline;
        return gap >= -4 && gap <= Math.max(25, line.fontSize * 2) ? { ...rect, caption, score, gap: Math.abs(gap) } : null;
      }).filter(Boolean).sort((a, b) => a.gap - b.gap);
      if (near[0] && (!near[1] || near[1].gap - near[0].gap > 5)) candidates.push(near[0]);
    }
    return candidates.sort((a, b) => b.score - a.score || a.gap - b.gap)[0] || null;
  }

  function externalFigure(topics, escape) {
    const figure = illustrations.find(item => topics.some(text => item.topic.test(text)));
    if (!figure) return "";
    return '<figure class="nuwa-original-figure nuwa-external-figure" data-figure-key="' + figure.key + '">' +
      '<button type="button" class="nuwa-figure-zoom" aria-label="تكبير أو تصغير الرسم التوضيحي" aria-pressed="false">' +
      '<img src="/assets/nuwa-figures/' + figure.key + '.png" width="' + figure.width + '" height="' + figure.height +
      '" loading="lazy" decoding="async" alt="' + escape(latinDigits(figure.caption)) + '"></button>' +
      '<figcaption>' + escape(latinDigits(figure.caption)) + ' · <a href="' + figure.url +
      '" target="_blank" rel="noopener noreferrer">رسم خارجي · ' + escape(latinDigits(figure.credit)) + '</a>' +
      (figure.license ? ' · <a href="' + figure.license + '" target="_blank" rel="noopener noreferrer">الرخصة</a>' : "") +
      '</figcaption></figure>';
  }

  window.MedStepAILectureView = { render, latinDigits, figureBounds, matchSourceFigure, externalFigure, formatGuide };
})();

