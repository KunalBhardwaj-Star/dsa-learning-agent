import html
import json
import logging
import re
from datetime import datetime, timezone
from typing import Any, Dict, List

import httpx
from sqlalchemy.orm import Session

from backend.db.models import Problem

logger = logging.getLogger("ProblemContentService")

LEETCODE_GRAPHQL_URL = "https://leetcode.com/graphql"
QUESTION_CONTENT_QUERY = """
query questionContent($titleSlug: String!) {
  question(titleSlug: $titleSlug) {
    questionFrontendId
    title
    titleSlug
    content
    exampleTestcaseList
    metaData
    codeSnippets {
      lang
      langSlug
      code
    }
  }
}
"""


def _html_to_clean_text(raw_html: str) -> str:
    if not raw_html:
        return ""
    text = re.sub(r"<\s*br\s*/?>", "\n", raw_html, flags=re.IGNORECASE)
    text = re.sub(r"</\s*(p|div|li|pre|h[1-6])\s*>", "\n", text, flags=re.IGNORECASE)
    text = re.sub(r"<[^>]+>", "", text)
    text = html.unescape(text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def _extract_constraints(clean_text: str) -> List[str]:
    if not clean_text:
        return []
    m = re.search(r"Constraints:\s*(.+)$", clean_text, flags=re.IGNORECASE | re.DOTALL)
    if not m:
        return []
    lines = [ln.strip(" •-\t") for ln in m.group(1).splitlines() if ln.strip()]
    return lines[:12]


def _extract_examples(clean_text: str) -> List[str]:
    if not clean_text:
        return []
    matches = re.findall(
        r"(Example\s+\d+:.*?)(?=Example\s+\d+:|Constraints:|Follow-up:|\Z)",
        clean_text,
        flags=re.IGNORECASE | re.DOTALL,
    )
    return [m.strip() for m in matches[:4]]


def ensure_problem_content(problem: Problem, session: Session) -> Dict[str, Any]:
    """
    Returns cached problem statement, examples, constraints, starter_code, and sample_test_cases.
    If not cached yet, fetches from LeetCode's public GraphQL endpoint and persists to PostgreSQL.
    """
    if problem.description_text and problem.starter_code:
        return {
            "description_text": problem.description_text,
            "examples": problem.examples or [],
            "constraints": problem.constraints or [],
            "starter_code": problem.starter_code or {},
            "sample_test_cases": problem.sample_test_cases or [],
        }

    try:
        resp = httpx.post(
            LEETCODE_GRAPHQL_URL,
            json={"query": QUESTION_CONTENT_QUERY, "variables": {"titleSlug": problem.title_slug}},
            headers={
                "Content-Type": "application/json",
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
                "Referer": f"https://leetcode.com/problems/{problem.title_slug}/",
            },
            timeout=8.0,
        )
        if resp.status_code == 200:
            q = (resp.json().get("data") or {}).get("question")
            if q and q.get("content"):
                clean_text = _html_to_clean_text(q["content"])
                examples = _extract_examples(clean_text)
                constraints = _extract_constraints(clean_text)
                snippets: Dict[str, str] = {}
                for snip in q.get("codeSnippets") or []:
                    lang = snip.get("lang")
                    if lang in ("Python3", "Python", "Java", "C++", "JavaScript"):
                        key = "Python" if lang == "Python3" else lang
                        snippets.setdefault(key, snip.get("code") or "")

                raw_cases = q.get("exampleTestcaseList") or []
                meta = {}
                try:
                    meta = json.loads(q.get("metaData") or "{}")
                except Exception:
                    meta = {}

                sample_cases = [
                    {"raw_input": tc, "method_name": meta.get("name"), "params": meta.get("params", [])}
                    for tc in raw_cases[:5]
                ]

                problem.description_html = q["content"]
                problem.description_text = clean_text
                problem.examples = examples
                problem.constraints = constraints
                problem.starter_code = snippets
                problem.sample_test_cases = sample_cases
                problem.content_fetched_at = datetime.now(timezone.utc)
                session.commit()

                return {
                    "description_text": clean_text,
                    "examples": examples,
                    "constraints": constraints,
                    "starter_code": snippets,
                    "sample_test_cases": sample_cases,
                }
    except Exception as exc:
        logger.warning("Could not fetch problem content for %s: %s", problem.title_slug, exc)

    return {
        "description_text": problem.description_text or "",
        "examples": problem.examples or [],
        "constraints": problem.constraints or [],
        "starter_code": problem.starter_code or {},
        "sample_test_cases": problem.sample_test_cases or [],
    }
