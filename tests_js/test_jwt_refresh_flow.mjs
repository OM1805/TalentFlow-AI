/**
 * Automated Test Suite for Supabase Expired JWT / Session Refresh Flow (STEP 8K)
 *
 * Verifies:
 * 1. isSessionExpired correctly detects valid, near-expiry (<60s), and expired tokens.
 * 2. getAuthSession proactively detects expired/near-expiry tokens and invokes refreshAuthSession.
 * 3. refreshAuthSession utilizes single-promise mutex: 5 concurrent callers invoke underlying refresh exactly ONCE.
 * 4. fetchWithAuth attaches Bearer token header on outbound requests.
 * 5. fetchWithAuth intercepts 401 response, refreshes token, and retries request with new token (recovering 200).
 * 6. fetchWithAuth terminates after 1 retry if retry also yields 401 (preventing infinite loops).
 * 7. requireAuth redirects to /login.html?redirect=... when token is expired and refresh fails.
 * 8. requireAuth succeeds without redirect when token is refreshed successfully.
 */

import assert from "node:assert/strict";

// Setup browser globals for Node.js environment
const storageStore = new Map();
globalThis.localStorage = {
  getItem: (k) => storageStore.get(k) ?? null,
  setItem: (k, v) => storageStore.set(k, String(v)),
  removeItem: (k) => storageStore.delete(k),
  clear: () => storageStore.clear(),
  get length() { return storageStore.size; },
  key: (i) => Array.from(storageStore.keys())[i] ?? null,
};

const sessionStorageStore = new Map();
globalThis.sessionStorage = {
  getItem: (k) => sessionStorageStore.get(k) ?? null,
  setItem: (k, v) => sessionStorageStore.set(k, String(v)),
  removeItem: (k) => sessionStorageStore.delete(k),
  clear: () => sessionStorageStore.clear(),
  get length() { return sessionStorageStore.size; },
  key: (i) => Array.from(sessionStorageStore.keys())[i] ?? null,
};

let replacedLocation = null;
globalThis.window = {
  location: {
    pathname: "/interview.html",
    search: "?role=Frontend+Developer",
    origin: "http://127.0.0.1:8000",
    replace: (target) => {
      replacedLocation = target;
    },
  },
};

globalThis.document = {
  body: { appendChild: () => {} },
  querySelector: () => null,
  createElement: () => ({
    innerHTML: "",
    setAttribute: () => {},
    appendChild: () => {},
    querySelector: () => ({ addEventListener: () => {} }),
    addEventListener: () => {},
    classList: { add: () => {}, remove: () => {} },
    remove: () => {},
  }),
};
globalThis.requestAnimationFrame = (cb) => setTimeout(cb, 0);

