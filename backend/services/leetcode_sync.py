import logging
import math
import time
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

import numpy as np
import requests
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from backend.db.models import (
    Attempt,
    BanditParam,
    DifficultyLevel,
    Problem,
    ProblemTopic,
    Topic,
    User,
    UserSkill,
    UserSolvedProblem,
)
from backend.services.topic_utils import CANONICAL_TOPICS, LEETCODE_SLUG_TO_TOPIC

logger = logging.getLogger("LeetCodeSync")

LEETCODE_GRAPHQL_URL = "https://leetcode.com/graphql"

GRAPHQL_HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
    "Content-Type": "application/json",
    "Referer": "https://leetcode.com/problemset/all/",
}

STARTER_PROBLEM_FALLBACK = [
    {"frontend_question_id": 1, "title": "Two Sum", "title_slug": "two-sum", "difficulty": "Easy", "expected_time_minutes": 15, "tags": ["array", "hash-table"]},
    {"frontend_question_id": 2, "title": "Add Two Numbers", "title_slug": "add-two-numbers", "difficulty": "Medium", "expected_time_minutes": 25, "tags": ["linked-list", "math"]},
    {"frontend_question_id": 3, "title": "Longest Substring Without Repeating Characters", "title_slug": "longest-substring-without-repeating-characters", "difficulty": "Medium", "expected_time_minutes": 25, "tags": ["hash-table", "string", "sliding-window"]},
    {"frontend_question_id": 4, "title": "Median of Two Sorted Arrays", "title_slug": "median-of-two-sorted-arrays", "difficulty": "Hard", "expected_time_minutes": 40, "tags": ["array", "binary-search"]},
    {"frontend_question_id": 5, "title": "Longest Palindromic Substring", "title_slug": "longest-palindromic-substring", "difficulty": "Medium", "expected_time_minutes": 25, "tags": ["string", "dynamic-programming"]},
    {"frontend_question_id": 15, "title": "3Sum", "title_slug": "3sum", "difficulty": "Medium", "expected_time_minutes": 25, "tags": ["array", "two-pointers"]},
    {"frontend_question_id": 20, "title": "Valid Parentheses", "title_slug": "valid-parentheses", "difficulty": "Easy", "expected_time_minutes": 15, "tags": ["string", "stack"]},
    {"frontend_question_id": 21, "title": "Merge Two Sorted Lists", "title_slug": "merge-two-sorted-lists", "difficulty": "Easy", "expected_time_minutes": 15, "tags": ["linked-list"]},
    {"frontend_question_id": 53, "title": "Maximum Subarray", "title_slug": "maximum-subarray", "difficulty": "Medium", "expected_time_minutes": 25, "tags": ["array", "dynamic-programming"]},
    {"frontend_question_id": 70, "title": "Climbing Stairs", "title_slug": "climbing-stairs", "difficulty": "Easy", "expected_time_minutes": 15, "tags": ["math", "dynamic-programming"]},
    {"frontend_question_id": 102, "title": "Binary Tree Level Order Traversal", "title_slug": "binary-tree-level-order-traversal", "difficulty": "Medium", "expected_time_minutes": 25, "tags": ["tree", "breadth-first-search"]},
    {"frontend_question_id": 121, "title": "Best Time to Buy and Sell Stock", "title_slug": "best-time-to-buy-and-sell-stock", "difficulty": "Easy", "expected_time_minutes": 15, "tags": ["array", "dynamic-programming"]},
    {"frontend_question_id": 141, "title": "Linked List Cycle", "title_slug": "linked-list-cycle", "difficulty": "Easy", "expected_time_minutes": 15, "tags": ["linked-list", "two-pointers"]},
    {"frontend_question_id": 200, "title": "Number of Islands", "title_slug": "number-of-islands", "difficulty": "Medium", "expected_time_minutes": 25, "tags": ["graph", "depth-first-search", "union-find"]},
    {"frontend_question_id": 206, "title": "Reverse Linked List", "title_slug": "reverse-linked-list", "difficulty": "Easy", "expected_time_minutes": 15, "tags": ["linked-list"]},
    {"frontend_question_id": 300, "title": "Longest Increasing Subsequence", "title_slug": "longest-increasing-subsequence", "difficulty": "Medium", "expected_time_minutes": 25, "tags": ["array", "binary-search", "dynamic-programming"]},
]


