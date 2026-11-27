"""Role blueprints, topic areas, behavioral pools, and deterministic fallbacks.

Direct port of:
- src/lib/interview/config.ts
- src/lib/interview/pools/roleBlueprints.ts
- src/lib/interview/pools/behavioral.ts
- src/lib/interview/generators/roleQuestions.ts
"""

import math
import random
import re
from typing import Dict, List, Optional, Set, Tuple


DEFAULT_ROLE_DESCRIPTIONS: Dict[str, str] = {
    "Software Engineer": (
        "Designs, develops, tests, debugs, and maintains software applications while working with "
        "programming, APIs, databases, software architecture, and common software development practices."
    ),
    "Frontend Developer": (
        "Builds responsive and interactive web interfaces, working with HTML, CSS, JavaScript, "
        "frontend frameworks, APIs, browser behavior, accessibility, and user interface development."
    ),
    "Backend Developer": (
        "Develops server-side applications and services, working with APIs, databases, authentication, "
        "business logic, performance, security, and reliable backend systems."
    ),
    "Data Analyst": (
        "Analyzes and interprets data using tools such as SQL, spreadsheets, Python, and visualization "
        "techniques to identify patterns, answer business questions, and communicate useful insights."
    ),
    "Data Scientist": (
        "Uses data, statistics, programming, and machine learning techniques to build analytical solutions, "
        "identify patterns, develop models, evaluate results, and solve data-driven problems."
    ),
    "Product Manager": (
        "Works across product strategy, user needs, prioritization, requirements, product decisions, "
        "stakeholder communication, and coordination with design and engineering teams."
    ),
    "Marketing": (
        "Works on marketing strategy, audience understanding, campaigns, content, customer engagement, "
        "market analysis, and measuring marketing performance."
    ),
    "HR": (
        "Works across recruitment, employee relations, performance, workplace processes, communication, "
        "and people-focused organizational activities."
    ),
    "Finance": (
        "Works with financial analysis, budgeting, reporting, forecasting, financial data, business "
        "performance, and supporting informed financial decisions."
    ),
    "Other": (
        "Works within a professional role involving relevant responsibilities, problem-solving, "
        "communication, decision-making, and role-specific knowledge."
    ),
}


def get_default_role_description(role: str) -> str:
    """Returns the default role description for a given role or Other."""
    return DEFAULT_ROLE_DESCRIPTIONS.get(role, DEFAULT_ROLE_DESCRIPTIONS["Other"])


ROLE_BLUEPRINTS: Dict[str, List[str]] = {
    "Software Engineer": [
        "data structures and algorithms",
        "system design and architecture",
        "software development lifecycle",
        "debugging and testing strategies",
        "code quality and best practices",
    ],
    "Frontend Developer": [
        "HTML, CSS, and responsive design",
        "JavaScript frameworks and component architecture",
        "browser performance and rendering optimization",
        "accessibility and user experience",
        "state management and API integration",
    ],
    "Backend Developer": [
        "API design and RESTful services",
        "database design and query optimization",
        "server architecture and scalability",
        "authentication and security",
        "error handling and logging",
    ],
    "Data Analyst": [
        "data cleaning and preparation",
        "SQL and database querying",
        "data visualization and storytelling",
        "statistical analysis and interpretation",
        "business metrics and KPIs",
    ],
    "Data Scientist": [
        "machine learning algorithms and model selection",
        "feature engineering and data preprocessing",
        "experiment design and hypothesis testing",
        "model evaluation and validation",
        "communicating findings to stakeholders",
    ],
    "Product Manager": [
        "product strategy and roadmap planning",
        "user research and requirements gathering",
        "prioritization frameworks",
        "stakeholder communication and alignment",
        "metrics-driven decision making",
    ],
    "Marketing": [
        "campaign strategy and planning",
        "content marketing and brand voice",
        "analytics and performance measurement",
        "customer segmentation and targeting",
        "digital marketing channels",
    ],
    "HR": [
        "recruitment and talent acquisition",
        "employee engagement and retention",
        "performance management",
        "workplace policies and compliance",
        "conflict resolution and mediation",
    ],
    "Finance": [
        "financial analysis and reporting",
        "budgeting and forecasting",
        "risk assessment and management",
        "regulatory compliance",
        "investment evaluation",
    ],
    "Other": [
        "project management and planning",
        "communication and collaboration",
        "problem-solving and critical thinking",
        "professional development",
        "workplace efficiency",
    ],
}


def get_blueprint(role: str) -> List[str]:
    """Returns the list of topics for a role, falling back to Other."""
    return ROLE_BLUEPRINTS.get(role, ROLE_BLUEPRINTS["Other"])


