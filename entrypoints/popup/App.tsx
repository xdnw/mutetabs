import { useEffect, useMemo, useState } from 'react';
import './App.css';

const STORAGE_KEY = 'whitelist';

function escapeRegex(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function getActiveTab() {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function loadWhitelist(): Promise<string> {
  const res = await browser.storage.local.get(STORAGE_KEY);
  return typeof res?.[STORAGE_KEY] === 'string' ? res[STORAGE_KEY] : '';
}

async function saveWhitelist(text: string) {
  await browser.storage.local.set({ [STORAGE_KEY]: text });
}

function urlToOrigin(urlStr: string) {
  const u = new URL(urlStr);
  return `${u.protocol}//${u.host}`;
}

function hostToRegistrableDomain(host: string) {
  // Simple heuristic: last two labels (not eTLD-aware).
  const parts = host.split('.');
  if (parts.length <= 2) return host;
  return parts.slice(-2).join('.');
}

export default function App() {
  const [text, setText] = useState('');
  const [saving, setSaving] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  
  // Active tab info for detector
  const [activeUrl, setActiveUrl] = useState<string | null>(null);
  const [activeMuted, setActiveMuted] = useState<boolean | null>(null);
  
  async function refreshActive() {
    const tab = await getActiveTab();
    setActiveUrl(tab?.url ?? null);
    setActiveMuted(tab?.mutedInfo?.muted ?? null);
  }

  useEffect(() => {
    loadWhitelist().then(setText);
    refreshActive();
  }, []);

  useEffect(() => {
    loadWhitelist().then(setText);
  }, []);

  const lines = useMemo(
    () =>
      text
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.length > 0),
    [text],
  );

  const compileResults = useMemo(() => {
    const ok: RegExp[] = [];
    const bad: { line: string; error: string }[] = [];
    for (const l of lines) {
      try {
        ok.push(new RegExp(l));
      } catch (e: any) {
        bad.push({ line: l, error: String(e?.message ?? e) });
      }
    }
    return { ok, bad };
  }, [lines]);

  const matchesActive = useMemo(() => {
    if (!activeUrl) return undefined as undefined | boolean;
    for (const re of compileResults.ok) {
      try {
        if (re.test(activeUrl)) return true;
      } catch {
        // ignore
      }
    }
    return false;
  }, [activeUrl, compileResults.ok]);

  async function onSave() {
    try {
      setSaving('saving');
      await saveWhitelist(text);
      setSaving('saved');
      setTimeout(() => setSaving('idle'), 1200);
    } catch {
      setSaving('error');
      setTimeout(() => setSaving('idle'), 2000);
    }
  }

  async function addCurrentUrl() {
    const tab = await getActiveTab();
    const url = tab?.url;
    if (!url) return;
    const pattern = `^${escapeRegex(url)}$`;
    setText((t) => (t.endsWith('\n') || t === '' ? t + pattern : t + '\n' + pattern));
  }

  async function addCurrentOrigin() {
    const tab = await getActiveTab();
    const url = tab?.url;
    if (!url) return;
    const origin = urlToOrigin(url);
    const pattern = `^${escapeRegex(origin)}\\/.*`;
    setText((t) => (t.endsWith('\n') || t === '' ? t + pattern : t + '\n' + pattern));
  }

  async function addCurrentDomain() {
    const tab = await getActiveTab();
    const url = tab?.url;
    if (!url) return;
    const u = new URL(url);
    const base = hostToRegistrableDomain(u.hostname);
    // Match any subdomain of the registrable domain
    const pattern = `^https?:\\/\\/([^.]+\\.)*${escapeRegex(base)}(?::\\d+)?\\/.*`;
    setText((t) => (t.endsWith('\n') || t === '' ? t + pattern : t + '\n' + pattern));
  }

  const dotColor =
    matchesActive === undefined ? '#95a5a6' : matchesActive ? '#2ecc71' : '#e74c3c';

  return (
    <div style={{ minWidth: 360 }}>
      <h2 style={{ marginTop: 0 }}>MuteTabs Whitelist (regex)</h2>

      {/* Detector */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '4px 0 10px' }}>
        <span
          aria-hidden
          style={{
            width: 10,
            height: 10,
            borderRadius: 9999,
            background: dotColor,
            display: 'inline-block',
          }}
        />
        <div style={{ fontSize: 12, flex: 1, minWidth: 0 }}>
          {activeUrl
            ? matchesActive
              ? 'Current tab is whitelisted (will be unmuted).'
              : 'Current tab is NOT whitelisted (will be muted).'
            : 'Current tab URL unavailable.'}
          {typeof activeMuted === 'boolean' ? ` • Now: ${activeMuted ? 'Muted' : 'Unmuted'}` : ''}
        </div>
        <button onClick={refreshActive} title="Re-check active tab">Refresh</button>
      </div>

      <textarea
        rows={10}
        style={{ width: '100%', boxSizing: 'border-box', fontFamily: 'monospace' }}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="One regex per line. Example: ^https?:\/\/([^.]+\.)*example\.com\/.*"
      />
      <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
        <button onClick={addCurrentUrl}>Add current URL</button>
        <button onClick={addCurrentOrigin}>Add current origin</button>
        <button onClick={addCurrentDomain}>Add current domain</button>
        <button onClick={onSave} disabled={saving === 'saving'}>
          {saving === 'saving' ? 'Saving…' : saving === 'saved' ? 'Saved' : 'Save'}
        </button>
      </div>
      <div style={{ marginTop: 8, fontSize: 12, color: compileResults.bad.length ? '#b00' : '#555' }}>
        {compileResults.bad.length
          ? `Invalid patterns: ${compileResults.bad
              .slice(0, 3)
              .map((b) => `"${b.line}"`)
              .join(', ')}${compileResults.bad.length > 3 ? '…' : ''}`
          : `Regexes loaded: ${compileResults.ok.length}`}
      </div>
      <p style={{ marginTop: 8, fontSize: 12, }}>
        Tabs are unmuted if their URL matches any regex; muted otherwise.
      </p>
    </div>
  );
}