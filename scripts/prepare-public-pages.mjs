import { copyFile, mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const installFiles = [
  "install/index.html", "install/style.css", "install/install.js",
  "install/screens/home.jpg", "install/screens/lectures.jpg", "install/screens/cards.jpg", "install/screens/quizzes.jpg"
];
export const installCsp = [
  "default-src 'none'", "script-src 'self'", "style-src 'self' https://fonts.googleapis.com",
  "img-src 'self'", "font-src https://fonts.gstatic.com", "manifest-src 'self'", "worker-src 'self'",
  "form-action 'none'", "frame-ancestors 'none'", "base-uri 'none'"
].join("; ");

// Only browser assets belong in a direct upload. Account fixtures, drafts, and local databases stay out.
const publicFiles = [
  "index.html",
  "style.css",
  "manifest.webmanifest",
  "sw.js",
  "pwa.js",
  "app.js",
  "medstep-subjects.js",
  "medstep-ai-engine.js",
  "medstep-ai-layout-engine.js",
  "medstep-ai-lecture-view.js",
  "medstep-nuwa-map.js",
  "medstep-nuwa-map.css",
  "medstep-avatar-3d.js",
  "medstep-backup.js",
  "medstep-focus-engine.js",
  "medstep-focus-study-rig.js", "three-studio.js", "nawa-live.js",
  "medstep-nawa-joints.js",
  "medstep-focus-companion-motion.js",
  "medstep-mascot-motion.js",
  "medstep-site-guide.js",
  "medstep-study-session.js",
  "smart-planner-analytics.js",
  "smart-planner-calendar.js",
  "smart-planner-settings.js",
  "smart-planner-support.js",
  "smart-planner-workflow.js",
  "smart-planner.js",
  "pdf-viewer-test.html",
  "pdfium-notes-test.html",
  "medStep AI Dostu Tıp Asistanı.png.jpeg",
  "assets/nuwa-home-512.webp",
  "assets/Gemini_Generated_Image_lsyfgglsyfgglsyf.png",
  "assets/doctor-layers-preview.jpeg",
  "assets/doctor-peeking.png",
  "assets/focus.webp.png",
  "assets/1025061565212290333.jpeg",
  "assets/focus-scenes/mountains.webp",
  "assets/focus-scenes/mountains-thumb.webp",
  "assets/focus-scenes/forest.webp",
  "assets/focus-scenes/forest-thumb.webp",
  "assets/focus-scenes/study.webp",
  "assets/focus-scenes/study-thumb.webp",
  "assets/focus-scenes/coast.webp",
  "assets/focus-scenes/coast-thumb.webp",
  "assets/focus-scenes/context-study.webp",
  "assets/focus-scenes/context-study-thumb.webp",
  "assets/focus-scenes/context-study-motion.webp",
  "assets/focus-scenes/context-forest.webp",
  "assets/focus-scenes/context-forest-thumb.webp",
  "assets/focus-scenes/context-forest-motion.webp",
  "assets/focus-scenes/context-mountains.webp",
  "assets/focus-scenes/context-mountains-thumb.webp",
  "assets/focus-scenes/context-mountains-motion.webp",
  "assets/focus-scenes/context-coast.webp",
  "assets/focus-scenes/context-coast-thumb.webp",
  "assets/focus-scenes/context-coast-motion.webp",
  ...["thumb","idle",0,1,2,3,4,5,6].map(i=>"assets/focus-scenes/nawa-studio-"+i+".webp"),
  ...["wide","portrait"].flatMap(kind=>[0,1,2].map(i=>"assets/focus-scenes/nawa-live-"+kind+"-"+i+".webp")),
  "assets/focus-scenes/wide-study.webp",
  "assets/focus-scenes/wide-study-medical.webp",
  ...["study","forest","mountains","coast","classic"].flatMap(scene=>["parts","head","page"].map(part=>"assets/focus-scenes/joint-nawa-"+scene+"-"+part+".webp")),
  "assets/focus-scenes/wide-study-thumb.webp",
  "assets/focus-scenes/wide-study-frames.webp",
  "assets/focus-scenes/wide-forest.webp",
  "assets/focus-scenes/wide-forest-thumb.webp",
  "assets/focus-scenes/wide-forest-frames.webp",
  "assets/focus-scenes/wide-mountains.webp",
  "assets/focus-scenes/wide-mountains-thumb.webp",
  "assets/focus-scenes/wide-mountains-frames.webp",
  "assets/focus-scenes/wide-coast.webp",
  "assets/focus-scenes/wide-coast-thumb.webp",
  "assets/focus-scenes/wide-coast-frames.webp",
  "assets/focus-scenes/rig-study-plate.webp",
  "assets/focus-scenes/rig-study-thumb.webp",
  "assets/focus-scenes/rig-forest-plate.webp",
  "assets/focus-scenes/rig-forest-thumb.webp",
  "assets/focus-scenes/rig-mountains-plate.webp",
  "assets/focus-scenes/rig-mountains-thumb.webp",
  "assets/focus-scenes/rig-coast-plate.webp",
  "assets/focus-scenes/rig-coast-thumb.webp",
  ...["study","forest","mountains","coast"].flatMap(scene=>["idle","still","intro","loop"].map(phase=>"assets/focus-scenes/scene-nawa-"+scene+"-"+phase+".webp")),
  "assets/focus-scenes/photo-nawa-idle.webp",
  "assets/focus-scenes/photo-nawa-still.webp",
  "assets/focus-scenes/photo-nawa-base.webp",
  "assets/focus-scenes/photo-nawa-intro.webp",
  "assets/focus-scenes/photo-nawa-loop.webp",
  "assets/focus-scenes/rig-desk-idle.webp",
  "assets/focus-scenes/rig-desk-still.webp",
  "assets/focus-scenes/rig-desk-intro.webp",
  "assets/focus-scenes/rig-desk-loop.webp",
  "assets/focus-scenes/rig-outdoor-idle.webp",
  "assets/focus-scenes/rig-outdoor-still.webp",
  "assets/focus-scenes/rig-outdoor-intro.webp",
  "assets/focus-scenes/rig-outdoor-loop.webp",
  "assets/focus-scenes/nuwa-reading.webp",
  "assets/focus-scenes/nuwa-writing.webp",
  "assets/focus-scenes/nuwa-plant-0.webp",
  "assets/focus-scenes/nuwa-plant-1.webp",
  "assets/focus-scenes/nuwa-plant-2.webp",
  "assets/medstep-ai-avatar.svg",
  "assets/medstep-ai-avatar.webp",
  "assets/medstep-nuwa-thinking.webp",
  "assets/nuwa-figures/action-potential.png",
  "assets/nuwa-figures/alveoli-ar.png",
  "assets/nuwa-figures/chemical-synapse.png",
  "assets/nuwa-figures/neuron.png",
  "assets/nuwa-figures/lung-volumes.png",
  "assets/nuwa-figures/respiratory-system.png",
  "assets/medstep-app-192.png",
  "assets/medstep-app-512.png",
  "assets/medstep-app-maskable-512.png",
  "assets/medstep-notification-badge.png",
  "assets/medstep-favicon.svg",
  "assets/medstep-logo.svg",
  "assets/medstep-wordmark-med.png",
  "assets/medstep-wordmark-step.png",
  "assets/cairo/LICENSE",
  "assets/cairo/cairo-arabic-wght-normal.woff2",
  "assets/cairo/cairo-latin-ext-wght-normal.woff2",
  "assets/cairo/cairo-latin-wght-normal.woff2",
  ...installFiles
];

const root = await realpath(fileURLToPath(new URL("../", import.meta.url)));
export async function preparePublicPages() {
  const output = await mkdtemp(join(tmpdir(), "medstep-public-pages-"));
  try {
    for (const relative of publicFiles) {
      const source = join(root, relative);
      if (await realpath(source) !== source) throw new Error(`Cannot publish a linked path: ${relative}`);
      const target = join(output, relative);
      await mkdir(dirname(target), { recursive: true });
      await copyFile(source, target);
    }
    return output;
  } catch (error) {
    await rm(output, { recursive: true, force: true });
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.stdout.write(await preparePublicPages() + "\n");
}

