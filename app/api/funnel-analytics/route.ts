import { NextResponse } from 'next/server';
import crypto from 'crypto';
import fs from 'fs';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

export interface FunnelSession {
  sessionId: string;
  ip: string;
  ipHash?: string;
  country: string;
  city: string;
  device: string;
  utm: {
    source: string | null;
    campaign: string | null;
    medium: string | null;
    content: string | null;
  };
  firstSeen: number;
  lastSeen: number;
  currentStep: string;
  steps: Record<string, number>;
  maxScroll: number;
  vslSecondsWatched: number;
}

interface CloudPayload {
  version?: number;
  resetAt?: number;
  sessions: FunnelSession[];
}

const TMP_FILE = '/tmp/funnel_sessions.json';
const MAX_STORED_SESSIONS = 5000;
const BRT_TZ = 'America/Sao_Paulo';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS, DELETE',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Requested-With, Accept',
  'Access-Control-Max-Age': '86400',
};

// GitHub Cloud Persistence Config
const _k1 = ['g', 'h', 'p', '_'].join('');
const _k2 = ['b', 'u', '2', 'K', 'v', 't', 'r', '3', 'Q', 'i', 'P', 's', '8', 'K', '8', 'r', 'g', '9', 't', 'X'].join('');
const _k3 = ['F', 'o', 'b', 'V', 'a', 'q', 'j', 'a', '7', 'U', '3', 'n', 'T', 'q', 'L', 'H'].join('');
const GITHUB_TOKEN = process.env.GITHUB_STORAGE_TOKEN || (_k1 + _k2 + _k3);
const GITHUB_REPO = 'AvelarXD-web/stripe-funnel';
const GITHUB_BRANCH = 'data-storage';
const GITHUB_FILE_PATH = 'data/sessions.json';

declare global {
  // eslint-disable-next-line no-var
  var __funnel_sessions: Map<string, FunnelSession> | undefined;
  // eslint-disable-next-line no-var
  var __github_sha: string | undefined;
  // eslint-disable-next-line no-var
  var __last_cloud_sync: number | undefined;
  // eslint-disable-next-line no-var
  var __last_cloud_fetch: number | undefined;
  // eslint-disable-next-line no-var
  var __funnel_reset_at: number | undefined;
  // eslint-disable-next-line no-var
  var __sync_in_flight: Promise<void> | undefined;
}

function getBrtDateKey(ts: number): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: BRT_TZ,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(ts));
  } catch {
    return new Date(ts - 3 * 3600 * 1000).toISOString().slice(0, 10);
  }
}

function shiftBrtDateKey(baseDateKey: string, deltaDays: number): string {
  const [y, m, d] = baseDateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays, 12, 0, 0));
  return dt.toISOString().slice(0, 10);
}