BEHAVIORAL_POOL = [
    {
        "text": "Tell me about a time you had to work with someone whose working style was very different from yours. How did you handle it?",
        "tag": "different-style",
        "suitableRoles": [
            "Software Engineer", "Frontend Developer", "Backend Developer", "Data Analyst",
            "Data Scientist", "Product Manager", "Marketing", "HR", "Finance", "Other"
        ],
        "difficulties": ["Beginner", "Intermediate", "Advanced"],
    },
    {
        "text": "Describe a situation where you had to meet a tight deadline. What steps did you take and what was the outcome?",
        "tag": "tight-deadline",
        "suitableRoles": [
            "Software Engineer", "Frontend Developer", "Backend Developer", "Data Analyst",
            "Data Scientist", "Product Manager", "Marketing", "Finance", "Other"
        ],
        "difficulties": ["Beginner", "Intermediate", "Advanced"],
    },
    {
        "text": "Give an example of a time you received critical feedback. How did you respond and what did you learn?",
        "tag": "critical-feedback",
        "suitableRoles": [
            "Software Engineer", "Frontend Developer", "Backend Developer", "Data Analyst",
            "Data Scientist", "Marketing", "HR", "Other"
        ],
        "difficulties": ["Beginner", "Intermediate"],
    },
    {
        "text": "Tell me about a project where you had to learn something new quickly. How did you approach it?",
        "tag": "learn-quickly",
        "suitableRoles": [
            "Software Engineer", "Frontend Developer", "Backend Developer", "Data Analyst",
            "Data Scientist", "Marketing", "Other"
        ],
        "difficulties": ["Beginner", "Intermediate"],
    },
    {
        "text": "Describe a time when you disagreed with a team decision. How did you handle the disagreement?",
        "tag": "team-disagreement",
        "suitableRoles": [
            "Software Engineer", "Frontend Developer", "Backend Developer", "Data Scientist",
            "Product Manager", "HR", "Finance", "Other"
        ],
        "difficulties": ["Intermediate", "Advanced"],
    },
    {
        "text": "Give an example of a time you had to prioritize multiple tasks with competing deadlines. How did you decide what to focus on?",
        "tag": "prioritize-tasks",
        "suitableRoles": [
            "Product Manager", "Data Analyst", "Software Engineer", "Backend Developer",
            "Marketing", "Finance", "Other"
        ],
        "difficulties": ["Beginner", "Intermediate", "Advanced"],
    },
    {
        "text": "Tell me about a mistake you made at work. How did you handle it and what did you learn from the experience?",
        "tag": "work-mistake",
        "suitableRoles": [
            "Software Engineer", "Frontend Developer", "Backend Developer", "Data Analyst",
            "Data Scientist", "Finance", "HR", "Other"
        ],
        "difficulties": ["Beginner", "Intermediate", "Advanced"],
    },
    {
        "text": "Describe a situation where you had to explain a complex topic to someone without technical knowledge. How did you make it understandable?",
        "tag": "explain-complex",
        "suitableRoles": [
            "Software Engineer", "Frontend Developer", "Backend Developer", "Data Analyst",
            "Data Scientist", "Finance", "Other"
        ],
        "difficulties": ["Beginner", "Intermediate", "Advanced"],
    },
    {
        "text": "Tell me about a time you took initiative on something that was not part of your responsibilities. What happened?",
        "tag": "took-initiative",
        "suitableRoles": [
            "Product Manager", "Software Engineer", "Frontend Developer", "Backend Developer",
            "Marketing", "HR", "Other"
        ],
        "difficulties": ["Intermediate", "Advanced"],
    },
    {
        "text": "Give an example of how you handled a stressful situation at work while maintaining quality in your output.",
        "tag": "stressful-situation",
        "suitableRoles": [
            "Software Engineer", "Backend Developer", "Product Manager", "Marketing",
            "HR", "Finance", "Other"
        ],
        "difficulties": ["Beginner", "Intermediate", "Advanced"],
    },
    {
        "text": "Describe a time when you had to adapt to a significant change at work. How did you adjust and what was the result?",
        "tag": "adapt-change",
        "suitableRoles": [
            "Product Manager", "HR", "Marketing", "Software Engineer",
            "Data Analyst", "Finance", "Other"
        ],
        "difficulties": ["Intermediate", "Advanced"],
    },
    {
        "text": "Tell me about a time you helped a colleague or team member succeed. What did you do and why?",
        "tag": "helped-colleague",
        "suitableRoles": [
            "HR", "Product Manager", "Software Engineer", "Frontend Developer",
            "Backend Developer", "Marketing", "Other"
        ],
        "difficulties": ["Beginner", "Intermediate", "Advanced"],
    },
]


