/* =========================================================
   LOCAL-CACHE.JS
   IndexedDB cache layer — cuts Firebase read traffic heavily.
   Safe to use on all dashboards. Falls back to network if cache miss/expired.
   ========================================================= */

import { isCacheEnabled, CACHE_TTL } from "./app-config.js";

var DB_NAME = "sis_erp_cache";
var DB_VERSION = 1;
var STORE = "kv";

function openDb() {
  return new Promise(function (resolve, reject) {
    var req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = function (e) {
      var db = e.target.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: "key" });
      }
    };
    req.onsuccess = function (e) { resolve(e.target.result); };
    req.onerror = function (e) { reject(e.target.error); };
  });
}

async function idbGet(key) {
  try {
    var db = await openDb();
    return new Promise(function (resolve, reject) {
      var tx = db.transaction(STORE, "readonly");
      var req = tx.objectStore(STORE).get(key);
      req.onsuccess = function () { resolve(req.result || null); };
      req.onerror = function () { reject(req.error); };
    });
  } catch (e) {
    return null;
  }
}

async function idbSet(key, value, ttlMs) {
  try {
    var db = await openDb();
    var entry = {
      key: key,
      value: value,
      savedAt: Date.now(),
      expiresAt: Date.now() + (ttlMs || CACHE_TTL.default)
    };
    return new Promise(function (resolve, reject) {
      var tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(entry);
      tx.oncomplete = function () { resolve(true); };
      tx.onerror = function () { reject(tx.error); };
    });
  } catch (e) {
    return false;
  }
}

async function idbDelete(key) {
  try {
    var db = await openDb();
    return new Promise(function (resolve) {
      var tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).delete(key);
      tx.oncomplete = function () { resolve(true); };
      tx.onerror = function () { resolve(false); };
    });
  } catch (e) {
    return false;
  }
}

/** Get cached value if still valid, else null */
export async function cacheGet(key) {
  if (!isCacheEnabled()) return null;
  var entry = await idbGet(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    idbDelete(key);
    return null;
  }
  return entry.value;
}

/** Save value with TTL */
export async function cacheSet(key, value, ttlKey) {
  if (!isCacheEnabled()) return false;
  var ttl = (ttlKey && CACHE_TTL[ttlKey]) ? CACHE_TTL[ttlKey] : CACHE_TTL.default;
  return idbSet(key, value, ttl);
}

/** Force remove one key */
export async function cacheInvalidate(key) {
  return idbDelete(key);
}

/** Clear entire cache (e.g. on logout) */
export async function cacheClearAll() {
  try {
    var db = await openDb();
    return new Promise(function (resolve) {
      var tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).clear();
      tx.oncomplete = function () { resolve(true); };
      tx.onerror = function () { resolve(false); };
    });
  } catch (e) {
    return false;
  }
}

/**
 * Helper: try cache first, else run fetcher(), then store result.
 * fetcher must return a JSON-serializable value (arrays/objects/primitives).
 */
export async function cacheFirst(key, fetcher, ttlKey) {
  var cached = await cacheGet(key);
  if (cached !== null && cached !== undefined) {
    return { data: cached, fromCache: true };
  }
  var data = await fetcher();
  await cacheSet(key, data, ttlKey);
  return { data: data, fromCache: false };
}
