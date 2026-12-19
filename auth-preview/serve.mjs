import { createServer } from "node:http";
import { mkdir, readFile } from "node:fs/promises";
import { basename, extname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { EMULATOR_ORIGIN, FIRESTORE_ORIGIN } from "./preview-config.mjs";
import { createPublicLibrary } from "./public-library-server.mjs";
import { openLibraryStore } from "./library-store.mjs";
import { studyPages } from "./study-html.mjs";
import { credentialPanels } from "./account-credentials-html.mjs";
import { ADMIN_API, serveLibraryAdmin } from "./library-admin-server.mjs";
import { installCsp, installFiles } from "../scripts/prepare-public-pages.mjs";

const location = new URL("./", import.meta.url);
const root = new URL("../", location);
const installPaths = new Set(installFiles.map(file => "/" + file));
const contentTypes = {
  ".html": "text/html; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".woff2": "font/woff2",
  ".wasm": "application/wasm"
};
const cloudAuthOrigins = "https://identitytoolkit.googleapis.com https://securetoken.googleapis.com";
const accountPolicy = cloudTest => [
  "default-src 'none'", "script-src 'self'", "style-src 'self'", "img-src 'self'",
  "font-src 'self'", "manifest-src 'self'",
  "connect-src " + (cloudTest ? cloudAuthOrigins : EMULATOR_ORIGIN + " " + FIRESTORE_ORIGIN), "form-action 'none'",
  "frame-ancestors 'none'", "base-uri 'none'"
].join("; ");
const adminPolicy = [
  "default-src 'none'", "script-src 'self'", "style-src 'self'", "font-src 'self'", "img-src 'self' data:",
  "worker-src 'self'", "connect-src 'self' https://medstep-quiz.zeynmuhammed97.workers.dev " + EMULATOR_ORIGIN,
  "form-action 'none'", "frame-ancestors 'none'", "base-uri 'none'"
].join("; ");
const studyCsp = [
  "default-src 'self' data: blob:", "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'", "connect-src 'self' " + EMULATOR_ORIGIN + " " + FIRESTORE_ORIGIN,
  "form-action 'none'", "frame-ancestors 'none'", "base-uri 'self'"
].join("; ");
const studentStudyCsp = [
  "default-src 'self' data: blob:", "script-src 'self' 'unsafe-inline'", "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'", "connect-src 'self' blob: " + EMULATOR_ORIGIN + " " + FIRESTORE_ORIGIN,
  "form-action 'none'", "frame-ancestors 'none'", "base-uri 'self'"
].join("; ");

export function cloudTestSettings(settings) {
  const { apiKey, authDomain, projectId } = settings?.firebase ?? {};
  const inbox = typeof settings?.inbox === "string" ? settings.inbox.trim().toLowerCase() : "";
  if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(projectId ?? "") || projectId.startsWith("demo-") ||
      !/^[A-Za-z0-9_-]{1,100}$/.test(apiKey ?? "") || authDomain !== projectId + ".firebaseapp.com" ||
      !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(inbox) || inbox.endsWith(".test")) {
    throw new Error("Use the isolated Firebase project's Web app config and a designated test inbox.");
  }
  return { firebase: { apiKey, authDomain, projectId }, inbox };
}

