/**
 * Shared Supabase Auth Client & Navigation for Vanilla JS Frontend
 * Step 8E: Supabase Authentication + Main App Foundation
 *
 * Provides safe session management, token retrieval, authenticated fetch,
 * route guarding, and consistent navigation bar rendering across all pages.
 */

import { showToast } from "./toast.js";

let supabaseClient = null;
let initPromise = null;

/**
 * Resolves the base URL for FastAPI backend API requests.
 * Supports running unified under FastAPI (port 8000) or separate static frontend server (e.g. port 8080).
 */
export function getApiBaseUrl() {
  if (typeof window !== "undefined" && window.location) {
    if (window.__API_BASE_URL__) return window.__API_BASE_URL__;
    if (window.location.port === "8000") return "";
    const hostname = window.location.hostname || "127.0.0.1";
    const protocol = window.location.protocol || "http:";
    return `${protocol}//${hostname}:8000`;
  }
  return "http://127.0.0.1:8000";
}

/**
 * Lazily initializes and returns the Supabase client.
 */
export async function getSupabase() {
  if (supabaseClient) return supabaseClient;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    try {
      // 1. Fetch public Supabase configuration from FastAPI /api/config
      const apiBase = getApiBaseUrl();
      let config = null;

      try {
        const controller = new AbortController();
        const tId = setTimeout(() => controller.abort(), 3000);
        const endpoint = apiBase ? `${apiBase}/api/config` : "/api/config";
        const res = await fetch(endpoint, { signal: controller.signal });
        clearTimeout(tId);
        if (res.ok) {
          config = await res.json();
        }
      } catch (e) {
        console.warn("Could not fetch /api/config from primary endpoint:", e);
      }

      // Secondary fallback to relative /api/config if primary failed
      if (!config?.supabaseUrl && apiBase) {
        try {
          const res = await fetch("/api/config");
          if (res.ok) config = await res.json();
        } catch (_) {}
      }

      // Safe public fallback for Supabase Project configuration
      if (!config?.supabaseUrl || !config?.supabaseAnonKey) {
        config = {
          supabaseUrl: "https://ivbiqfxnzsmndcffvgzn.supabase.co",
          supabaseAnonKey: "sb_publishable_v92WaJN8zjkU2nStyBH0SQ_52dWxatF",
        };
      }

      // 2. Load createClient from vendor bundle, window, or CDN
      let createClientFn = window.supabase?.createClient;

      if (!createClientFn) {
        try {
          // Attempt vendor script load
          await loadScript("/js/vendor/supabase.js");
          createClientFn = window.supabase?.createClient;
        } catch (_) {}
      }

      if (!createClientFn) {
        try {
          const cdnModule = await Promise.race([
            import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm"),
            new Promise((_, reject) => setTimeout(() => reject(new Error("CDN timeout")), 3000)),
          ]);
          createClientFn = cdnModule.createClient;
        } catch (cdnErr) {
          console.warn("CDN import failed, checking window fallback:", cdnErr);
          createClientFn = window.supabase?.createClient;
        }
      }

      if (!createClientFn) {
        console.error("Unable to load @supabase/supabase-js library.");
        return null;
      }

      supabaseClient = createClientFn(config.supabaseUrl, config.supabaseAnonKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
        },
      });

      return supabaseClient;
    } catch (err) {
      console.warn("Could not initialize Supabase browser client:", err);
      return null;
    }
  })();

  return initPromise;
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) {
      resolve();
      return;
    }
    const s = document.createElement("script");
    s.src = src;
    s.onload = () => resolve();
    s.onerror = (e) => reject(e);
    document.head.appendChild(s);
  });
}

/**
 * Safely decodes a JWT payload and extracts the `exp` timestamp in seconds.
 */
function getJwtExpiration(token) {
  if (!token || typeof token !== "string") return null;
  try {
    const parts = token.split(".");
    if (parts.length < 2) return null;
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const jsonPayload = decodeURIComponent(
      atob(base64)
        .split("")
        .map((c) => "%" + ("00" + c.charCodeAt(0).toString(16)).slice(-2))
        .join("")
    );
    const parsed = JSON.parse(jsonPayload);
    return typeof parsed.exp === "number" ? parsed.exp : null;
  } catch (_) {
    return null;
  }
}

/**
 * Reads the Supabase session item directly from localStorage.
 */
