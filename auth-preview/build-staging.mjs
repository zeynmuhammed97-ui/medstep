import { copyFile, mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { createHash } from "node:crypto";
import { installCsp, preparePublicPages } from "../scripts/prepare-public-pages.mjs";
import { studyPages } from "./study-html.mjs";
import { renderLibraryPage } from "./library-panels.mjs";
import { credentialPanels } from "./account-credentials-html.mjs";
import {copyDocumentAssets} from "./document-assets.mjs";
import { renderSchoolShell } from "../school-preview/medstep-shell.mjs";
import { renderUniversitySchoolDesign } from "../school-preview/university-design.mjs";
import { originalPilotHtml,originalPilotCss,originalPilotCsp,schoolAssetHealthHtml } from "../school-preview/original-pilot-page.mjs";
import {workspaceLoadingCss,universityLoadingMarkup} from "../school-preview/workspace-loading.mjs";
import {writeSchoolFrameAssets,bundleSchoolFrame,embedSchoolBoot,minifySchoolScript,compactOriginalSchoolScript} from "./school-frame-assets.mjs";
import { schoolPreviewSettings } from "./school-preview-settings.mjs";

const directory = fileURLToPath(new URL("./", import.meta.url));
const productionOrigin = "https://medstep.zeynmuhammed97.workers.dev";
const productionLibraryName = "medstep-library";
const libraryRoutes = ["/library/catalog.json", "/library/files/*", "/admin/api", "/admin/api/*"];
const authEndpoints = "https://identitytoolkit.googleapis.com https://securetoken.googleapis.com";
const firestoreEndpoint = "https://firestore.googleapis.com";
const accountCsp = [
  "default-src 'none'", "script-src 'self'", "style-src 'self'", "img-src 'self'", "font-src 'self'", "manifest-src 'self'",
  "connect-src " + authEndpoints + " " + firestoreEndpoint,
  "form-action 'none'", "frame-ancestors 'none'", "base-uri 'none'"
].join("; ");
const studyCsp = [
  "default-src 'self' data: blob:", "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'", "worker-src 'self' blob:",
  "connect-src 'self' blob: " + authEndpoints + " " + firestoreEndpoint,
  "form-action 'none'", "frame-ancestors 'none'", "base-uri 'self'"
].join("; ");
const studyPdfCsp = studyCsp
  .replace("script-src 'self' 'unsafe-inline'", "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://cdn.jsdelivr.net")
  .replace("connect-src 'self' blob:", "connect-src 'self' blob: https://cdn.jsdelivr.net https://tessdata.projectnaptha.com");
const libraryCsp = [
  "default-src 'none'", "script-src 'self'", "worker-src 'self'", "style-src 'self'", "font-src 'self'", "img-src 'self' data:", "connect-src 'self'",
  "form-action 'none'", "frame-ancestors 'none'", "base-uri 'none'"
].join("; ");
const accountWithLibraryCsp = accountCsp.replace("connect-src ", "connect-src 'self' ");
const publisherCsp = accountWithLibraryCsp
  .replace("img-src 'self'", "img-src 'self' data:")
  .replace("connect-src ", "worker-src 'self'; connect-src https://medstep-quiz.zeynmuhammed97.workers.dev ");

function firebaseSettings(firebase, environment) {
  const { projectId, apiKey, authDomain } = firebase ?? {};
  if (typeof projectId !== "string" || !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(projectId) ||
      projectId.startsWith("demo-") || authDomain !== projectId + ".firebaseapp.com" ||
      typeof apiKey !== "string" || !/^[A-Za-z0-9_-]{20,100}$/.test(apiKey)) {
    throw new Error(`Use the Web app configuration from a separate Firebase ${environment} project.`);
  }
  return { projectId, apiKey, authDomain };
}

export function stagingSettings({ origin, firebase } = {}) {
  if (typeof origin !== "string" || !/^https:\/\/medstep-staging\.[a-z0-9-]+\.workers\.dev$/.test(origin)) {
    throw new Error("Use the HTTPS workers.dev hostname for the medstep-staging Worker.");
  }
  return { origin, firebase: firebaseSettings(firebase, "staging") };
}

export async function buildStaging(settings) {
  return buildSite(stagingSettings(settings), settings.library, false, settings.schoolPreview);
}

export async function buildProduction(settings, stagingConfig) {
  if (settings?.schoolPreview !== undefined) throw new Error("School preview is not a production feature.");
  if (settings?.origin !== productionOrigin) throw new Error(`Use the existing production origin ${productionOrigin}.`);
  const staging = stagingConfig === undefined ? null : stagingSettings(stagingConfig);
  const firebase = firebaseSettings(settings.firebase, "production");
  if (!staging) {
    if (firebase.projectId !== "medstep-production") throw new Error("Unexpected Firebase project");
    const url = new URL("https://identitytoolkit.googleapis.com/v1/projects");
    url.searchParams.set("key", firebase.apiKey);
    const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(15000) }).catch(() => null);
    if (!response?.ok) throw new Error("Firebase production project lookup failed");
    const info = await response.json();
    if (String(info.projectId) !== "820543776776" || !info.authorizedDomains?.includes(new URL(productionOrigin).hostname)) {
      throw new Error("Firebase production project number or authorized domain mismatch");
    }
  } else if (firebase.projectId === staging.firebase.projectId || firebase.apiKey === staging.firebase.apiKey) {
    throw new Error("Production cannot use the staging Firebase project or Web API key.");
  }
  if (typeof settings.library?.publisherUid !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(settings.library.publisherUid)) {
    throw new Error("Use the verified production Firebase publisher account UID.");
  }
  return buildSite({ origin: productionOrigin, firebase }, settings.library, true);
}

