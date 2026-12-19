import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { lectureMetadata, validLibraryId, validLibraryPdf } from "./library-common.mjs";

const seedRoot = new URL("./public-library/", import.meta.url);
const filePattern = /^[a-z0-9]+(?:-[a-z0-9]+)*\.pdf$/;

async function seedLibrary(db) {
  if (db.prepare("PRAGMA user_version").get().user_version) return;
  const source = JSON.parse(await readFile(new URL("catalog.json", seedRoot), "utf8"));
  if (!Array.isArray(source)) throw new Error("Public library catalog must be an array.");
  const seen = new Set();
  const rows = await Promise.all(source.map(async item => {
    const metadata = lectureMetadata(item);
    if (!validLibraryId(item?.id) || seen.has(item.id) || !metadata || !["draft", "published"].includes(item.status) ||
        typeof item.file !== "string" || !filePattern.test(item.file)) throw new Error("Invalid public library seed entry.");
    seen.add(item.id);
    const file = await readFile(new URL("files/" + item.file, seedRoot));
    if (!validLibraryPdf(file)) throw new Error("Invalid PDF in public library seed.");
    return { ...metadata, id: item.id, status: item.status, file };
  }));

  const insert = db.prepare("INSERT OR IGNORE INTO lectures (id, title, subject, description, status, pdf) VALUES (?, ?, ?, ?, ?, ?)");
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const row of rows) insert.run(row.id, row.title, row.subject, row.description, row.status, row.file);
    db.exec("PRAGMA user_version = 1; COMMIT;");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export async function openLibraryStore(path = ":memory:") {
  const db = new DatabaseSync(path);
  try {
    db.exec(`PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS lectures (
        id TEXT PRIMARY KEY NOT NULL, title TEXT NOT NULL, subject TEXT NOT NULL, description TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('draft', 'published')), pdf BLOB,
        revision INTEGER NOT NULL DEFAULT 1, CHECK (status != 'published' OR pdf IS NOT NULL)
      ) STRICT;`);
    await seedLibrary(db);
    const summary = "id, title, subject, description, status, revision, pdf IS NOT NULL AS hasFile";
    const all = db.prepare(`SELECT ${summary} FROM lectures ORDER BY rowid`);
    const byId = db.prepare(`SELECT ${summary} FROM lectures WHERE id = ?`);
    const published = db.prepare("SELECT id, title, subject, description FROM lectures WHERE status = 'published' ORDER BY rowid");
    const publicPdf = db.prepare("SELECT pdf FROM lectures WHERE id = ? AND status = 'published'");
    const adminPdf = db.prepare("SELECT pdf FROM lectures WHERE id = ?");
    const create = db.prepare("INSERT OR IGNORE INTO lectures (id, title, subject, description, status) VALUES (?, ?, ?, ?, 'draft')");
    const edit = db.prepare(`UPDATE lectures SET title = ?, subject = ?, description = ?, revision = revision + 1
      WHERE id = ? AND revision = ? AND status = 'draft' RETURNING ${summary}`);
    const upload = db.prepare(`UPDATE lectures SET pdf = ?, revision = revision + 1
      WHERE id = ? AND revision = ? AND status = 'draft' RETURNING ${summary}`);
    const changeStatus = db.prepare(`UPDATE lectures SET status = ?, revision = revision + 1
      WHERE id = ? AND revision = ? AND status <> ? AND (? = 'draft' OR pdf IS NOT NULL) RETURNING ${summary}`);

    return {
      close: () => db.close(),
      list: () => all.all(),
      listPublished: () => published.all(),
      pdf: id => adminPdf.get(id)?.pdf,
      publishedPdf: id => publicPdf.get(id)?.pdf,
      createDraft(id, metadata) {
        const { title, subject, description } = metadata;
        create.run(id, title, subject, description);
        const row = byId.get(id);
        return row && row.status === "draft" && row.revision === 1 && row.title === title && row.subject === subject && row.description === description ? row : null;
      },
      editDraft: (id, revision, { title, subject, description }) => edit.get(title, subject, description, id, revision),
      setPdf: (id, revision, file) => upload.get(file, id, revision),
      setStatus: (id, revision, status) => changeStatus.get(status, id, revision, status, status),
      entry: id => byId.get(id)
    };
  } catch (error) {
    db.close();
    throw error;
  }
}
