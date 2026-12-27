(function () {
  "use strict";

  const ENGINE_VERSION = 15;
  const TERMINAL_PUNCTUATION = /[.!؟؛…»”'")\]\}]$/u;
  const WORD_START = /^[\p{L}\p{N}]/u;
  const WORD_END = /[\p{L}\p{N}]$/u;

  function median(values) {
    const sorted = values.filter(Number.isFinite).slice().sort(function (a, b) { return a - b; });
    if (!sorted.length) return 0;
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  }

  function cleanText(value) {
    return String(value || "")
      .replace(/[\uFB50-\uFDFF\uFE70-\uFEFC]/g, glyph => glyph.normalize("NFKC"))
      .replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, "")
      .replace(/[ \t]+/g, " ")
      .trim();
  }

  function itemMetrics(item, index, styles) {
    const transform = item.transform || [];
    const a = Number(transform[0]) || 0;
    const b = Number(transform[1]) || 0;
    const c = Number(transform[2]) || 0;
    const d = Number(transform[3]) || 0;
    const fontSize = Math.max(1, Math.hypot(a, b) || Math.hypot(c, d) || Math.abs(d) || Number(item.height) || 10);
    const style = styles && styles[item.fontName] ? styles[item.fontName] : {};
    const fontName = String(item.fontName || "");
    const family = String(style.fontFamily || "");
    const bold = /bold|black|heavy|demi|semibold/i.test(fontName + " " + family);
    return {
      text: String(item.str || ""),
      marker: /^(?:[-–—•●▪◦✓✔➢➤❖◆►])$/.test(String(item.str || "").trim()),
      x: Number(transform[4]) || 0,
      y: Number(transform[5]) || 0,
      width: Math.abs(Number(item.width)) || 0,
      height: Math.max(fontSize, Math.abs(Number(item.height)) || 0),
      fontSize: fontSize,
      fontName: fontName,
      fontFamily: family,
      bold: bold,
      dir: item.dir === "rtl" ? "rtl" : "ltr",
      hasEOL: Boolean(item.hasEOL),
      index: index
    };
  }

  function groupItemsIntoLines(items) {
    const lines = [];
    items.forEach(function (item) {
      const tolerance = Math.max(1.1, Math.min(3.8, item.fontSize * 0.23));
      let best = null;
      let bestDistance = Infinity;
      lines.forEach(function (line) {
        const distance = Math.abs(line.y - item.y);
        const lineTolerance = Math.max(tolerance, Math.min(4.2, line.fontSize * 0.25));
        if (distance <= lineTolerance && distance < bestDistance) {
          best = line;
          bestDistance = distance;
        }
      });
      if (!best) {
        best = { y: item.y, fontSize: item.fontSize, items: [], firstIndex: item.index };
        lines.push(best);
      }
      best.items.push(item);
      best.y = best.items.reduce(function (sum, part) { return sum + part.y; }, 0) / best.items.length;
      best.fontSize = median(best.items.map(function (part) { return part.fontSize; }));
      best.firstIndex = Math.min(best.firstIndex, item.index);
    });

    return lines.sort(function (a, b) {
      if (Math.abs(a.y - b.y) > 1) return b.y - a.y;
      return a.firstIndex - b.firstIndex;
    });
  }

  function joinLineItems(items) {
    let ordered = items.slice().sort(function (a, b) { return a.index - b.index; });
    // PDF producers differ: some emit whole Arabic words in visual left-to-right
    // order (not logical reading order). Only change a line with strong geometric
    // evidence; already-logical / single-glyph reconstructed lines remain intact.
    const arabicWords = ordered.filter(item => item.dir === "rtl" && /\p{Script=Arabic}{2,}/u.test(item.text));
    if (arabicWords.length >= 3) {
      let ascending=0, descending=0;
      for(let i=1;i<arabicWords.length;i++){
        const d=arabicWords[i].x-arabicWords[i-1].x;
        if(d>1)ascending++;else if(d< -1)descending++;
      }
      if(ascending>=2 && ascending>=3*descending) {
        const spatial=ordered.slice().sort((a,b)=>a.x-b.x||a.index-b.index);
        const runs=[];
        for(const item of spatial){
          const last=runs.at(-1);
          // Preserve the order within Latin / mathematical tokens. RTL words
          // are individual runs so their layout gaps can restore spaces.
          if(last&&item.dir==="ltr"&&last.dir==="ltr"&&
              item.x-last.right<=Math.min(8,item.fontSize*.6)&&!item.marker&&!last.marker){
            last.items.push(item);last.right=Math.max(last.right,item.x+item.width);
          }else runs.push({dir:item.dir,items:[item],right:item.x+item.width,marker:item.marker});
        }
        ordered=runs.sort((a,b)=>b.right-a.right).flatMap(run=>run.items);
      }
    }
    // Some bilingual headings are emitted with their English words in
    // descending x order, although each word has a left-to-right direction.
    // Reverse only the alphabetic word sequence, leaving equations and
    // punctuation in their native representation.
    for(let start=0;start<ordered.length;){
      if(ordered[start].dir!=="ltr"||!/^\p{Script=Latin}[\p{Script=Latin}\p{M}'’-]*$/u.test(ordered[start].text.trim())){start++;continue;}
      let end=start+1;
      while(end<ordered.length&&ordered[end].dir==="ltr"&&/^\p{Script=Latin}[\p{Script=Latin}\p{M}'’-]*$/u.test(ordered[end].text.trim()))end++;
      const run=ordered.slice(start,end);
      if(run.length>=3&&run.slice(1).every((item,i)=>item.x<run[i].x-1))ordered.splice(start,run.length,...run.slice().reverse());
      start=end;
    }
    for(let i=1;i+1<ordered.length;i++){
      const item=ordered[i];
      if(item.marker&&/^[-–—]$/u.test(item.text.trim())&&
        /\p{N}$/u.test(ordered[i-1].text.trim())&&/^\p{N}/u.test(ordered[i+1].text.trim()))item.marker=false;
    }
    let text = "";
    let previous = null;
    ordered.filter(function (item) { return !item.marker; }).forEach(function (item) {
      const part = item.text;
      if (!part) return;
      if (!previous) {
        text = part;
        previous = item;
        return;
      }
      const left = text.slice(-1);
      const right = part.charAt(0);
      const hasSpace = /\s$/u.test(text) || /^\s/u.test(part);
      const punctuationOnly = /^[،؛.!?:)\]}»]+$/u.test(part.trim());
      let addSpace = false;
      if (!hasSpace && left && right && !punctuationOnly) {
        const leftWord = WORD_END.test(left);
        const rightWord = WORD_START.test(right);
        if (leftWord && rightWord) {
          const latinBoundary = /[A-Za-z]/.test(left) && /[A-Za-z]/.test(right);
          if (latinBoundary) {
            const gap = Math.max(item.x - (previous.x + previous.width), previous.x - (item.x + item.width));
            addSpace = gap >= Math.max(0.7, Math.min(previous.fontSize, item.fontSize) * .095);
          } else if (previous.dir === item.dir && previous.dir === "ltr") {
            const gap = item.x - (previous.x + previous.width);
            addSpace = gap > Math.max(1.2, previous.fontSize * 0.16);
          } else if (previous.dir === item.dir && previous.dir === "rtl") {
            const gap = previous.x - (item.x + item.width);
            addSpace = gap > Math.max(1.2, previous.fontSize * 0.16);
          } else {
            addSpace = true;
          }
        } else if (leftWord && /^[([{«]/u.test(right)) {
          addSpace = true;
        }
      }
      text += (addSpace ? " " : "") + part;
      previous = item;
    });
    return cleanText(text)
      .replace(/([،؛])(?=[\p{L}\p{N}])/gu, "$1 ")
      .replace(/([:：])(?=[\p{L}\p{N}])/gu, "$1 ");
  }

  function lineBounds(line) {
    const left = Math.min.apply(null, line.items.map(function (item) { return item.x; }));
    const right = Math.max.apply(null, line.items.map(function (item) { return item.x + item.width; }));
    return { left: left, right: right, width: Math.max(0, right - left) };
  }

  // Some PDFs expose Arabic text as one positioned glyph per PDF.js item.
  // Rebuild those lines from geometry before structural classification.
  function rebuildGlyphItems(positioned) {
    const baselineLines = groupItemsIntoLines(positioned);
    const rebuiltItems = [];
    let rebuiltLineCount = 0;
    const gapDiagnostics = [];
    let nextIndex = 0;

    baselineLines.forEach(function (line) {
      const arabicItems = line.items.filter(function (item) {
        return /\p{Script=Arabic}/u.test(item.text);
      });
      const singleGlyphCount = arabicItems.filter(function (item) {
        const letters = item.text.replace(/\p{M}/gu, "");
        return Array.from(letters).length === 1;
      }).length;
      const glyphRatio = singleGlyphCount / Math.max(1, arabicItems.length);

      const visualGlyphs = arabicItems.length >= 2 && glyphRatio >= .5 && arabicItems.some(item =>
        /[\uFB50-\uFDFF\uFE70-\uFEFC]/u.test(item.text) && item.text.length <= 6);
      if (!visualGlyphs && (arabicItems.length < 8 || glyphRatio < 0.58)) {
        line.items.forEach(function (item) {
          item.index = nextIndex++;
          rebuiltItems.push(item);
        });
        return;
      }

      rebuiltLineCount++;
      const marks = line.items.filter(function (item) {
        return /^\p{M}+$/u.test(item.text);
      });
      const baseItems = line.items.filter(function (item) {
        return !/^\p{M}+$/u.test(item.text);
      });

      // Zero-width Arabic diacritics are often separate PDF.js items.
      // Attach each to its nearest glyph before reversing the visual RTL run.
      marks.forEach(function (mark) {
        let nearest = null;
        let distance = Infinity;
        baseItems.forEach(function (base) {
          const current = Math.abs((base.x + base.width / 2) - mark.x);
          if (current < distance) {
            distance = current;
            nearest = base;
          }
        });
        if (nearest && distance <= Math.max(4, nearest.fontSize * 0.65)) {
          nearest.text += mark.text;
        } else {
          baseItems.push(mark);
        }
      });

      const spatial = baseItems.slice().sort(function (a, b) {
        return a.x - b.x || a.index - b.index;
      });
      const fontSize = median(spatial.map(function (item) { return item.fontSize; })) || 10;
      const adjacentGaps = [];
      const gapSamples = [];
      for (let i = 1; i < spatial.length; i++) {
        const previous = spatial[i - 1];
        const current = spatial[i];
        if (previous.dir !== current.dir) continue;
        const gap = current.x - (previous.x + previous.width);
        if (Number.isFinite(gap) && gap >= 0) {
          adjacentGaps.push(gap);
          gapSamples.push({
            left: previous.text,
            right: current.text,
            gap: Math.round(gap * 100) / 100
          });
        }
      }
      adjacentGaps.sort(function (a, b) { return a - b; });
      const lowerGapSample = adjacentGaps.slice(0, Math.max(1, Math.ceil(adjacentGaps.length * 0.65)));
      const typicalGlyphGap = median(lowerGapSample);
      const wordGap = Math.max(
        fontSize * 0.09,
        Math.min(fontSize * 0.24, typicalGlyphGap * 1.8 + 0.45)
      );
      const percentile = function (ratio) {
        if (!adjacentGaps.length) return 0;
        return adjacentGaps[Math.min(adjacentGaps.length - 1, Math.floor((adjacentGaps.length - 1) * ratio))];
      };
      const bins = [
        { range: "0–0.5", count: 0 },
        { range: "0.5–1.5", count: 0 },
        { range: "1.5–2.5", count: 0 },
        { range: "2.5–3.5", count: 0 },
        { range: "3.5–5", count: 0 },
        { range: "5+", count: 0 }
      ];
      adjacentGaps.forEach(function (gap) {
        const bin = gap < 0.5 ? 0 : gap < 1.5 ? 1 : gap < 2.5 ? 2 : gap < 3.5 ? 3 : gap < 5 ? 4 : 5;
        bins[bin].count++;
      });
      gapDiagnostics.push({
        y: Math.round(line.y * 100) / 100,
        fontSize: Math.round(fontSize * 100) / 100,
        glyphGapCount: adjacentGaps.length,
        p50: Math.round(percentile(0.50) * 100) / 100,
        p65: Math.round(percentile(0.65) * 100) / 100,
        p80: Math.round(percentile(0.80) * 100) / 100,
        p90: Math.round(percentile(0.90) * 100) / 100,
        currentWordGap: Math.round(wordGap * 100) / 100,
        gapsAboveThreshold: adjacentGaps.filter(function (gap) { return gap > wordGap; }).length,
        gapSamples: gapSamples.slice(0, 40),
        bins: bins
      });
      const runs = [];
      let run = null;

      spatial.forEach(function (item) {
        const right = item.x + item.width;
        const gap = run ? item.x - run.right : Infinity;
        const sameDirection = run && run.dir === item.dir;
        if (!run || !sameDirection || gap > wordGap) {
          run = {
            dir: item.dir,
            items: [item],
            left: item.x,
            right: right
          };
          runs.push(run);
        } else {
          run.items.push(item);
          run.left = Math.min(run.left, item.x);
          run.right = Math.max(run.right, right);
        }
      });

      // Arabic lines are read from the rightmost run to the leftmost.
      // Characters inside an Arabic glyph run are likewise reversed by x;
      // Latin runs retain their normal left-to-right order.
      runs.sort(function (a, b) {
        return b.right - a.right || b.left - a.left;
      });

      runs.forEach(function (currentRun) {
        const ordered = currentRun.items.slice().sort(function (a, b) {
          return currentRun.dir === "rtl"
            ? b.x - a.x || b.index - a.index
            : a.x - b.x || a.index - b.index;
        });
        const text = ordered.map(function (item) { return item.text; }).join("");
        if (!text) return;
        rebuiltItems.push({
          text: text,
          x: currentRun.left,
          y: median(currentRun.items.map(function (item) { return item.y; })),
          width: Math.max(0, currentRun.right - currentRun.left),
          height: Math.max.apply(null, currentRun.items.map(function (item) { return item.height; })),
          fontSize: median(currentRun.items.map(function (item) { return item.fontSize; })) || fontSize,
          fontName: currentRun.items[0].fontName,
          fontFamily: currentRun.items[0].fontFamily,
          bold: currentRun.items.some(function (item) { return item.bold; }),
          dir: currentRun.dir,
          hasEOL: currentRun.items.some(function (item) { return item.hasEOL; }),
          index: nextIndex++
        });
      });
    });

    return { items: rebuiltItems, lineCount: rebuiltLineCount, gapDiagnostics: gapDiagnostics };
  }

  function classifyLine(line, context) {
    const text = line.text;
    const trimmed = text.trim();
    const bounds = lineBounds(line);
    const length = trimmed.length;
    const endsSentence = /[.!؟؛…»”'")\]\}]$/u.test(trimmed);
    const hasMarker = /^(?:[•●▪◦✓✔➢➤❖◆►]|[-–—]\s+|\d+[.)]?\s+|[أ-ي][.)]\s+)/u.test(trimmed);
    const markerOnly = /^(?:[•●▪◦✓✔➢➤❖◆►]|[-–—])$/u.test(trimmed);
    const contentItems = line.items.filter(function (item) { return !item.marker; });
    const boldRatio = contentItems.filter(function (item) { return item.bold; }).length / Math.max(1, contentItems.length);
    const sizeRatio = line.fontSize / Math.max(1, context.bodyFontSize);
    const dominantFontNames = context.dominantFontNames || [];
    const nonBodyFontRatio = contentItems.filter(function (item) {
      return item.fontName && dominantFontNames.indexOf(item.fontName) === -1;
    }).length / Math.max(1, contentItems.length);
    const hasSeparateMarker = line.items.some(function (item) { return item.marker; });
    const gapBefore = Number(line.gapBefore) || 0;
    const gapAfter = Number(line.gapAfter) || 0;

    if (!trimmed || markerOnly) return { type: "empty", confidence: 1 };

    const separateMarkers = line.items.filter(function (item) { return item.marker; });
    const hasDashMarker = separateMarkers.some(function (item) { return /^[-–—]$/.test(item.text.trim()); });
    const hasBulletGlyph = separateMarkers.some(function (item) { return !/^[-–—]$/.test(item.text.trim()); });
    const looksLikeBilingualTitle = length <= 125 && /[:：]/u.test(trimmed) && /[A-Za-z]{2,}/u.test(trimmed);
    const looksLikeShortColonTitle = length <= 95 && /[:：]\s*$/u.test(trimmed);

    // A standalone dash can be a visual heading marker, not a list bullet.
    if (hasDashMarker && (looksLikeBilingualTitle || looksLikeShortColonTitle)) {
      return { type: "heading", confidence: 0.94, signals: ["dash-heading-marker", looksLikeBilingualTitle ? "bilingual-title" : "colon-title"] };
    }
    if (hasBulletGlyph || (hasMarker && !hasDashMarker) || (hasSeparateMarker && !hasDashMarker)) {
      return { type: "bullet", confidence: 0.98 };
    }
    if (hasMarker && hasDashMarker) return { type: "bullet", confidence: 0.96 };

    let headingScore = 0;
    const signals = [];
    if (nonBodyFontRatio >= 0.8 && length <= 110) {
      headingScore += 1.35;
      signals.push("distinct-font");
    } else if (nonBodyFontRatio >= 0.5 && length <= 85) {
      headingScore += 0.75;
      signals.push("partly-distinct-font");
    }

    if (sizeRatio >= 1.32) { headingScore += 3; signals.push("larger-font"); }
    else if (sizeRatio >= 1.17) { headingScore += 2; signals.push("larger-font"); }
    else if (sizeRatio >= 1.08) { headingScore += 1; signals.push("slightly-larger-font"); }

    if (boldRatio >= 0.65) { headingScore += 1.8; signals.push("bold"); }
    else if (boldRatio >= 0.35) { headingScore += 0.8; signals.push("partly-bold"); }

    if (gapBefore >= context.bodyFontSize * 0.24) { headingScore += 0.4; signals.push("space-before"); }
    if (gapAfter >= context.bodyFontSize * 0.24) { headingScore += 0.25; signals.push("space-after"); }

    if (length <= 72) { headingScore += 0.15; signals.push("short-line"); }
    else if (length > 145) headingScore -= 1.5;

    if (looksLikeBilingualTitle) {
      headingScore += 1.3;
      signals.push("bilingual-title");
    }

    // A short line ending with a colon is a strong structural title signal,
    // even when the PDF uses the body font and has no separate dash marker.
    if (length <= 110 && /[:：]\s*$/u.test(trimmed)) {
      headingScore += 0.65;
      signals.push("colon-title");
    }

    if (endsSentence) headingScore -= 1.2;
    if (/[،,؛،]\s*$/u.test(trimmed)) headingScore -= 0.7;
    if (context.pageWidth > 0) {
      const center = (bounds.left + bounds.right) / 2;
      const pageCenter = context.pageWidth / 2;
      const centered = Math.abs(center - pageCenter) <= context.pageWidth * 0.12;
      if (centered && length <= 100) { headingScore += 0.3; signals.push("centered"); }
    }

    if (headingScore >= 3.0 && !endsSentence) {
      return { type: "heading", confidence: Math.min(0.96, 0.58 + headingScore * 0.07), signals: signals };
    }
    return { type: "text", confidence: Math.max(0.52, 0.92 - Math.max(0, headingScore) * 0.08), signals: signals };
  }

  // Detect thin filled vertical rules sharing a row span in PDF coordinates.
  // Ignore clipping paths, skewed paths, and isolated decorative rectangles.
  function gridRows(list, lib) {
    const ops = lib?.OPS, multiply = lib?.Util?.transform;
    if (!list || !ops || !multiply) return [];
    const bands = new Map(), stack = [];
    let m = [1,0,0,1,0,0];
    list.fnArray.forEach((op,i)=>{
      const a = list.argsArray[i];
      if (op === ops.save) stack.push(m);
      else if (op === ops.restore) m = stack.pop() || m;
      else if (op === ops.transform) m = multiply(m,a);
      else if (op === ops.constructPath && a?.[0] === ops.fill && a[2] && !m[1] && !m[2]) {
        const [l,b,r,t] = a[2];
        const width = Math.abs((r-l)*m[0]);
        if (!(width>0 && width<=2 && Math.abs((t-b)*m[3])>=9)) return;
        const y = b*m[3]+m[5], z = t*m[3]+m[5];
        const low = Math.min(y,z), high = Math.max(y,z);
        const key = Math.round(low)+"/"+Math.round(high);
        if (!bands.has(key)) bands.set(key,{low,high,x:[]});
        bands.get(key).x.push((l+r)*m[0]/2+m[4]);
      }
    });
    return Array.from(bands.values()).filter(row=>{
      row.x = row.x.sort((a,b)=>a-b).filter((x,i,xs)=>!i || x-xs[i-1]>2);
      return row.x.length>=4 && row.x.every((x,i)=>!i || x-row.x[i-1]>=18);
    });
  }

  function combineCells(items, rows) {
    if (!rows || rows.length<2 || rows.length>300) return items;
    const used = new Set(), merged = [];
    for (const {low,high,x} of rows) {
      const cells = x.slice(1).map(()=>[]);
      const parts = items.filter(p=>p.y>=low && p.y<high && p.x+p.width/2>=x[0] && p.x+p.width/2<x.at(-1));
      if (!parts.length || parts.some(p=>used.has(p))) continue;
      for (const p of parts) cells[x.findIndex(edge=>edge>p.x+p.width/2)-1].push(p);
      if (cells.filter(c=>c.length).length<2) continue;
      const values = cells.map(cell=>{
        const visual = cell.some(p=>/[\uFB50-\uFDFF\uFE70-\uFEFC]/u.test(p.text));
        let value = "";
        for (const line of groupItemsIntoLines(rebuildGlyphItems(cell).items)) {
          const wrapped = visual && /[A-Za-z]-$/.test(value) && line.items.some(p=>p.dir==="rtl");
          if (wrapped) line.items.sort((a,b)=>b.x-a.x).forEach((p,i)=>{p.index=i;});
          let segment = joinLineItems(line.items);
          if (visual) segment = segment.replace(/(\p{Script=Arabic})\.([A-Z][A-Za-z0-9-]*)$/u,"$1 $2.");
          if (visual && segment.indexOf(")")>=0 && segment.indexOf(")")<segment.indexOf("(")) segment = segment.replace(/\)\s*([^()]+?)\s*\(/gu," ($1)");
          value += (value && !(wrapped && /^\d/.test(segment)) ? " " : "") + segment;
        }
        return value.trim();
      });
      const rtl = parts[0].x > x.at(-2) || (parts[0].x>=x[1] && parts.some(p=>p.dir==="rtl"));
      if (rtl) values.reverse();
      parts.forEach(p=>used.add(p));
      merged.push({...parts[0],x:x[0],width:x.at(-1)-x[0],y:Math.max(...parts.map(p=>p.y)),
        tableRow:true,text:values.join(" | "),marker:false,dir:rtl?"rtl":"ltr"});
    }
    return items.filter(p=>!used.has(p)).concat(merged);
  }

  function extractPageLayout(items, styles, pageWidth, rows) {
    const originalPositioned = (items || []).filter(function (item) {
      return item && typeof item.str === "string" && item.str.trim();
    }).map(function (item, index) {
      return itemMetrics(item, index, styles || {});
    });
    if (!originalPositioned.length) return { text: "", lines: [], stats: { itemCount: 0, lineCount: 0, headingCount: 0, bulletCount: 0 } };

    const rebuilt = rebuildGlyphItems(combineCells(originalPositioned, rows));
    const positioned = rebuilt.items;
    const rawLines = groupItemsIntoLines(positioned).map(function (line) {
      line.text = joinLineItems(line.items);
      line.bounds = lineBounds(line);
      line.fontSize = median(line.items.map(function (item) { return item.fontSize; })) || 10;
      line.boldRatio = line.items.filter(function (item) { return item.bold; }).length / Math.max(1, line.items.length);
      return line;
    }).filter(function (line) { return Boolean(line.text); });

    const lineGaps = [];
    for (let i = 0; i < rawLines.length - 1; i++) {
      lineGaps.push(Math.max(0, rawLines[i].y - rawLines[i + 1].y));
    }
    const sortedGaps = lineGaps.filter(function (gap) { return gap > 0; }).sort(function (a, b) { return a - b; });
    const lowerGapCluster = sortedGaps.slice(0, Math.max(1, Math.ceil(sortedGaps.length * 0.35)));
    const typicalGap = median(lowerGapCluster) || median(rawLines.map(function (line) { return line.fontSize; })) * 1.2;

    const fontCounts = {};
    positioned.forEach(function (item) {
      if (item.fontName) fontCounts[item.fontName] = (fontCounts[item.fontName] || 0) + 1;
    });
    const dominantFontNames = Object.keys(fontCounts).sort(function (a, b) {
      return fontCounts[b] - fontCounts[a];
    }).slice(0, 1);
    const bodyFontSize = median(rawLines.filter(function (line) {
      return line.text.length > 24 && line.boldRatio < 0.8;
    }).map(function (line) { return line.fontSize; })) || median(rawLines.map(function (line) { return line.fontSize; })) || 10;
    const effectivePageWidth = Number(pageWidth) || Math.max.apply(null, positioned.map(function (item) { return item.x + item.width; }));

    rawLines.forEach(function (line, index) {
      line.gapBefore = index === 0 ? 0 : Math.max(0, rawLines[index - 1].y - line.y - rawLines[index - 1].fontSize);
      line.gapAfter = index === rawLines.length - 1 ? 0 : Math.max(0, line.y - rawLines[index + 1].y - line.fontSize);
      line.classification = classifyLine(line, {
        bodyFontSize: bodyFontSize,
        pageWidth: effectivePageWidth,
        dominantFontNames: dominantFontNames
      });
      line.verticalGapFromPrevious = index === 0 ? 0 : rawLines[index - 1].y - line.y;
    });

    // Join wrapped English continuation lines to their bilingual heading.
    // Matching font, right alignment, and normal line spacing distinguish a wrap
    // from a separate heading without relying on subject-specific vocabulary.
    for (let i = 1; i < rawLines.length; i++) {
      const previous = rawLines[i - 1];
      const current = rawLines[i];
      const previousFonts = previous.items.filter(function (item) { return !item.marker; }).map(function (item) { return item.fontName; });
      const currentItems = current.items.filter(function (item) { return !item.marker; });
      const currentIsEnglish = currentItems.length > 0 && currentItems.every(function (item) { return item.dir === "ltr"; });
      const sharesFont = currentItems.some(function (item) { return previousFonts.indexOf(item.fontName) !== -1; });
      const isWrappedHeading = previous.classification.type === "heading" &&
        /[:：]/u.test(previous.text) &&
        /[A-Za-z]{2,}/u.test(previous.text) &&
        currentIsEnglish &&
        current.text.length <= 55 &&
        sharesFont &&
        Math.abs(previous.bounds.right - current.bounds.right) <= bodyFontSize * 0.75 &&
        current.verticalGapFromPrevious <= Math.max(typicalGap * 1.35, bodyFontSize * 1.35);
      if (isWrappedHeading) {
        previous.text = (previous.text + " " + current.text).replace(/\s+/g, " ").trim();
        previous.items = previous.items.concat(current.items);
        previous.bounds.right = Math.max(previous.bounds.right, current.bounds.right);
        previous.bounds.left = Math.min(previous.bounds.left, current.bounds.left);
        previous.classification.signals = (previous.classification.signals || []).concat("wrapped-title-continuation");
        rawLines.splice(i, 1);
        i--;
      }
    }

    const outputBlocks = [];
    let paragraphLines = [];
    function flushParagraph() {
      if (!paragraphLines.length) return;
      const value = paragraphLines.map(function (line) { return line.text; }).join(" ").replace(/\s+/g, " ").trim();
      if (value) outputBlocks.push({ type: "paragraph", text: value });
      paragraphLines = [];
    }

    rawLines.forEach(function (line, index) {
      const type = line.classification.type;
      if (line.items.some(p=>p.tableRow)) {
        flushParagraph();
        outputBlocks.push({type:"row",text:line.text});
        return;
      }
      if (type === "empty") return;
      if (type === "heading" || type === "bullet") {
        flushParagraph();
        outputBlocks.push({ type: type, text: line.text, confidence: line.classification.confidence });
        return;
      }

      const previous = rawLines[index - 1];
      const previousBlock = outputBlocks[outputBlocks.length - 1];
      const alignedBulletContinuation = previous &&
        previous.classification.type === "bullet" &&
        line.verticalGapFromPrevious <= Math.max(typicalGap * 1.25, bodyFontSize * 1.18) &&
        Math.abs(previous.bounds.right - line.bounds.right) <= bodyFontSize * 0.9 &&
        line.text.length <= 90;
      if (alignedBulletContinuation && previousBlock && previousBlock.type === "bullet") {
        previousBlock.text = (previousBlock.text + " " + line.text).replace(/\s+/g, " ").trim();
        return;
      }
      const largeGap = previous && line.verticalGapFromPrevious > Math.max(typicalGap * 1.16, bodyFontSize * 1.18);
      const startsLikeContinuation = /^[،؛,.%)\]}]/u.test(line.text);
      const previousLineIsOpen = previous && !TERMINAL_PUNCTUATION.test(previous.text.trim());
      const alignedShortContinuation = previousLineIsOpen &&
        line.text.length <= 48 &&
        Math.abs(previous.bounds.right - line.bounds.right) <= bodyFontSize * 0.65 &&
        Math.abs(previous.fontSize - line.fontSize) <= bodyFontSize * 0.08;
      if (largeGap && paragraphLines.length && !startsLikeContinuation && !alignedShortContinuation) flushParagraph();
      paragraphLines.push(line);
    });
    flushParagraph();

    const headingCount = outputBlocks.filter(function (block) { return block.type === "heading"; }).length;
    const bulletCount = outputBlocks.filter(function (block) { return block.type === "bullet"; }).length;
    const text = outputBlocks.map(function (block) {
      if (block.type === "heading") return "## " + block.text.replace(/^#+\s*/, "");
      if (block.type === "bullet") return "- " + block.text.replace(/^(?:[•●▪◦✓✔➢➤❖◆►]|[-–—]\s*|\d+[.)]\s*|[أ-ي][.)]\s*)/u, "").trim();
      return block.text;
    }).join("\n\n");

    return {
      text: text,
      blocks: outputBlocks,
      lines: rawLines.map(function (line) {
        return {
          text: line.text,
          y: Math.round(line.y * 100) / 100,
          left: line.bounds.left,
          right: line.bounds.right,
          fontSize: Math.round(line.fontSize * 100) / 100,
          boldRatio: Math.round(line.boldRatio * 100) / 100,
          gapBefore: Math.round(line.gapBefore * 100) / 100,
          gapAfter: Math.round(line.gapAfter * 100) / 100,
          type: line.classification.type,
          confidence: Math.round((line.classification.confidence || 0) * 100) / 100,
          signals: line.classification.signals || [],
          fontNames: Array.from(new Set(line.items.map(function (item) { return item.fontName; }).filter(Boolean))),
          hasSeparateMarker: line.items.some(function (item) { return item.marker; })
        };
      }),
      stats: {
        itemCount: originalPositioned.length,
        reconstructedGlyphLines: rebuilt.lineCount,
        glyphGapDiagnostics: rebuilt.gapDiagnostics,
        lineCount: rawLines.length,
        headingCount: headingCount,
        bulletCount: bulletCount,
        paragraphCount: outputBlocks.filter(function (block) { return block.type === "paragraph"; }).length,
        bodyFontSize: Math.round(bodyFontSize * 100) / 100,
        typicalLineGap: Math.round(typicalGap * 100) / 100,
        dominantFontNames: dominantFontNames
      }
    };
  }

  function organizeStoredText(sourceText) {
    const source = String(sourceText || "").replace(/\r/g, "").replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, "").trim();
    if (!source) return { text: "", pageCount: 0, headingCount: 0, bulletCount: 0, paragraphCount: 0 };

    const pagePattern = /(?:^|\n)\s*[—–-]\s*الصفحة\s+(\d+)\s*[—–-]\s*(?:\n|$)/g;
    const markers = [];
    let match;
    while ((match = pagePattern.exec(source)) !== null) {
      markers.push({ number: Number(match[1]), start: match.index, bodyStart: pagePattern.lastIndex });
    }
    const pages = markers.length ? markers.map(function (entry, index) {
      return {
        number: entry.number,
        text: source.slice(entry.bodyStart, index + 1 < markers.length ? markers[index + 1].start : source.length).trim()
      };
    }) : [{ number: 0, text: source }];

    let headingCount = 0;
    let bulletCount = 0;
    let paragraphCount = 0;
    const rendered = pages.map(function (page) {
      const lines = page.text.split("\n");
      const output = [];
      let paragraph = [];
      function flush() {
        const value = paragraph.join(" ").replace(/\s+/g, " ").trim();
        if (value) {
          output.push(value);
          paragraphCount++;
        }
        paragraph = [];
      }
      lines.forEach(function (raw) {
        const line = cleanText(raw);
        if (!line) { flush(); return; }
        if (/^#{1,6}\s+/.test(line)) {
          flush();
          output.push("## " + line.replace(/^#{1,6}\s+/, "").trim());
          headingCount++;
          return;
        }
        if (/^(?:[-*+]\s+|[•●▪◦✓✔➢➤❖◆►]\s*)/.test(line)) {
          flush();
          output.push("- " + line.replace(/^(?:[-*+]\s+|[•●▪◦✓✔➢➤❖◆►]\s*)/, "").trim());
          bulletCount++;
          return;
        }
        paragraph.push(line);
      });
      flush();
      return { number: page.number, text: output.join("\n\n") };
    });

    // Join only a clear sentence continuation across a page boundary.
    for (let i = 0; i < rendered.length - 1; i++) {
      const current = rendered[i];
      const next = rendered[i + 1];
      const currentLines = current.text.split("\n\n").filter(Boolean);
      const nextLines = next.text.split("\n\n").filter(Boolean);
      if (!currentLines.length || !nextLines.length) continue;
      const last = currentLines[currentLines.length - 1];
      const first = nextLines[0];
      const isStructured = /^##\s|^-\s/.test(last) || /^##\s|^-\s/.test(first);
      if (!isStructured && !TERMINAL_PUNCTUATION.test(last) && first.length > 12) {
        currentLines[currentLines.length - 1] = last + " " + first;
        nextLines.shift();
        current.text = currentLines.join("\n\n");
        next.text = nextLines.join("\n\n");
      }
    }

    const text = rendered.map(function (page) {
      return (page.number ? "— الصفحة " + page.number + " —\n" : "") + page.text;
    }).join("\n\n").trim();

    return {
      text: text,
      pageCount: pages.length,
      headingCount: headingCount,
      bulletCount: bulletCount,
      paragraphCount: paragraphCount
    };
  }

  window.MedStepAILayoutEngine = Object.freeze({
    version: ENGINE_VERSION,
    gridRows,
    extractPageLayout: extractPageLayout,
    organizeStoredText: organizeStoredText
  });
})();