type Tab = browser.tabs.Tab;

export default defineBackground(() => {
  console.log('MuteTabs background ready', { id: browser.runtime.id });

  const STORAGE_KEY = 'whitelist';
  let patterns: RegExp[] = [];

  async function refreshPatterns() {
    try {
      const res = await browser.storage.local.get(STORAGE_KEY);
      const text = typeof res?.[STORAGE_KEY] === 'string' ? res[STORAGE_KEY] : '';
      const lines = text
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.length > 0);

      const next: RegExp[] = [];
      for (const l of lines) {
        try {
          next.push(new RegExp(l));
        } catch (e) {
          console.warn('Invalid whitelist pattern, skipping:', l, e);
        }
      }
      patterns = next;
      console.log('Whitelist patterns loaded:', patterns.length);
    } catch (e) {
      console.error('Failed to load whitelist', e);
      patterns = [];
    }
  }

  function isWhitelisted(url?: string | null) {
    if (!url) return false;
    for (const re of patterns) {
      try {
        if (re.test(url)) return true;
      } catch (e) {
        // ignore broken runtime regex
      }
    }
    return false;
  }

  async function setMute(tabId: number, mute: boolean) {
    try {
      await browser.tabs.update(tabId, { muted: mute } as any);
    } catch (e) {
      console.error('Failed to update mute', { tabId, mute }, e);
    }
  }

  async function evaluateTab(tab: Tab) {
    if (tab.id == null) return;
    // Default: mute when URL unknown or not whitelisted
    const mute = !isWhitelisted(tab.url);
    await setMute(tab.id, mute);
  }

  async function evaluateAllTabs() {
    try {
      const tabs = await browser.tabs.query({});
      await Promise.all(tabs.map((t) => evaluateTab(t)));
    } catch (e) {
      console.error('Failed to evaluate tabs', e);
    }
  }

  // Init
  refreshPatterns().then(evaluateAllTabs);

  // New tabs: mute by default; onUpdated will unmute if whitelisted
  browser.tabs.onCreated.addListener((tab) => {
    if (tab.id != null) setMute(tab.id, true);
  });

  // URL changes / page load
  browser.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (changeInfo.url || changeInfo.status === 'complete') {
      evaluateTab(tab);
    }
  });

  // Apply changes when whitelist updates
  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes[STORAGE_KEY]) return;
    refreshPatterns().then(evaluateAllTabs);
  });
});