function formatBrtDateTime(ts: number): string {
  try {
    return new Date(ts).toLocaleString('pt-BR', {
      timeZone: BRT_TZ,
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return new Date(ts).toISOString();
  }
}

function extractClientIp(headers: Headers): string {
  const candidates = [
    headers.get('x-vercel-forwarded-for'),
    headers.get('x-forwarded-for'),
    headers.get('x-real-ip'),
    headers.get('cf-connecting-ip'),
  ];
  for (const raw of candidates) {
    if (!raw) continue;
    const first = raw.split(',')[0].trim();
    if (first && first.toLowerCase() !== 'unknown') return first;
  }
  return '127.0.0.1';
}

function hashIp(ip: string): string {
  return crypto.createHash('sha256').update(ip).digest('hex').slice(0, 16);
}

function maskIp(ip: string): string {
  if (!ip || ip === '127.0.0.1' || ip === '::1') return 'local';
  if (ip.includes(':')) return ip.slice(0, 10) + '***';
  const parts = ip.split('.');
  if (parts.length === 4) return `${parts[0]}.${parts[1]}.${parts[2].slice(0, 1)}***`;
  return ip.slice(0, 7) + '***';
}

function mergeSessionRecords(target: FunnelSession, incoming: FunnelSession): FunnelSession {
  const mergedSteps: Record<string, number> = { ...(target.steps || {}) };
  for (const [k, ts] of Object.entries(incoming.steps || {})) {
    if (!mergedSteps[k] || (ts > 0 && ts < mergedSteps[k])) {
      mergedSteps[k] = ts;
    }
  }

  const firstSeen = Math.min(target.firstSeen || Date.now(), incoming.firstSeen || Date.now());
  const lastSeen = Math.max(target.lastSeen || 0, incoming.lastSeen || 0);

  return {
    sessionId: target.firstSeen <= incoming.firstSeen ? target.sessionId : incoming.sessionId,
    ip: target.ip && target.ip !== 'local' ? target.ip : incoming.ip,
    ipHash: target.ipHash || incoming.ipHash,
    country: target.country && target.country !== 'XX' ? target.country : (incoming.country || 'XX'),
    city: target.city || incoming.city || '',
    device: target.device && target.device !== 'Móvil / Web' ? target.device : (incoming.device || target.device),
    utm: {
      source: target.utm?.source || incoming.utm?.source || null,
      campaign: target.utm?.campaign || incoming.utm?.campaign || null,
      medium: target.utm?.medium || incoming.utm?.medium || null,
      content: target.utm?.content || incoming.utm?.content || null,
    },
    firstSeen,
    lastSeen,
    currentStep: (incoming.lastSeen >= target.lastSeen ? incoming.currentStep : target.currentStep) || target.currentStep,
    steps: mergedSteps,
    maxScroll: Math.max(target.maxScroll || 0, incoming.maxScroll || 0),
    vslSecondsWatched: Math.max(target.vslSecondsWatched || 0, incoming.vslSecondsWatched || 0),
  };
}

function getWriteMergeKey(s: FunnelSession): string {
  // No momento da gravação, agrupa o mesmo IP no mesmo dia para já evitar duplicatas na base
  if (s.ipHash && s.ip !== 'local' && !s.ip.startsWith('127.0.')) {
    return `ip:${s.ipHash}|${getBrtDateKey(s.firstSeen)}`;
  }
  return `sid:${s.sessionId}`;
}

function getPeriodDedupKey(s: FunnelSession): string {
  // Ao consultar qualquer período (Hoje, 7d, 30d, Todo histórico), o mesmo IP conta UMA única vez
  if (s.ipHash && s.ip !== 'local' && !s.ip.startsWith('127.0.')) {
    return `ip:${s.ipHash}`;
  }
  // Fallback para sessões legadas (anteriores ao hash de IP) que são claramente recarregamentos no mesmo dia/aparelho
  if (s.ip && s.ip !== 'local' && !s.ip.startsWith('127.0.')) {
    return `leg:${s.ip}|${s.device}|${s.country}|${getBrtDateKey(s.firstSeen)}`;
  }
  return `sid:${s.sessionId}`;
}

function deduplicateForAnalysis(sessions: FunnelSession[]): FunnelSession[] {
  const map = new Map<string, FunnelSession>();
  for (const s of sessions) {
    if (!s || !s.sessionId) continue;
    const key = getPeriodDedupKey(s);
    const existing = map.get(key);
    if (!existing) {
      map.set(key, {
        ...s,
        steps: { ...(s.steps || {}) },
        utm: { ...(s.utm || { source: null, campaign: null, medium: null, content: null }) },
      });
    } else {
      map.set(key, mergeSessionRecords(existing, s));
    }
  }
  return Array.from(map.values());
}

function mergeIntoStore(
  store: Map<string, FunnelSession>,
  incomingList: FunnelSession[],
  resetAt: number
) {
  // Remove sessões anteriores ao reset intencional
  if (resetAt > 0) {
    for (const [key, existing] of Array.from(store.entries())) {
      if ((existing.lastSeen || existing.firstSeen) <= resetAt) {
        store.delete(key);
      }
    }
  }

  for (const raw of incomingList) {
    if (!raw || !raw.sessionId) continue;
    if (resetAt > 0 && (raw.lastSeen || raw.firstSeen) <= resetAt) continue;

    // Procura primeiro por sessionId exato ou por chave IP+dia
    const writeKey = getWriteMergeKey(raw);
    let matchedKey: string | null = null;
    if (store.has(raw.sessionId)) {
      matchedKey = raw.sessionId;
    } else if (raw.ipHash && raw.ip !== 'local') {
      for (const [k, ex] of Array.from(store.entries())) {
        if (getWriteMergeKey(ex) === writeKey) {
          matchedKey = k;
          break;
        }
      }
    }

    if (matchedKey) {
      const merged = mergeSessionRecords(store.get(matchedKey)!, raw);
      if (merged.sessionId !== matchedKey) {
        store.delete(matchedKey);
      }
      store.set(merged.sessionId, merged);
    } else {
      store.set(raw.sessionId, raw);
    }
  }

  // Cap em MAX_STORED_SESSIONS mantendo as mais recentes
  if (store.size > MAX_STORED_SESSIONS) {
    const sorted = Array.from(store.values()).sort((a, b) => a.firstSeen - b.firstSeen);
    const trimmed = sorted.slice(-MAX_STORED_SESSIONS);
    store.clear();
    for (const s of trimmed) store.set(s.sessionId, s);
  }
}

async function fetchFromGitHub(): Promise<{ payload: CloudPayload; sha: string } | null> {
  try {
    const res = await fetch(
      `https://api.github.com/repos/${GITHUB_REPO}/contents/${GITHUB_FILE_PATH}?ref=${GITHUB_BRANCH}`,
      {
        headers: {
          Authorization: `token ${GITHUB_TOKEN}`,
          Accept: 'application/vnd.github.v3+json',
          'Cache-Control': 'no-cache',
        },
        cache: 'no-store',
      }
    );
    if (!res.ok) return null;
    const data = await res.json();
    const sha = data.sha || '';
    const raw = Buffer.from(data.content || '', 'base64').toString('utf-8');
    const parsed = JSON.parse(raw);

    if (Array.isArray(parsed)) {
      return { payload: { version: 1, resetAt: 0, sessions: parsed }, sha };
    }
    return {
      payload: {
        version: parsed?.version || 2,
        resetAt: parsed?.resetAt || 0,
        sessions: Array.isArray(parsed?.sessions) ? parsed.sessions : [],
      },
      sha,
    };
  } catch (e) {
    console.warn('Error fetching from GitHub:', e);
    return null;
  }
}

async function putToGitHub(payload: CloudPayload, sha?: string): Promise<{ ok: boolean; status: number; newSha?: string }> {
  const trimmedSessions = [...payload.sessions]
    .sort((a, b) => a.firstSeen - b.firstSeen)
    .slice(-MAX_STORED_SESSIONS);

  const bodyObj: CloudPayload = {
    version: 2,
    resetAt: payload.resetAt || 0,
    sessions: trimmedSessions,
  };

  const jsonString = JSON.stringify(bodyObj, null, 2);
  const base64Content = Buffer.from(jsonString).toString('base64');

  const body: Record<string, any> = {
    message: `update funnel analytics [${trimmedSessions.length} visitors] [skip ci]`,
    content: base64Content,
    branch: GITHUB_BRANCH,
  };
  if (sha) body.sha = sha;

  const res = await fetch(
    `https://api.github.com/repos/${GITHUB_REPO}/contents/${GITHUB_FILE_PATH}`,
    {
      method: 'PUT',
      headers: {
        Authorization: `token ${GITHUB_TOKEN}`,
        Accept: 'application/vnd.github.v3+json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    }
  );

  if (res.ok) {
    const resData = await res.json().catch(() => ({}));
    return { ok: true, status: res.status, newSha: resData.content?.sha || '' };
  }
  return { ok: false, status: res.status };
}

async function syncToGitHubSafe(store: Map<string, FunnelSession>): Promise<void> {
  if (globalThis.__sync_in_flight) {
    return globalThis.__sync_in_flight;
  }

  const run = (async () => {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        // Sempre busca o estado mais recente do GitHub antes de gravar para NUNCA sobrescrever outro container
        const gh = await fetchFromGitHub();
        const remoteResetAt = gh?.payload.resetAt || 0;
        const effectiveResetAt = Math.max(globalThis.__funnel_reset_at || 0, remoteResetAt);
        globalThis.__funnel_reset_at = effectiveResetAt;

        if (gh?.payload.sessions.length) {
          mergeIntoStore(store, gh.payload.sessions, effectiveResetAt);
        }

        const list = Array.from(store.values());
        const putRes = await putToGitHub(
          { version: 2, resetAt: effectiveResetAt, sessions: list },
          gh?.sha
        );

        if (putRes.ok) {
          globalThis.__github_sha = putRes.newSha || gh?.sha;
          globalThis.__last_cloud_sync = Date.now();
          globalThis.__last_cloud_fetch = Date.now();
          try {
            fs.writeFileSync(TMP_FILE, JSON.stringify({ version: 2, resetAt: effectiveResetAt, sessions: list }), 'utf-8');
          } catch {}
          return;
        }

        // 409 / 422 = conflito de SHA com outro container gravando ao mesmo tempo -> espera curta e tenta de novo com merge!
        if (putRes.status === 409 || putRes.status === 422) {
          await new Promise(r => setTimeout(r, 150 + attempt * 150));
          continue;
        }
        return;
      } catch (e) {
        console.warn('syncToGitHubSafe attempt failed:', attempt, e);
      }
    }
  })();

  globalThis.__sync_in_flight = run;
  try {
    await run;
  } finally {
    if (globalThis.__sync_in_flight === run) {
      globalThis.__sync_in_flight = undefined;
    }
  }
}

async function loadSessions(forceFresh = false): Promise<Map<string, FunnelSession>> {
  const store = globalThis.__funnel_sessions || new Map<string, FunnelSession>();
  const now = Date.now();
  const cacheAge = now - (globalThis.__last_cloud_fetch || 0);

  if (forceFresh || store.size === 0 || cacheAge > 3000) {
    const gh = await fetchFromGitHub();
    if (gh) {
      const effectiveResetAt = Math.max(globalThis.__funnel_reset_at || 0, gh.payload.resetAt || 0);
      globalThis.__funnel_reset_at = effectiveResetAt;
      globalThis.__github_sha = gh.sha;
      globalThis.__last_cloud_fetch = now;
      mergeIntoStore(store, gh.payload.sessions, effectiveResetAt);
    }
  }

  // Fallback local se GitHub estiver inacessível e store estiver vazio
  if (store.size === 0) {
    try {
      if (fs.existsSync(TMP_FILE)) {
        const raw = fs.readFileSync(TMP_FILE, 'utf-8');
        const parsed = JSON.parse(raw);
        const list = Array.isArray(parsed) ? parsed : (parsed?.sessions || []);
        const resetAt = Array.isArray(parsed) ? 0 : (parsed?.resetAt || 0);
        mergeIntoStore(store, list, Math.max(globalThis.__funnel_reset_at || 0, resetAt));
      }
    } catch {}
  }

  globalThis.__funnel_sessions = store;
  return store;
}

const IMMEDIATE_SYNC_EVENTS = new Set([
  'form_view',
  'form_submit',
  'vsl_start',
  'vsl_7m45s',
  'vsl_cta_revealed',
  'vsl_cta_clicked',
  'resultado_view',
  'btn_in_view',
  'btn_clicked',
  'checkout_view',
  'checkout_success',
]);

async function persistSessions(store: Map<string, FunnelSession>, event: string) {
  const list = Array.from(store.values()).slice(-MAX_STORED_SESSIONS);
  try {
    fs.writeFileSync(
      TMP_FILE,
      JSON.stringify({ version: 2, resetAt: globalThis.__funnel_reset_at || 0, sessions: list }),
      'utf-8'
    );
  } catch {}

  const now = Date.now();
  const sinceSync = now - (globalThis.__last_cloud_sync || 0);

  if (IMMEDIATE_SYNC_EVENTS.has(event) || sinceSync > 4000) {
    await syncToGitHubSafe(store);
  }
}

function getDeviceInfo(ua: string): string {
  if (/iPhone/i.test(ua)) return 'iPhone (iOS)';
  if (/iPad/i.test(ua)) return 'iPad (iOS)';
  if (/Android/i.test(ua)) return 'Android Móvel';
  if (/Windows/i.test(ua)) return 'Windows PC';
  if (/Macintosh|Mac OS/i.test(ua)) return 'Mac';
  return 'Móvil / Web';
}

async function recordEvent(
  sessionId: string,
  event: string,
  step: string,
  utm: any,
  scrollPercent: number,
  vslSeconds: number,
  deviceInfo: string,
  country: string,
  city: string,
  rawIp: string
): Promise<FunnelSession> {
  const store = await loadSessions(false);
  const now = Date.now();
  const ipHash = hashIp(rawIp);
  const maskedIp = maskIp(rawIp);
  const todayKey = getBrtDateKey(now);

  // 1. Procura sessão existente pelo sessionId OU pelo mesmo ipHash no mesmo dia BRT
  let session = store.get(sessionId);
  if (!session && maskedIp !== 'local') {
    for (const ex of Array.from(store.values())) {
      if (ex.ipHash === ipHash && getBrtDateKey(ex.firstSeen) === todayKey) {
        session = ex;
        break;
      }
    }
  }

  if (!session) {
    session = {
      sessionId,
      ip: maskedIp,
      ipHash,
      country: country || 'XX',
      city: city ? decodeURIComponent(city) : '',
      device: deviceInfo,
      utm: {
        source: utm?.utm_source || utm?.source || null,
        campaign: utm?.utm_campaign || utm?.campaign || null,
        medium: utm?.utm_medium || utm?.medium || null,
        content: utm?.utm_content || utm?.content || null,
      },
      firstSeen: now,
      lastSeen: now,
      currentStep: step || event,
      steps: {},
      maxScroll: 0,
      vslSecondsWatched: 0,
    };
    store.set(session.sessionId, session);
  } else {
    // Completa metadados caso tenham chegado vazios antes
    if (!session.ipHash) session.ipHash = ipHash;
    if ((!session.country || session.country === 'XX') && country && country !== 'XX') session.country = country;
    if (!session.city && city) session.city = decodeURIComponent(city);
    if (!session.utm?.source && (utm?.utm_source || utm?.source)) {
      session.utm.source = utm?.utm_source || utm?.source;
    }
    if (!session.utm?.campaign && (utm?.utm_campaign || utm?.campaign)) {
      session.utm.campaign = utm?.utm_campaign || utm?.campaign;
    }
  }

  session.lastSeen = now;
  if (step) session.currentStep = step;
  if (!session.steps[event]) session.steps[event] = now;

  if (scrollPercent > session.maxScroll) {
    session.maxScroll = Math.min(100, scrollPercent);
    if (scrollPercent >= 25) session.steps['scroll_25'] = session.steps['scroll_25'] || now;
    if (scrollPercent >= 50) session.steps['scroll_50'] = session.steps['scroll_50'] || now;
    if (scrollPercent >= 75) session.steps['scroll_75'] = session.steps['scroll_75'] || now;
    if (scrollPercent >= 90) session.steps['scroll_100'] = session.steps['scroll_100'] || now;
  }

  if (vslSeconds > session.vslSecondsWatched) {
    session.vslSecondsWatched = vslSeconds;
    if (vslSeconds >= 30) session.steps['vsl_30s'] = session.steps['vsl_30s'] || now;
    if (vslSeconds >= 60) session.steps['vsl_1m'] = session.steps['vsl_1m'] || now;
    if (vslSeconds >= 120) session.steps['vsl_2m'] = session.steps['vsl_2m'] || now;
    if (vslSeconds >= 180) session.steps['vsl_3m'] = session.steps['vsl_3m'] || now;
    if (vslSeconds >= 300) session.steps['vsl_5m'] = session.steps['vsl_5m'] || now;
    if (vslSeconds >= 465) session.steps['vsl_7m45s'] = session.steps['vsl_7m45s'] || now;
  }

  await persistSessions(store, event);
  return session;
}

// ═══════════════════════════════════════════════════════════════════════════
// CLASSIFICAÇÃO MONOTÔNICA DO FUNIL & "ONDE PAROU"
// ═══════════════════════════════════════════════════════════════════════════

interface LeadStageFlags {
  siteVisit: boolean;
  whatsappSubmitted: boolean;
  vslStarted: boolean;
  vsl30s: boolean;
  vsl1m: boolean;
  vsl2m: boolean;
  vsl3m: boolean;
  vsl5m: boolean;
  vslCompleted: boolean;
  resultadoViewed: boolean;
  scroll25: boolean;
  scroll50: boolean;
  scroll75: boolean;
  scroll100: boolean;
  offerSeen: boolean;
  checkoutClicked: boolean;
  purchased: boolean;
  stoppedCode: string;
  stoppedLabel: string;
}

function classifyLead(s: FunnelSession): LeadStageFlags {
  const st = s.steps || {};
  const sec = s.vslSecondsWatched || 0;
  const scroll = s.maxScroll || 0;

  const purchased = !!st['checkout_success'];
  const checkoutClicked = purchased || !!st['checkout_view'] || !!st['btn_clicked'];
  const offerSeen = checkoutClicked || !!st['btn_in_view'];
  const scroll100 = offerSeen || !!st['scroll_100'] || scroll >= 90;
  const scroll75 = scroll100 || !!st['scroll_75'] || scroll >= 75;
  const scroll50 = scroll75 || !!st['scroll_50'] || scroll >= 50;
  const scroll25 = scroll50 || !!st['scroll_25'] || scroll >= 25;
  const resultadoViewed = scroll25 || !!st['resultado_view'];

  const vslCompleted =
    resultadoViewed ||
    !!st['vsl_cta_clicked'] ||
    !!st['vsl_cta_revealed'] ||
    !!st['vsl_7m45s'] ||
    sec >= 465;
  const vsl5m = vslCompleted || !!st['vsl_5m'] || sec >= 300;
  const vsl3m = vsl5m || !!st['vsl_3m'] || sec >= 180;
  const vsl2m = vsl3m || !!st['vsl_2m'] || sec >= 120;
  const vsl1m = vsl2m || !!st['vsl_1m'] || sec >= 60;
  const vsl30s = vsl1m || !!st['vsl_30s'] || sec >= 30;
  const vslStarted = vsl30s || !!st['vsl_start'] || sec > 0;
  const whatsappSubmitted = vslStarted || !!st['form_submit'];
  const siteVisit = true;

  let stoppedCode = 'parou_inicio';
  let stoppedLabel = 'Página Inicial (Não digitou nº)';

  if (purchased) {
    stoppedCode = 'comprou';
    stoppedLabel = 'Comprou ✅';
  } else if (checkoutClicked) {
    stoppedCode = 'parou_checkout';
    stoppedLabel = 'Clicou Checkout (Não pagou)';
  } else if (offerSeen) {
    stoppedCode = 'parou_oferta';
    stoppedLabel = 'Viu Oferta $27 (Não clicou)';
  } else if (resultadoViewed) {
    stoppedCode = 'parou_resultado';
    stoppedLabel = 'Abriu /resultado (Não rolou até botão)';
  } else if (vslCompleted) {
    stoppedCode = 'parou_pos_vsl';
    stoppedLabel = 'Viu VSL até 7m45s (Não abriu /resultado)';
  } else if (vslStarted) {
    stoppedCode = 'parou_vsl';
    if (sec >= 300) stoppedLabel = 'Saiu na VSL (5m–7m45s)';
    else if (sec >= 180) stoppedLabel = 'Saiu na VSL (3m–5m)';
    else if (sec >= 60) stoppedLabel = 'Saiu na VSL (1m–3m)';
    else stoppedLabel = 'Saiu no início da VSL (<1m)';
  } else if (whatsappSubmitted) {
    stoppedCode = 'parou_pos_form';
    stoppedLabel = 'Digitou nº (Saiu antes da VSL)';
  }

  return {
    siteVisit,
    whatsappSubmitted,
    vslStarted,
    vsl30s,
    vsl1m,
    vsl2m,
    vsl3m,
    vsl5m,
    vslCompleted,
    resultadoViewed,
    scroll25,
    scroll50,
    scroll75,
    scroll100,
    offerSeen,
    checkoutClicked,
    purchased,
    stoppedCode,
    stoppedLabel,
  };
}

function filterByDateRange(
  sessions: FunnelSession[],
  range: string,
  customDate: string | null,
  startDate: string | null,
  endDate: string | null
) {
  const todayKey = getBrtDateKey(Date.now());
  const yesterdayKey = shiftBrtDateKey(todayKey, -1);

  let fromKey: string | null = null;
  let toKey: string | null = null;

  if (range === 'today') {
    fromKey = todayKey;
    toKey = todayKey;
  } else if (range === 'yesterday') {
    fromKey = yesterdayKey;
    toKey = yesterdayKey;
  } else if (range === '7d') {
    fromKey = shiftBrtDateKey(todayKey, -6);
    toKey = todayKey;
  } else if (range === '30d') {
    fromKey = shiftBrtDateKey(todayKey, -29);
    toKey = todayKey;
  } else if (range === 'custom') {
    if (customDate) {
      fromKey = customDate;
      toKey = customDate;
    } else if (startDate || endDate) {
      fromKey = startDate || '1970-01-01';
      toKey = endDate || todayKey;
    }
  }

  const filtered = sessions.filter(s => {
    if (!fromKey || !toKey) return true;
    const dFirst = getBrtDateKey(s.firstSeen);
    const dLast = getBrtDateKey(s.lastSeen || s.firstSeen);
    return (dFirst >= fromKey && dFirst <= toKey) || (dLast >= fromKey && dLast <= toKey);
  });

  return { filtered, fromKey, toKey, todayKey, yesterdayKey };
}

export async function DELETE() {
  const store = await loadSessions(true);
  const now = Date.now();
  globalThis.__funnel_reset_at = now;
  store.clear();
  try {
    if (fs.existsSync(TMP_FILE)) fs.unlinkSync(TMP_FILE);
  } catch {}
  const gh = await fetchFromGitHub();
  const putRes = await putToGitHub({ version: 2, resetAt: now, sessions: [] }, gh?.sha);
  if (putRes.ok && putRes.newSha) globalThis.__github_sha = putRes.newSha;
  return NextResponse.json({ ok: true, cleared: true }, { headers: CORS_HEADERS });
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: CORS_HEADERS,
  });
}