def _post_graphql_with_retry(
    query: str,
    variables: Dict[str, Any],
    timeout: int = 15,
    retries: int = 3,
) -> Optional[Dict[str, Any]]:
    """Executes a LeetCode GraphQL POST with exponential backoff on transient failures."""
    for attempt in range(retries):
        try:
            resp = requests.post(
                LEETCODE_GRAPHQL_URL,
                json={"query": query, "variables": variables},
                headers=GRAPHQL_HEADERS,
                timeout=timeout,
            )
            if resp.status_code == 200:
                payload = resp.json()
                if isinstance(payload, dict) and "data" in payload:
                    return payload["data"]
                logger.warning("Unexpected GraphQL response shape: %s", list(payload.keys()) if isinstance(payload, dict) else type(payload))
                return None
            if resp.status_code in (429, 500, 502, 503, 504):
                logger.warning("LeetCode GraphQL HTTP %s (attempt %d/%d)", resp.status_code, attempt + 1, retries)
            else:
                logger.warning("LeetCode GraphQL returned non-retryable HTTP %s", resp.status_code)
                return None
        except requests.RequestException as exc:
            logger.warning("LeetCode GraphQL request error (attempt %d/%d): %s", attempt + 1, retries, exc)
        if attempt < retries - 1:
            time.sleep(0.5 * (2 ** attempt))
    return None


def fetch_leetcode_graphql_user(username: str) -> Optional[Dict[str, Any]]:
    query = """
    query userPublicProfile($username: String!) {
        matchedUser(username: $username) {
            username
            githubUrl
            profile { ranking reputation userAvatar realName }
            userCalendar { streak totalActiveDays }
            submitStats {
                acSubmissionNum { difficulty count }
                totalSubmissionNum { difficulty count }
            }
            tagProblemCounts {
                fundamental { tagName tagSlug problemsSolved }
                intermediate { tagName tagSlug problemsSolved }
                advanced { tagName tagSlug problemsSolved }
            }
        }
        recentSubmissionList(username: $username, limit: 20) {
            title titleSlug timestamp statusDisplay lang memory runtime
        }
        recentAcSubmissionList(username: $username, limit: 20) {
            id title titleSlug timestamp
        }
        userContestRanking(username: $username) {
            rating globalRanking topPercentage totalParticipants
        }
    }
    """
    data = _post_graphql_with_retry(query, {"username": username}, timeout=12, retries=3)
    if data and data.get("matchedUser"):
        return data
    return None


def fetch_leetcode_catalog_graphql(limit: int = 5000) -> List[Dict[str, Any]]:
    """Fetches full problemset catalog with topic tags dynamically via paginated LeetCode GraphQL."""
    query = """
    query problemsetQuestionList($categorySlug: String, $limit: Int, $skip: Int, $filters: QuestionListFilterInput) {
        problemsetQuestionList: questionList(
            categorySlug: $categorySlug
            limit: $limit
            skip: $skip
            filters: $filters
        ) {
            total: totalNum
            questions: data {
                frontendQuestionId: questionFrontendId
                title
                titleSlug
                difficulty
                topicTags {
                    name
                    slug
                }
            }
        }
    }
    """
    all_questions: List[Dict[str, Any]] = []
    skip = 0
    page_size = min(100, limit)
    total = None

    while len(all_questions) < limit:
        data = _post_graphql_with_retry(
            query,
            {"categorySlug": "", "skip": skip, "limit": page_size, "filters": {}},
            timeout=15,
            retries=3,
        )
        if not data:
            break
        pql = data.get("problemsetQuestionList") or {}
        if total is None:
            total = pql.get("total")
        batch = pql.get("questions") or []
        if not batch:
            break
        all_questions.extend(batch)
        skip += len(batch)
        if (total is not None and skip >= total) or len(batch) < page_size:
            break
        time.sleep(0.15)

    return all_questions[:limit]


def _difficulty_from_str(diff_raw: Optional[str]) -> DifficultyLevel:
    diff_str = (diff_raw or "Easy").upper()
    if diff_str == "MEDIUM":
        return DifficultyLevel.MEDIUM
    if diff_str == "HARD":
        return DifficultyLevel.HARD
    return DifficultyLevel.EASY


def _expected_minutes_for_diff(diff_enum: DifficultyLevel) -> int:
    if diff_enum == DifficultyLevel.EASY:
        return 15
    if diff_enum == DifficultyLevel.MEDIUM:
        return 25
    return 40


