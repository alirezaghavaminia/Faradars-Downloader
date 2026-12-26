chrome.action.onClicked.addListener(async (tab) => {
  const isCoursePage = /^https:\/\/faradars\.org\/courses\//.test(tab.url || "");

  if (isCoursePage) {
    console.log("Scanning… don't touch the tab.");
    const [res] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: scanCourse,
    });
    await chrome.storage.local.set({ chapters: res.result || [], courseUrl: tab.url });
  }

  // Always open the manager tab.
  await chrome.tabs.create({ url: chrome.runtime.getURL("manager.html") });
});

async function scanCourse() {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const clean = (s) => (s || "").replace(/\s+/g, " ").trim();
  const isVideoStep = (el) =>
    !!el.querySelector('svg[aria-label="video icon"]') ||
    /^[۰-۹\d]+\s*:\s*[۰-۹\d]+$/.test(clean(el.querySelector(".body-xsm")?.textContent));

  const getPlayingUrl = () => document.querySelector("video")?.currentSrc || null;
  const waitForNewUrl = async (prev, timeoutMs = 10000) => {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const cur = getPlayingUrl();
      if (cur && cur !== prev) return cur;
      await sleep(250);
    }
    return getPlayingUrl();
  };

  const chapterIds = [...document.querySelectorAll('div[id^="lesson-"]')]
    .filter((el) => /^lesson-\d+$/.test(el.id))
    .map((el) => el.id);

  const chapters = [];
  let prevUrl = null;

  for (const chapterId of chapterIds) {
    const chEl = document.getElementById(chapterId);
    if (!chEl) continue;
    const chTitle =
      clean(chEl.querySelector(".md\\:headline-xsm")?.textContent) ||
      clean(chEl.querySelector("p:last-of-type")?.textContent);

    const btn = chEl.closest("button");
    if (btn?.getAttribute("aria-expanded") !== "true") {
      btn.click();
      await sleep(200);
    }
    const panelId = btn?.getAttribute("aria-controls");
    const panel = panelId ? document.getElementById(panelId) : null;
    const stepIds = panel
      ? [...panel.querySelectorAll('div[id*="-step-"]')].map((s) => s.id)
      : [];

    const steps = [];
    for (const stepId of stepIds) {
      const stepEl = document.getElementById(stepId);
      if (!stepEl) { steps.push({ title: "(missing)", isVideo: false }); continue; }
      const title = clean(stepEl.querySelector(".body-sm")?.textContent);
      const duration = clean(stepEl.querySelector(".body-xsm")?.textContent);
      const isVideo = isVideoStep(stepEl);
      let url = null;
      if (isVideo) {
        stepEl.click();
        url = await waitForNewUrl(prevUrl);
        if (url) prevUrl = url;
      }
      steps.push({ title, duration, isVideo, url });
    }
    chapters.push({ title: chTitle, steps });
  }
  return chapters;
}