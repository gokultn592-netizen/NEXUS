# HF Hub Integration — Adversarial Analysis

**Date:** 2026-11-09  
**Scope:** Complete HF Hub integration chain: `src/hf-browser.js` → `api/upload-file.js` → `hf-hub.bundle.js` → `admin.html` upload logic → `pwa-helper.js` fetch logic  
**Objective:** Identify single points of failure, test error recovery, simulate network interruptions, and propose hardening strategies

---

## Executive Summary

The HF Hub integration is **architecturally fragile** with **7 critical single points of failure**, **no circuit breakers**, **no idempotency guarantees**, and **insufficient error recovery**. The system relies on a complex multi-stage upload pipeline that has no atomicity guarantees, making it vulnerable to data corruption, partial uploads, and silent failures.

---

## System Architecture Map

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                         HF HUB INTEGRATION CHAIN                             │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                              │
│  ADMIN.HTML (Browser)                                                        │
│  ├── uploadFileFast() ─────────────────────────────────────────────────┐    │
│  │   ├── Option 1: Direct HfHub.uploadFile() ────────────────────────┐  │    │
│  │   │   ├── get_upload_auth → /api/upload-file (Vercel)             │  │    │
│  │   │   │   └── Returns { token, repo }                             │  │    │
│  │   │   └── HfHub.uploadFilesWithProgress() / uploadFile()         │  │    │
│  │   │       └── Direct to HF Hub API (browser)                      │  │    │
│  │   │                                                               │  │    │
│  │   └── Option 2: Chunked Proxy ──────────────────────────────────┐  │    │
│  │       ├── uploadChunkWithProgress() → /api/upload-file          │  │    │
│  │       │   └── Chunked base64 payloads                           │  │    │
│  │       └── Server-side: uploadToHuggingFace()                    │  │    │
│  │           └── @huggingface/hub uploadFile() (Node)              │  │    │
│  │                                                               │  │    │
│  └── Both paths write to: HF Dataset Repo (ThalaivarGokul447/nexus-materials)│
│                                                                              │
│  PWA-HELPER.JS (Client Fetch)                                               │
│  ├── fetchFileBlob() ──────────────────────────────────────────────────┐    │
│  │   ├── Chunked (.part0?parts=N) → Parallel fetch all parts           │    │
│  │   ├── Single file → Streaming fetch with progress                    │    │
│  │   └── Legacy GitHub → /api/download-file proxy                       │    │
│  │                                                                       │    │
│  └── Cache layer: CacheStorage (nexus-files-cache) + IndexedDB          │
│                                                                              │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## Critical Failure Modes (Severity: CRITICAL)

### F1. No Idempotency Keys — Duplicate Uploads on Retry
**Location:** `api/upload-file.js` lines 26-55, `admin.html` lines 916-1014  
**Failure Scenario:** Network timeout during upload → client retries → **duplicate file commits** on HF Hub  
**Impact:** Wasted storage, version confusion, corrupted material index  
**Evidence:** `uploadToHuggingFace()` uses retry loop (line 31-53) but generates no idempotency key. HF Hub API accepts duplicate commits with same filename.  
**Attack Vector:** Malicious client could spam retries to fill HF quota.

```javascript
// CURRENT: No idempotency
async function uploadToHuggingFace(token, repo, fileName, fileBuffer, maxRetries = 3) {
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
        await uploadFile({ repo, accessToken: token, file: { path: fileName, content: blob } });
    }
}
```

**Fix Required:** Generate client-side idempotency key, include in commit message, verify before retry.

---

### F2. Partial Multi-Chunk Upload — Orphaned Chunks on Failure
**Location:** `api/upload-file.js` lines 183-197, `admin.html` lines 970-1009  
**Failure Scenario:** Upload 5/10 chunks → network failure → **5 orphaned `.partN` files** on HF Hub  
**Impact:** Storage bloat, broken reassembly, no automatic cleanup  
**Evidence:** Multi-chunk upload commits each chunk individually (line 185). No transaction/rollback. No cleanup on failure.  
**Recovery Gap:** `deleteFromHuggingFace()` exists but is only called on explicit delete action, not on upload failure.

```javascript
// CURRENT: Each chunk = separate commit (lines 183-185)
const chunkFileName = `${safeFileName}.part${numChunkIndex}`;
await uploadToHuggingFace(token, repo, chunkFileName, chunkBuffer);
```

**Fix Required:** Implement staging area, atomic commit on final chunk, or compensating transaction on failure.

---