def _ensure_canonical_topics(session: Session) -> Dict[str, int]:
    for name in CANONICAL_TOPICS:
        if not session.query(Topic).filter_by(name=name).first():
            session.add(Topic(name=name))
    session.flush()
    return {t.name: t.id for t in session.query(Topic).all()}


def sync_leetcode_catalog(session: Session) -> Dict[str, Any]:
    """
    Dynamic LeetCode catalog synchronization.
    Updates modified problems, inserts new problems + BanditParams + ProblemTopics.
    Never wipes existing catalog on network failure.
    """
    discovered = 0
    inserted = 0
    updated = 0
    unchanged = 0
    failed = 0

    existing_count = session.query(Problem).count()
    questions = fetch_leetcode_catalog_graphql(limit=5000)

    if not questions and existing_count > 0:
        logger.warning("LeetCode catalog fetch returned no data; preserving %d existing problems.", existing_count)
        return {
            "status": "failed",
            "message": "Could not reach LeetCode GraphQL API; existing catalog preserved.",
            "discovered": 0,
            "inserted": 0,
            "updated": 0,
            "unchanged": existing_count,
            "failed": 1,
        }

    topic_name_to_id = _ensure_canonical_topics(session)
    eye_8x8 = np.eye(8, dtype=np.float64).tolist()
    zero_8x1 = np.zeros((8, 1), dtype=np.float64).tolist()
    topic_rows_to_upsert: List[Dict[str, int]] = []

    if questions:
        discovered = len(questions)
        existing_problems = {p.frontend_question_id: p for p in session.query(Problem).all()}
        existing_bp_ids = {row[0] for row in session.query(BanditParam.arm_id).all()}

        for q in questions:
            qid_str = q.get("frontendQuestionId")
            if not qid_str or not str(qid_str).isdigit():
                continue
            qid = int(qid_str)
            title = q.get("title") or f"Problem {qid}"
            title_slug = q.get("titleSlug") or f"problem-{qid}"
            diff_enum = _difficulty_from_str(q.get("difficulty"))
            exp_time = _expected_minutes_for_diff(diff_enum)

            p = existing_problems.get(qid)
            if p is None:
                p = Problem(
                    frontend_question_id=qid,
                    title=title,
                    title_slug=title_slug,
                    difficulty=diff_enum,
                    expected_time_minutes=exp_time,
                )
                session.add(p)
                existing_problems[qid] = p
                inserted += 1
            else:
                changed = (
                    p.title != title
                    or p.title_slug != title_slug
                    or p.difficulty != diff_enum
                    or p.expected_time_minutes != exp_time
                )
                if changed:
                    p.title = title
                    p.title_slug = title_slug
                    p.difficulty = diff_enum
                    p.expected_time_minutes = exp_time
                    updated += 1
                else:
                    unchanged += 1

            if qid not in existing_bp_ids:
                session.add(BanditParam(arm_id=qid, matrix_a=eye_8x8, vector_b=zero_8x1))
                existing_bp_ids.add(qid)

            for tag in q.get("topicTags") or []:
                slug = (tag.get("slug") or "").lower()
                canon = LEETCODE_SLUG_TO_TOPIC.get(slug)
                if canon and canon in topic_name_to_id:
                    topic_rows_to_upsert.append(
                        {"frontend_question_id": qid, "topic_id": topic_name_to_id[canon]}
                    )
        session.flush()
    else:
        logger.info("Fresh empty DB with GraphQL unavailable; seeding starter fallback catalog.")
        discovered = len(STARTER_PROBLEM_FALLBACK)
        for item in STARTER_PROBLEM_FALLBACK:
            qid = item["frontend_question_id"]
            diff_enum = _difficulty_from_str(item["difficulty"])
            p = session.query(Problem).filter_by(frontend_question_id=qid).first()
            if not p:
                session.add(
                    Problem(
                        frontend_question_id=qid,
                        title=item["title"],
                        title_slug=item["title_slug"],
                        difficulty=diff_enum,
                        expected_time_minutes=item["expected_time_minutes"],
                    )
                )
                session.flush()
                inserted += 1
            else:
                unchanged += 1

            if not session.query(BanditParam).filter_by(arm_id=qid).first():
                session.add(BanditParam(arm_id=qid, matrix_a=eye_8x8, vector_b=zero_8x1))

            for slug in item.get("tags", []):
                canon = LEETCODE_SLUG_TO_TOPIC.get(slug)
                if canon and canon in topic_name_to_id:
                    topic_rows_to_upsert.append(
                        {"frontend_question_id": qid, "topic_id": topic_name_to_id[canon]}
                    )

    if topic_rows_to_upsert:
        chunk_size = 2000
        for i in range(0, len(topic_rows_to_upsert), chunk_size):
            stmt = (
                pg_insert(ProblemTopic)
                .values(topic_rows_to_upsert[i : i + chunk_size])
                .on_conflict_do_nothing(index_elements=["frontend_question_id", "topic_id"])
            )
            session.execute(stmt)

    session.commit()
    return {
        "status": "success",
        "discovered": discovered,
        "inserted": inserted,
        "updated": updated,
        "unchanged": unchanged,
        "failed": failed,
    }


