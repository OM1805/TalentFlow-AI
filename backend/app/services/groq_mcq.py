"""Groq-powered Aptitude and Technical MCQ Generation Service.

Requirements:
- Exactly 10 questions per test generated in ONE Groq API request.
- MCQ uses ONLY GROQ_MCQ_API_KEY. Never uses Mock Interview credentials.
- Every question contains: question, exactly 4 options, exactly 1 correct answer, explanation.
- Aptitude: Dynamically varied topics (logical, numerical, verbal, data, critical thinking) calibrated to difficulty.
- Technical: Dynamic, role-relevant topics calibrated to difficulty and optional role description.
- Robust validation & repair ensuring invalid AI outputs are corrected or repaired to exactly 10 valid questions.
"""

import logging
import random
import re
from typing import Any, Dict, List, Optional

from groq import Groq

from app.config import Settings, get_settings
from app.models.mcq import AptitudeMCQRequest, MCQQuestionItem, MCQResponse, TechnicalMCQRequest
from app.services.groq_interview import GROQ_CHAT_MODEL, GROQ_EVALUATION_MODELS, safe_parse_json
from app.services.interview_pools import too_similar

logger = logging.getLogger(__name__)


class GroqMCQServiceError(Exception):
    """Exception raised for errors in Groq MCQ generation."""

    def __init__(self, message: str, status_code: int = 500):
        super().__init__(message)
        self.message = message
        self.status_code = status_code


# ------------------------------------------------------------------------------
# High-Quality Fallback MCQs for Emergency Repair (Aptitude & Common Roles)
# ------------------------------------------------------------------------------

APTITUDE_FALLBACK_POOL: List[Dict[str, Any]] = [
    {
        "category": "Numerical Reasoning",
        "question": "If a train travels at 60 km/h for 2.5 hours and then at 80 km/h for 1.5 hours, what is its average speed for the entire journey?",
        "options": ["67.5 km/h", "70.0 km/h", "65.0 km/h", "72.5 km/h"],
        "correct_answer": "67.5 km/h",
        "explanation": "Total distance = (60 * 2.5) + (80 * 1.5) = 150 + 120 = 270 km. Total time = 2.5 + 1.5 = 4 hours. Average speed = 270 / 4 = 67.5 km/h.",
    },
    {
        "category": "Logical Deduction",
        "question": "All software engineers write code. Some people who write code work remotely. Which of the following conclusions logically follows?",
        "options": [
            "Some software engineers might work remotely.",
            "All software engineers work remotely.",
            "No software engineers work remotely.",
            "Everyone who works remotely is a software engineer.",
        ],
        "correct_answer": "Some software engineers might work remotely.",
        "explanation": "Because software engineers are a subset of people who write code, and some code writers work remotely, it is possible that some software engineers work remotely.",
    },
    {
        "category": "Data Interpretation",
        "question": "A team completes 45 story points in Sprint 1, 55 in Sprint 2, and 50 in Sprint 3. What is their average velocity per sprint?",
        "options": ["50 points", "48 points", "52 points", "55 points"],
        "correct_answer": "50 points",
        "explanation": "Average velocity = (45 + 55 + 50) / 3 = 150 / 3 = 50 points per sprint.",
    },
    {
        "category": "Pattern Recognition",
        "question": "What is the next number in the sequence: 3, 7, 15, 31, 63, ...?",
        "options": ["127", "126", "125", "128"],
        "correct_answer": "127",
        "explanation": "Each term follows the rule: next = (current * 2) + 1. Therefore, (63 * 2) + 1 = 126 + 1 = 127.",
    },
    {
        "category": "Critical Thinking",
        "question": "A project is 20% over budget and 2 weeks behind schedule. What is the most rigorous first step to take?",
        "options": [
            "Perform a root-cause analysis on variance before altering commitments.",
            "Immediately cut all automated testing to accelerate delivery.",
            "Ask the client for a 50% budget increase without explanation.",
            "Cancel all remaining feature development unilaterally.",
        ],
        "correct_answer": "Perform a root-cause analysis on variance before altering commitments.",
        "explanation": "Effective problem solving requires analyzing the root causes of the cost and schedule variance before making hasty decisions or altering baseline commitments.",
    },
    {
        "category": "Verbal Reasoning",
        "question": "Choose the word that best completes the analogy: ALGORITHM is to CODE as BLUEPRINT is to ...?",
        "options": ["BUILDING", "BRICK", "CARPENTER", "DESIGNER"],
        "correct_answer": "BUILDING",
        "explanation": "An algorithm is the planned structural foundation for code, just as a blueprint is the planned structural foundation for a building.",
    },
    {
        "category": "Probability & Combinatorics",
        "question": "A fair six-sided die is rolled once. What is the probability of rolling a prime number (2, 3, or 5)?",
        "options": ["1/2", "1/3", "2/3", "1/6"],
        "correct_answer": "1/2",
        "explanation": "The prime numbers on a six-sided die are 2, 3, and 5 (3 outcomes). Total possible outcomes = 6. Probability = 3/6 = 1/2.",
    },
    {
        "category": "Logical Reasoning",
        "question": "In a race of 5 runners, Alan finished before Bob, and Carl finished after David but before Alan. Who finished first among these four?",
        "options": ["David", "Carl", "Alan", "Bob"],
        "correct_answer": "David",
        "explanation": "Ordering: David > Carl > Alan > Bob. Therefore, David finished first among the group.",
    },
    {
        "category": "Work & Time",
        "question": "Pipe A can fill a tank in 4 hours, and Pipe B can fill it in 6 hours. Working together, how long will they take to fill the tank?",
        "options": ["2.4 hours", "2.0 hours", "3.0 hours", "2.5 hours"],
        "correct_answer": "2.4 hours",
        "explanation": "Combined rate = 1/4 + 1/6 = 3/12 + 2/12 = 5/12 per hour. Time = 12/5 = 2.4 hours.",
    },
    {
        "category": "Percentage & Profit",
        "question": "An item is purchased for $80 and sold for $100. What is the percentage profit based on cost?",
        "options": ["25%", "20%", "30%", "15%"],
        "correct_answer": "25%",
        "explanation": "Profit = $100 - $80 = $20. Percentage profit = (20 / 80) * 100 = 25%.",
    },
]

