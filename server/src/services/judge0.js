/**
 * Judge0 client. Student code is NEVER executed on this server; it is sent to Judge0's sandbox.
 * Supports self-hosted Judge0 (optional auth header) and RapidAPI-hosted Judge0 CE.
 */
const axios = require('axios');
const env = require('../config/env');
const { ApiError } = require('../utils/errors');

const DEFAULT_IDS = { c: 50, cpp: 54, java: 62, python: 71 };
let LANGUAGE_IDS = { ...DEFAULT_IDS };
if (env.JUDGE0_LANGUAGE_IDS) {
  try {
    LANGUAGE_IDS = { ...DEFAULT_IDS, ...JSON.parse(env.JUDGE0_LANGUAGE_IDS) };
  } catch {
    console.warn('JUDGE0_LANGUAGE_IDS is not valid JSON - using defaults');
  }
}

// Interpreted / JVM languages get a more generous CPU limit than C/C++ (documented in README).
const TIME_FACTOR = { c: 1, cpp: 1, java: 2, python: 3 };
const MIN_MEMORY_KB = { java: 262144, python: 131072 };

const isConfigured = () => Boolean(env.JUDGE0_URL);

function client() {
  if (!isConfigured()) {
    throw new ApiError(
      503,
      'JUDGE0_NOT_CONFIGURED',
      'Code execution is not configured on the server (JUDGE0_URL is missing). Contact the administrator.'
    );
  }
  const headers = { 'Content-Type': 'application/json' };
  if (env.JUDGE0_API_KEY) {
    headers['X-RapidAPI-Key'] = env.JUDGE0_API_KEY;
    headers['X-RapidAPI-Host'] = env.JUDGE0_API_HOST;
  }
  if (env.JUDGE0_AUTH_TOKEN) headers[env.JUDGE0_AUTH_HEADER] = env.JUDGE0_AUTH_TOKEN;
  const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(env.JUDGE0_URL);
  return axios.create({ baseURL: env.JUDGE0_URL, timeout: 30000, headers, ...(isLocal ? { proxy: false } : {}) });
}

// ---- simple semaphore: limit concurrent in-flight Judge0 submissions from this server ----
let active = 0;
const waiters = [];
function acquire(n) {
  return new Promise((resolve) => {
    const tryGo = () => {
      if (active + n <= Math.max(env.JUDGE0_MAX_CONCURRENT, n)) {
        active += n;
        resolve();
        return true;
      }
      return false;
    };
    if (!tryGo()) waiters.push(tryGo);
  });
}
function release(n) {
  active -= n;
  while (waiters.length && waiters[0]()) waiters.shift();
}

const b64 = (s) => Buffer.from(s == null ? '' : String(s), 'utf8').toString('base64');
const unb64 = (s) => (s == null ? null : Buffer.from(s, 'base64').toString('utf8'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function withRetry(fn, attempts = 4) {
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const status = err.response && err.response.status;
      if (status === 429 || status === 502 || status === 503 || status === 504 || !err.response) {
        await sleep(500 * 2 ** i + Math.random() * 250);
        continue;
      }
      break;
    }
  }
  const status = lastErr && lastErr.response && lastErr.response.status;
  if (status === 401 || status === 403) {
    throw new ApiError(502, 'JUDGE0_AUTH', 'Judge0 rejected the server credentials. Contact the administrator.');
  }
  if (status === 429) {
    throw new ApiError(429, 'JUDGE0_RATE_LIMIT', 'The code execution service is busy. Please retry in a few seconds.');
  }
  console.error('Judge0 request failed:', lastErr && (lastErr.message || lastErr));
  throw new ApiError(502, 'JUDGE0_UNAVAILABLE', 'The code execution service is unavailable. Please retry shortly.');
}

function normalize(r) {
  return {
    statusId: r.status ? r.status.id : null,
    statusDescription: r.status ? r.status.description : null,
    stdout: unb64(r.stdout),
    stderr: unb64(r.stderr),
    compileOutput: unb64(r.compile_output),
    message: unb64(r.message),
    timeMs: r.time != null ? Math.round(parseFloat(r.time) * 1000) : null,
    memoryKb: r.memory != null ? r.memory : null,
  };
}

async function runChunk(http, items) {
  const submissions = items.map((it) => {
    const lang = it.language;
    if (!LANGUAGE_IDS[lang]) throw new ApiError(400, 'BAD_LANGUAGE', `Unsupported language: ${lang}`);
    const cpu = Math.min(15, Math.max(1, (it.timeLimitSec || 2) * (TIME_FACTOR[lang] || 1)));
    const mem = Math.min(512000, Math.max(it.memoryLimitKb || 262144, MIN_MEMORY_KB[lang] || 0));
    return {
      language_id: LANGUAGE_IDS[lang],
      source_code: b64(it.source),
      stdin: b64(it.stdin),
      cpu_time_limit: cpu,
      wall_time_limit: Math.min(20, cpu * 2 + 2),
      memory_limit: mem,
    };
  });

  const created = await withRetry(() => http.post('/submissions/batch?base64_encoded=true', { submissions }));
  const tokens = created.data.map((t) => t.token);
  if (tokens.some((t) => !t)) throw new ApiError(502, 'JUDGE0_BAD_RESPONSE', 'Unexpected response from code execution service.');

  const fields = 'token,status,stdout,stderr,compile_output,message,time,memory';
  const deadline = Date.now() + 90000;
  let delay = 400;
  while (Date.now() < deadline) {
    await sleep(delay);
    delay = Math.min(delay * 1.4, 2000);
    const res = await withRetry(() =>
      http.get(`/submissions/batch?tokens=${tokens.join(',')}&base64_encoded=true&fields=${fields}`)
    );
    const list = res.data.submissions || [];
    const byToken = new Map(list.map((s) => [s.token, s]));
    if (tokens.every((t) => byToken.has(t) && byToken.get(t).status && byToken.get(t).status.id > 2)) {
      return tokens.map((t) => normalize(byToken.get(t)));
    }
  }
  throw new ApiError(504, 'JUDGE0_TIMEOUT', 'Code execution timed out in the queue. Please retry.');
}

/**
 * items: [{ language, source, stdin, timeLimitSec, memoryLimitKb }]
 * returns normalised results in the same order.
 */
async function executeBatch(items) {
  if (!items.length) return [];
  const http = client();
  const chunks = [];
  for (let i = 0; i < items.length; i += 20) chunks.push(items.slice(i, i + 20));
  const results = await Promise.all(
    chunks.map(async (chunk) => {
      await acquire(chunk.length);
      try {
        return await runChunk(http, chunk);
      } finally {
        release(chunk.length);
      }
    })
  );
  return results.flat();
}

async function health() {
  const http = client();
  const res = await withRetry(() => http.get('/languages'), 2);
  return { ok: true, languages: Array.isArray(res.data) ? res.data.length : 0 };
}

module.exports = { executeBatch, isConfigured, health, LANGUAGE_IDS };