def _compute_topic_skill_score(solved_count: int, topic_attempts: List[Attempt]) -> float:
    """
    Smooth exponential saturation for LeetCode solved count + blend with on-platform attempts.
    Avoids hitting a hard ceiling at 30 solves:
      0 -> 0.30, 10 -> 0.46, 25 -> 0.63, 50 -> 0.80, 100 -> 0.91, 150+ -> 0.94-0.95
    """
    lc_score = 0.30 + 0.65 * (1.0 - math.exp(-max(0, solved_count) / 35.0))
    lc_score = min(0.95, max(0.30, lc_score))

    if topic_attempts:
        recent = topic_attempts[:15]
        acc = sum(1 for a in recent if a.success) / len(recent)
        # Weight increases with sample size up to 0.35
        w = min(0.35, 0.10 * len(recent))
        blended = (1.0 - w) * lc_score + w * acc
        return round(min(0.98, max(0.15, blended)), 4)

    return round(lc_score, 4)


def _sync_accepted_submissions(user: User, profile_data: Dict[str, Any], session: Session) -> int:
    """Upserts accepted LeetCode submissions into user_solved_problems without duplicates."""
    accepted_slugs: Dict[str, datetime] = {}

    for sub in profile_data.get("recentSubmissionList") or []:
        if (sub.get("statusDisplay") or "").strip().lower() == "accepted" and sub.get("titleSlug"):
            slug = sub["titleSlug"].strip()
            ts_raw = sub.get("timestamp")
            try:
                dt = datetime.fromtimestamp(int(ts_raw), tz=timezone.utc) if ts_raw else datetime.now(timezone.utc)
            except (ValueError, TypeError):
                dt = datetime.now(timezone.utc)
            accepted_slugs[slug] = dt

    for sub in profile_data.get("recentAcSubmissionList") or []:
        if sub.get("titleSlug"):
            slug = sub["titleSlug"].strip()
            ts_raw = sub.get("timestamp")
            try:
                dt = datetime.fromtimestamp(int(ts_raw), tz=timezone.utc) if ts_raw else datetime.now(timezone.utc)
            except (ValueError, TypeError):
                dt = datetime.now(timezone.utc)
            accepted_slugs.setdefault(slug, dt)

    if not accepted_slugs:
        return 0

    matched_problems = (
        session.query(Problem)
        .filter(Problem.title_slug.in_(list(accepted_slugs.keys())))
        .all()
    )
    if not matched_problems:
        return 0

    existing_solved = {
        row[0]
        for row in session.query(UserSolvedProblem.frontend_question_id)
        .filter_by(user_id=user.id)
        .all()
    }

    now = datetime.now(timezone.utc)
    to_insert = []
    for prob in matched_problems:
        if prob.frontend_question_id not in existing_solved:
            to_insert.append(
                {
                    "id": uuid.uuid4(),
                    "user_id": user.id,
                    "frontend_question_id": prob.frontend_question_id,
                    "solved_at": accepted_slugs.get(prob.title_slug, now),
                    "synced_at": now,
                    "source": "LEETCODE_SYNC",
                }
            )
            existing_solved.add(prob.frontend_question_id)

    if to_insert:
        stmt = (
            pg_insert(UserSolvedProblem)
            .values(to_insert)
            .on_conflict_do_nothing(index_elements=["user_id", "frontend_question_id"])
        )
        session.execute(stmt)

    return len(to_insert)


