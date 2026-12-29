import re
from typing import Optional

RED_FLAG_PATTERNS: list[tuple[re.Pattern[str], str]] = [
    (
        re.compile(r"\b(chest\s+pain|chest\s+pressure|heart\s+attack|tightness\s+in\s+(my\s+)?chest)\b", re.I),
        "Possible cardiac or chest emergency",
    ),
    (
        re.compile(r"\b(can'?t\s+breathe|cannot\s+breathe|difficulty\s+breathing|trouble\s+breathing|shortness\s+of\s+breath)\b", re.I),
        "Breathing difficulty",
    ),
    (
        re.compile(r"\b(suicid(e|al)|kill\s+myself|end\s+my\s+life|self[\s-]?harm|hurt\s+myself)\b", re.I),
        "Immediate mental health crisis",
    ),
    (
        re.compile(r"\b(severe\s+bleeding|won'?t\s+stop\s+bleeding|fainted|passed\s+out|unconscious|seizure|overdose)\b", re.I),
        "Acute medical emergency",
    ),
]


def sanitize_user_input(text: str, max_len: int = 1000) -> str:
    """Strip control characters and bound input length."""
    cleaned = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]", "", text).strip()
    return cleaned[:max_len]


def check_red_flag_emergency(text: str) -> Optional[dict]:
    """Deterministic safety guardrail for urgent red-flag symptoms."""
    for pattern, label in RED_FLAG_PATTERNS:
        if pattern.search(text):
            return {
                "speech": (
                    "I am very concerned about what you just described. "
                    "Please contact your campus clinic, hostel warden, or local emergency services immediately, "
                    "and do not stay alone right now."
                ),
                "expression": "concerned",
                "chestPanel": "care_summary",
                "detectedPainLevel": None,
                "isClosing": False,
                "guardrailTriggered": True,
                "careSummary": {
                    "mainConcern": label,
                    "painLevel": None,
                    "severity": "urgent",
                    "immediateSteps": [
                        "Call local emergency services (112 / 911) or campus security immediately.",
                        "Alert your hostel warden, roommate, or a nearby friend right now.",
                        "Stay seated or lying down in a safe place until help arrives.",
                    ],
                    "whenToSeekHelp": "Immediate emergency evaluation is required.",
                },
            }
    return None