async function buildSite(account, library, production, schoolPreview) {
  const publisherUid = library?.publisherUid ?? "";
  if (library !== undefined && (!library || typeof library !== "object" || Array.isArray(library) ||
      typeof publisherUid !== "string" || !/^[A-Za-z0-9_-]{0,128}$/.test(publisherUid))) {
    throw new Error("Use the isolated Firebase publisher account UID.");
  }
  const libraryEnabled = library !== undefined;
  const schoolVars=schoolPreviewSettings(schoolPreview,{production,libraryEnabled});
  const originalSchoolPilot=schoolVars?.MEDSTEP_SCHOOL_ORIGINAL_INTERFACE_ENABLED==="true";
  const libraryLink = libraryEnabled ? '<a class="btn btn-ghost" href="/library/">المكتبة العامة</a>' : "";
  const privateHeaders = production ? ["  X-Robots-Tag: noindex, nofollow"] : [];
  const output = await preparePublicPages();
  try {
    // Keep Wrangler's configuration outside the directory it can publish.
    const files = await readdir(output);
    const site = join(output, "site");
    await mkdir(site);
    await Promise.all(files.map(file => rename(join(output, file), join(site, file))));
    const paths = ["account/action", "study", ...(libraryEnabled ? ["library", "admin"] : []), ...(schoolVars ? ["school-preview"] : []), ...(originalSchoolPilot ? ["school-original-preview","school-original-preview/asset-health","school-original-preview/fast"] : [])];
    await Promise.all(paths.map(path => mkdir(join(site, path), { recursive: true })));
    let accountHtml = (await readFile(join(directory, "index.html"), "utf8"))
      .replace("<!-- account-credential-panels -->", credentialPanels);
    if (production) {
      accountHtml = accountHtml
        .replace(/(<p id="accountPreviewNote"[^>]*>)[\s\S]*?<\/p>/, "$1سجّل دخولك لمزامنة بيانات دراستك بين أجهزتك.</p>")
        .replace("ملاحظاتي التجريبية", "ملاحظاتي")
        .replace("بطاقاتي التجريبية", "بطاقاتي");
    }
    const homeHtml = await readFile(join(site, "index.html"), "utf8");
    const stagingNote = production ? "" : '<span class="student-staging-note">نسخة تجريبية</span>';
    const restrictStudentTools = libraryEnabled;
    const documentAssetRoot=!production&&restrictStudentTools?process.env.MEDSTEP_DOCUMENT_DEPS:"";
    const documentAttribute=documentAssetRoot?"data-document-ocr ":"";
    const { studyHtml, studentStudyHtml } = studyPages(homeHtml, libraryLink, stagingNote, true, restrictStudentTools);
    if (production) {
      const scripts = studyHtml.match(/<script type="application\/x-medstep-workspace" src="[^"]+">/g) || [];
      if (!scripts.some(tag => tag.includes('src="app.js')) || scripts.length !== (studyHtml.match(/<link rel="preload" as="script"/g) || []).length) throw new Error("Incomplete workspace scripts");
      for (const marker of ['id="studentAccountTrigger"', 'id="studentSignInDialog"', 'id="studentDeviceSync"', '/account/home.js']) {
        if (!studyHtml.includes(marker)) throw new Error("Incomplete production page: " + marker);
      }
    }
    if (!production) {
      const manifestPath = join(site, "manifest.webmanifest");
      const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
      manifest.name = manifest.short_name = "MedStep تجريبي";
      await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
    }
    const config = {
      name: production ? "medstep" : "medstep-staging",
      compatibility_date: "2026-12-13",
      workers_dev: true,
      preview_urls: false,
      assets: { directory: "./site", html_handling: "auto-trailing-slash", not_found_handling: "none" }
    };
    const clientDefine = { __MEDSTEP_CLOUD_TEST__: "null", __MEDSTEP_STAGING__: JSON.stringify({ ...account, libraryEnabled, production, ...(schoolVars?.MEDSTEP_SCHOOL_TUTOR_AI_ENABLED==="true"?{schoolTutorAIEnabled:true}:{}), ...(schoolVars?.MEDSTEP_SCHOOL_KNOWLEDGE_MEMORY_ENABLED==="true"?{schoolKnowledgeMemoryEnabled:true}:{}), ...(schoolVars?.MEDSTEP_SCHOOL_OPEN_MATH_AI_ENABLED==="true"?{schoolOpenMathAIEnabled:true}:{}), ...(originalSchoolPilot?{schoolOriginalInterfaceEnabled:true}:{}) }) };
    const entryPoints = { "account/account": "account.mjs", "account/home": "home-account.mjs", "study/view": "study-view.mjs" };
    const additional = [];
    if (schoolVars) {
      entryPoints["school-preview/account-entry"]="school-account-entry.mjs";
      const schoolSource=join(directory,"..","school-preview");
      additional.push(
        writeFile(join(site,"school-preview","index.html"),renderSchoolShell(homeHtml,{account:true})),
        copyFile(join(schoolSource,"student.css"),join(site,"school-preview","student.css"))
      );
    }
    let schoolRevision=null,schoolBuildKey=null;
    if(originalSchoolPilot){
      const generated=await renderUniversitySchoolDesign({authenticated:true,fast:true,minifySchoolScript,compactOriginalSchoolScript});
      schoolRevision=bundleSchoolFrame(generated.html).manifest.revision;
      // The direct school response includes its own boot JavaScript and CSS,
      // in addition to the inert frame. No separately cached entry module can
      // execute code from an older release against this new document.
      const releaseSha=process.env.WORKERS_CI_COMMIT_SHA??"";
      schoolBuildKey=/^[a-f0-9]{40,64}$/.test(releaseSha)?releaseSha.slice(0,16):createHash("sha256").update("embedded2"+schoolRevision).update(await readFile(join(directory,"home-account.mjs"))).digest("hex").slice(0,16);
      entryPoints["account/home-school-"+schoolBuildKey]="home-account.mjs";
      async function schoolDocument(page,entry,embedded=true){
        const built=await build({absWorkingDir:directory,entryPoints:[entry],bundle:true,write:false,format:"esm",charset:"utf8",minify:true,legalComments:"inline",define:clientDefine});
        if(built.outputFiles?.length!==1||/<\/script/i.test(built.outputFiles[0].text))throw Error("Unsafe school inline bootstrap");
        const bootstrap=built.outputFiles[0].text;
        const shell=page.replace(/<link rel="stylesheet" href="[^"]+">/,()=>"<style>"+originalPilotCss+"</style>")
          .replace(/<script type="module" src="[^"]+"><\/script>/,()=>'<script type="module" data-school-boot="'+schoolBuildKey+'">'+bootstrap+"</script>")
          .replace("</head>",'<meta name="medstep-school-frame-revision" content="'+schoolRevision+'"><meta name="medstep-school-build" content="'+schoolBuildKey+'"></head>');
        if(!shell.includes('data-school-boot="'+schoolBuildKey+'"')||/<script[^>]+src=/i.test(shell))throw Error("Incomplete school inline bootstrap");
        return embedded?embedSchoolBoot(shell,generated.html):shell;
      }
      additional.push(
        schoolDocument(originalPilotHtml,"school-original-entry.mjs").then(html=>writeFile(join(site,"school-original-preview","index.html"),html)),
        schoolDocument(originalPilotHtml,"school-original-entry.mjs",false).then(html=>writeFile(join(site,"school-original-preview","fast","index.html"),html)),
        schoolDocument(schoolAssetHealthHtml,"school-asset-health.mjs").then(html=>writeFile(join(site,"school-original-preview","asset-health","index.html"),html)),
        writeSchoolFrameAssets(join(site,"school-original-preview"),generated.html,generated.focusPayload,generated.curriculumPayload)
      );
    }
    if(documentAssetRoot)additional.push(copyDocumentAssets(site,documentAssetRoot,join(directory,"..")));
    const nuwaCheck = !production && restrictStudentTools;
    if (nuwaCheck) additional.push(copyFile(join(directory, "nuwa-check.mjs"), join(site, "nuwa-check.mjs")));
    let homeWithCheck = nuwaCheck ? studyHtml.replace("</body>", '<script type="module" src="/nuwa-check.mjs"></script></body>') : studyHtml;
    if(originalSchoolPilot)homeWithCheck=homeWithCheck.replace("/account/home.js?v=20261223-fast1","/account/home-school-"+schoolBuildKey+".js").replace("</head>","<style id=\"medstepLoadingStyle\">"+workspaceLoadingCss+"</style><meta name=\"medstep-school-frame-revision\" content=\""+schoolRevision+"\"></head>").replace(/<body\b[^>]*>/,tag=>tag+universityLoadingMarkup);
    if (libraryEnabled) {
      entryPoints["admin/admin"] = "publisher/admin.mjs";
      config.assets.binding = "ASSETS";
      config.assets.run_worker_first = restrictStudentTools ? [...libraryRoutes, "/api/student/*"] : libraryRoutes;
      const libraryConfig = {
        main: "./library-worker.mjs",
        vars: { MEDSTEP_FIREBASE_WEB_KEY: account.firebase.apiKey, MEDSTEP_PUBLISHER_UID: publisherUid, ...(schoolVars ?? {}) },
        durable_objects: { bindings: [{ name: "MEDSTEP_LIBRARY", class_name: "StagingLibrary" }] },
        migrations: [{ tag: "library-v1", new_sqlite_classes: ["StagingLibrary"] }]
      };
      if (production) {
        // Keep the storage migration off the existing site Worker so its earlier version stays available for rollback.
        config.main = "./production-library-proxy.mjs";
        config.services = [{ binding: "MEDSTEP_LIBRARY_SERVICE", service: productionLibraryName }];
        additional.push(
          copyFile(join(directory, "production-library-proxy.mjs"), join(output, "production-library-proxy.mjs")),
          writeFile(join(output, "wrangler.library.json"), JSON.stringify({
            ...libraryConfig, ai: { binding: "AI" }, compatibility_flags: ["fetch_redirect_error"],
            vars: { ...libraryConfig.vars, MEDSTEP_FIREBASE_PROJECT_ID: account.firebase.projectId }, name: productionLibraryName, compatibility_date: config.compatibility_date,
            workers_dev: false, preview_urls: false
          }, null, 2) + "\n")
        );
      } else {
        Object.assign(config, libraryConfig);
        config.compatibility_flags = ["fetch_redirect_error"];
        config.ai = { binding: "AI" };
        if(schoolVars?.MEDSTEP_SCHOOL_OPEN_MATH_AI_ENABLED==="true")config.observability={enabled:true,logs:{enabled:true,invocation_logs:false,head_sampling_rate:1},traces:{enabled:false}};
        config.vars.MEDSTEP_FIREBASE_PROJECT_ID = account.firebase.projectId;
      }
      additional.push(
        build({
          absWorkingDir: directory, entryPoints: ["staging-library-worker.mjs"],
          outfile: join(output, "library-worker.mjs"), bundle: true, format: "esm", external: ["cloudflare:workers"]
        }),
        ...Object.entries({
          "admin/index.html": "publisher/index.html",
          "admin/admin.css": "publisher/admin.css",
          "library/library.css": "public-library/library.css",
          "library/view.mjs": "public-library/view.mjs",
          "library/pdf.mjs": "node_modules/pdfjs-dist/build/pdf.mjs",
          "library/pdf.worker.mjs": "node_modules/pdfjs-dist/build/pdf.worker.mjs"
        }).map(([target, source]) => copyFile(join(directory, source), join(site, target))),
        readFile(join(directory, "public-library/index.html"), "utf8").then(html =>
          writeFile(join(site, "library/index.html"), renderLibraryPage(html))
        ),
        readFile(join(site, "style.css"), "utf8").then(css => writeFile(
          join(site, "library/medstep.css"), css.replace(/^[\t ]*@import [^\r\n]+(?:\r?\n|$)/gm, "")
        ))
      );
    }
    // Settle all writes before cleanup so a failed build cannot race with
    // copies still in progress or mask the original build error.
    const results=await Promise.allSettled([
      build({
        absWorkingDir: directory,
        entryPoints,
        outdir: site,
        format: "esm",
        bundle: true,
        external: ["/study/document/load.mjs"],
        charset: "utf8",
        splitting: true,
        minify: true,
        chunkNames: "chunks/[name]-[hash]",
        legalComments: "inline",
        define: clientDefine
      }),
      writeFile(join(site, "index.html"), restrictStudentTools ? homeWithCheck.replace("<html ", "<html "+documentAttribute+"data-student-tools data-account-study-home data-account-pdfs ") : homeWithCheck),
      writeFile(join(site, "account/index.html"), accountHtml),
      writeFile(join(site, "account/action/index.html"), accountHtml),
      writeFile(join(site, "study/index.html"), restrictStudentTools ? studentStudyHtml.replace("<html ", "<html "+documentAttribute+"data-student-tools data-account-pdfs ") : studentStudyHtml),
      copyFile(join(directory, "account.css"), join(site, "account/account.css")),
      copyFile(join(directory, "study-view.css"), join(site, "study/view.css")),
      ...["pdf.mjs", "pdf.worker.mjs"].map(file => copyFile(
        join(directory, "node_modules/pdfjs-dist/build", file),
        join(site, "study", file)
      )),
      writeFile(join(site, "_headers"), [
        "/*", "  Cache-Control: no-store", "  Referrer-Policy: no-referrer", "  X-Content-Type-Options: nosniff",
        ...(!production ? ["  X-Robots-Tag: noindex, nofollow"] : []), "  X-Frame-Options: DENY",
        "/account/*", "  Content-Security-Policy: " + (libraryEnabled ? accountWithLibraryCsp : accountCsp), ...privateHeaders,
        "/study/*", "  Content-Security-Policy: " + (restrictStudentTools ? studyPdfCsp : studyCsp), ...privateHeaders,
        "/install/*", "  Content-Security-Policy: " + installCsp,
        ...(schoolVars ? ["/school-preview/*", "  Content-Security-Policy: " + accountWithLibraryCsp] : []),
        ...(originalSchoolPilot ? ["/school-original-preview/*", "  Content-Security-Policy: " + originalPilotCsp] : []),
        ...(libraryEnabled ? ["/library/*", "  Content-Security-Policy: " + libraryCsp,
          "/admin/*", "  Content-Security-Policy: " + publisherCsp, ...privateHeaders] : []), ""
      ].join("\n")),
      writeFile(join(output, "wrangler.json"), JSON.stringify(config, null, 2) + "\n"),
      ...additional
    ]);
    const failed=results.find(result=>result.status==="rejected");
    if(failed)throw failed.reason;
    return join(output, "wrangler.json");
  } catch (error) {
    try{await rm(output, { recursive: true, force: true, maxRetries:5,retryDelay:100 });}
    catch{/* Preserve the build error even if cleanup fails. */}
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [config, ...extra] = process.argv.slice(2);
  if (!config || extra.length) throw new Error("Usage: node build-staging.mjs staging-config.json");
  console.log(await buildStaging(JSON.parse(await readFile(config, "utf8"))));
}
