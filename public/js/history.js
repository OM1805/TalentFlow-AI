/**
 * Activity History Controller (Vanilla JS)
 *
 * Fetches user's saved mock interview sessions and resume ATS analyses
 * from Supabase/FastAPI and renders interactive tabs, search filtering,
 * table rows, and view report links.
 */

import { fetchWithAuth, getAuthSession, getSupabase, renderNavigation, requireAuth, getApiBaseUrl } from "./auth.js?v=2";

const API_BASE_URL = getApiBaseUrl();

let activeTab = "interviews"; // "interviews" | "resumes" | "mcq"
let allInterviews = [];
let allResumes = [];
let allMcq = [];

function escapeHtml(str) {
  if (!str) return "";
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

function formatDate(isoString) {
  if (!isoString) return "Recent";
  try {
    const d = new Date(isoString);
    if (isNaN(d.getTime())) return isoString;
    return d.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  } catch (_) {
    return isoString;
  }
}

function getScoreBadgeClass(score) {
  if (score === null || score === undefined) return "score-gray";
  if (score >= 80) return "score-green";
  if (score >= 60) return "score-yellow";
  return "score-red";
}

function renderInterviewTable(sessions) {
  const tbody = document.getElementById("history-tbody");
  const table = document.getElementById("history-table");
  const empty = document.getElementById("empty-state-container");
  // Correct badge for interview count
  const countBadge = document.getElementById("interview-count-badge");

  if (!tbody || !table || !empty) return;

  if (activeTab === "interviews" && countBadge) {
    countBadge.textContent = `${sessions.length} interview${sessions.length === 1 ? "" : "s"}`;
  }

  if (sessions.length === 0) {
    table.style.display = "none";
    empty.style.display = "flex";
    return;
  }

  empty.style.display = "none";
  table.style.display = "table";
  tbody.innerHTML = "";

  sessions.forEach((s) => {
    const row = document.createElement("tr");

    const isResume = s.interview_type === "resume_based";
    const typeLabel = isResume ? "Resume-Based" : "Role-Based";
    const typeBadgeClass = isResume ? "badge-blue" : "badge-gray";
    const scoreVal = s.overall_score !== null && s.overall_score !== undefined ? `${Math.round(s.overall_score)}/100` : "N/A";
    const scoreClass = getScoreBadgeClass(s.overall_score);
    const dateFormatted = formatDate(s.created_at);

    // Attention micro-pill if telemetry exists
    let attentionBadge = "";
    if (s.attention && s.attention.attentionPercentage !== undefined) {
      const attP = s.attention.attentionPercentage;
      const attStatusClass = attP >= 80 ? "status-green" : "status-yellow";
      attentionBadge = `<span class="badge ${attStatusClass}" style="margin-left:0.5rem;font-size:0.7rem;padding:0.15rem 0.45rem;">${attP}% Attention</span>`;
    }

    row.innerHTML = `
      <td>
        <span class="badge ${typeBadgeClass}">${typeLabel}</span>
      </td>
      <td>
        <span class="role-title">${s.role || "Technical Interview"}${attentionBadge}</span>
        <div class="session-meta-mobile">
          ${s.difficulty || "Intermediate"} • ${dateFormatted} • <span class="score-badge ${scoreClass}" style="padding:0.1rem 0.4rem;font-size:0.75rem;">${scoreVal}</span>
        </div>
      </td>
      <td class="col-desktop">
        <span class="badge badge-gray">${s.difficulty || "Intermediate"}</span>
      </td>
      <td class="col-desktop" style="color: var(--text-muted); font-size: 0.85rem;">
        ${dateFormatted}
      </td>
      <td class="col-desktop">
        <span class="score-badge ${scoreClass}">${scoreVal}</span>
      </td>
      <td style="text-align: right;">
        <a href="/interview.html?sessionId=${encodeURIComponent(s.id)}" class="btn-view">
          View Report
          <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M5 13h11.86l-5.43 5.43 1.42 1.42L21.14 12l-8.29-8.29-1.42 1.42L16.86 11H5v2z"/></svg>
        </a>
      </td>
    `;
    tbody.appendChild(row);
  });
}

function renderResumeTable(analyses) {
  const tbody = document.getElementById("resume-history-tbody");
  const table = document.getElementById("resume-history-table");
  const empty = document.getElementById("empty-state-resumes");
  // Correct badge for resume count
  const countBadge = document.getElementById("resume-count-badge");

  if (!tbody || !table || !empty) return;

  if (activeTab === "resumes" && countBadge) {
    countBadge.textContent = `${analyses.length} resume${analyses.length === 1 ? "" : "s"}`;
  }

  if (analyses.length === 0) {
    table.style.display = "none";
    empty.style.display = "flex";
    return;
  }

  empty.style.display = "none";
  table.style.display = "table";
  tbody.innerHTML = "";

  analyses.forEach((a) => {
    const row = document.createElement("tr");

    const fileName = a.file_name || a.fileName || "Resume Document";
    const targetRole = a.target_role || a.targetRole || "General Role";
    const careerField = a.career_field || a.careerField || "General";
    const dateFormatted = formatDate(a.created_at || a.createdAt);

    const atsScore = a.ats_score !== undefined ? a.ats_score : a.atsScore;
    const improvedScore = a.improved_ats_score !== undefined ? a.improved_ats_score : a.improvedAtsScore;

    const atsScoreVal = atsScore !== null && atsScore !== undefined ? `${Math.round(atsScore)}/100` : "N/A";
    const improvedScoreVal = improvedScore !== null && improvedScore !== undefined ? `${Math.round(improvedScore)}/100` : "N/A";

    const atsScoreClass = getScoreBadgeClass(atsScore);
    const improvedScoreClass = getScoreBadgeClass(improvedScore);

    let diffPill = "";
    if (atsScore !== null && improvedScore !== null && improvedScore > atsScore) {
      const diff = Math.round(improvedScore - atsScore);
      diffPill = `<span class="score-diff">+${diff} pts</span>`;
    }

    const analysisId = a.id || a.analysisId || "";

    row.innerHTML = `
      <td>
        <div class="file-cell">
          <div class="file-icon">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
          </div>
          <div>
            <span class="role-title" style="font-size:0.92rem;">${fileName}</span>
            <div class="session-meta-mobile">
              ${careerField} • ${dateFormatted} • <span class="score-badge ${atsScoreClass}" style="padding:0.1rem 0.4rem;font-size:0.75rem;">${atsScoreVal}</span>
            </div>
          </div>
        </div>
      </td>
      <td>
        <span class="role-title">${targetRole}</span>
        <span style="font-size: 0.8rem; color: var(--text-dim);">${careerField}</span>
      </td>
      <td>
        <span class="score-badge ${atsScoreClass}">${atsScoreVal}</span>
      </td>
      <td class="col-desktop">
        <span class="score-badge ${improvedScoreClass}">${improvedScoreVal}</span>${diffPill}
      </td>
      <td class="col-desktop" style="color: var(--text-muted); font-size: 0.85rem;">
        ${dateFormatted}
      </td>
      <td style="text-align: right;">
        <a href="/resume-results.html?analysisId=${encodeURIComponent(analysisId)}" class="btn-view" data-analysis-id="${encodeURIComponent(analysisId)}">
          View Results
          <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M5 13h11.86l-5.43 5.43 1.42 1.42L21.14 12l-8.29-8.29-1.42 1.42L16.86 11H5v2z"/></svg>
        </a>
      </td>
    `;

    // Cache payload into sessionStorage when user clicks View Results if it has full details, else clear partial cache
    const viewBtn = row.querySelector(".btn-view");
    if (viewBtn) {
      viewBtn.addEventListener("click", () => {
        try {
          if (a && (a.improved_resume_text || a.strengths)) {
            sessionStorage.setItem("latest_resume_analysis", JSON.stringify(a));
          } else {
            sessionStorage.removeItem("latest_resume_analysis");
          }
        } catch (_) {}
      });
    }

    tbody.appendChild(row);
  });
}

function renderMcqTable(attempts) {
  const tbody = document.getElementById("mcq-history-tbody");
  const table = document.getElementById("mcq-history-table");
  const empty = document.getElementById("empty-state-mcq");
  const countBadge = document.getElementById("session-count-badge");
  const mcqTabCountBadge = document.getElementById("mcq-count-badge");

  if (!tbody || !table || !empty) return;

  if (mcqTabCountBadge) {
    mcqTabCountBadge.textContent = allMcq.length;
  }

  if (activeTab === "mcq" && countBadge) {
    countBadge.textContent = `${attempts.length} assessment${attempts.length === 1 ? "" : "s"}`;
  }

  if (attempts.length === 0) {
    table.style.display = "none";
    empty.style.display = "flex";
    return;
  }

  empty.style.display = "none";
  table.style.display = "table";
  tbody.innerHTML = "";

  attempts.forEach((item) => {
    const row = document.createElement("tr");

    const isTech = item.test_type === "technical" || item.testType === "technical";
    const typeLabel = isTech ? "Technical MCQ" : "Aptitude";
    const typeBadgeClass = isTech ? "badge-purple" : "badge-blue";
    const roleText = item.role || (isTech ? "Technical Assessment" : "General Aptitude");
    const diff = item.difficulty || "Intermediate";
    const dateFormatted = formatDate(item.completed_at || item.completedAt || item.created_at);

    const scoreNum = item.score != null ? Math.round(Number(item.score)) : 0;
    const totalQ = item.total_questions || item.totalQuestions || 10;
    const pct = item.percentage != null
      ? Math.round(Number(item.percentage))
      : Math.round((scoreNum / totalQ) * 100);
    const scoreVal = `${scoreNum}/${totalQ} (${pct}%)`;
    const scoreClass = getScoreBadgeClass(pct);

    row.innerHTML = `
      <td>
        <span class="badge ${typeBadgeClass}">${typeLabel}</span>
      </td>
      <td>
        <span class="role-title">${escapeHtml(roleText)}</span>
        <div class="session-meta-mobile">
          ${escapeHtml(diff)} • ${dateFormatted} • <span class="score-badge ${scoreClass}" style="padding:0.1rem 0.4rem;font-size:0.75rem;">${scoreVal}</span>
        </div>
      </td>
      <td class="col-desktop">
        <span class="badge badge-gray">${escapeHtml(diff)}</span>
      </td>
      <td class="col-desktop" style="color: var(--text-muted); font-size: 0.85rem;">
        ${dateFormatted}
      </td>
      <td class="col-desktop">
        <span class="score-badge ${scoreClass}">${scoreVal}</span>
      </td>
      <td style="text-align: right;">
        <a href="/mcq.html?attemptId=${encodeURIComponent(item.id)}" class="btn-view">
          View Review
          <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M5 13h11.86l-5.43 5.43 1.42 1.42L21.14 12l-8.29-8.29-1.42 1.42L16.86 11H5v2z"/></svg>
        </a>
      </td>
    `;

    // Cache attempt payload locally when clicking View Review so it immediately loads offline/online
    const viewBtn = row.querySelector(".btn-view");
    if (viewBtn) {
      viewBtn.addEventListener("click", () => {
        try {
          if (item && item.id) {
            localStorage.setItem(`proofread_mcq_attempt_${item.id}`, JSON.stringify(item));
          }
        } catch (_) {}
      });
    }

    tbody.appendChild(row);
  });
}

function switchTab(tab) {
  activeTab = tab;
  const interviewTabBtn = document.getElementById("tab-btn-interviews");
  const resumeTabBtn = document.getElementById("tab-btn-resumes");
  const mcqTabBtn = document.getElementById("tab-btn-mcq");
  const interviewTable = document.getElementById("history-table");
  const resumeTable = document.getElementById("resume-history-table");
  const mcqTable = document.getElementById("mcq-history-table");
  const interviewEmpty = document.getElementById("empty-state-container");
  const resumeEmpty = document.getElementById("empty-state-resumes");
  const mcqEmpty = document.getElementById("empty-state-mcq");
  const searchInput = document.getElementById("search-input");

  interviewTabBtn?.classList.toggle("active", tab === "interviews");
  resumeTabBtn?.classList.toggle("active", tab === "resumes");
  mcqTabBtn?.classList.toggle("active", tab === "mcq");

  if (tab === "interviews") {
    if (resumeTable) resumeTable.style.display = "none";
    if (resumeEmpty) resumeEmpty.style.display = "none";
    if (mcqTable) mcqTable.style.display = "none";
    if (mcqEmpty) mcqEmpty.style.display = "none";
    if (searchInput) searchInput.placeholder = "Search interviews by role or type...";
    applyFilter();
  } else if (tab === "resumes") {
    if (interviewTable) interviewTable.style.display = "none";
    if (interviewEmpty) interviewEmpty.style.display = "none";
    if (mcqTable) mcqTable.style.display = "none";
    if (mcqEmpty) mcqEmpty.style.display = "none";
    if (searchInput) searchInput.placeholder = "Search resumes by filename, role, or field...";
    applyFilter();
  } else if (tab === "mcq") {
    if (interviewTable) interviewTable.style.display = "none";
    if (interviewEmpty) interviewEmpty.style.display = "none";
    if (resumeTable) resumeTable.style.display = "none";
    if (resumeEmpty) resumeEmpty.style.display = "none";
    if (searchInput) searchInput.placeholder = "Search MCQ tests by role, type, or difficulty...";
    applyFilter();
  }
}

function applyFilter() {
  const searchInput = document.getElementById("search-input");
  const query = (searchInput?.value || "").toLowerCase().trim();

  if (activeTab === "interviews") {
    if (!query) {
      renderInterviewTable(allInterviews);
      return;
    }
    const filtered = allInterviews.filter((s) => {
      const r = (s.role || "").toLowerCase();
      const t = (s.interview_type || "").toLowerCase();
      const d = (s.difficulty || "").toLowerCase();
      return r.includes(query) || t.includes(query) || d.includes(query);
    });
    renderInterviewTable(filtered);
  } else if (activeTab === "resumes") {
    if (!query) {
      renderResumeTable(allResumes);
      return;
    }
    const filtered = allResumes.filter((a) => {
      const f = (a.file_name || a.fileName || "").toLowerCase();
      const r = (a.target_role || a.targetRole || "").toLowerCase();
      const c = (a.career_field || a.careerField || "").toLowerCase();
      return f.includes(query) || r.includes(query) || c.includes(query);
    });
    renderResumeTable(filtered);
  } else if (activeTab === "mcq") {
    if (!query) {
      renderMcqTable(allMcq);
      return;
    }
    const filtered = allMcq.filter((m) => {
      const r = (m.role || "").toLowerCase();
      const t = (m.test_type || m.testType || "").toLowerCase();
      const d = (m.difficulty || "").toLowerCase();
      return r.includes(query) || t.includes(query) || d.includes(query);
    });
    renderMcqTable(filtered);
  }
}

async function loadHistory() {
  const loading = document.getElementById("loading-container");
  const interviewTable = document.getElementById("history-table");
  const resumeTable = document.getElementById("resume-history-table");
  const mcqTable = document.getElementById("mcq-history-table");
  const interviewEmpty = document.getElementById("empty-state-container");
  const resumeEmpty = document.getElementById("empty-state-resumes");
  const mcqEmpty = document.getElementById("empty-state-mcq");
  const interviewCountBadge = document.getElementById("interview-count-badge");
  const resumeCountBadge = document.getElementById("resume-count-badge");
  const mcqCountBadge = document.getElementById("mcq-count-badge");

  if (loading) loading.style.display = "flex";
  if (interviewTable) interviewTable.style.display = "none";
  if (resumeTable) resumeTable.style.display = "none";
  if (mcqTable) mcqTable.style.display = "none";
  if (interviewEmpty) interviewEmpty.style.display = "none";
  if (resumeEmpty) resumeEmpty.style.display = "none";
  if (mcqEmpty) mcqEmpty.style.display = "none";

  // 1. Fetch Mock Interview Sessions
  try {
    const res = await fetchWithAuth(`${API_BASE_URL}/api/interview/history`);
    if (res.ok) {
      const data = await res.json();
      allInterviews = Array.isArray(data.sessions) ? data.sessions : [];
    }
  } catch (err) {
    console.warn("Could not fetch interview history from API:", err);
  }

  // 2. Fetch Resume Analyses
  try {
    const res = await fetchWithAuth(`${API_BASE_URL}/api/resume/history`);
    if (res.ok) {
      const data = await res.json();
      allResumes = Array.isArray(data.analyses) ? data.analyses : [];
    }
  } catch (err) {
    console.warn("Could not fetch resume history from API:", err);
  }

  // 3. Fetch Skill MCQ Attempts
  try {
    const res = await fetchWithAuth(`${API_BASE_URL}/api/mcq/history`);
    if (res.ok) {
      const data = await res.json();
      allMcq = Array.isArray(data.attempts) ? data.attempts : [];
    }
  } catch (err) {
    console.warn("Could not fetch MCQ history from API:", err);
  }

  // Fallback for resumes: direct Supabase client query strictly scoped to current user
  if (allResumes.length === 0) {
    try {
      const sb = await getSupabase();
      const session = await getAuthSession();
      if (sb && session?.user?.id) {
        const { data, error } = await sb
          .from("analyses")
          .select("id, resume_id, ats_score, improved_ats_score, created_at, resumes(file_name, target_role, career_field)")
          .eq("user_id", session.user.id)
          .order("created_at", { ascending: false });

        if (data && !error && data.length > 0) {
          allResumes = data.map((row) => ({
            id: row.id,
            resume_id: row.resume_id,
            file_name: row.resumes?.file_name || "Resume Document",
            target_role: row.resumes?.target_role || "General Role",
            career_field: row.resumes?.career_field || "General",
            ats_score: row.ats_score,
            improved_ats_score: row.improved_ats_score,
            created_at: row.created_at,
          }));
        }
      }
    } catch (err) {
      console.warn("Could not fetch resume history from Supabase client:", err);
    }
  }

  // Fallback for MCQ: direct Supabase client query strictly scoped to current user
  if (allMcq.length === 0) {
    try {
      const sb = await getSupabase();
      const session = await getAuthSession();
      if (sb && session?.user?.id) {
        const { data, error } = await sb
          .from("mcq_attempts")
          .select("id, test_type, role, difficulty, score, percentage, total_questions, completed_at, created_at")
          .eq("user_id", session.user.id)
          .order("created_at", { ascending: false });

        if (data && !error && data.length > 0) {
          allMcq = data;
        }
      }
    } catch (err) {
      console.warn("Could not fetch MCQ history from Supabase client:", err);
    }
  }

  // Fallback for MCQ: user-scoped localStorage cache
  if (allMcq.length === 0) {
    try {
      const session = await getAuthSession();
      const uid = session?.user?.id;
      const key = uid ? `proofread_mcq_history_${uid}` : "proofread_mcq_history";
      let local = JSON.parse(localStorage.getItem(key) || "[]");
      if ((!Array.isArray(local) || local.length === 0) && uid) {
        const unscoped = JSON.parse(localStorage.getItem("proofread_mcq_history") || "[]");
        if (Array.isArray(unscoped) && unscoped.length > 0) {
          local = unscoped;
        }
      }
      if (Array.isArray(local) && local.length > 0) {
        allMcq = local;
      }
    } catch (_) {}
  }

  // Update counts on tab badges
  if (interviewCountBadge) {
    interviewCountBadge.textContent = allInterviews.length;
  }
  if (resumeCountBadge) {
    resumeCountBadge.textContent = allResumes.length;
  }
  if (mcqCountBadge) {
    mcqCountBadge.textContent = allMcq.length;
  }

  if (loading) loading.style.display = "none";
  switchTab(activeTab);
}

document.addEventListener("DOMContentLoaded", async () => {
  // 0. Guard page: Require authentication
  const user = await requireAuth();
  if (!user) return;

  await renderNavigation("history");

  const tabBtnInterviews = document.getElementById("tab-btn-interviews");
  const tabBtnResumes = document.getElementById("tab-btn-resumes");
  const tabBtnMcq = document.getElementById("tab-btn-mcq");
  const searchInput = document.getElementById("search-input");

  if (tabBtnInterviews) {
    tabBtnInterviews.addEventListener("click", () => switchTab("interviews"));
  }
  if (tabBtnResumes) {
    tabBtnResumes.addEventListener("click", () => switchTab("resumes"));
  }
  if (tabBtnMcq) {
    tabBtnMcq.addEventListener("click", () => switchTab("mcq"));
  }
  if (searchInput) {
    searchInput.addEventListener("input", () => applyFilter());
  }

  // Support ?tab=mcq or ?tab=resumes from URL
  try {
    const urlParams = new URLSearchParams(window.location.search);
    const tabParam = urlParams.get("tab");
    if (tabParam === "mcq" || tabParam === "resumes" || tabParam === "interviews") {
      activeTab = tabParam;
      switchTab(activeTab);
    }
  } catch (_) {}

  loadHistory();
});