def pick_behavioral_question(
    role: Optional[str] = None,
    difficulty: Optional[str] = None,
    exclude_texts: Optional[List[str]] = None,
) -> Dict[str, str]:
    """Select a behavioral question from the pool filtered by role and difficulty."""
    exclude_set: Set[str] = set(exclude_texts or [])

    # 1. Try matching both role and difficulty
    both_matches = [
        q for q in BEHAVIORAL_POOL
        if (not role or role in q["suitableRoles"])
        and (not difficulty or difficulty in q["difficulties"])
        and q["text"] not in exclude_set
    ]
    if both_matches:
        return random.choice(both_matches)

    # 2. Match role only
    role_matches = [
        q for q in BEHAVIORAL_POOL
        if (not role or role in q["suitableRoles"])
        and q["text"] not in exclude_set
    ]
    if role_matches:
        return random.choice(role_matches)

    # 3. Available without exclusions
    available = [q for q in BEHAVIORAL_POOL if q["text"] not in exclude_set]
    pool = available if available else BEHAVIORAL_POOL
    return random.choice(pool)


FALLBACK_QUESTIONS = {
    "introduction": "To get started, could you briefly introduce yourself, your background, and what interests you about this role?",
    "fundamental": "What are the core foundational principles in your field, and why are they essential to effective practice?",
    "practical": "When implementing real-world solutions in your area, what practical architectural decisions and best practices do you prioritize?",
    "problem_solving": "Suppose you encounter an unexpected bottleneck or failure in your work. What step-by-step approach would you take to diagnose and resolve it?",
}


def get_slot_fallback_question(
    slot: str,
    role: str,
    topic: Optional[str] = None,
) -> str:
    """Deterministic fallback question generator tailored to the role, slot, and assigned topic."""
    safe_topic = (topic or "").strip()
    if slot == "introduction":
        return f"To get started, could you briefly introduce yourself, share an overview of your background, and tell me what interests you about this {role} role?"
    elif slot == "fundamental":
        return (
            f"From a foundational perspective in {role}, what are the core principles behind {safe_topic}, and why are they essential?"
            if safe_topic else FALLBACK_QUESTIONS["fundamental"]
        )
    elif slot == "practical":
        return (
            f"When implementing solutions involving {safe_topic} in a production setting, what practical architectural decisions and best practices do you prioritize?"
            if safe_topic else FALLBACK_QUESTIONS["practical"]
        )
    elif slot == "problem_solving":
        return (
            f"Suppose you encounter an unexpected bottleneck or failure related to {safe_topic}. What step-by-step approach would you take to diagnose and resolve it?"
            if safe_topic else FALLBACK_QUESTIONS["problem_solving"]
        )
    return FALLBACK_QUESTIONS.get(slot, f"Could you discuss your approach to {role} responsibilities?")


def shuffle_array(items: List[str]) -> List[str]:
    """Fisher-Yates shuffle algorithm for uniform distribution."""
    array = list(items)
    for i in range(len(array) - 1, 0, -1):
        j = random.randint(0, i)
        array[i], array[j] = array[j], array[i]
    return array


def normalize_question(q: str) -> str:
    """Normalize a question string for duplicate comparison."""
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9\s]", "", q.lower())).strip()


def too_similar(a: str, b: str) -> bool:
    """Check if two normalized strings have >80% word overlap."""
    words_a = set(normalize_question(a).split(" "))
    words_b = set(normalize_question(b).split(" "))
    if not words_a or not words_b:
        return False
    overlap = len(words_a.intersection(words_b))
    return (overlap / min(len(words_a), len(words_b))) > 0.8


def is_introduction_question(q: str) -> bool:
    """Deterministic check if Q1 is genuinely an introductory question and not technical."""
    lower = q.lower()
    intro_phrases = [
        "introduce yourself", "tell me about yourself", "tell us about yourself",
        "about your background", "your background", "your professional background",
        "about your experience", "walk me through your resume", "walk me through your background",
        "walk us through your", "share a little about yourself", "share an overview of your background",
        "overview of your background", "what brought you to", "what interested you in",
        "what interests you about", "what motivated you", "what excites you about",
        "what attracted you", "what draws you to", "why this role", "why you are interested",
        "why you're interested", "to start off", "to get started", "start by telling",
    ]
    has_intro = any(phrase in lower for phrase in intro_phrases)
    if not has_intro:
        return False

    technical_keywords = [
        "difference between", "how would you implement", "time complexity",
        "space complexity", "sql query", "design an api", "write a function",
        "virtual dom", "explain rest", "explain graphql", "algorithm",
        "data structure", "concurrency", "multithreading",
    ]
    has_tech = any(kw in lower for kw in technical_keywords)
    return not has_tech


def is_overloaded_compound_question(q: str) -> bool:
    """Detects clearly overloaded/compound questions (3+ question marks or 3+ starters)."""
    q_marks = q.count("?")
    if q_marks >= 3:
        return True

    lower = q.lower()
    starters = [
        "how does", "how do", "how would", "what is", "what are",
        "why would", "why did", "can you explain", "where do you",
    ]
    starter_count = sum(lower.count(s) for s in starters)
    if starter_count >= 3:
        return True
    if q_marks >= 2 and starter_count >= 2:
        return True

    return False