TECHNICAL_FALLBACK_POOL: Dict[str, List[Dict[str, Any]]] = {
    "default": [
        {
            "category": "System Architecture",
            "question": "Which HTTP status code should an API return when a requested resource does not exist?",
            "options": ["404 Not Found", "400 Bad Request", "500 Internal Server Error", "403 Forbidden"],
            "correct_answer": "404 Not Found",
            "explanation": "HTTP 404 indicates the server cannot find the requested resource path.",
        },
        {
            "category": "Data Structures",
            "question": "What is the average time complexity for searching an element in a balanced Binary Search Tree (BST)?",
            "options": ["O(log n)", "O(n)", "O(1)", "O(n log n)"],
            "correct_answer": "O(log n)",
            "explanation": "In a balanced BST, each comparison eliminates half the remaining subtrees, yielding logarithmic search time O(log n).",
        },
        {
            "category": "Database Principles",
            "question": "In relational databases, what does the 'I' in ACID transaction properties stand for?",
            "options": ["Isolation", "Integrity", "Indexing", "Iteration"],
            "correct_answer": "Isolation",
            "explanation": "ACID stands for Atomicity, Consistency, Isolation, and Durability.",
        },
        {
            "category": "API Design",
            "question": "Which HTTP method is considered idempotent by specification?",
            "options": ["PUT", "POST", "PATCH (generally non-idempotent)", "CONNECT"],
            "correct_answer": "PUT",
            "explanation": "PUT is idempotent because multiple identical PUT requests produce the exact same final state on the server.",
        },
        {
            "category": "Concurrency",
            "question": "What common issue occurs when two threads each hold a resource and wait for the resource held by the other?",
            "options": ["Deadlock", "Race condition", "Memory leak", "Thread starvation"],
            "correct_answer": "Deadlock",
            "explanation": "A deadlock is a state where a set of processes are blocked because each process is holding a resource and waiting for another resource held by another process.",
        },
        {
            "category": "Security",
            "question": "Which technique is the most effective prevention against SQL Injection vulnerabilities?",
            "options": [
                "Parameterized queries / Prepared statements",
                "Client-side input length trimming",
                "Encoding HTML entities in the URL",
                "Disabling database foreign keys",
            ],
            "correct_answer": "Parameterized queries / Prepared statements",
            "explanation": "Parameterized queries separate SQL code from user-supplied parameters, preventing malicious user input from altering query structure.",
        },
        {
            "category": "Testing & QA",
            "question": "What type of testing validates that individual units of source code function according to specification?",
            "options": ["Unit testing", "Smoke testing", "Load testing", "User acceptance testing"],
            "correct_answer": "Unit testing",
            "explanation": "Unit testing isolates the smallest testable parts of an application and verifies they perform correctly.",
        },
        {
            "category": "DevOps & Tooling",
            "question": "What is the primary benefit of containerization using Docker?",
            "options": [
                "Consistent application runtime environments across systems",
                "Eliminating the need for software licenses",
                "Automatically writing database schemas",
                "Replacing all unit tests",
            ],
            "correct_answer": "Consistent application runtime environments across systems",
            "explanation": "Containers bundle the application with all dependencies, guaranteeing identical execution across development, staging, and production.",
        },
        {
            "category": "Algorithms",
            "question": "Which sorting algorithm exhibits a guaranteed worst-case time complexity of O(n log n)?",
            "options": ["Merge Sort", "Quick Sort", "Bubble Sort", "Insertion Sort"],
            "correct_answer": "Merge Sort",
            "explanation": "Merge sort consistently divides arrays in half and merges them in linear time, guaranteeing O(n log n) even in the worst case.",
        },
        {
            "category": "Networking",
            "question": "What is the default TCP port used for secure HTTPS web traffic?",
            "options": ["443", "80", "8080", "22"],
            "correct_answer": "443",
            "explanation": "Port 443 is the standard port for HTTPS (HTTP over TLS/SSL), while port 80 is used for unencrypted HTTP.",
        },
    ]
}