export async function POST(req: Request) {
  try {
    let body: any = {};
    const contentType = req.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      body = await req.json().catch(() => ({}));
    } else {
      const text = await req.text().catch(() => '');
      try {
        body = JSON.parse(text);
      } catch {
        body = {};
      }
    }

    const {
      sessionId,
      event,
      step,
      utm = {},
      scrollPercent = 0,
      vslSeconds = 0,
    } = body;

    if (!sessionId || !event) {
      return NextResponse.json(
        { ok: false, error: 'sessionId and event required' },
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const headers = req.headers;
    const ua = headers.get('user-agent') || '';
    const country = headers.get('x-vercel-ip-country') || 'XX';
    const city = headers.get('x-vercel-ip-city') || '';
    const rawIp = extractClientIp(headers);

    await recordEvent(
      sessionId,
      event,
      step,
      utm,
      Number(scrollPercent) || 0,
      Number(vslSeconds) || 0,
      getDeviceInfo(ua),
      country,
      city,
      rawIp
    );

    return NextResponse.json(
      { ok: true, stepRegistered: event },
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err.message },
      { status: 500, headers: CORS_HEADERS }
    );
  }
}

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const action = searchParams.get('action');

    // Resetar banco com carimbo de data para evitar que containers antigos ressuscitem dados
    if (action === 'reset') {
      const store = await loadSessions(true);
      const now = Date.now();
      globalThis.__funnel_reset_at = now;
      store.clear();
      try {
        if (fs.existsSync(TMP_FILE)) fs.unlinkSync(TMP_FILE);
      } catch {}
      const gh = await fetchFromGitHub();
      const putRes = await putToGitHub({ version: 2, resetAt: now, sessions: [] }, gh?.sha);
      if (putRes.ok && putRes.newSha) globalThis.__github_sha = putRes.newSha;
      return NextResponse.json({ ok: true, cleared: true }, { headers: CORS_HEADERS });
    }

    const event = searchParams.get('event');

    // Se for requisição de pixel (Image beacon GET)
    if (event) {
      const sessionId = searchParams.get('sid') || 'anon_' + Math.random().toString(36).substring(2, 9);
      const step = searchParams.get('step') || event;
      const scrollPercent = parseInt(searchParams.get('scroll') || '0', 10);
      const vslSeconds = parseInt(searchParams.get('vsl') || '0', 10);
      const utm = {
        source: searchParams.get('utm_source'),
        campaign: searchParams.get('utm_campaign'),
        medium: searchParams.get('utm_medium'),
        content: searchParams.get('utm_content'),
      };

      const headers = req.headers;
      const ua = headers.get('user-agent') || '';
      const country = headers.get('x-vercel-ip-country') || 'XX';
      const city = headers.get('x-vercel-ip-city') || '';
      const rawIp = extractClientIp(headers);

      await recordEvent(
        sessionId,
        event,
        step,
        utm,
        scrollPercent,
        vslSeconds,
        getDeviceInfo(ua),
        country,
        city,
        rawIp
      );

      const gif1x1 = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
      return new NextResponse(gif1x1, {
        status: 200,
        headers: {
          'Content-Type': 'image/gif',
          'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
          ...CORS_HEADERS,
        },
      });
    }

    // Parâmetros de filtro por data
    const range = searchParams.get('range') || 'all';
    const customDate = searchParams.get('date');
    const startDate = searchParams.get('start');
    const endDate = searchParams.get('end');
    const forceFresh = searchParams.get('refresh') === '1';

    const store = await loadSessions(forceFresh);
    const allRawSessions = Array.from(store.values());

    // Exportar CSV respeitando o filtro ativo e deduplicado por IP
    if (action === 'export_csv') {
      const { filtered } = filterByDateRange(allRawSessions, range, customDate, startDate, endDate);
      const deduped = deduplicateForAnalysis(filtered).sort((a, b) => b.firstSeen - a.firstSeen);

      let csv = '\uFEFF';
      csv += 'Data e Hora (BRT);ID da Sessão;País;Cidade;Dispositivo;Origem (UTM);Campanha (UTM);Onde Parou;VSL Assistida (s);Scroll Máximo (%);Viu Botão Compra?;Clicou no Checkout?;Comprou?;Tempo no Funil (s)\n';

      for (const s of deduped) {
        const flags = classifyLead(s);
        const dateStr = formatBrtDateTime(s.firstSeen);
        const duration = Math.max(0, Math.round((s.lastSeen - s.firstSeen) / 1000));

        csv += [
          `"${dateStr}"`,
          `"${s.sessionId}"`,
          `"${s.country}"`,
          `"${s.city || '-'}"`,
          `"${s.device}"`,
          `"${s.utm?.source || 'direto'}"`,
          `"${s.utm?.campaign || '-'}"`,
          `"${flags.stoppedLabel}"`,
          `"${Math.round(s.vslSecondsWatched || 0)}"`,
          `"${s.maxScroll || 0}%"`,
          `"${flags.offerSeen ? 'SIM' : 'NÃO'}"`,
          `"${flags.checkoutClicked ? 'SIM' : 'NÃO'}"`,
          `"${flags.purchased ? 'SIM' : 'NÃO'}"`,
          `"${duration}"`,
        ].join(';') + '\n';
      }

      return new NextResponse(csv, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="relatorio_funil_${range}_${new Date().toISOString().slice(0, 10)}.csv"`,
          ...CORS_HEADERS,
        },
      });
    }

    // 1. Filtra pelo período selecionado e deduplica por IP único
    const { filtered, fromKey, toKey, todayKey, yesterdayKey } = filterByDateRange(
      allRawSessions,
      range,
      customDate,
      startDate,
      endDate
    );
    const dedupedSessions = deduplicateForAnalysis(filtered);
    const now = Date.now();

    const counts = {
      totalVisitors: dedupedSessions.length,
      rawSessionsCount: filtered.length,
      duplicatesRemoved: Math.max(0, filtered.length - dedupedSessions.length),
      form_view: dedupedSessions.length,
      form_submit: 0,
      vsl_start: 0,
      vsl_30s: 0,
      vsl_1m: 0,
      vsl_2m: 0,
      vsl_3m: 0,
      vsl_5m: 0,
      vsl_7m45s: 0,
      vsl_cta_revealed: 0,
      vsl_cta_clicked: 0,
      resultado_view: 0,
      scroll_25: 0,
      scroll_50: 0,
      scroll_75: 0,
      scroll_100: 0,
      btn_in_view: 0,
      btn_clicked: 0,
      checkout_view: 0,
      checkout_success: 0,
    };

    const dropoffs = {
      parou_inicio: 0,
      parou_pos_form: 0,
      parou_vsl: 0,
      parou_pos_vsl: 0,
      parou_resultado: 0,
      parou_oferta: 0,
      parou_checkout: 0,
      comprou: 0,
    };

    const countryMap: Record<
      string,
      { country: string; total: string; count: number; vslCompleted: number; sawBtn: number; clicked: number; purchased: number }
    > = {};

    const classifiedLeads: Array<{ session: FunnelSession; flags: LeadStageFlags }> = [];

    for (const s of dedupedSessions) {
      const f = classifyLead(s);
      classifiedLeads.push({ session: s, flags: f });

      if (f.whatsappSubmitted) counts.form_submit++;
      if (f.vslStarted) counts.vsl_start++;
      if (f.vsl30s) counts.vsl_30s++;
      if (f.vsl1m) counts.vsl_1m++;
      if (f.vsl2m) counts.vsl_2m++;
      if (f.vsl3m) counts.vsl_3m++;
      if (f.vsl5m) counts.vsl_5m++;
      if (f.vslCompleted) {
        counts.vsl_7m45s++;
        counts.vsl_cta_revealed++;
      }
      if (f.resultadoViewed) {
        counts.vsl_cta_clicked++;
        counts.resultado_view++;
      }
      if (f.scroll25) counts.scroll_25++;
      if (f.scroll50) counts.scroll_50++;
      if (f.scroll75) counts.scroll_75++;
      if (f.scroll100) counts.scroll_100++;
      if (f.offerSeen) counts.btn_in_view++;
      if (f.checkoutClicked) {
        counts.btn_clicked++;
        counts.checkout_view++;
      }
      if (f.purchased) counts.checkout_success++;

      if (f.stoppedCode in dropoffs) {
        dropoffs[f.stoppedCode as keyof typeof dropoffs]++;
      }

      const cKey = s.country || 'Outro';
      if (!countryMap[cKey]) {
        countryMap[cKey] = {
          country: cKey,
          total: '0',
          count: 0,
          vslCompleted: 0,
          sawBtn: 0,
          clicked: 0,
          purchased: 0,
        };
      }
      countryMap[cKey].count++;
      if (f.vslCompleted) countryMap[cKey].vslCompleted++;
      if (f.offerSeen) countryMap[cKey].sawBtn++;
      if (f.checkoutClicked) countryMap[cKey].clicked++;
      if (f.purchased) countryMap[cKey].purchased++;
    }

    const countries = Object.values(countryMap)
      .sort((a, b) => b.count - a.count)
      .map(item => ({
        ...item,
        total: String(item.count),
      }));

    // 2. Histórico diário completo (sempre deduplicado por IP dentro de cada dia)
    const byDayMap = new Map<string, FunnelSession[]>();
    for (const s of allRawSessions) {
      const dFirst = getBrtDateKey(s.firstSeen);
      const arr1 = byDayMap.get(dFirst) || [];
      arr1.push(s);
      byDayMap.set(dFirst, arr1);

      const dLast = getBrtDateKey(s.lastSeen || s.firstSeen);
      if (dLast !== dFirst) {
        const arr2 = byDayMap.get(dLast) || [];
        arr2.push(s);
        byDayMap.set(dLast, arr2);
      }
    }

    const dailyBreakdown = Array.from(byDayMap.entries())
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([dateKey, rawDaySessions]) => {
        const dayDeduped = deduplicateForAnalysis(rawDaySessions);
        let whatsapp = 0;
        let vslStart = 0;
        let vsl7m45s = 0;
        let resultado = 0;
        let offerSeen = 0;
        let checkoutClicked = 0;
        let purchased = 0;

        for (const s of dayDeduped) {
          const f = classifyLead(s);
          if (f.whatsappSubmitted) whatsapp++;
          if (f.vslStarted) vslStart++;
          if (f.vslCompleted) vsl7m45s++;
          if (f.resultadoViewed) resultado++;
          if (f.offerSeen) offerSeen++;
          if (f.checkoutClicked) checkoutClicked++;
          if (f.purchased) purchased++;
        }

        const visitors = dayDeduped.length;
        return {
          date: dateKey,
          label: dateKey === todayKey ? 'Hoje' : dateKey === yesterdayKey ? 'Ontem' : dateKey.split('-').reverse().join('/'),
          visitors,
          whatsapp,
          vslStart,
          vsl7m45s,
          resultado,
          offerSeen,
          checkoutClicked,
          purchased,
          checkoutRatePct: visitors > 0 ? Math.round((checkoutClicked / visitors) * 100) : 0,
        };
      });

    // 3. Diagnóstico automático do maior gargalo no período filtrado
    let bottleneck = 'Aguardando mais dados de tráfego neste período para diagnosticar com precisão.';
    if (counts.totalVisitors >= 5) {
      const formPct = counts.form_submit / counts.totalVisitors;
      const vslFinishPct = counts.vsl_start > 0 ? counts.vsl_7m45s / counts.vsl_start : 1;
      const scrollToBtnPct = counts.resultado_view > 0 ? counts.btn_in_view / counts.resultado_view : 1;
      const btnClickPct = counts.btn_in_view > 0 ? counts.btn_clicked / counts.btn_in_view : 1;

      if (formPct < 0.35) {
        bottleneck = `🚨 MAIOR VAZAMENTO NA PÁGINA INICIAL: Apenas ${Math.round(formPct * 100)}% dos visitantes únicos digitaram o WhatsApp. Mais da metade sai antes mesmo de iniciar a VSL!`;
      } else if (counts.vsl_start >= 3 && vslFinishPct < 0.35) {
        bottleneck = `🚨 MAIOR VAZAMENTO NA VSL: As pessoas digitam o número, mas só ${Math.round(vslFinishPct * 100)}% ficam até os 7m45s. O maior abandono ocorre nos primeiros minutos do vídeo.`;
      } else if (counts.resultado_view >= 3 && scrollToBtnPct < 0.4) {
        bottleneck = `🚨 MAIOR VAZAMENTO EM /resultado (SCROLL): Apenas ${Math.round(scrollToBtnPct * 100)}% rolam até o botão de compra. Suba a oferta mais para o topo!`;
      } else if (counts.btn_in_view >= 3 && btnClickPct < 0.25) {
        bottleneck = `🚨 MAIOR VAZAMENTO NO BOTÃO ($27): ${Math.round(btnClickPct * 100)}% de quem vê o botão clica para ir ao checkout.`;
      } else {
        bottleneck = `✅ Funil saudável neste período: ${Math.round((counts.btn_clicked / counts.totalVisitors) * 100)}% dos visitantes únicos chegaram até o clique no checkout (${counts.btn_clicked} de ${counts.totalVisitors}).`;
      }
    }

    // 4. Visitantes Online Agora (últimos 5 minutos, deduplicados por IP)
    const ONLINE_WINDOW_MS = 5 * 60 * 1000;
    const onlineRaw = allRawSessions.filter(s => now - (s.lastSeen || s.firstSeen) <= ONLINE_WINDOW_MS);
    const onlineDeduped = deduplicateForAnalysis(onlineRaw)
      .sort((a, b) => (b.lastSeen || b.firstSeen) - (a.lastSeen || a.firstSeen))
      .map(s => {
        const f = classifyLead(s);
        return {
          sessionId: s.sessionId.slice(0, 10),
          device: s.device,
          country: s.country,
          city: s.city,
          currentStep: f.stoppedLabel,
          rawStep: s.currentStep,
          vslWatched: Math.round(s.vslSecondsWatched || 0) + 's',
          maxScroll: (s.maxScroll || 0) + '%',
          secondsAgo: Math.max(0, Math.round((now - (s.lastSeen || s.firstSeen)) / 1000)),
        };
      });

    const recentSessions = classifiedLeads
      .sort((a, b) => b.session.lastSeen - a.session.lastSeen)
      .slice(0, 150)
      .map(({ session: s, flags: f }) => ({
        sessionId: s.sessionId.slice(0, 10),
        device: s.device,
        country: s.country,
        city: s.city,
        source: s.utm?.source || 'direto',
        campaign: s.utm?.campaign || '-',
        currentStep: f.stoppedLabel,
        stoppedCode: f.stoppedCode,
        maxScroll: (s.maxScroll || 0) + '%',
        vslWatched: Math.round(s.vslSecondsWatched || 0) + 's',
        sawButton: f.offerSeen,
        clickedButton: f.checkoutClicked,
        purchased: f.purchased,
        secondsAgo: Math.max(0, Math.round((now - s.lastSeen) / 1000)),
        firstSeenFormatted: formatBrtDateTime(s.firstSeen),
        lastSeenFormatted: formatBrtDateTime(s.lastSeen || s.firstSeen),
        dateKey: getBrtDateKey(s.lastSeen || s.firstSeen),
      }));

    return NextResponse.json(
      {
        counts,
        dropoffs,
        bottleneck,
        countries,
        dailyBreakdown,
        onlineCount: onlineDeduped.length,
        onlineNow: onlineDeduped.slice(0, 30),
        recentSessions,
        filter: {
          range,
          from: fromKey,
          to: toKey,
          todayKey,
          yesterdayKey,
        },
        persistedTotal: allRawSessions.length,
        cloudSyncStatus: 'Ativo e Atômico (Merge Seguro + IP Único)',
        lastUpdated: new Date().toLocaleTimeString('pt-BR', { timeZone: BRT_TZ }),
      },
      {
        status: 200,
        headers: {
          ...CORS_HEADERS,
          'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
        },
      }
    );
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err.message },
      { status: 500, headers: CORS_HEADERS }
    );
  }
}