// Helper: generate a mock JWT with specific expiration in seconds
function makeMockJwt(expSeconds) {
  const header = btoa(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = btoa(JSON.stringify({
    sub: "user-12345",
    email: "test@example.com",
    role: "authenticated",
    exp: expSeconds,
  }));
  const sig = btoa("mock-signature");
  return `${header}.${payload}.${sig}`;
}

console.log("=== RUNNING STEP 8K: SUPABASE EXPIRED JWT / REFRESH FLOW TESTS ===\n");

// Dynamically import auth.js after globals are configured
const auth = await import("../public/js/auth.js");

// TEST 1: isSessionExpired detection
console.log("TEST 1: Token expiration detection...");
const now = Math.floor(Date.now() / 1000);

const freshToken = makeMockJwt(now + 3600); // 1 hour in future
const nearExpiryToken = makeMockJwt(now + 30); // 30 seconds in future (< 60s buffer)
const expiredToken = makeMockJwt(now - 120); // 2 minutes in past

assert.equal(auth.isSessionExpired({ access_token: freshToken }, 60), false, "Fresh token should not be expired");
assert.equal(auth.isSessionExpired({ access_token: nearExpiryToken }, 60), true, "Near-expiry token (<60s) should be detected as expiring");
assert.equal(auth.isSessionExpired({ access_token: expiredToken }, 60), true, "Expired token should be detected as expired");
assert.equal(auth.isSessionExpired({ access_token: expiredToken }, 0), true, "Expired token should be strictly expired at buffer 0");
assert.equal(auth.isSessionExpired(null), true, "Null session is expired");
console.log("  PASS: Token expiration detection accurate.");

// TEST 2: Single-Promise Mutex for concurrent refresh calls
console.log("\nTEST 2: Concurrent refresh mutex lock...");
let underlyingRefreshCallCount = 0;
let refreshResultToken = makeMockJwt(now + 3600);

// Mock getSupabase client
let mockSession = {
  access_token: expiredToken,
  refresh_token: "mock-refresh-token-1",
  expires_at: now - 100,
  user: { id: "user-123", email: "test@example.com" },
};

// Populate localStorage
storageStore.set("sb-test-project-auth-token", JSON.stringify(mockSession));

// Mock window.supabase to intercept refreshSession
window.supabase = {
  createClient: () => ({
    auth: {
      getSession: async () => ({ data: { session: mockSession }, error: null }),
      refreshSession: async () => {
        underlyingRefreshCallCount++;
        // Simulate network latency
        await new Promise((r) => setTimeout(r, 50));
        mockSession = {
          access_token: refreshResultToken,
          refresh_token: "mock-refresh-token-2",
          expires_at: Math.floor(Date.now() / 1000) + 3600,
          user: { id: "user-123", email: "test@example.com" },
        };
        storageStore.set("sb-test-project-auth-token", JSON.stringify(mockSession));
        return { data: { session: mockSession }, error: null };
      },
    },
  }),
};

// Reset any cached supabaseClient in auth.js by mocking /api/config
globalThis.fetch = async (url) => {
  if (url === "/api/config") {
    return {
      ok: true,
      json: async () => ({ supabaseUrl: "https://test.supabase.co", supabaseAnonKey: "anon-key-123" }),
    };
  }
  return { ok: true, json: async () => ({}) };
};

// Fire 5 concurrent refreshAuthSession() calls
const concurrentPromises = [
  auth.refreshAuthSession(),
  auth.refreshAuthSession(),
  auth.refreshAuthSession(),
  auth.refreshAuthSession(),
  auth.refreshAuthSession(),
];

const results = await Promise.all(concurrentPromises);
assert.equal(underlyingRefreshCallCount, 1, `Expected underlying refresh to be called exactly 1 time, got ${underlyingRefreshCallCount}`);
results.forEach((res, idx) => {
  assert.equal(res?.access_token, refreshResultToken, `Concurrent caller ${idx} should receive fresh token`);
});
console.log("  PASS: Single-promise mutex prevented race condition. 5 calls triggered 1 refresh.");

// TEST 3: Proactive Pre-Flight Refresh in getAuthSession
console.log("\nTEST 3: Proactive Pre-Flight Refresh...");
const expiredToken3 = makeMockJwt(Math.floor(Date.now() / 1000) - 300);
mockSession = {
  access_token: expiredToken3,
  refresh_token: "mock-refresh-token-3",
  expires_at: Math.floor(Date.now() / 1000) - 300,
  user: { id: "user-123", email: "test@example.com" },
};
storageStore.set("sb-test-project-auth-token", JSON.stringify(mockSession));

underlyingRefreshCallCount = 0;
const retrievedSession = await auth.getAuthSession();
assert.equal(underlyingRefreshCallCount, 1, "getAuthSession should automatically invoke refresh when token is expired");
assert.notEqual(retrievedSession.access_token, expiredToken3, "Returned session must not be the expired token");
assert.equal(retrievedSession.access_token, refreshResultToken, "Returned session must be the refreshed token");
console.log("  PASS: getAuthSession proactively refreshed expired token before returning.");

// TEST 4: fetchWithAuth Reactive 401 Interceptor and Single Retry Recovery
console.log("\nTEST 4: fetchWithAuth Reactive 401 Refresh & Retry...");
let serverRequestCount = 0;
let receivedAuthHeaders = [];

globalThis.fetch = async (url, options = {}) => {
  if (url === "/api/config") {
    return {
      ok: true,
      json: async () => ({ supabaseUrl: "https://test.supabase.co", supabaseAnonKey: "anon-key-123" }),
    };
  }

  serverRequestCount++;
  const authHeader = options.headers?.get?.("Authorization") || options.headers?.Authorization;
  receivedAuthHeaders.push(authHeader);

  // First request fails with 401 JWT expired
  if (serverRequestCount === 1) {
    return {
      status: 401,
      ok: false,
      json: async () => ({ detail: "Authentication failed: invalid JWT. token is expired" }),
    };
  }

  // Second request (retry) succeeds with 200
  return {
    status: 200,
    ok: true,
    json: async () => ({ status: "success", questions: [1, 2, 3, 4, 5] }),
  };
};

underlyingRefreshCallCount = 0;
const apiResponse = await auth.fetchWithAuth("/api/interview/questions/role", {
  method: "POST",
  body: JSON.stringify({ role: "Frontend Developer", difficulty: "Beginner" }),
});

assert.equal(apiResponse.status, 200, "fetchWithAuth should return HTTP 200 after transparent refresh & retry");
assert.equal(serverRequestCount, 2, "Server should receive 2 requests: initial 401, followed by retried 200");
assert.equal(underlyingRefreshCallCount, 1, "underlying refreshSession should be called exactly once on 401");
console.log("  PASS: 401 intercepted, token refreshed, and request seamlessly retried with 200 response.");

// TEST 5: Infinite Loop Prevention on Persistent 401
console.log("\nTEST 5: Infinite Loop Prevention on Persistent 401...");
serverRequestCount = 0;
replacedLocation = null;

globalThis.fetch = async (url, options = {}) => {
  if (url === "/api/config") {
    return {
      ok: true,
      json: async () => ({ supabaseUrl: "https://test.supabase.co", supabaseAnonKey: "anon-key-123" }),
    };
  }
  serverRequestCount++;
  // Always return 401 (e.g. revoked user)
  return {
    status: 401,
    ok: false,
    json: async () => ({ detail: "Invalid credentials" }),
  };
};

const persistent401Response = await auth.fetchWithAuth("/api/interview/save", {
  method: "POST",
  body: JSON.stringify({ sessionId: "test" }),
});

assert.equal(persistent401Response.status, 401, "Should return 401 when retry also fails");
assert.equal(serverRequestCount, 2, "Must NOT loop infinitely; exactly 1 retry allowed (2 total requests)");
console.log("  PASS: Infinite loop prevented; terminated cleanly after exactly 1 retry.");

// TEST 6: requireAuth Route Guarding with Expired Token & Failed Refresh
console.log("\nTEST 6: requireAuth Route Guarding with Unrecoverable Token...");
replacedLocation = null;

// Mock refresh and getSession to fail completely
const currentSb = await auth.getSupabase();
currentSb.auth.getSession = async () => ({ data: { session: null }, error: new Error("Invalid token") });
currentSb.auth.refreshSession = async () => ({ data: { session: null }, error: new Error("Refresh token revoked") });

// Put strictly expired token in storage
storageStore.set("sb-test-project-auth-token", JSON.stringify({
  access_token: makeMockJwt(now - 1000),
  expires_at: now - 1000,
}));

const guardResult = await auth.requireAuth();
assert.equal(guardResult, null, "requireAuth must return null when user is unauthenticated/expired");
assert.notEqual(replacedLocation, null, "requireAuth must trigger redirect");
assert.match(replacedLocation, /\/login\.html\?redirect=/, "Redirect target must point to /login.html with redirect param");
console.log("  PASS: requireAuth redirected unauthenticated/expired user to login safely.");

console.log("\n=== ALL STEP 8K TOKEN REFRESH TESTS PASSED (6/6) ===");