class GroqMCQService:
    """Service generating Aptitude and Technical MCQs using ONLY GROQ_MCQ_API_KEY."""

    def __init__(self, settings: Optional[Settings] = None):
        self._settings = settings or get_settings()
        self._client: Optional[Groq] = None

    @property
    def is_configured(self) -> bool:
        """Returns True if GROQ_MCQ_API_KEY is configured."""
        return bool(self._settings.groq_mcq_api_key)

    def _get_client(self) -> Groq:
        """Lazily creates the Groq Client using ONLY the MCQ credential."""
        if self._client is not None:
            return self._client

        if not self.is_configured:
            raise GroqMCQServiceError(
                "MCQ AI service is not configured. Please ensure GROQ_MCQ_API_KEY is set on the server.",
                status_code=500,
            )

        # STRICT ISOLATION: MCQ uses ONLY groq_mcq_api_key
        self._client = Groq(api_key=self._settings.groq_mcq_api_key)
        return self._client

    async def generate_aptitude_mcq(self, difficulty: str = "Intermediate") -> MCQResponse:
        """Generates exactly 10 aptitude questions in ONE Groq API request."""
        active_diff = (difficulty or "Intermediate").strip()

        prompt = f"""You are an expert psychometric test designer and cognitive assessment author.
Generate a comprehensive 10-question multiple-choice Aptitude Test at "{active_diff}" difficulty.

Requirements:
1. Dynamic Topic Variety:
   - Generate exactly 10 multiple-choice questions.
   - Dynamically cover diverse aptitude domains (e.g. numerical problem solving, logical deduction, data interpretation, critical thinking, verbal reasoning, probability/combinatorics, sequence recognition).
   - Do NOT use a fixed topic sequence; vary the order and topic mix naturally.
   - Calibrate the question difficulty strictly to "{active_diff}" level.

2. Structure per question:
   - "question": Clear, unambiguous question stem (15–45 words).
   - "options": Exactly 4 distinct, plausible choices.
   - "correct_answer": Exact text matching one of the 4 options.
   - "explanation": Concrete, educational step-by-step reasoning explaining why the correct answer is right.
   - "category": Short label of the specific aptitude domain tested.

3. Integrity & No Duplication:
   - Ensure only ONE option is mathematically and logically correct.
   - Do NOT generate duplicate or near-duplicate questions.
   - Never repeat identical numbers or scenarios.

Return ONLY a JSON object with this exact structure:
{{
  "questions": [
    {{
      "index": 1,
      "category": "Numerical Reasoning",
      "question": "Question text here?",
      "options": ["Choice 1", "Choice 2", "Choice 3", "Choice 4"],
      "correct_answer": "Choice 1",
      "explanation": "Step by step calculation or logic."
    }}
  ]
}}"""

        raw_result = await self._execute_groq_mcq_call(
            system_prompt="You are an expert psychometric assessment author. Reply with JSON only.",
            user_prompt=prompt,
        )

        validated_questions = self._validate_and_repair_questions(
            raw_questions=raw_result.get("questions") if isinstance(raw_result, dict) else None,
            fallback_pool=APTITUDE_FALLBACK_POOL,
        )

        return MCQResponse(
            test_type="aptitude",
            role=None,
            difficulty=active_diff,
            total_questions=10,
            questions=validated_questions,
        )

    async def generate_technical_mcq(
        self,
        role: str,
        difficulty: str = "Intermediate",
        role_description: Optional[str] = None,
    ) -> MCQResponse:
        """Generates exactly 10 technical questions for a job role in ONE Groq API request."""
        active_role = (role or "Software Engineer").strip()
        active_diff = (difficulty or "Intermediate").strip()
        active_desc = (role_description or "").strip()[:500]

        desc_context = (
            f'\nCandidate Context / Responsibilities: """{active_desc}"""\n'
            f'- Use "{active_role}" as the primary context for the assessment.\n'
            f"- Use candidate context as secondary nuance; do not restrict all 10 questions to one single library or tool."
            if active_desc
            else f'- Role Primacy: Evaluate "{active_role}" holistically across relevant competencies at "{active_diff}" level.'
        )

        prompt = f"""You are a senior hiring manager and principal engineer designing a 10-question technical multiple-choice exam for the role of "{active_role}" at "{active_diff}" difficulty.{desc_context}

Requirements:
1. Dynamic Role-Relevant Coverage:
   - Generate exactly 10 multiple-choice questions testing core, realistic capabilities of a "{active_role}".
   - Do NOT draw from a rigid pre-written keyword list. Dynamically select 10 diverse technical topics that matter on the job (e.g. architecture, practical workflows, debugging, data handling, performance, edge cases, best practices, security, tooling).
   - Do NOT use a fixed topic sequence; order the questions naturally.
   - Calibrate the depth and complexity strictly to "{active_diff}" level.

2. Structure per question:
   - "question": Realistic, clear technical question or scenario (15–50 words).
   - "options": Exactly 4 distinct, plausible choices.
   - "correct_answer": Exact text matching one of the 4 options.
   - "explanation": Concrete technical explanation of why the correct answer is right and why distractors are suboptimal or incorrect.
   - "category": Short label of the specific topic or domain tested.

3. Integrity & No Duplication:
   - Exactly ONE option must be technically correct.
   - Avoid duplicate or near-duplicate questions.
   - Do NOT repeat the exact same technology or framework across multiple questions.

Return ONLY a JSON object with this exact structure:
{{
  "questions": [
    {{
      "index": 1,
      "category": "System Architecture",
      "question": "Technical question text here?",
      "options": ["Choice 1", "Choice 2", "Choice 3", "Choice 4"],
      "correct_answer": "Choice 1",
      "explanation": "Concrete technical explanation."
    }}
  ]
}}"""

        raw_result = await self._execute_groq_mcq_call(
            system_prompt="You are an expert technical interviewer and exam designer. Reply with JSON only.",
            user_prompt=prompt,
        )

        fallback_pool = TECHNICAL_FALLBACK_POOL.get(active_role, TECHNICAL_FALLBACK_POOL["default"])
        validated_questions = self._validate_and_repair_questions(
            raw_questions=raw_result.get("questions") if isinstance(raw_result, dict) else None,
            fallback_pool=fallback_pool,
        )

        return MCQResponse(
            test_type="technical",
            role=active_role,
            difficulty=active_diff,
            total_questions=10,
            questions=validated_questions,
        )

    async def _execute_groq_mcq_call(self, system_prompt: str, user_prompt: str) -> Dict[str, Any]:
        """Executes ONE Groq chat completion request using GROQ_MCQ_API_KEY with model fallback."""
        client = self._get_client()
        for model_name in GROQ_EVALUATION_MODELS:
            try:
                logger.info("Executing MCQ generation with Groq model %s using GROQ_MCQ_API_KEY", model_name)
                response = client.chat.completions.create(
                    model=model_name,
                    messages=[
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": user_prompt},
                    ],
                    response_format={"type": "json_object"},
                    temperature=0.4,
                )
                content = response.choices[0].message.content or ""
                parsed = safe_parse_json(content)
                if isinstance(parsed, dict) and parsed.get("questions"):
                    return parsed
            except Exception as err:
                logger.warning("Groq MCQ API generation error on %s: %s", model_name, str(err))
                continue
        return {}

    def _validate_and_repair_questions(
        self,
        raw_questions: Any,
        fallback_pool: List[Dict[str, Any]],
    ) -> List[MCQQuestionItem]:
        """Validates AI-generated questions, repairing invalid items to guarantee exactly 10 valid MCQs."""
        valid_items: List[MCQQuestionItem] = []
        seen_stems: List[str] = []

        if isinstance(raw_questions, list):
            for item in raw_questions:
                if len(valid_items) >= 10:
                    break
                if not isinstance(item, dict):
                    continue

                question_text = str(item.get("question") or "").strip()
                if len(question_text) < 5:
                    continue

                # Deduplication check
                if any(too_similar(question_text, existing) for existing in seen_stems):
                    continue

                # Options validation & repair
                raw_options = item.get("options")
                options: List[str] = []
                if isinstance(raw_options, list):
                    options = [str(opt).strip() for opt in raw_options if str(opt).strip()]
                elif isinstance(raw_options, dict):
                    # Handle {"A": "opt1", "B": "opt2", ...}
                    for k in ("A", "B", "C", "D", "1", "2", "3", "4"):
                        if k in raw_options and str(raw_options[k]).strip():
                            options.append(str(raw_options[k]).strip())

                # Must have exactly 4 unique options
                if len(options) != 4 or len(set(options)) != 4:
                    continue

                # Correct answer validation & repair
                raw_correct = str(item.get("correct_answer") or item.get("correctAnswer") or item.get("answer") or "").strip()
                correct_answer: Optional[str] = None

                # 1. Direct match with one of the options
                if raw_correct in options:
                    correct_answer = raw_correct
                else:
                    # 2. Match letter or index: "A", "B", "C", "D" or "0", "1", "2", "3"
                    letter_map = {"a": 0, "b": 1, "c": 2, "d": 3, "0": 0, "1": 1, "2": 2, "3": 3}
                    clean_letter = raw_correct.lower().strip(".)]: ")
                    if clean_letter in letter_map and letter_map[clean_letter] < len(options):
                        correct_answer = options[letter_map[clean_letter]]
                    else:
                        # 3. Case-insensitive lookup
                        for opt in options:
                            if opt.lower() == raw_correct.lower():
                                correct_answer = opt
                                break

                if not correct_answer:
                    continue

                # Explanation validation
                explanation = str(item.get("explanation") or "").strip()
                if len(explanation) < 5:
                    explanation = f"'{correct_answer}' is the correct answer based on standard principles."

                category = str(item.get("category") or "General").strip()

                idx = len(valid_items) + 1
                valid_items.append(
                    MCQQuestionItem(
                        index=idx,
                        question=question_text,
                        options=options,
                        correct_answer=correct_answer,
                        explanation=explanation,
                        category=category,
                    )
                )
                seen_stems.append(question_text)

        # Fallback repair if fewer than 10 questions produced
        if len(valid_items) < 10:
            logger.info("MCQ validation repairing question count: got %d, filling from fallback pool", len(valid_items))
            for fb in fallback_pool:
                if len(valid_items) >= 10:
                    break
                fb_stem = fb["question"]
                if any(too_similar(fb_stem, s) for s in seen_stems):
                    continue

                idx = len(valid_items) + 1
                valid_items.append(
                    MCQQuestionItem(
                        index=idx,
                        question=fb["question"],
                        options=list(fb["options"]),
                        correct_answer=fb["correct_answer"],
                        explanation=fb["explanation"],
                        category=fb.get("category", "General"),
                    )
                )
                seen_stems.append(fb_stem)

        # Enforce exact length of 10 and re-index 1..10
        final_10 = valid_items[:10]
        for i, q in enumerate(final_10, start=1):
            q.index = i

        return final_10


_groq_mcq_service_instance: Optional[GroqMCQService] = None


def get_groq_mcq_service() -> GroqMCQService:
    """Singleton provider for GroqMCQService."""
    global _groq_mcq_service_instance
    if _groq_mcq_service_instance is None:
        _groq_mcq_service_instance = GroqMCQService()
    return _groq_mcq_service_instance
