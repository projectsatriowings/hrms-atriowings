document.addEventListener("DOMContentLoaded", async () => {
  const { apiBase, deviceToken } = await chrome.storage.local.get(["apiBase", "deviceToken"]);
  if (apiBase) document.getElementById("apiBase").value = apiBase;
  if (deviceToken) document.getElementById("deviceToken").value = deviceToken;

  document.getElementById("save").addEventListener("click", async () => {
    const nextBase = document.getElementById("apiBase").value.trim().replace(/\/+$/, "");
    const nextToken = document.getElementById("deviceToken").value.trim();
    await chrome.storage.local.set({ apiBase: nextBase, deviceToken: nextToken });

    const statusEl = document.getElementById("status");
    try {
      const res = await fetch(`${nextBase}/work-tracker/collector/status`, {
        headers: { "x-device-token": nextToken },
      });
      const data = await res.json();
      statusEl.textContent = data.active ? "Tracking Active (session verified)" : "Tracking Stopped (no active session)";
    } catch {
      statusEl.textContent = "Saved, but could not reach Attenza API.";
    }
  });
});