def import_solved_problems(
    user: User,
    identifiers: List[Any],
    session: Session,
) -> Dict[str, Any]:
    """
    Manual / fallback import of solved LeetCode problems by question ID, title_slug,
    LeetCode problem URL, or raw JSON export. Prevents duplicates and preserves existing records.
    """
    import json as _json
    import re as _re

    if not identifiers:
        return {"status": "success", "added": 0, "already_solved": 0, "unmatched": 0}

    expanded: List[str] = []
    for item in identifiers:
        raw = str(item).strip()
        if not raw:
            continue
        if raw.startswith("{") or raw.startswith("["):
            try:
                parsed = _json.loads(raw)
                if isinstance(parsed, dict) and "stat_status_pairs" in parsed:
                    for pair in parsed["stat_status_pairs"]:
                        if pair.get("status") == "ac" and pair.get("stat", {}).get("frontend_question_id"):
                            expanded.append(str(pair["stat"]["frontend_question_id"]))
                    continue
                if isinstance(parsed, list):
                    for el in parsed:
                        expanded.append(str(el))
                    continue
            except Exception:
                pass
        url_match = _re.search(r"leetcode\.com/problems/([a-z0-9-]+)", raw.lower())
        if url_match:
            expanded.append(url_match.group(1))
        else:
            expanded.append(raw)

    ids_int = []
    slugs = []
    for s in expanded:
        if s.isdigit():
            ids_int.append(int(s))
        else:
            slugs.append(s.lower())

    matched_qids = set()
    if ids_int:
        for (qid,) in session.query(Problem.frontend_question_id).filter(Problem.frontend_question_id.in_(ids_int)).all():
            matched_qids.add(int(qid))
    if slugs:
        for (qid,) in session.query(Problem.frontend_question_id).filter(Problem.title_slug.in_(slugs)).all():
            matched_qids.add(int(qid))

    existing_solved = {
        row[0]
        for row in session.query(UserSolvedProblem.frontend_question_id)
        .filter_by(user_id=user.id)
        .all()
    }

    now = datetime.now(timezone.utc)
    to_insert = []
    already = 0
    for qid in matched_qids:
        if qid in existing_solved:
            already += 1
        else:
            to_insert.append(
                {
                    "id": uuid.uuid4(),
                    "user_id": user.id,
                    "frontend_question_id": qid,
                    "solved_at": now,
                    "synced_at": now,
                    "source": "MANUAL_IMPORT",
                }
            )
            existing_solved.add(qid)

    if to_insert:
        stmt = (
            pg_insert(UserSolvedProblem)
            .values(to_insert)
            .on_conflict_do_nothing(index_elements=["user_id", "frontend_question_id"])
        )
        session.execute(stmt)

    session.commit()
    return {
        "status": "success",
        "added": len(to_insert),
        "already_solved": already,
        "unmatched": max(0, len(expanded) - (len(to_insert) + already)),
        "total_tracked_solved": len(existing_solved),
    }


