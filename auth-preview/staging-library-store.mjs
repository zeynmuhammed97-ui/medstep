const pdfChunkBytes = 1024 * 1024;
const summary = "id, title, subject, description, status, revision, pdf_bytes IS NOT NULL AS hasFile";

export function stagingLibraryStore(storage) {
  const sql = storage.sql;
  sql.exec(`CREATE TABLE IF NOT EXISTS lectures (
    id TEXT PRIMARY KEY NOT NULL, title TEXT NOT NULL, subject TEXT NOT NULL, description TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('draft', 'published')), pdf_bytes INTEGER,
    revision INTEGER NOT NULL DEFAULT 1, CHECK (status != 'published' OR pdf_bytes IS NOT NULL)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS lecture_pdf_chunks (
    lecture_id TEXT NOT NULL REFERENCES lectures(id), part INTEGER NOT NULL, bytes BLOB NOT NULL,
    PRIMARY KEY (lecture_id, part)
  ) STRICT;`);
  const one = (statement, ...args) => sql.exec(statement, ...args).toArray()[0];
  const entry = id => one(`SELECT ${summary} FROM lectures WHERE id = ?`, id);

  function readPdf(id, publishedOnly) {
    const row = one("SELECT pdf_bytes FROM lectures WHERE id = ? AND (? = 0 OR status = 'published')", id, Number(publishedOnly));
    if (!row?.pdf_bytes) return null;
    const parts = sql.exec("SELECT bytes FROM lecture_pdf_chunks WHERE lecture_id = ? ORDER BY part", id).toArray();
    const file = new Blob(parts.map(part => part.bytes), { type: "application/pdf" });
    if (file.size !== row.pdf_bytes) throw new Error("Incomplete library PDF");
    return file;
  }

  return {
    entry,
    list: () => sql.exec(`SELECT ${summary} FROM lectures ORDER BY rowid`).toArray(),
    listPublished: () => sql.exec("SELECT id, title, subject, description FROM lectures WHERE status = 'published' ORDER BY rowid").toArray(),
    pdf: id => readPdf(id, false),
    publishedPdf: id => readPdf(id, true),
    createDraft(id, { title, subject, description }) {
      sql.exec("INSERT OR IGNORE INTO lectures (id, title, subject, description, status) VALUES (?, ?, ?, ?, 'draft')",
        id, title, subject, description);
      const row = entry(id);
      return row?.status === "draft" && row.revision === 1 && row.title === title && row.subject === subject && row.description === description ? row : null;
    },
    editDraft(id, revision, { title, subject, description }) {
      return one(`UPDATE lectures SET title = ?, subject = ?, description = ?, revision = revision + 1
        WHERE id = ? AND revision = ? AND status = 'draft' RETURNING ${summary}`, title, subject, description, id, revision);
    },
    setPdf(id, revision, file) {
      return storage.transactionSync(() => {
        const row = one(`UPDATE lectures SET pdf_bytes = ?, revision = revision + 1
          WHERE id = ? AND revision = ? AND status = 'draft' RETURNING ${summary}`, file.byteLength, id, revision);
        if (!row) return null;
        sql.exec("DELETE FROM lecture_pdf_chunks WHERE lecture_id = ?", id);
        for (let offset = 0; offset < file.byteLength; offset += pdfChunkBytes) {
          const chunk = file.slice(offset, offset + pdfChunkBytes);
          sql.exec("INSERT INTO lecture_pdf_chunks (lecture_id, part, bytes) VALUES (?, ?, ?)",
            id, offset / pdfChunkBytes, chunk.buffer);
        }
        return row;
      });
    },
    setStatus(id, revision, status) {
      return one(`UPDATE lectures SET status = ?, revision = revision + 1
        WHERE id = ? AND revision = ? AND status <> ? AND (? = 'draft' OR pdf_bytes IS NOT NULL) RETURNING ${summary}`,
        status, id, revision, status, status);
    }
  };
}
