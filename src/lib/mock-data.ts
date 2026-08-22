/**
 * Mock data layer.
 * Every export here is a placeholder shaped like the eventual backend payload,
 * so swapping in real API calls later only means replacing these functions.
 */

export type ResumeAnalysis = {
  id: string;
  fileName: string;
  targetRole: string;
  createdAt: string;
  atsScore: number;
  improvedAtsScore: number;
  strengths: string[];
  mistakes: string[];
  missingInformation: string[];
  suggestions: string[];
  improvedResume: string;
};

export const mockAnalysis: ResumeAnalysis = {
  id: "an_1042",
  fileName: "priya-sharma-resume.pdf",
  targetRole: "Registered Nurse — ICU",
  createdAt: "2026-08-21T10:24:00.000Z",
  atsScore: 58,
  improvedAtsScore: 86,
  strengths: [
    "Clear chronological work history with no unexplained gaps",
    "Certifications listed with issuing body and validity dates",
    "Strong action verbs in the most recent role",
    "Contact details and location are complete and parseable",
  ],
  mistakes: [
    "Two-column layout confuses most ATS parsers",
    "Job titles written in decorative font weights that export as images",
    "Responsibilities written as duties rather than outcomes",
    "Inconsistent date formats (03/2021 vs March 2021)",
  ],
  missingInformation: [
    "No professional summary tailored to the target role",
    "Measurable results missing (patient load, throughput, cost saved)",
    "Tools and systems section absent",
    "Languages spoken not listed",
  ],
  suggestions: [
    "Rewrite the top third as a 3-line summary naming the target role",
    "Add one quantified outcome to every bullet point",
    "Move to a single-column layout with standard section headings",
    "Mirror wording from the job description for key responsibilities",
  ],
  improvedResume: `PRIYA SHARMA
Registered Nurse — Critical Care | Pune, IN | priya.sharma@example.com | +91 90000 00000

PROFESSIONAL SUMMARY
Registered Nurse with 6 years of ICU experience managing high-acuity patient
loads. Known for reducing medication administration errors and mentoring
junior staff through structured handover protocols.

EXPERIENCE
Senior Staff Nurse — City General Hospital (March 2021 – Present)
• Managed a 1:2 ICU patient ratio across 12-hour shifts, sustaining a 98%
  protocol-adherence score across quarterly audits.
• Cut handover discrepancies by 34% by introducing a structured SBAR checklist.

[Placeholder content — generated text will be produced by the backend later.]`,
};

export type HistoryEntry = {
  id: string;
  type: "Resume" | "Questions" | "MCQ" | "Video";
  title: string;
  date: string;
  score: string;
  status: "Completed" | "In progress";
};

export const mockHistory: HistoryEntry[] = [
  {
    id: "h_09",
    type: "Resume",
    title: "Registered Nurse — ICU",
    date: "21 Aug 2026",
    score: "ATS 58 → 86",
    status: "Completed",
  },
  {
    id: "h_08",
    type: "MCQ",
    title: "Nursing fundamentals set A",
    date: "20 Aug 2026",
    score: "11 / 15",
    status: "Completed",
  },
  {
    id: "h_07",
    type: "Video",
    title: "Behavioural round — 5 questions",
    date: "18 Aug 2026",
    score: "Confidence 72%",
    status: "Completed",
  },
  {
    id: "h_06",
    type: "Questions",
    title: "Retail store manager prep",
    date: "15 Aug 2026",
    score: "20 questions",
    status: "Completed",
  },
  {
    id: "h_05",
    type: "Resume",
    title: "Financial analyst",
    date: "11 Aug 2026",
    score: "ATS 64 → 81",
    status: "Completed",
  },
];

export type InterviewQuestion = {
  id: string;
  category: "Behavioural" | "Role-specific" | "Situational" | "Closing";
  question: string;
  hint: string;
  sampleAnswer: string;
};

export const mockQuestions: InterviewQuestion[] = [
  {
    id: "q1",
    category: "Behavioural",
    question: "Walk me through a time you handled competing priorities under pressure.",
    hint: "Use the STAR structure and end on a measurable outcome.",
    sampleAnswer:
      "Placeholder sample answer. The backend will generate a tailored response for the selected role.",
  },
  {
    id: "q2",
    category: "Role-specific",
    question: "Which tools or methods do you rely on most in your day-to-day work, and why?",
    hint: "Name two or three, then explain your selection criteria.",
    sampleAnswer: "Placeholder sample answer.",
  },
  {
    id: "q3",
    category: "Situational",
    question: "A colleague disagrees with your approach mid-project. What do you do?",
    hint: "Show that you separate the decision from the relationship.",
    sampleAnswer: "Placeholder sample answer.",
  },
  {
    id: "q4",
    category: "Behavioural",
    question: "Describe a mistake you made and what changed afterwards.",
    hint: "Own it quickly, then spend most of the answer on the correction.",
    sampleAnswer: "Placeholder sample answer.",
  },
  {
    id: "q5",
    category: "Closing",
    question: "What would you want to achieve in your first 90 days here?",
    hint: "Tie your answer back to the responsibilities in the job posting.",
    sampleAnswer: "Placeholder sample answer.",
  },
];

export type MCQQuestion = {
  id: number;
  prompt: string;
  options: string[];
};

export const mockMcqQuestions: MCQQuestion[] = Array.from({ length: 15 }, (_, index) => ({
  id: index + 1,
  prompt: `Placeholder question ${index + 1}: which option best describes the correct approach for this scenario in your field?`,
  options: [
    "Option A — placeholder answer text",
    "Option B — placeholder answer text",
    "Option C — placeholder answer text",
    "Option D — placeholder answer text",
  ],
}));

export const mockMcqResult = {
  score: 11,
  total: 15,
  timeTaken: "07:42",
  accuracy: 73,
  breakdown: [
    { label: "Correct", value: 11 },
    { label: "Incorrect", value: 3 },
    { label: "Skipped", value: 1 },
  ],
  topics: [
    { topic: "Core knowledge", correct: 5, total: 6 },
    { topic: "Applied scenarios", correct: 4, total: 6 },
    { topic: "Ethics & compliance", correct: 2, total: 3 },
  ],
};

export const mockVideoQuestions = [
  "Tell me about yourself and the kind of work you want to be doing next.",
  "Describe a situation where you had to explain something complex to someone unfamiliar with it.",
  "What part of your field do people outside it usually misunderstand?",
];

export const mockVideoResult = {
  overall: 74,
  metrics: [
    { label: "Clarity of speech", value: 78 },
    { label: "Pace", value: 65 },
    { label: "Eye contact", value: 71 },
    { label: "Answer structure", value: 80 },
  ],
  transcriptPlaceholder:
    "Transcript placeholder — speech-to-text will populate this once the backend is connected.",
  feedback: [
    "Answers opened strongly but trailed off before a clear conclusion.",
    "Filler words clustered in the middle of longer responses.",
    "Good use of concrete examples in two of three answers.",
  ],
};

export const mockProfile = {
  name: "Priya Sharma",
  email: "priya.sharma@example.com",
  field: "Healthcare",
  role: "Registered Nurse — ICU",
  experience: "6 years",
  location: "Pune, India",
  languages: "English, Hindi, Marathi",
};

export const careerFields = [
  "Healthcare",
  "Education",
  "Finance & Accounting",
  "Engineering",
  "Information Technology",
  "Law & Compliance",
  "Sales & Marketing",
  "Skilled Trades",
  "Hospitality",
  "Logistics",
  "Government & Public Service",
  "Creative & Design",
  "Other",
];
