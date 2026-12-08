/* =========================================================
   APP-CONFIG.JS
   Seervi International School — Storage mode switch

   MODE OPTIONS:
   - "cloud"   → Firebase + Cloudinary only (default, current behaviour)
   - "hybrid"  → Firebase + heavy local cache (recommended for free plans)
   - "local"   → Prefer NAS / local API when configured, cache everything

   Change STORAGE_MODE below. No other code changes needed for basic use.
   ========================================================= */

export const STORAGE_MODE = "hybrid";   // "cloud" | "hybrid" | "local"

// Optional: school NAS / local server base URL (leave empty if not using)
// Example: "https://nas.yourschool.local:8080" or "http://192.168.1.50:3000"
export const LOCAL_API_BASE = "";

// Optional: local file upload endpoint (for documents/photos instead of Cloudinary)
// Example: LOCAL_API_BASE + "/upload"
export const LOCAL_UPLOAD_URL = "";

// Cache TTLs (milliseconds)
export const CACHE_TTL = {
  users: 5 * 60 * 1000,          // 5 min
  studentsList: 3 * 60 * 1000,   // 3 min
  dailyAttendance: 2 * 60 * 1000,// 2 min
  examResults: 5 * 60 * 1000,    // 5 min
  documents: 3 * 60 * 1000,
  default: 2 * 60 * 1000
};

export function isCacheEnabled() {
  return STORAGE_MODE === "hybrid" || STORAGE_MODE === "local";
}

export function isLocalPreferred() {
  return STORAGE_MODE === "local" && LOCAL_API_BASE;
}