export async function startPreview(port = 4173, cloud = null, libraryDbPath = ":memory:", { studentTools = false } = {}) {
  const cloudTest = cloud === null ? null : cloudTestSettings(cloud);
  const previewCsp = accountPolicy(cloudTest);
  const outdir = resolve(fileURLToPath(location), "bundle");
  const files = await build({
    absWorkingDir: fileURLToPath(location),
    entryPoints: cloudTest ? { "account/account": "account.mjs" } : {
      "account/account": "account.mjs", "account/home": "home-account.mjs",
      "study/view": "study-view.mjs", "admin/admin": "publisher/admin.mjs"
    },
    outdir,
    format: "esm",
    bundle: true,
    write: false,
    charset: "utf8",
    splitting: true,
    chunkNames: "chunks/[name]-[hash]",
    define: { __MEDSTEP_CLOUD_TEST__: JSON.stringify(cloudTest), __MEDSTEP_STAGING__: "null" },
    legalComments: "inline"
  });
  const accountScript = files.outputFiles.find(file => basename(file.path) === "account.js").contents;
  const accountHomeScript = files.outputFiles.find(file => basename(file.path) === "home.js")?.contents;
  const studentStudyScript = files.outputFiles.find(file => basename(file.path) === "view.js")?.contents;
  const adminScript = files.outputFiles.find(file => basename(file.path) === "admin.js")?.contents;
  const bundleChunks = new Map(files.outputFiles
    .filter(file => relative(outdir, file.path).startsWith("chunks/"))
    .map(file => ["/" + relative(outdir, file.path), file.contents]));
  let storePromise;
  const getStore = () => (storePromise ??= openLibraryStore(libraryDbPath).catch(error => { storePromise = undefined; throw error; }));
  const publicLibrary = cloudTest ? null : createPublicLibrary(getStore);
  const libraryLink = publicLibrary ? '<a class="btn btn-ghost" href="/library/">المكتبة العامة</a>' : "";
  const accountHtml = (await readFile(new URL("index.html", location), "utf8"))
    .replace("<!-- account-credential-panels -->", credentialPanels);
  const accountCss = await readFile(new URL("account.css", location));
  const studentStudyCss = cloudTest ? null : await readFile(new URL("study-view.css", location));
  const { studyHtml, studentStudyHtml } = studyPages(await readFile(new URL("index.html", root), "utf8"), libraryLink, "", !cloudTest, studentTools && !cloudTest);

  const server = createServer(async (request, response) => {
    try {
      const requestUrl = new URL(request.url, "http://127.0.0.1");
      const path = decodeURIComponent(requestUrl.pathname);
      if (path.split("/").some(part => part.startsWith(".")) || path.includes("\\")) {
        response.writeHead(404).end();
        return;
      }
      response.setHeader("Cache-Control", "no-store");
      response.setHeader("Referrer-Policy", "no-referrer");
      response.setHeader("X-Content-Type-Options", "nosniff");

      if (!cloudTest && (path === ADMIN_API || path.startsWith(ADMIN_API + "/"))) {
        await serveLibraryAdmin(request, response, path, getStore);
      } else if (request.method !== "GET") {
        response.writeHead(404).end();
      } else if (!cloudTest && path === "/admin") {
        response.writeHead(308, { Location: "/admin/" }).end();
      } else if (!cloudTest && path === "/admin/") {
        const html = await readFile(new URL("publisher/index.html", location));
        response.writeHead(200, { "Content-Type": contentTypes[".html"], "Content-Security-Policy": adminPolicy }).end(html);
      } else if (!cloudTest && path === "/admin/admin.js") {
        response.writeHead(200, { "Content-Type": contentTypes[".js"] }).end(adminScript);
      } else if (!cloudTest && path === "/admin/admin.css") {
        const css = await readFile(new URL("publisher/admin.css", location));
        response.writeHead(200, { "Content-Type": contentTypes[".css"] }).end(css);
      } else if (publicLibrary && (path === "/library" || path.startsWith("/library/"))) {
        await publicLibrary(path, response);
      } else if (path === "/account") {
        response.writeHead(308, { Location: "/account/" }).end();
      } else if (path === "/account/" || path === "/account/action") {
        response.writeHead(200, { "Content-Type": contentTypes[".html"], "Content-Security-Policy": previewCsp }).end(accountHtml);
      } else if (bundleChunks.has(path)) {
        response.writeHead(200, { "Content-Type": contentTypes[".js"] }).end(bundleChunks.get(path));
      } else if (path === "/account/account.js") {
        response.writeHead(200, { "Content-Type": contentTypes[".js"] }).end(accountScript);
      } else if (!cloudTest && path === "/account/home.js") {
        response.writeHead(200, { "Content-Type": contentTypes[".js"] }).end(accountHomeScript);
      } else if (path === "/account/account.css") {
        response.writeHead(200, { "Content-Type": contentTypes[".css"] }).end(accountCss);
      } else if (!cloudTest && path === "/study/") {
        const html = studentTools ? studentStudyHtml.replace("<html ", "<html data-student-tools data-account-pdfs ") : studentStudyHtml;
        response.writeHead(200, { "Content-Type": contentTypes[".html"], "Content-Security-Policy": studentStudyCsp }).end(html);
      } else if (!cloudTest && path === "/study/view.js") {
        response.writeHead(200, { "Content-Type": contentTypes[".js"] }).end(studentStudyScript);
      } else if (!cloudTest && path === "/study/view.css") {
        response.writeHead(200, { "Content-Type": contentTypes[".css"] }).end(studentStudyCss);
      } else if (!cloudTest && ["/study/pdf.mjs", "/study/pdf.worker.mjs"].includes(path)) {
        const file = await readFile(new URL("node_modules/pdfjs-dist/build/" + basename(path), location));
        response.writeHead(200, { "Content-Type": contentTypes[".js"] }).end(file);
      } else if (path === "/" || path === "/index.html") {
        const html = studentTools && !cloudTest ? studyHtml.replace("<html ", "<html data-student-tools data-account-study-home data-account-pdfs ") : studyHtml;
        response.writeHead(200, { "Content-Type": contentTypes[".html"], "Content-Security-Policy": studyCsp }).end(html);
      } else if (path === "/install") {
        response.writeHead(308, { Location: "/install/" }).end();
      } else if (path === "/install/" || installPaths.has(path)) {
        const file = path === "/install/" ? "/install/index.html" : path;
        const body = await readFile(new URL(file.slice(1), root));
        response.writeHead(200, { "Content-Type": contentTypes[extname(file)], "Content-Security-Policy": installCsp }).end(body);
      } else if (
        path.startsWith("/assets/") ||
        path === "/manifest.webmanifest" ||
        (path === "/" + basename(path) && [".js", ".css"].includes(extname(path)))
      ) {
        const file = await readFile(join(fileURLToPath(root), path.slice(1)));
        response.writeHead(200, { "Content-Type": contentTypes[extname(path)] || "application/octet-stream" }).end(file);
      } else {
        response.writeHead(404).end();
      }
    } catch {
      response.writeHead(404).end();
    }
  });

  server.once("close", () => { void storePromise?.then(store => store.close()).catch(() => {}); });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  return { server, origin: "http://127.0.0.1:" + server.address().port };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [configPath, ...extraArgs] = process.argv.slice(2);
  if (extraArgs.length) throw new Error("Usage: node serve.mjs [cloud-test-config.json]");
  const cloud = configPath ? JSON.parse(await readFile(configPath, "utf8")) : null;
  const dataDirectory = new URL(".preview-library/", location);
  if (!cloud) await mkdir(dataDirectory, { recursive: true });
  const { origin } = await startPreview(4173, cloud, fileURLToPath(new URL("catalog.sqlite", dataDirectory)));
  console.log("MedStep accounts preview: " + origin + "/account/");
}