def sync_full_solved_with_session(
    user: User,
    leetcode_session: str,
    csrf_token: Optional[str] = None,
    session: Session = None,
) -> Dict[str, Any]:
    """
    Uses a user-provided LEETCODE_SESSION cookie (never stored in DB) to fetch all
    accepted (AC) problems via LeetCode GraphQL `filters: {status: AC}` and sync them
    into `user_solved_problems`.
    """
    if session is None:
        raise ValueError("Database session is required.")

    lc_cookie = (leetcode_session or "").strip()
    if not lc_cookie:
        return {"status": "error", "message": "LEETCODE_SESSION cookie cannot be empty."}

    query = """
    query problemsetQuestionList($categorySlug: String, $limit: Int, $skip: Int, $filters: QuestionListFilterInput) {
        problemsetQuestionList: questionList(
            categorySlug: $categorySlug
            limit: $limit
            skip: $skip
            filters: $filters
        ) {
            total: totalNum
            questions: data {
                frontendQuestionId: questionFrontendId
                titleSlug
                status
            }
        }
    }
    """

    cookies = {"LEETCODE_SESSION": lc_cookie}
    headers = dict(GRAPHQL_HEADERS)
    if csrf_token and csrf_token.strip():
        cookies["csrftoken"] = csrf_token.strip()
        headers["x-csrftoken"] = csrf_token.strip()

    solved_qids: List[int] = []
    skip = 0
    total = None

    while True:
        try:
            resp = requests.post(
                LEETCODE_GRAPHQL_URL,
                json={
                    "query": query,
                    "variables": {
                        "categorySlug": "",
                        "skip": skip,
                        "limit": 100,
                        "filters": {"status": "AC"},
                    },
                },
                headers=headers,
                cookies=cookies,
                timeout=15,
            )
            if resp.status_code != 200:
                return {"status": "error", "message": f"LeetCode returned HTTP {resp.status_code}."}
            data = resp.json().get("data") or {}
            pql = data.get("problemsetQuestionList") or {}
            if total is None:
                total = int(pql.get("total") or 0)
                if total == 0:
                    return {
                        "status": "error",
                        "message": "Invalid or expired LEETCODE_SESSION cookie (LeetCode returned 0 solved problems).",
                    }
            batch = pql.get("questions") or []
            if not batch:
                break
            for q in batch:
                qid_str = str(q.get("frontendQuestionId") or "")
                if qid_str.isdigit():
                    solved_qids.append(int(qid_str))
            skip += len(batch)
            if skip >= total or len(batch) < 100:
                break
            time.sleep(0.1)
        except requests.RequestException as exc:
            return {"status": "error", "message": f"Network error contacting LeetCode: {exc}"}

    catalog_ids = {row[0] for row in session.query(Problem.frontend_question_id).all()}
    existing_rows = {
        row.frontend_question_id: row
        for row in session.query(UserSolvedProblem).filter_by(user_id=user.id).all()
    }

    now = datetime.now(timezone.utc)
    to_insert = []
    upgraded = 0
    unique_lc_qids = {qid for qid in solved_qids if qid in catalog_ids}

    for qid in unique_lc_qids:
        if qid not in existing_rows:
            to_insert.append(
                {
                    "id": uuid.uuid4(),
                    "user_id": user.id,
                    "frontend_question_id": qid,
                    "solved_at": now,
                    "synced_at": now,
                    "source": "LEETCODE_SESSION_SYNC",
                }
            )
        elif existing_rows[qid].source == "PLATFORM_ATTEMPT":
            existing_rows[qid].source = "LEETCODE_SESSION_SYNC"
            existing_rows[qid].synced_at = now
            upgraded += 1

    if to_insert:
        chunk_size = 1000
        for i in range(0, len(to_insert), chunk_size):
            stmt = (
                pg_insert(UserSolvedProblem)
                .values(to_insert[i : i + chunk_size])
                .on_conflict_do_nothing(index_elements=["user_id", "frontend_question_id"])
            )
            session.execute(stmt)

    session.commit()
    total_tracked = len(existing_rows) + len(to_insert)
    return {
        "status": "success",
        "discovered_on_leetcode": len(unique_lc_qids),
        "added": len(to_insert),
        "upgraded_existing": upgraded,
        "total_tracked_solved": total_tracked,
    }


