// Attenza Browser Extension POC (Manifest V3)
// Privacy boundary: records ONLY the active tab hostname during an active Attenza work session.
// Never reads page DOM, ChatGPT conversations, form inputs, passwords, or browsing history.

let currentDomain = null;
let segmentStart = null;
let sessionActive = false;

async function getConfig() {
  return chrome.storage.local.get(["apiBase", "deviceToken"]);
}

async function checkSessionStatus() {
  const { apiBase, deviceToken } = await getConfig();
  if (!apiBase || !deviceToken) {
    sessionActive = false;
    return false;
  }
  try {
    const res = await fetch(`${apiBase}/work-tracker/collector/status`, {
      headers: { "x-device-token": deviceToken },
    });
    if (!res.ok) {
      sessionActive = false;
      return false;
    }
    const data = await res.json();
    sessionActive = Boolean(data.active);
    if (!sessionActive) {
      currentDomain = null;
      segmentStart = null;
    }
    return sessionActive;
  } catch {
    sessionActive = false;
    return false;
  }
}

async function flushSegment(endAt) {
  if (!sessionActive || !currentDomain || !segmentStart) return;
  if (endAt.getTime() - segmentStart.getTime() < 60_000) return;

  const { apiBase, deviceToken } = await getConfig();
  if (!apiBase || !deviceToken) return;

  const payload = {
    source: "browser_extension",
    items: [
      {
        appOrDomain: currentDomain,
        startedAt: segmentStart.toISOString(),
        endedAt: endAt.toISOString(),
        idleMinutes: 0,
      },
    ],
  };

  try {
    await fetch(`${apiBase}/work-tracker/collector/usage`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-device-token": deviceToken,
      },
      body: JSON.stringify(payload),
    });
  } catch {
    // Ignore transient network errors; never retry outside session
  }
}

async function handleActiveTabChange() {
  const active = await checkSessionStatus();
  if (!active) return;

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const now = new Date();
  let nextDomain = null;
  if (tab?.url && (tab.url.startsWith("http://") || tab.url.startsWith("https://"))) {
    nextDomain = new URL(tab.url).hostname;
  }

  if (nextDomain !== currentDomain) {
    await flushSegment(now);
    currentDomain = nextDomain;
    segmentStart = nextDomain ? now : null;
  }
}

chrome.alarms.create("attenza-session-check", { periodInMinutes: 1 });
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "attenza-session-check") {
    handleActiveTabChange();
  }
});
chrome.tabs.onActivated.addListener(() => handleActiveTabChange());
chrome.tabs.onUpdated.addListener((_, changeInfo) => {
  if (changeInfo.url) handleActiveTabChange();
});