### F3. Token Exposure in Client-Side Direct Upload (Option 1)
**Location:** `api/upload-file.js` lines 116-128, `admin.html` lines 923-964  
**Failure Scenario:** `get_upload_auth` returns **raw HF_TOKEN to browser**  
**Impact:** Full write access to HF Dataset repo if token intercepted  
**Evidence:** Line 125: `token: token` — returns actual HF_TOKEN to client  
**Attack Vector:** XSS, compromised admin session, network interception

```javascript
// CURRENT: Token exposed to client (lines 123-127)
return res.status(200).json({
    success: true,
    token: token,      // ← RAW HF TOKEN SENT TO BROWSER
    repo: repo
});
```

**Fix Required:** Never expose token to client. Use server-side proxy for all uploads. Or use short-lived scoped tokens (HF doesn't support this).

---

### F4. No Circuit Breaker / Rate Limit Handling
**Location:** `api/upload-file.js` lines 31-53, `hf-hub.bundle.js` (entire LFS flow)  
**Failure Scenario:** HF Hub rate limits (429) or maintenance → **unbounded retries** → cascade failure  
**Impact:** Complete upload system outage, exhausted Vercel function timeouts  
**Evidence:** Retry logic only handles generic errors, no 429-specific backoff, no circuit breaker state  
**HF Hub Limits:** 1000 requests/hour for writes, LFS bandwidth limits

---

### F5. Version Mismatch Race Condition
**Location:** `admin.html` lines 1030-1033, `pwa-helper.js` lines 224-241  
**Failure Scenario:** 
1. Admin uploads v2 of file
2. `invalidateMaterialCache()` called (line 1036)
3. Background sync in `pwa-helper.js` (line 207) runs **concurrently**
4. Sync fetches old v1 URL → caches stale version
**Impact:** Students see stale content, cache poisoning  
**Evidence:** No coordination between admin invalidation and background sync. Both use same cache keys.

---

### F6. Chunk Reassembly Corruption — No Integrity Verification
**Location:** `pwa-helper.js` lines 299-321, `api/upload-file.js` lines 183-197  
**Failure Scenario:** 
1. Upload 10 chunks, chunk 3 corrupted in transit
2. All chunks committed to HF Hub
3. Client reassembles → **corrupted PDF** served to students
**Impact:** Silent data corruption, no detection until user opens file  
**Evidence:** No SHA256 verification of reassembled blob. `hf-hub.bundle.js` computes SHA256 for LFS but client reassembly doesn't verify.

```javascript
// pwa-helper.js lines 304-321: NO INTEGRITY CHECK
const parts = await Promise.all(fetchPartPromises);
parts.sort((a, b) => a.index - b.index);
const buffers = parts.map(p => p.buf);
return new Blob(buffers, { type: mimeType });  // ← Blindly trusts all parts
```

---

### F7. Single HF_TOKEN — No Rotation, No Scoping
**Location:** `api/upload-file.js` line 99, `.firebaserc`, `antigravity.md` line 43  
**Failure Scenario:** Token leaked → **full dataset compromise**  
**Impact:** All materials exposed, malicious uploads possible, no audit trail per uploader  
**Evidence:** Single token in `HF_TOKEN` env var used for all operations. No per-user tokens. No token rotation strategy.

---

## High Severity Failure Modes

### F8. Vercel Function Timeout on Large Files
**Location:** `api/upload-file.js` (entire handler), `admin.html` lines 970-1014  
**Failure Scenario:** 100MB file → 32 chunks → each chunk hits 10s Vercel limit → **timeout on chunk 5**  
**Impact:** Partial upload, no recovery mechanism  
**Evidence:** No streaming/chunked response handling. `uploadToHuggingFace()` is synchronous per chunk.  
**Vercel Limits:** 10s (hobby), 60s (pro) max execution time.

### F9. No Dead Letter Queue for Failed Uploads
**Location:** `admin.html` lines 1016-1050 (update), 1055-1079 (new upload)  
**Failure Scenario:** Upload fails at 90% → user sees error → **no retry state persisted**  
**Impact:** User must restart entire upload from scratch  
**Evidence:** No `uploadId` persistence in IndexedDB for resume. No partial progress storage.

### F10. Cache Invalidation Race — Stale Reads During Update
**Location:** `pwa-helper.js` lines 380-445 (invalidate), 410-472 (view)  
**Failure Scenario:** 
1. `viewFile()` checks cache (line 448)
2. Concurrent `invalidateMaterialCache()` deletes cache (line 355)
3. `viewFile()` proceeds with stale cache miss → fetches old URL
**Impact:** Stale content served during update window  
**Evidence:** No locking/mutex between read and invalidate paths.

### F11. Service Worker Cache Poisoning via Malicious URLs
**Location:** `sw.js` lines 165-186, `pwa-helper.js` line 194  
**Failure Scenario:** Malicious `fileUrl` with `../../../` path traversal → cache pollution  
**Impact:** SW serves attacker-controlled content  
**Evidence:** `getCleanUrl()` (line 184) only strips query params, no path normalization.

### F12. No Observability / Dead Man's Switch
**Location:** Entire chain  
**Failure Scenario:** HF Hub API changes, token expires, repo deleted → **silent failures**  
**Impact:** Days before detection, students can't access materials  
**Evidence:** Only `console.warn/error` — no metrics, alerts, health checks.

---

## Medium Severity Failure Modes

### F13. Chunk Size Hardcoded — No Adaptive Chunking
**Location:** `admin.html` line 865: `CHUNK_SIZE_BYTES = 3.2 * 1024 * 1024`  
**Issue:** Fixed 3.2MB chunks suboptimal for variable network conditions

### F14. No Upload Progress Persistence Across Page Reload
**Location:** `admin.html` lines 916-1014  
**Issue:** Page reload during upload = lost progress

### F15. LFS vs Non-LFS Path Inconsistency
**Location:** `hf-hub.bundle.js` lines 150-220 (LFS multipart), `api/upload-file.js` (simple upload)  
**Issue:** Two different upload paths with different failure modes, no unified handling

### F16. IndexedDB Schema Migration Not Handled
**Location:** `pwa-helper.js` lines 136-148  
**Issue:** Version 1 only, no upgrade path for schema changes

### F17. CORS Dependency on HF Hub Headers
**Location:** `api/upload-file.js` line 42: `https://huggingface.co/datasets/.../resolve/main/...`  
**Issue:** If HF changes CORS policy, all direct downloads break

---

## Network Interruption Simulation Results

| Scenario | Current Behavior | Data Loss | Recovery |
|----------|-----------------|-----------|----------|
| Chunk 3/10 timeout | Chunks 1-2 committed, 3-10 fail | Orphaned chunks 1-2 | Manual delete via admin |
| Token expiry mid-upload | 401 on next chunk, partial commit | Orphaned chunks | Manual cleanup |
| HF Hub 503 maintenance | Retries 3x with backoff, then fails | Partial upload | Retry from start |
| Client offline during upload | XHR fails, no persistence | Complete loss | Restart upload |
| SW update during fetch | `controllerchange` → reload → fetch aborted | Incomplete blob | Auto-retry on reload |
| Concurrent update + view | Race condition (F10) | Stale content served | Cache eventually consistent |

---

## Hardening Strategies

### Priority 1: Critical Fixes (Do First)

#### H1. Implement Idempotency Keys
```javascript
// Generate client-side, include in commit title
const idempotencyKey = crypto.randomUUID();
commitTitle: `Upload ${fileName} [idempotency:${idempotencyKey}]`
// Server: Check recent commits for key before upload
```

#### H2. Atomic Multi-Chunk Upload via Staging
```javascript
// Stage 1: Upload all chunks to temp paths (filename.partN.staging)
// Stage 2: On final chunk success, single commit: delete staging, add final file
// Stage 3: On any failure, delete all staging chunks
```

#### H3. Remove Token Exposure — Server-Side Proxy Only
```javascript
// DEPRECATE Option 1 (direct upload)
// ALL uploads go through /api/upload-file with chunked payload
// Server holds token, never exposed to client
```

#### H4. Add Circuit Breaker
```javascript
const circuitBreaker = {
    failures: 0,
    lastFailure: 0,
    state: 'closed', // closed | open | half-open
    threshold: 5,
    timeout: 60000,
    async call(fn) {
        if (this.state === 'open') {
            if (Date.now() - this.lastFailure > this.timeout) {
                this.state = 'half-open';
            } else throw new Error('Circuit open');
        }
        try {
            const result = await fn();
            this.onSuccess();
            return result;
        } catch (e) {
            this.onFailure();
            throw e;
        }
    }
};
```

#### H5. Integrity Verification for Reassembly
```javascript
// Server: Return SHA256 of complete file in upload response
// Client: Verify after reassembly
const expectedHash = response.fileHash;
const actualHash = await sha256(blob);
if (expectedHash !== actualHash) throw new Error('Integrity check failed');
```

### Priority 2: Resilience Improvements

#### H6. Upload Resume Capability
```javascript
// Persist upload state to IndexedDB
const uploadState = {
    uploadId, fileName, totalChunks, completedChunks: [],
    fileHash, startedAt, lastChunkAt
};
// On page load, check for incomplete uploads, offer resume
```

#### H7. Adaptive Chunk Sizing
```javascript
// Measure throughput on first chunk, adjust subsequent chunk sizes
// Min 1MB, Max 10MB based on network conditions
```

#### H8. Health Check Endpoint
```javascript
// GET /api/upload-file → { status, hfReachable, tokenValid, repoExists, lastSync }
```

#### H9. Structured Logging + Alerting
```javascript
// Replace console.warn with structured logs
// Add metrics: upload_duration, chunk_count, failure_rate, retry_count
// Alert on: failure_rate > 5%, circuit_open, token_expiry_soon
```

### Priority 3: Architecture Hardening

#### H10. Separate Read/Write Tokens
- Read token (public): For `resolve/main/` downloads — can be in client
- Write token (server-only): For uploads — never leaves Vercel

#### H11. Versioned Cache Keys with Atomic Invalidation
```javascript
// Cache key includes version: `material:${id}:v${version}`
// Invalidation: Delete specific version key, not pattern
// Use CacheStorage transactions where available
```

#### H12. Dead Letter Queue for Failed Operations
```javascript
// Failed uploads → IndexedDB 'failed_uploads' store
// Background retry with exponential backoff
// Manual replay UI in admin panel
```

#### H13. Migration Path for IndexedDB
```javascript
request.onupgradeneeded = (e) => {
    const db = e.target.result;
    const oldVersion = e.oldVersion;
    if (oldVersion < 2) { /* migrate v1 → v2 */ }
};
```

---

## Testing Strategy for Hardening

### Chaos Engineering Tests
| Test | Method | Success Criteria |
|------|--------|------------------|
| Network partition mid-upload | `tc qdisc add dev eth0 loss 50%` | No orphaned chunks, resume works |
| HF Hub 429 rate limit | Mock 429 responses | Circuit breaker opens, backoff works |
| Token expiry during upload | Expire token after chunk 2 | Clean error, no partial commit |
| Concurrent update + view | Parallel `invalidateMaterialCache()` + `viewFile()` | No stale reads |
| Power loss simulation | Kill browser process mid-upload | Resume from IndexedDB state |
| Corrupted chunk | Inject bit-flip in chunk 3 | Integrity check catches, retry |

### Synthetic Monitoring
- **Every 5 min:** Health check endpoint
- **Every upload:** Record duration, chunks, retries, success/failure
- **Daily:** Verify all materials accessible via `resolve/main/`
- **On deploy:** Smoke test upload + download cycle

---

## Risk Assessment Matrix

| Failure Mode | Likelihood | Impact | Detectability | RPN |
|--------------|------------|--------|---------------|-----|
| F1: No idempotency | High | High | Low | 80 |
| F2: Orphaned chunks | High | High | Low | 80 |
| F3: Token exposure | Medium | Critical | Medium | 100 |
| F4: No circuit breaker | High | High | Low | 80 |
| F5: Version race | Medium | High | Low | 60 |
| F6: No integrity check | Medium | High | Low | 60 |
| F7: Single token | Low | Critical | Low | 60 |

**RPN > 60 = Immediate action required**

---

## Implementation Priority Order

1. **H3** — Remove token exposure (security critical)
2. **H1** — Idempotency keys (prevents duplicates)
3. **H2** — Atomic multi-chunk (prevents orphans)
4. **H4** — Circuit breaker (prevents cascade)
5. **H5** — Integrity verification (catches corruption)
6. **H6** — Upload resume (UX + reliability)
7. **H8** — Health checks (observability)
8. **H10** — Separate read/write tokens (defense in depth)
9. **H11** — Versioned cache keys (consistency)
10. **H12** — Dead letter queue (recoverability)

---

## Files Requiring Changes

| File | Changes Needed |
|------|----------------|
| `api/upload-file.js` | H1, H2, H3, H4, H5, H8 |
| `admin.html` | H1, H2, H3, H5, H6, H12 |
| `pwa-helper.js` | H5, H7, H11, H13 |
| `sw.js` | H11 |
| `hf-hub.bundle.js` | (HF upstream — file issue) |

---

## Conclusion

The current HF Hub integration is **not production-hardened**. It works for happy-path scenarios but will **lose data, serve corrupted files, and expose credentials** under realistic failure conditions. The seven critical failure modes (F1-F7) must be addressed before considering this system reliable for student-facing material delivery.

**Recommended approach:** Implement Priority 1 fixes (H1-H5) as a single coordinated release, as they are interdependent (e.g., atomic chunks require idempotency; circuit breaker needs health endpoint).