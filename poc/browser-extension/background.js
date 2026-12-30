// Attenza Browser Extension POC (Manifest V3)
// Privacy boundary: records ONLY the active tab hostname during an active Attenza work session.
// Never reads page DOM, ChatGPT conversations, form inputs, passwords, or browsing history.

let currentDomain = null;
let segmentStart = null;
let sessionActive = false;
let expectedEndMs = null;
let pollTimer = null;

async function getConfig() {
  return chrome.storage.local.get(["apiBase", "deviceToken"]);
}

function stopLocalCollection() {
  sessionActive = false;
  expectedEndMs = null;
  currentDomain = null;
  segmentStart = null;
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

async function flushSegment(endAt) {
  if (!sessionActive || !currentDomain || !segmentStart) return;
  if (expectedEndMs && endAt.getTime() > expectedEndMs) {
    endAt = new Date(expectedEndMs);
  }
  if (endAt.getTime() - segmentStart.getTime() < 5_000) return;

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

async function checkSessionStatus() {
  if (expectedEndMs && Date.now() >= expectedEndMs) {
    await flushSegment(new Date(expectedEndMs));
    stopLocalCollection();
    return false;
  }

  const { apiBase, deviceToken } = await getConfig();
  if (!apiBase || !deviceToken) {
    stopLocalCollection();
    return false;
  }
  try {
    const res = await fetch(`${apiBase}/work-tracker/collector/status`, {
      headers: { "x-device-token": deviceToken },
    });
    if (!res.ok) {
      stopLocalCollection();
      return false;
    }
    const data = await res.json();
    const nextActive = Boolean(data.active);
    expectedEndMs = data.expectedEndAt ? new Date(data.expectedEndAt).getTime() : null;

    if (!nextActive || (expectedEndMs && Date.now() >= expectedEndMs)) {
      if (sessionActive) {
        await flushSegment(new Date());
      }
      stopLocalCollection();
      return false;
    }

    sessionActive = true;
    if (expectedEndMs) {
      chrome.alarms.create("attenza-cutoff", { when: expectedEndMs });
    }
    if (!pollTimer) {
      pollTimer = setInterval(() => {
        checkSessionStatus();
      }, 5000);
    }
    return true;
  } catch {
    stopLocalCollection();
    return false;
  }
}

async function handleActiveTabChange() {
  if (expectedEndMs && Date.now() >= expectedEndMs) {
    await flushSegment(new Date(expectedEndMs));
    stopLocalCollection();
    return;
  }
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
chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === "attenza-cutoff") {
    await flushSegment(new Date(expectedEndMs ?? Date.now()));
    stopLocalCollection();
    return;
  }
  if (alarm.name === "attenza-session-check") {
    await handleActiveTabChange();
  }
});
chrome.tabs.onActivated.addListener(() => handleActiveTabChange());
chrome.tabs.onUpdated.addListener((_, changeInfo) => {
  if (changeInfo.url) handleActiveTabChange();
});
