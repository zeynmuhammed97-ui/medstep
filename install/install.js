const installGuide = document.getElementById("install-guide");
const guideTitle = document.getElementById("guide-title");
const guideContent = document.getElementById("guide-content");
const installStatus = document.getElementById("install-status");
const screenshotPreview = document.getElementById("screenshot-preview");
const enlargedScreenshot = document.getElementById("enlarged-screenshot");
const guideLabels = {
  phone: "اختر نوع هاتفك",
  windows: "التثبيت على ويندوز",
  iphone: "التثبيت على آيفون",
  android: "التثبيت على أندرويد"
};
const installMessages = {
  accepted: "تم قبول طلب تثبيت MedStep. ابحث عن الأيقونة على جهازك.",
  dismissed: "يمكنك تثبيت MedStep لاحقًا من قائمة المتصفح.",
  installed: "MedStep مفتوح كتطبيق على هذا الجهاز."
};
const os = navigator.userAgentData?.platform || navigator.userAgent;
const currentPlatform = /Android/i.test(os) ? "android" : /Windows/i.test(os) ? "windows" : "";
let askingToInstall = false;

function openGuide(platform) {
  const template = document.getElementById(platform + "-guide");
  guideTitle.textContent = guideLabels[platform];
  guideContent.replaceChildren(template.content.cloneNode(true));
  if (!installGuide.open) installGuide.showModal();
  else installGuide.querySelector(".close-button").focus();
}

async function selectPlatform(platform) {
  if (askingToInstall) return;
  if (platform !== currentPlatform || !window.medStepInstallApp) {
    openGuide(platform);
    return;
  }
  askingToInstall = true;
  const outcome = await window.medStepInstallApp();
  askingToInstall = false;
  if (outcome === "unavailable" || outcome === "failed") {
    openGuide(platform);
  } else {
    installGuide.close();
    installStatus.textContent = installMessages[outcome] || "";
  }
}

for (const button of document.querySelectorAll("[data-install]")) {
  button.addEventListener("click", () => void selectPlatform(button.dataset.install));
}

guideContent.addEventListener("click", event => {
  const platform = event.target.closest("[data-platform]")?.dataset.platform;
  if (platform) void selectPlatform(platform);
});

for (const button of document.querySelectorAll("[data-screenshot]")) {
  button.addEventListener("click", () => {
    const image = button.querySelector("img");
    document.getElementById("screenshot-title").textContent = button.closest("figure").querySelector("h3").textContent;
    enlargedScreenshot.src = image.src;
    enlargedScreenshot.alt = image.alt;
    screenshotPreview.showModal();
  });
}
