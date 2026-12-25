// Chat documents stay under the verified owner's existing studyPlans collection.
// A clear changes the generation; stale offline additions cannot resurrect it.
export const initialNuwaGeneration = "initial";
export const maxNuwaBytes = 800 * 1024;
export function nuwaRecordId(lectureId) {
  return lectureId === "" ? "nuwa-chat-general" :
    typeof lectureId === "string" && /^[A-Za-z0-9_.:~-]{1,256}$/.test(lectureId) &&
    !["__proto__", "constructor", "prototype"].includes(lectureId) ? "nuwa-chat-lecture-" + lectureId : "";
}
export function normalizeNuwaMessages(messages) {
  return (Array.isArray(messages) ? messages : []).filter(m => m && ["user","assistant"].includes(m.role) &&
    typeof m.text === "string" && typeof m.savedAt === "string").slice(-30).map(m => ({
    role:m.role, text:m.text, savedAt:m.savedAt,
    aiGenerated:Boolean(m.aiGenerated), pageNumber:Number(m.pageNumber)||0, pageCount:Number(m.pageCount)||0,
    studySheet:Boolean(m.studySheet), sourceLectureId:String(m.sourceLectureId||""),
    sourcePages:Array.isArray(m.sourcePages)?m.sourcePages.map(Number).filter(Number.isFinite).slice(0,100):[],
    matchedTerms:Array.isArray(m.matchedTerms)?m.matchedTerms.map(String).slice(0,30):[],
    hasReplacementChars:Boolean(m.hasReplacementChars), organized:Boolean(m.organized),
    headingCount:Number(m.headingCount)||0, paragraphCount:Number(m.paragraphCount)||0,
    bulletCount:Number(m.bulletCount)||0, hasMore:Boolean(m.hasMore),
    sourceNote:String(m.sourceNote||"").slice(0,200), historyScope:String(m.historyScope||"")
  }));
}
const key = m => JSON.stringify([m.role,m.savedAt,m.text]);
export function nuwaAdditions(before, after) {
  const seen = new Set(normalizeNuwaMessages(before).map(key));
  return normalizeNuwaMessages(after).filter(m => !seen.has(key(m)));
}
function mergeMessages(before, after) {
  const messages = new Map(normalizeNuwaMessages(before).map(m => [key(m),m]));
  for (const m of normalizeNuwaMessages(after)) messages.set(key(m),m);
  return [...messages.values()].sort((a,b)=>a.savedAt.localeCompare(b.savedAt)).slice(-30);
}
export function normalizeNuwaRecord(value) {
  if (!value || typeof value.generation !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(value.generation) ||
      !Number.isSafeInteger(value.revision) || value.revision < 1 || !Array.isArray(value.messages)) return null;
  return {generation:value.generation, revision:value.revision, messages:normalizeNuwaMessages(value.messages)};
}
export function combineNuwaEdits(previous, next) {
  if (!previous || next.clear || previous.generation !== next.generation) return next;
  return {...previous, ...next, clear:Boolean(previous.clear), seed:mergeMessages(previous.seed,next.seed),
    additions:mergeMessages(previous.additions,next.additions)};
}
export function applyNuwaEdit(raw, edit) {
  const previous = normalizeNuwaRecord(raw);
  if (!edit || typeof edit.generation !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(edit.generation)) return previous;
  // Seed previously local chat only if the account has never stored this conversation.
  if (previous && !edit.clear && previous.generation !== edit.generation) return previous;
  const cleared = Boolean(edit.clear && previous?.generation !== edit.generation);
  const base = cleared ? [] : previous?.messages ?? normalizeNuwaMessages(edit.seed);
  const messages = mergeMessages(base, edit.additions);
  // Bound cloud documents, retaining as many of the newest messages as fit.
  while (messages.length && new TextEncoder().encode(JSON.stringify(messages)).length > maxNuwaBytes) messages.shift();
  if (previous && previous.generation === edit.generation && JSON.stringify(previous.messages) === JSON.stringify(messages)) return previous;
  return {generation:edit.generation, revision:(previous?.revision || 0)+1, messages};
}