export function getLocalSession() {
  try {
    if (typeof localStorage !== "undefined") {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && ((key.startsWith("sb-") && key.endsWith("-auth-token")) || key.includes("supabase.auth.token"))) {
          const raw = localStorage.getItem(key);
          if (!raw) continue;
          const item = JSON.parse(raw);
          if (item?.access_token) return item;
          if (item?.currentSession?.access_token) return item.currentSession;
        }
      }
    }
  } catch (_) {}
  return null;
}

/**
 * Checks if a session's access token is already expired or expiring within bufferSeconds (default 60s).
 */
export function isSessionExpired(session, bufferSeconds = 60) {
  if (!session || !session.access_token) return true;
  let exp = session.expires_at;
  if (!exp && session.access_token) {
    exp = getJwtExpiration(session.access_token);
  }
  if (!exp) return false;
  const nowSec = Math.floor(Date.now() / 1000);
  return nowSec >= exp - bufferSeconds;
}

let refreshPromise = null;

/**
 * Refreshes the active Supabase session.
 * Uses a single-promise mutex so concurrent calls share the same refresh operation without race conditions.
 */
export async function refreshAuthSession() {
  if (refreshPromise) return refreshPromise;

  refreshPromise = (async () => {
    try {
      const sb = await getSupabase();
      if (!sb) {
        console.warn("[Auth] Supabase client unavailable for session refresh.");
        return null;
      }

      // Check if we have a refresh token available
      const local = getLocalSession();
      const refreshToken = local?.refresh_token;

      let result;
      if (refreshToken) {
        result = await sb.auth.refreshSession({ refresh_token: refreshToken });
      } else {
        result = await sb.auth.refreshSession();
      }

      const { data, error } = result || {};
      if (error || !data?.session) {
        console.warn("[Auth] Supabase refreshSession failed:", error?.message || "No session returned");
        return null;
      }

      console.info("[Auth] Supabase session refreshed successfully.");
      return data.session;
    } catch (err) {
      console.warn("[Auth] Exception during refreshAuthSession:", err);
      return null;
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

/**
 * Returns the current active Supabase session.
 * Proactively checks token expiration (within 60s buffer) and automatically refreshes before returning.
 */
export async function getAuthSession(forceRefresh = false) {
  if (forceRefresh) {
    const refreshed = await refreshAuthSession();
    if (refreshed?.access_token) return refreshed;
  }

  // 1. Fast path: check persistent storage directly
  let session = getLocalSession();

  // 2. Supabase client fallback if not found in localStorage
  if (!session) {
    const sb = await getSupabase();
    if (sb) {
      try {
        const { data } = await sb.auth.getSession();
        session = data?.session || null;
      } catch (_) {}
    }
  }

  if (!session || !session.access_token) {
    return null;
  }

  // 3. Pre-flight check: Is the token expired or expiring soon (< 60s)?
  if (isSessionExpired(session, 60)) {
    console.info("[Auth] Token expired or expiring soon (< 60s). Proactively refreshing...");
    const refreshed = await refreshAuthSession();
    if (refreshed?.access_token) {
      return refreshed;
    }

    // If refresh failed, check if token is strictly expired right now
    if (isSessionExpired(session, 0)) {
      console.warn("[Auth] Access token is strictly expired and refresh failed. Session is invalid.");
      return null;
    }
  }

  return session;
}

/**
 * Returns the user's valid JWT access token or null if unauthenticated/expired.
 */
export async function getAuthToken(forceRefresh = false) {
  const session = await getAuthSession(forceRefresh);
  return session?.access_token || null;
}

/**
 * Returns the current Supabase User object or null.
 */
export async function getCurrentUser() {
  const session = await getAuthSession();
  return session?.user || null;
}

/**
 * Subscribes to Supabase Auth state changes.
 */
export async function onAuthStateChange(callback) {
  const sb = await getSupabase();
  if (!sb) return { unsubscribe: () => {} };
  const { data } = sb.auth.onAuthStateChange((event, session) => {
    callback(event, session);
  });
  return data?.subscription || { unsubscribe: () => {} };
}

/**
 * Signs in a user with email and password.
 */
export async function signIn(email, password) {
  const sb = await getSupabase();
  if (!sb) throw new Error("Authentication service is currently unavailable.");
  const res = await sb.auth.signInWithPassword({ email, password });
  if (res.error) throw res.error;
  return res.data;
}

/**
 * Signs up a new user with email and password and optional metadata.
 */
export async function signUp(email, password, fullName = "") {
  const sb = await getSupabase();
  if (!sb) throw new Error("Authentication service is currently unavailable.");
  const res = await sb.auth.signUp({
    email,
    password,
    options: {
      data: {
        full_name: fullName.trim(),
      },
    },
  });
  if (res.error) throw res.error;
  return res.data;
}

/**
 * Clears Supabase auth tokens from localStorage.
 */
export function clearAuthStorage() {
  try {
    if (typeof localStorage !== "undefined") {
      const keysToRemove = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (
          key &&
          ((key.startsWith("sb-") && key.endsWith("-auth-token")) ||
            key.includes("supabase.auth.token") ||
            key.startsWith("proofread_") ||
            key.includes("resume") ||
            key.includes("interview"))
        ) {
          keysToRemove.push(key);
        }
      }
      keysToRemove.forEach((k) => localStorage.removeItem(k));
    }
  } catch (_) {}
}

/**
 * Signs out the current user and clears local auth storage.
 */
export async function signOut() {
  try {
    const sb = await getSupabase();
    if (sb) {
      await sb.auth.signOut();
    }
  } catch (err) {
    console.warn("Supabase signOut error:", err);
  } finally {
    try {
      if (typeof sessionStorage !== "undefined") {
        sessionStorage.clear();
      }
    } catch (_) {}
    clearAuthStorage();
  }
}

let isHandlingExpiry = false;

/**
 * Handles expired/invalid sessions: notifies user and redirects away from protected pages.
 */
export function handleSessionExpired() {
  if (isHandlingExpiry) return;
  isHandlingExpiry = true;

  const currentPath = (typeof window !== "undefined" && window.location?.pathname) || "";
  const isAuthPage = currentPath.includes("login.html") || currentPath.includes("signup.html");

  clearAuthStorage();

  if (!isAuthPage) {
    showToast("Your session has expired. Please log in again.", "warning");
    setTimeout(() => {
      const currentUrl = (window.location?.pathname || "/index.html") + (window.location?.search || "");
      window.location.replace(`/login.html?redirect=${encodeURIComponent(currentUrl)}`);
      isHandlingExpiry = false;
    }, 1200);
  } else {
    isHandlingExpiry = false;
  }
}

/**
 * Protected Page Guard:
 * Redirects unauthenticated or expired users to login with a ?redirect= URL parameter.
 */
export async function requireAuth({ redirectTo = "/login.html" } = {}) {
  const session = await getAuthSession();
  if (!session || !session.access_token) {
    const currentUrl = (window.location?.pathname || "/index.html") + (window.location?.search || "");
    const target = `${redirectTo}?redirect=${encodeURIComponent(currentUrl)}`;
    window.location.replace(target);
    return null;
  }
  return session.user;
}

/**
 * Guest/Auth Page Guard:
 * Redirects already logged-in users away from /login.html and /signup.html.
 */
export async function redirectIfAuthenticated({ defaultTarget = "/index.html" } = {}) {
  const session = await getAuthSession();
  if (session && session.access_token) {
    const params = new URLSearchParams(window.location.search);
    const redirectTarget = params.get("redirect") || defaultTarget;
    window.location.replace(redirectTarget);
    return true;
  }
  return false;
}

/**
 * Standard fetch helper that automatically adds the Supabase JWT Authorization header.
 * Proactively ensures token freshness and reactively handles 401 with a single refresh & retry.
 */
export async function fetchWithAuth(url, options = {}, isRetry = false) {
  const token = await getAuthToken();
  const headers = new Headers(options.headers || {});
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  let targetUrl = url;
  if (typeof targetUrl === "string" && targetUrl.startsWith("/api/")) {
    const apiBase = getApiBaseUrl();
    if (apiBase) {
      targetUrl = `${apiBase}${targetUrl}`;
    }
  }

  const response = await fetch(targetUrl, { ...options, headers });

  // Reactive 401 Interceptor: Attempt single refresh & retry
  if (response.status === 401 && !isRetry) {
    console.warn(`[Auth] 401 Unauthorized received for ${url}. Attempting single token refresh & retry...`);
    const refreshedSession = await refreshAuthSession();

    if (refreshedSession && refreshedSession.access_token) {
      const retryHeaders = new Headers(options.headers || {});
      retryHeaders.set("Authorization", `Bearer ${refreshedSession.access_token}`);
      console.info(`[Auth] Token refreshed successfully. Retrying request to ${url}...`);
      return fetchWithAuth(url, { ...options, headers: retryHeaders }, true);
    } else {
      console.warn("[Auth] Token refresh failed after 401 response.");
      const session = getLocalSession();
      if (session && isSessionExpired(session, 0)) {
        handleSessionExpired();
      }
    }
  } else if (response.status === 401 && isRetry) {
    console.warn(`[Auth] Retried request to ${url} also received 401. Session is permanently invalid.`);
    handleSessionExpired();
  }

  return response;
}

/**
 * Fetches user profile from FastAPI /api/profile.
 */
export async function getUserProfile() {
  const res = await fetchWithAuth("/api/profile");
  if (!res.ok) {
    if (res.status === 401) throw new Error("Unauthenticated");
    throw new Error(`Failed to load profile: ${res.status}`);
  }
  return res.json();
}

/**
 * Updates user profile via FastAPI /api/profile.
 */
export async function updateUserProfile(profileData) {
  const res = await fetchWithAuth("/api/profile", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(profileData),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Failed to update profile");
  }
  return res.json();
}

/**
 * Renders consistent navigation across all pages.
 * Supports:
 * - Dashboard (/index.html)
 * - Resume Analyzer (link with 'Coming Soon' badge)
 * - Mock Interview (/interview.html)
 * - Interview History (/history.html)
 * - Profile (/profile.html)
 * - Dynamic Login / Logout state
 *
 * @param {string} activePage - Identifies current active link ('dashboard'|'resume'|'interview'|'history'|'profile')
 */
export async function renderNavigation(activePage = "") {
  let nav = document.querySelector(".top-nav");
  if (!nav) {
    nav = document.createElement("nav");
    nav.className = "top-nav";
    const container = document.querySelector(".app-container") || document.body;
    container.insertBefore(nav, container.firstChild);
  }

  const session = await getAuthSession();
  const user = session?.user || null;
  const userEmail = user?.email || "";
  const initial = (userEmail[0] || "U").toUpperCase();

  const authMarkup = user
    ? `
      <a href="/profile.html" class="nav-user-pill ${activePage === "profile" ? "active" : ""}" title="View Profile">
        <span class="nav-user-avatar">${initial}</span>
        <span class="nav-user-email" style="max-width: 140px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${escapeHtml(userEmail)}</span>
      </a>
      <button type="button" id="nav-logout-btn" class="nav-btn-logout" title="Sign Out">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>
        Logout
      </button>
    `
    : `
      <a href="/login.html" class="nav-link ${activePage === "login" ? "active" : ""}">Log In</a>
      <a href="/signup.html" class="btn btn-primary" style="padding: 0.4rem 0.9rem; font-size: 0.85rem;">Sign Up</a>
    `;

  nav.innerHTML = `
    <a href="/index.html" class="nav-brand">
      <span class="logo-dot"></span>
      TalentFlow AI
    </a>
    <div class="nav-links">
      <a href="/index.html" class="nav-link ${activePage === "dashboard" ? "active" : ""}">Dashboard</a>
      <a href="/resume-analyzer.html" class="nav-link ${activePage === "resume" ? "active" : ""}">Resume Analyzer</a>
      <a href="/interview.html" class="nav-link ${activePage === "interview" ? "active" : ""}">Mock Interview</a>
      <a href="/history.html" class="nav-link ${activePage === "history" ? "active" : ""}">Activity History</a>
      ${user ? `<a href="/profile.html" class="nav-link ${activePage === "profile" ? "active" : ""}">Profile</a>` : ""}
    </div>
    <div class="nav-auth-group">
      ${authMarkup}
    </div>
  `;

  // Attach logout listener if button rendered
  const logoutBtn = nav.querySelector("#nav-logout-btn");
  if (logoutBtn) {
    logoutBtn.addEventListener("click", async () => {
      try {
        await signOut();
        showToast("Signed out successfully", "info");
        setTimeout(() => {
          window.location.href = "/login.html";
        }, 300);
      } catch (err) {
        console.error("Logout error:", err);
        window.location.href = "/login.html";
      }
    });
  }
}

function escapeHtml(str) {
  if (!str) return "";
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}
