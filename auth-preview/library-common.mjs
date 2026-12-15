const idPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const limits = { title: 120, subject: 80, description: 600 };
export const MAX_PDF_BYTES = 20 * 1024 * 1024;

export function validLibraryId(id) {
  return typeof id === "string" && id.length <= 64 && idPattern.test(id);
}

export function lectureMetadata(input) {
  const result = {};
  for (const [field, max] of Object.entries(limits)) {
    const value = typeof input?.[field] === "string" ? input[field].trim() : "";
    if (!value || value.length > max || value.includes("\u0000")) return null;
    result[field] = value;
  }
  return result;
}

export function validLibraryPdf(file) {
  const decoder = new TextDecoder("latin1");
  return file.byteLength <= MAX_PDF_BYTES && decoder.decode(file.subarray(0, 5)) === "%PDF-" &&
    /%%EOF\s*$/.test(decoder.decode(file.subarray(-1024)));
}
