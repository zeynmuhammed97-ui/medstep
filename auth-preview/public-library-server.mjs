import { readFile } from "node:fs/promises";
import { renderLibraryPage } from "./library-panels.mjs";

const libraryRoot = new URL("./public-library/", import.meta.url);

export const publicLibraryPolicy = [
  "default-src 'none'", "script-src 'self'", "worker-src 'self'", "style-src 'self'", "font-src 'self'", "img-src 'self' data:", "connect-src 'self'",
  "form-action 'none'", "frame-ancestors 'none'", "base-uri 'none'"
].join("; ");

const textAsset = {
  "/library/": ["index.html", "text/html; charset=utf-8"],
  "/library/medstep.css": ["../../style.css", "text/css; charset=utf-8"],
  "/library/view.mjs": ["view.mjs", "text/javascript; charset=utf-8"],
  "/library/library.css": ["library.css", "text/css; charset=utf-8"],
  "/library/pdf.mjs": ["../node_modules/pdfjs-dist/build/pdf.mjs", "text/javascript; charset=utf-8"],
  "/library/pdf.worker.mjs": ["../node_modules/pdfjs-dist/build/pdf.worker.mjs", "text/javascript; charset=utf-8"]
};

export function createPublicLibrary(getStore) {
  return async function servePublicLibrary(path, response) {
    if (path === "/library") return response.writeHead(308, { Location: "/library/" }).end();
    if (Object.hasOwn(textAsset, path)) {
      const [relative, mime] = textAsset[path];
      let content = await readFile(new URL(relative, libraryRoot), "utf8");
      if (path === "/library/medstep.css") content = content.replace(/^[\t ]*@import [^\r\n]+(?:\r?\n|$)/gm, "");
      const headers = { "Content-Type": mime };
      if (path === "/library/") {
        headers["Content-Security-Policy"] = publicLibraryPolicy;
        content = renderLibraryPage(content);
      }
      return response.writeHead(200, headers).end(content);
    }

    const isCatalog = path === "/library/catalog.json";
    const id = /^\/library\/files\/([a-z0-9-]+)\.pdf$/.exec(path)?.[1];
    if (!id && !isCatalog) return response.writeHead(404).end();
    let store;
    try { store = await getStore(); }
    catch { return response.writeHead(503).end(); }
    if (isCatalog) {
      return response.writeHead(200, { "Content-Type": "application/json; charset=utf-8" }).end(JSON.stringify(store.listPublished()));
    }
    const file = store.publishedPdf(id);
    if (!file) return response.writeHead(404).end();
    return response.writeHead(200, {
      "Content-Type": "application/pdf",
      "Content-Length": file.length,
      "Content-Disposition": `inline; filename="${id}.pdf"`,
      "Content-Security-Policy": "sandbox"
    }).end(file);
  };
}
