/**
 * Resume Analyzer Controller — Vanilla JS
 * Step 8F: Resume Analyzer Frontend
 *
 * Handles file drag-and-drop, client-side validation, multipart dispatch
 * to POST /api/resume/parse, JSON dispatch to POST /api/resume/analyze,
 * progress feedback, sessionStorage caching, and redirect to results.
 */

import { renderNavigation, getAuthSession, getSupabase, requireAuth, fetchWithAuth } from "./auth.js?v=2";
import { showToast } from "./toast.js?v=2";

const MAX_FILE_SIZE_BYTES = 20 * 1024 * 1024; // 20 MB
const ALLOWED_EXTENSIONS = ["pdf", "docx", "doc"];

document.addEventListener("DOMContentLoaded", async () => {
  // 0. Guard page: Require authentication
  const user = await requireAuth();
  if (!user) return;

  // 1. Render global navigation
  await renderNavigation("resume");

  // 2. Select DOM elements
  const dropzone = document.getElementById("dropzone");
  const fileInput = document.getElementById("resume-file-input");
  const filePreview = document.getElementById("file-preview");
  const fileBadge = document.getElementById("file-badge");
  const fileName = document.getElementById("file-name");
  const fileSize = document.getElementById("file-size");
  const removeFileBtn = document.getElementById("remove-file-btn");

  const targetRoleInput = document.getElementById("target-role");
  const careerFieldSelect = document.getElementById("career-field");
  const customFieldGroup = document.getElementById("custom-field-group");
  const customCareerFieldInput = document.getElementById("custom-career-field");
  const professionDescInput = document.getElementById("profession-desc");

  const form = document.getElementById("resume-form");
  const analyzeBtn = document.getElementById("analyze-btn");
  const analyzeBtnText = document.getElementById("analyze-btn-text");
  const errorAlert = document.getElementById("analyzer-error-alert");

  const progressBox = document.getElementById("progress-box");
  const progressStatusLabel = document.getElementById("progress-status-label");
  const progressPercentage = document.getElementById("progress-percentage");
  const progressBarFill = document.getElementById("progress-bar-fill");
  const progressSubLabel = document.getElementById("progress-sub-label");

  let selectedFile = null;

  // Toggle custom career field input
  careerFieldSelect.addEventListener("change", () => {
    if (careerFieldSelect.value === "Other") {
      customFieldGroup.style.display = "block";
      customCareerFieldInput.focus();
    } else {
      customFieldGroup.style.display = "none";
    }
  });

  // Helper: Format byte size
  function formatBytes(bytes) {
    if (bytes === 0) return "0 Bytes";
    const k = 1024;
    const sizes = ["Bytes", "KB", "MB", "GB"];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + " " + sizes[i];
  }

  // Helper: Validate file
  function validateFile(file) {
    if (!file) return false;
    const ext = file.name.split(".").pop()?.toLowerCase();
    if (!ext || !ALLOWED_EXTENSIONS.includes(ext)) {
      showError("Invalid file type. Please upload a PDF, DOCX, or DOC resume.");
      return false;
    }
    if (file.size > MAX_FILE_SIZE_BYTES) {
      showError(`File size exceeds 20 MB limit (${formatBytes(file.size)}).`);
      return false;
    }
    return true;
  }

  // Helper: Display selected file preview
  function setSelectedFile(file) {
    selectedFile = file;
    hideError();
    const ext = file.name.split(".").pop()?.toLowerCase() || "doc";
    fileBadge.textContent = ext.toUpperCase();
    if (ext === "pdf") {
      fileBadge.className = "badge badge-blue";
    } else {
      fileBadge.className = "badge badge-green";
    }
    fileName.textContent = file.name;
    fileSize.textContent = formatBytes(file.size);
    dropzone.style.display = "none";
    filePreview.style.display = "flex";
  }

  // Helper: Clear selected file
  function clearSelectedFile() {
    selectedFile = null;
    fileInput.value = "";
    filePreview.style.display = "none";
    dropzone.style.display = "flex";
  }

  // Helper: Format API error response into a clean, human-readable string
  function formatApiError(errorData, fallbackMsg) {
    if (!errorData) return fallbackMsg;

    const detail = errorData.detail !== undefined ? errorData.detail : (errorData.message || errorData.error);

    if (typeof detail === "string" && detail.trim()) {
      return detail.trim();
    }

    // Handle FastAPI validation error list: [{ loc: [...], msg: "...", type: "..." }]
    if (Array.isArray(detail) && detail.length > 0) {
      const messages = detail
        .map((item) => {
          if (typeof item === "string") return item;
          if (item && typeof item === "object") {
            if (item.msg && typeof item.msg === "string") return item.msg;
            if (item.message && typeof item.message === "string") return item.message;
            try {
              return JSON.stringify(item);
            } catch (_) {}
          }
          return String(item);
        })
        .filter(Boolean);

      if (messages.length > 0) {
        return messages.join("; ");
      }
    }

    // Handle object error details
    if (detail && typeof detail === "object") {
      if (typeof detail.msg === "string") return detail.msg;
      if (typeof detail.message === "string") return detail.message;
      if (typeof detail.error === "string") return detail.error;
      try {
        return JSON.stringify(detail);
      } catch (_) {}
    }

    return fallbackMsg;
  }

  // Error alert helpers
  function showError(msg) {
    let text = msg;
    if (typeof text !== "string" || text === "[object Object]" || text.trim() === "") {
      text = "An unexpected error occurred during resume analysis.";
    }
    errorAlert.textContent = text;
    errorAlert.style.display = "block";
    showToast(text, "error");
  }

  function hideError() {
    errorAlert.textContent = "";
    errorAlert.style.display = "none";
  }

  // Progress update helper
  function updateProgress(percent, status, subtext) {
    progressBox.style.display = "block";
    progressBarFill.style.width = `${percent}%`;
    progressPercentage.textContent = `${percent}%`;
    if (status) progressStatusLabel.textContent = status;
    if (subtext) progressSubLabel.textContent = subtext;
  }

  // 3. Dropzone event listeners
  dropzone.addEventListener("click", () => fileInput.click());

  fileInput.addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    if (file && validateFile(file)) {
      setSelectedFile(file);
    }
  });

  removeFileBtn.addEventListener("click", () => {
    clearSelectedFile();
  });

  // Drag-and-drop handling
  ["dragenter", "dragover"].forEach((eventName) => {
    dropzone.addEventListener(eventName, (e) => {
      e.preventDefault();
      e.stopPropagation();
      dropzone.classList.add("dragging");
    });
  });

  ["dragleave", "dragend"].forEach((eventName) => {
    dropzone.addEventListener(eventName, (e) => {
      e.preventDefault();
      e.stopPropagation();
      dropzone.classList.remove("dragging");
    });
  });

  dropzone.addEventListener("drop", (e) => {
    e.preventDefault();
    e.stopPropagation();
    dropzone.classList.remove("dragging");

    const files = e.dataTransfer?.files;
    if (files && files.length > 0) {
      const file = files[0];
      if (validateFile(file)) {
        setSelectedFile(file);
      }
    }
  });

  // 4. Form submission & API orchestration
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    hideError();

    if (!selectedFile) {
      showError("Please upload or drag-and-drop a resume document first.");
      return;
    }

    if (!validateFile(selectedFile)) {
      return;
    }

    const targetRole = targetRoleInput.value.trim() || "General Professional";
    let careerField = careerFieldSelect.value;
    if (careerField === "Other") {
      careerField = customCareerFieldInput.value.trim() || "Other";
    }
    const professionDescription = professionDescInput.value.trim() || null;

    // UI Loading state
    analyzeBtn.disabled = true;
    analyzeBtnText.textContent = "Analyzing...";
    updateProgress(25, "Extracting text from resume...", "Verifying document integrity and extracting structured content...");

    try {
      // Step A: Parse resume via POST /api/resume/parse
      const parseFormData = new FormData();
      parseFormData.append("file", selectedFile);

      const parseRes = await fetchWithAuth("/api/resume/parse", {
        method: "POST",
        body: parseFormData,
      });

      if (!parseRes.ok) {
        const errorData = await parseRes.json().catch(() => ({}));
        throw new Error(formatApiError(errorData, `Resume parsing failed with status ${parseRes.status}`));
      }

      const parseData = await parseRes.json();
      if (!parseData.text || parseData.text.trim().length < 10) {
        throw new Error("No readable text could be extracted from this document. Please check the file formatting.");
      }

      // Step B: Analyze resume via POST /api/resume/analyze
      updateProgress(50, "Auditing ATS keywords & scoring with Gemini...", `Analyzing qualifications against ${targetRole}...`);

      const analyzePayload = {
        resume_text: parseData.text,
        target_role: targetRole,
        career_field: careerField,
        profession_description: professionDescription,
      };

      const analyzeRes = await fetchWithAuth("/api/resume/analyze", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(analyzePayload),
      });

      if (!analyzeRes.ok) {
        const errJson = await analyzeRes.json().catch(() => ({}));
        throw new Error(formatApiError(errJson, `AI analysis failed with status ${analyzeRes.status}`));
      }

      const analysisResult = await analyzeRes.json();

      // Step C: Fact-check verification progress
      updateProgress(85, "Running fact-check validation & sanitization...", "Ensuring 100% grounded facts with zero fabricated claims...");

      // Assemble complete client payload scoped to current authenticated user
      const fullAnalysisRecord = {
        userId: user.id,
        user_id: user.id,
        fileName: parseData.filename || selectedFile.name,
        fileType: parseData.file_type || selectedFile.type,
        characterCount: parseData.character_count || parseData.text.length,
        pageCount: parseData.page_count || 1,
        targetRole: targetRole,
        careerField: careerField,
        professionDescription: professionDescription,
        originalResumeText: parseData.text,
        createdAt: new Date().toISOString(),
        ...analysisResult,
      };

      // Save to sessionStorage for fast rendering on results page
      sessionStorage.setItem("latest_resume_analysis", JSON.stringify(fullAnalysisRecord));

      // Attempt Supabase DB persistence for authenticated user
      try {
        const session = await getAuthSession();
        const sb = await getSupabase();
        if (session?.user && sb) {
          // Attempt insert to resumes table
          const { data: resumeRow } = await sb
            .from("resumes")
            .insert({
              user_id: session.user.id,
              file_name: selectedFile.name,
              file_path: selectedFile.name,
              file_size: selectedFile.size,
              target_role: targetRole,
              career_field: careerField,
              extracted_text: parseData.text,
              parsing_status: "completed",
            })
            .select("id")
            .single()
            .catch(() => ({ data: null }));

          if (resumeRow?.id) {
            fullAnalysisRecord.resumeId = resumeRow.id;
            const { data: analysisRow } = await sb
              .from("analyses")
              .insert({
                resume_id: resumeRow.id,
                user_id: session.user.id,
                ats_score: analysisResult.ats_score,
                improved_ats_score: analysisResult.improved_ats_score,
                score_breakdown: analysisResult.score_breakdown,
                strengths: analysisResult.strengths,
                mistakes: analysisResult.mistakes,
                suggestions: analysisResult.suggestions,
                missing_keywords: analysisResult.missing_keywords,
                what_ai_improved: analysisResult.what_ai_improved,
                improved_resume_text: analysisResult.improved_resume_text,
                fact_check: analysisResult.fact_check,
              })
              .select("id")
              .single()
              .catch(() => ({ data: null }));

            if (analysisRow?.id) {
              fullAnalysisRecord.id = analysisRow.id;
              fullAnalysisRecord.analysisId = analysisRow.id;
              sessionStorage.setItem("latest_resume_analysis", JSON.stringify(fullAnalysisRecord));
            }
          }
        }
      } catch (dbErr) {
        console.warn("Supabase optional record save skipped:", dbErr);
      }

      // Save to user-scoped local storage resume history
      try {
        const storageKey = `proofread_resume_history_${user.id}`;
        const historyArr = JSON.parse(localStorage.getItem(storageKey) || "[]");
        const filtered = historyArr.filter((h) => (h.id && h.id !== fullAnalysisRecord.id) && h.createdAt !== fullAnalysisRecord.createdAt);
        filtered.unshift(fullAnalysisRecord);
        localStorage.setItem(storageKey, JSON.stringify(filtered.slice(0, 50)));
        localStorage.setItem("proofread_resume_history", JSON.stringify(filtered.slice(0, 50)));
      } catch (_) {}

      // Step D: Complete progress and redirect
      updateProgress(100, "Analysis complete!", "Redirecting to your ATS report...");
      showToast("Resume analyzed successfully!", "success");

      setTimeout(() => {
        window.location.href = "/resume-results.html";
      }, 500);

    } catch (err) {
      console.error("Resume analysis error:", err);
      showError(err.message || "An unexpected error occurred during resume analysis.");
      analyzeBtn.disabled = false;
      analyzeBtnText.textContent = "Analyze Resume";
      progressBox.style.display = "none";
    }
  });
});