def sync_leetcode_activity(
    username_or_id: Any,
    profile_data: Optional[Dict[str, Any]] = None,
    session: Session = None,
) -> Dict[str, Any]:
    if session is None:
        raise ValueError("A database session is required to resolve the application user.")

    if not username_or_id:
        return {"status": "error", "message": "No LeetCode handle or user ID provided."}

    user = None
    if isinstance(username_or_id, uuid.UUID):
        user = session.query(User).filter_by(id=username_or_id).first()
    elif isinstance(username_or_id, str):
        try:
            user_id = uuid.UUID(username_or_id)
            user = session.query(User).filter_by(id=user_id).first()
        except ValueError:
            user = session.query(User).filter_by(leetcode_handle=username_or_id.strip()).first()

    if user is None:
        return {"status": "error", "message": "Application user not found. Please log in first."}

    username = (user.leetcode_handle or "").strip()
    if not username:
        return {"status": "error", "message": "No LeetCode handle is connected to this account.", "user_id": str(user.id)}

    if profile_data is None:
        profile_data = fetch_leetcode_graphql_user(username)

    if not profile_data or not profile_data.get("matchedUser"):
        return {
            "status": "error",
            "message": f"Could not fetch live LeetCode data for '{username}'. Existing records preserved.",
            "user_id": str(user.id),
            "leetcode_handle": username,
            "synced_at": datetime.now(timezone.utc).isoformat(),
        }

    matched_user = profile_data["matchedUser"]
    profile_info = matched_user.get("profile") or {}
    user_calendar = matched_user.get("userCalendar") or {}
    submit_stats = matched_user.get("submitStats") or {}
    accepted_submissions = submit_stats.get("acSubmissionNum") or []

    solved_counts = {stat.get("difficulty"): stat.get("count", 0) for stat in accepted_submissions}
    contest = profile_data.get("userContestRanking") or {}
    tag_counts = matched_user.get("tagProblemCounts") or {}

    topic_solved: Dict[str, int] = {}
    for bucket in ("fundamental", "intermediate", "advanced"):
        for entry in tag_counts.get(bucket, []) or []:
            slug = (entry.get("tagSlug") or "").lower()
            topic_name = LEETCODE_SLUG_TO_TOPIC.get(slug)
            if topic_name:
                topic_solved[topic_name] = topic_solved.get(topic_name, 0) + int(entry.get("problemsSolved", 0))

    # 1. Update user profile metrics directly
    user.total_solved = int(solved_counts.get("All", user.total_solved or 0))
    user.easy_solved = int(solved_counts.get("Easy", user.easy_solved or 0))
    user.medium_solved = int(solved_counts.get("Medium", user.medium_solved or 0))
    user.hard_solved = int(solved_counts.get("Hard", user.hard_solved or 0))

    if profile_info.get("userAvatar"):
        user.user_avatar = str(profile_info["userAvatar"])

    if contest.get("rating") is not None:
        user.contest_rating = int(round(contest["rating"]))

    if profile_info.get("ranking") is not None:
        user.global_ranking = int(profile_info["ranking"])

    if hasattr(user, "current_streak") and user_calendar.get("streak") is not None:
        user.current_streak = int(user_calendar["streak"])
    if hasattr(user, "total_active_days") and user_calendar.get("totalActiveDays") is not None:
        user.total_active_days = int(user_calendar["totalActiveDays"])
    if hasattr(user, "last_synced_at"):
        user.last_synced_at = datetime.now(timezone.utc)

    # 2. Sync accepted recent submissions into user_solved_problems (deduplicated)
    newly_synced_problems = _sync_accepted_submissions(user, profile_data, session)

    # 3. Preload user's platform attempts grouped by topic for skill blending
    attempt_rows = (
        session.query(Attempt, ProblemTopic.topic_id)
        .join(ProblemTopic, Attempt.frontend_question_id == ProblemTopic.frontend_question_id)
        .filter(Attempt.user_id == user.id)
        .order_by(Attempt.created_at.desc())
        .all()
    )
    attempts_by_topic_id: Dict[int, List[Attempt]] = {}
    for att, tid in attempt_rows:
        attempts_by_topic_id.setdefault(tid, []).append(att)

    # 4. Update topic skills dynamically across all canonical topics
    topic_name_to_id = _ensure_canonical_topics(session)
    now = datetime.now(timezone.utc)

    for topic_name, topic_id in topic_name_to_id.items():
        user_skill = session.query(UserSkill).filter_by(user_id=user.id, topic_id=topic_id).first()
        count = topic_solved.get(topic_name, 0)
        topic_attempts = attempts_by_topic_id.get(topic_id, [])

        if count > 0 or topic_attempts:
            new_score = _compute_topic_skill_score(count, topic_attempts)
            if user_skill:
                user_skill.skill_score = new_score
                user_skill.last_practiced_at = now
            else:
                session.add(UserSkill(user_id=user.id, topic_id=topic_id, skill_score=new_score, last_practiced_at=now))
        elif not user_skill:
            session.add(UserSkill(user_id=user.id, topic_id=topic_id, skill_score=0.35, last_practiced_at=now))

    session.commit()

    return {
        "status": "success",
        "user_id": str(user.id),
        "leetcode_handle": username,
        "username": user.username,
        "user_avatar": user.user_avatar,
        "total_solved": user.total_solved,
        "easy_solved": user.easy_solved,
        "medium_solved": user.medium_solved,
        "hard_solved": user.hard_solved,
        "contest_rating": user.contest_rating,
        "global_ranking": user.global_ranking,
        "current_streak": getattr(user, "current_streak", user_calendar.get("streak", 0)),
        "total_active_days": getattr(user, "total_active_days", user_calendar.get("totalActiveDays", 0)),
        "newly_synced_problems": newly_synced_problems,
        "topics_solved": topic_solved,
        "recent_submissions": profile_data.get("recentSubmissionList") or [],
        "synced_at": now.isoformat(),
    }
