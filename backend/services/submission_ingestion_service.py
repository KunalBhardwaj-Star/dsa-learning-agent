import asyncio
import logging
import re
import time
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

import httpx
import requests
from sqlalchemy import func
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from backend.db.models import (
    LeetCodeSubmission,
    Problem,
    SubmissionCodeRecord,
    SyncJob,
    User,
    UserSolvedProblem,
)
from backend.services.leetcode_sync import GRAPHQL_HEADERS, LEETCODE_GRAPHQL_URL

logger = logging.getLogger("SubmissionIngestion")

STATUS_CODE_MAP = {
    "accepted": "AC",
    "wrong answer": "WA",
    "time limit exceeded": "TLE",
    "memory limit exceeded": "MLE",
    "runtime error": "RE",
    "compile error": "CE",
    "output limit exceeded": "OLE",
}

SUBMISSION_LIST_QUERY = """
query submissionList($offset: Int!, $limit: Int!, $lastKey: String, $questionSlug: String) {
  submissionList(offset: $offset, limit: $limit, lastKey: $lastKey, questionSlug: $questionSlug) {
    lastKey
    hasNext
    submissions {
      id
      title
      titleSlug
      statusDisplay
      lang
      runtime
      memory
      timestamp
      url
      isPending
    }
  }
}
"""

PUBLIC_RECENT_QUERY = """
query recentSubmissions($username: String!) {
  recentSubmissionList(username: $username, limit: 20) {
    id
    title
    titleSlug
    timestamp
    statusDisplay
    lang
    memory
    runtime
  }
}
"""

SUBMISSION_DETAILS_QUERY = """
query submissionDetails($submissionId: Int!) {
  submissionDetails(submissionId: $submissionId) {
    runtime
    runtimeDisplay
    runtimePercentile
    memory
    memoryDisplay
    memoryPercentile
    code
    timestamp
    statusCode
    lang { name verboseName }
    question { questionId questionFrontendId title titleSlug }
    totalCorrect
    totalTestcases
    runtimeError
    compileError
    lastTestcase
  }
}
"""


def normalize_status_code(status_display: Optional[str]) -> str:
    s = (status_display or "").strip().lower()
    return STATUS_CODE_MAP.get(s, "OTHER")


def _parse_runtime_ms(runtime_str: Optional[str]) -> Optional[int]:
    if not runtime_str:
        return None
    m = re.search(r"(\d+)\s*ms", str(runtime_str).lower())
    return int(m.group(1)) if m else None


def _parse_memory_mb(memory_str: Optional[str]) -> Optional[float]:
    if not memory_str:
        return None
    s = str(memory_str).lower()
    m = re.search(r"([\d.]+)\s*mb", s)
    if m:
        return float(m.group(1))
    m_kb = re.search(r"([\d.]+)\s*kb", s)
    if m_kb:
        return round(float(m_kb.group(1)) / 1024.0, 3)
    return None


def _parse_timestamp(ts_raw: Any) -> datetime:
    try:
        return datetime.fromtimestamp(int(ts_raw), tz=timezone.utc)
    except (ValueError, TypeError):
        return datetime.now(timezone.utc)


def _post_submission_page(
    offset: int,
    limit: int,
    last_key: Optional[str],
    cookies: Dict[str, str],
    headers: Dict[str, str],
    retries: int = 3,
) -> Tuple[Optional[Dict[str, Any]], Optional[str]]:
    for attempt in range(retries):
        try:
            resp = requests.post(
                LEETCODE_GRAPHQL_URL,
                json={
                    "query": SUBMISSION_LIST_QUERY,
                    "variables": {
                        "offset": offset,
                        "limit": limit,
                        "lastKey": last_key,
                        "questionSlug": None,
                    },
                },
                headers=headers,
                cookies=cookies,
                timeout=15,
            )
            if resp.status_code == 200:
                payload = resp.json()
                sub_list = (payload.get("data") or {}).get("submissionList")
                if sub_list is None:
                    return None, "LeetCode returned empty submissionList (invalid/expired LEETCODE_SESSION)."
                return sub_list, None
            if resp.status_code in (429, 500, 502, 503, 504):
                logger.warning("submissionList HTTP %s at offset=%d (attempt %d/%d)", resp.status_code, offset, attempt + 1, retries)
            else:
                return None, f"LeetCode returned HTTP {resp.status_code}."
        except requests.RequestException as exc:
            logger.warning("submissionList error at offset=%d (attempt %d/%d): %s", offset, attempt + 1, retries, exc)
        if attempt < retries - 1:
            time.sleep(0.5 * (2 ** attempt))
    return None, "Exceeded max retries contacting LeetCode submissionList."


def _upsert_submissions_batch(
    user: User,
    raw_submissions: List[Dict[str, Any]],
    slug_to_qid: Dict[str, int],
    session: Session,
) -> Tuple[int, int]:
    """Deduplicates by (user_id, leetcode_submission_id) and returns (inserted_count, skipped_dup_count)."""
    if not raw_submissions:
        return 0, 0

    rows = []
    ac_qids = set()
    now = datetime.now(timezone.utc)
    seen_in_batch = set()

    for item in raw_submissions:
        sub_id_raw = item.get("id")
        if not sub_id_raw or not str(sub_id_raw).isdigit():
            continue
        sub_id = int(sub_id_raw)
        if sub_id in seen_in_batch:
            continue
        seen_in_batch.add(sub_id)

        slug = (item.get("titleSlug") or "").strip()
        status_display = (item.get("statusDisplay") or "Unknown").strip()
        status_code = normalize_status_code(status_display)
        qid = slug_to_qid.get(slug)

        if status_code == "AC" and qid:
            ac_qids.add((qid, _parse_timestamp(item.get("timestamp"))))

        rows.append(
            {
                "id": uuid.uuid4(),
                "user_id": user.id,
                "leetcode_submission_id": sub_id,
                "frontend_question_id": qid,
                "title": (item.get("title") or slug or f"Problem {qid or ''}")[:255],
                "title_slug": slug[:255],
                "status_display": status_display[:64],
                "status_code": status_code,
                "lang": (item.get("lang") or "")[:40] or None,
                "runtime_display": (item.get("runtime") or "")[:40] or None,
                "runtime_ms": _parse_runtime_ms(item.get("runtime")),
                "memory_display": (item.get("memory") or "")[:40] or None,
                "memory_mb": _parse_memory_mb(item.get("memory")),
                "submitted_at": _parse_timestamp(item.get("timestamp")),
                "code_fetch_status": "PENDING",
                "analysis_status": "PENDING",
                "created_at": now,
            }
        )

    if not rows:
        return 0, 0

    stmt = (
        pg_insert(LeetCodeSubmission)
        .values(rows)
        .on_conflict_do_nothing(index_elements=["user_id", "leetcode_submission_id"])
        .returning(LeetCodeSubmission.leetcode_submission_id)
    )
    inserted_ids = session.execute(stmt).scalars().all()
    inserted_count = len(inserted_ids)
    skipped_count = len(rows) - inserted_count

    if ac_qids:
        sp_rows = [
            {
                "id": uuid.uuid4(),
                "user_id": user.id,
                "frontend_question_id": qid,
                "solved_at": solved_dt,
                "synced_at": now,
                "source": "LEETCODE_SUBMISSION_SYNC",
            }
            for qid, solved_dt in ac_qids
        ]
        sp_stmt = (
            pg_insert(UserSolvedProblem)
            .values(sp_rows)
            .on_conflict_do_nothing(index_elements=["user_id", "frontend_question_id"])
        )
        session.execute(sp_stmt)

    return inserted_count, skipped_count


def ingest_leetcode_submissions(
    user: User,
    session: Session,
    leetcode_session: Optional[str] = None,
    csrf_token: Optional[str] = None,
    resume_job_id: Optional[str] = None,
    max_pages: int = 100,
    page_size: int = 20,
) -> Dict[str, Any]:
    """
    Phase 1: Complete LeetCode submission ingestion (AC, WA, TLE, MLE, RE, CE, etc.).
    - With LEETCODE_SESSION: paginates all available submissions with checkpoints & resume support.
    - Without LEETCODE_SESSION: falls back to public recentSubmissionList (latest 20).
    - Deduplicates atomically on (user_id, leetcode_submission_id).
    """
    slug_to_qid = {
        p.title_slug: int(p.frontend_question_id)
        for p in session.query(Problem.title_slug, Problem.frontend_question_id).all()
    }

    job: Optional[SyncJob] = None
    if resume_job_id:
        try:
            job = session.query(SyncJob).filter_by(id=uuid.UUID(resume_job_id), user_id=user.id).first()
        except ValueError:
            job = None

    if not job:
        job = SyncJob(
            user_id=user.id,
            job_type="FULL_SUBMISSIONS",
            status="RUNNING",
            cursor_offset=0,
            last_key=None,
            started_at=datetime.now(timezone.utc),
        )
        session.add(job)
        session.commit()
    else:
        job.status = "RUNNING"
        job.error_message = None
        session.commit()

    lc_cookie = (leetcode_session or "").strip()
    if not lc_cookie:
        if not user.leetcode_handle:
            job.status = "FAILED"
            job.error_message = "No LeetCode handle or LEETCODE_SESSION provided."
            session.commit()
            return {"status": "error", "message": job.error_message, "job_id": str(job.id)}

        # Public fallback: latest 20 submissions
        try:
            resp = requests.post(
                LEETCODE_GRAPHQL_URL,
                json={"query": PUBLIC_RECENT_QUERY, "variables": {"username": user.leetcode_handle}},
                headers=GRAPHQL_HEADERS,
                timeout=15,
            )
            subs = ((resp.json().get("data") or {}).get("recentSubmissionList") or []) if resp.status_code == 200 else []
            ins, skip_dup = _upsert_submissions_batch(user, subs, slug_to_qid, session)
            job.total_discovered += len(subs)
            job.total_inserted += ins
            job.total_skipped_dup += skip_dup
            job.pages_fetched += 1
            job.status = "COMPLETED"
            job.completed_at = datetime.now(timezone.utc)
            session.commit()
            coverage = get_ingestion_and_code_status(user, session)
            return {
                "status": "success",
                "mode": "public_recent",
                "job_id": str(job.id),
                "discovered": len(subs),
                "inserted": ins,
                "skipped_duplicates": skip_dup,
                "coverage": coverage,
            }
        except Exception as exc:
            job.status = "FAILED"
            job.error_message = str(exc)
            session.commit()
            return {"status": "error", "message": str(exc), "job_id": str(job.id)}

    # Authenticated paginated ingestion
    cookies = {"LEETCODE_SESSION": lc_cookie}
    headers = dict(GRAPHQL_HEADERS)
    if csrf_token and csrf_token.strip():
        cookies["csrftoken"] = csrf_token.strip()
        headers["x-csrftoken"] = csrf_token.strip()

    offset = job.cursor_offset
    last_key = job.last_key
    pages_this_run = 0
    stop_early_on_known = False

    while pages_this_run < max_pages:
        sub_list, err = _post_submission_page(offset, page_size, last_key, cookies, headers)
        if err:
            job.status = "PAUSED" if job.pages_fetched > 0 else "FAILED"
            job.error_message = err
            session.commit()
            return {
                "status": "partial" if job.pages_fetched > 0 else "error",
                "message": err,
                "job_id": str(job.id),
                "resumable": True,
                "cursor_offset": job.cursor_offset,
                "discovered": job.total_discovered,
                "inserted": job.total_inserted,
                "skipped_duplicates": job.total_skipped_dup,
                "coverage": get_ingestion_and_code_status(user, session),
            }

        subs = sub_list.get("submissions") or []
        if not subs:
            break

        ins, skip_dup = _upsert_submissions_batch(user, subs, slug_to_qid, session)
        job.total_discovered += len(subs)
        job.total_inserted += ins
        job.total_skipped_dup += skip_dup
        job.pages_fetched += 1
        pages_this_run += 1

        has_next = bool(sub_list.get("hasNext"))
        last_key = sub_list.get("lastKey")
        offset += len(subs)
        job.cursor_offset = offset
        job.last_key = last_key
        session.commit()

        # Only stop early on duplicate page if a prior COMPLETED full ingestion exists
        if not resume_job_id and skip_dup == len(subs) and job.pages_fetched >= 2:
            prior_completed = (
                session.query(SyncJob)
                .filter(
                    SyncJob.user_id == user.id,
                    SyncJob.job_type == "FULL_SUBMISSIONS",
                    SyncJob.status == "COMPLETED",
                    SyncJob.id != job.id,
                )
                .first()
            )
            if prior_completed:
                stop_early_on_known = True
                break

        if not has_next:
            break
        time.sleep(0.2)

    if pages_this_run >= max_pages and not stop_early_on_known:
        job.status = "PAUSED"
    else:
        job.status = "COMPLETED"
        job.completed_at = datetime.now(timezone.utc)
    session.commit()

    return {
        "status": "success" if job.status == "COMPLETED" else "partial",
        "mode": "authenticated_full",
        "job_id": str(job.id),
        "job_status": job.status,
        "resumable": job.status == "PAUSED",
        "cursor_offset": job.cursor_offset,
        "discovered": job.total_discovered,
        "inserted": job.total_inserted,
        "skipped_duplicates": job.total_skipped_dup,
        "pages_fetched": job.pages_fetched,
        "coverage": get_ingestion_and_code_status(user, session),
    }


async def _fetch_single_submission_detail(
    client: httpx.AsyncClient,
    sem: asyncio.Semaphore,
    lc_sub_id: int,
    cookies: Dict[str, str],
    headers: Dict[str, str],
) -> Tuple[int, Optional[Dict[str, Any]], Optional[str]]:
    async with sem:
        for attempt in range(3):
            try:
                resp = await client.post(
                    LEETCODE_GRAPHQL_URL,
                    json={"query": SUBMISSION_DETAILS_QUERY, "variables": {"submissionId": lc_sub_id}},
                    headers=headers,
                    cookies=cookies,
                    timeout=15.0,
                )
                if resp.status_code == 200:
                    detail = (resp.json().get("data") or {}).get("submissionDetails")
                    if detail is None:
                        return lc_sub_id, None, "Empty submissionDetails (session invalid or submission unavailable)."
                    return lc_sub_id, detail, None
                if resp.status_code not in (429, 500, 502, 503, 504):
                    return lc_sub_id, None, f"HTTP {resp.status_code}"
            except httpx.HTTPError as exc:
                if attempt == 2:
                    return lc_sub_id, None, str(exc)
            await asyncio.sleep(0.4 * (2 ** attempt))
        return lc_sub_id, None, "Max retries exceeded"


async def retrieve_submission_codes_async(
    user: User,
    session: Session,
    leetcode_session: str,
    csrf_token: Optional[str] = None,
    batch_limit: int = 40,
    include_failed: bool = True,
    concurrency: int = 4,
) -> Dict[str, Any]:
    """
    Phase 2: Asynchronously retrieves source code & execution details for pending/failed
    submissions and stores code separately in `submission_code_records`.
    """
    lc_cookie = (leetcode_session or "").strip()
    if not lc_cookie:
        return {"status": "error", "message": "LEETCODE_SESSION cookie is required to retrieve submission source code."}

    target_statuses = ["PENDING", "FAILED"] if include_failed else ["PENDING"]
    q = (
        session.query(LeetCodeSubmission)
        .outerjoin(SubmissionCodeRecord, SubmissionCodeRecord.submission_id == LeetCodeSubmission.id)
        .filter(
            LeetCodeSubmission.user_id == user.id,
            LeetCodeSubmission.code_fetch_status.in_(target_statuses),
            # Cap automatic retries at 3 attempts for permanently inaccessible submissions
            (SubmissionCodeRecord.id.is_(None)) | (SubmissionCodeRecord.attempts_count < 3),
        )
        .order_by(LeetCodeSubmission.submitted_at.desc())
        .limit(batch_limit)
    )
    pending_subs = q.all()

    if not pending_subs:
        return {
            "status": "success",
            "processed": 0,
            "succeeded": 0,
            "failed": 0,
            "coverage": get_ingestion_and_code_status(user, session),
        }

    cookies = {"LEETCODE_SESSION": lc_cookie}
    headers = dict(GRAPHQL_HEADERS)
    if csrf_token and csrf_token.strip():
        cookies["csrftoken"] = csrf_token.strip()
        headers["x-csrftoken"] = csrf_token.strip()

    sem = asyncio.Semaphore(max(1, min(8, concurrency)))
    async with httpx.AsyncClient() as client:
        tasks = [
            _fetch_single_submission_detail(client, sem, int(sub.leetcode_submission_id), cookies, headers)
            for sub in pending_subs
        ]
        results = await asyncio.gather(*tasks)

    sub_by_lc_id = {int(s.leetcode_submission_id): s for s in pending_subs}
    succeeded = 0
    failed = 0
    now = datetime.now(timezone.utc)

    for lc_sub_id, detail, err in results:
        sub_obj = sub_by_lc_id[lc_sub_id]
        existing_rec = session.query(SubmissionCodeRecord).filter_by(submission_id=sub_obj.id).first()

        if detail and detail.get("code") is not None:
            sub_obj.code_fetch_status = "SUCCESS"
            if existing_rec:
                existing_rec.source_code = detail.get("code")
                existing_rec.runtime_percentile = detail.get("runtimePercentile")
                existing_rec.memory_percentile = detail.get("memoryPercentile")
                existing_rec.total_correct = detail.get("totalCorrect")
                existing_rec.total_testcases = detail.get("totalTestcases")
                existing_rec.runtime_error = detail.get("runtimeError")
                existing_rec.compile_error = detail.get("compileError")
                existing_rec.last_testcase = detail.get("lastTestcase")
                existing_rec.retrieval_status = "SUCCESS"
                existing_rec.error_message = None
                existing_rec.attempts_count += 1
                existing_rec.retrieved_at = now
            else:
                session.add(
                    SubmissionCodeRecord(
                        submission_id=sub_obj.id,
                        user_id=user.id,
                        source_code=detail.get("code"),
                        runtime_percentile=detail.get("runtimePercentile"),
                        memory_percentile=detail.get("memoryPercentile"),
                        total_correct=detail.get("totalCorrect"),
                        total_testcases=detail.get("totalTestcases"),
                        runtime_error=detail.get("runtimeError"),
                        compile_error=detail.get("compileError"),
                        last_testcase=detail.get("lastTestcase"),
                        retrieval_status="SUCCESS",
                        attempts_count=1,
                        retrieved_at=now,
                    )
                )
            succeeded += 1
        else:
            sub_obj.code_fetch_status = "FAILED"
            if existing_rec:
                existing_rec.retrieval_status = "FAILED"
                existing_rec.error_message = err or "Unknown retrieval error"
                existing_rec.attempts_count += 1
                existing_rec.retrieved_at = now
            else:
                session.add(
                    SubmissionCodeRecord(
                        submission_id=sub_obj.id,
                        user_id=user.id,
                        retrieval_status="FAILED",
                        error_message=err or "Unknown retrieval error",
                        attempts_count=1,
                        retrieved_at=now,
                    )
                )
            failed += 1

    session.commit()
    return {
        "status": "success",
        "processed": len(results),
        "succeeded": succeeded,
        "failed": failed,
        "coverage": get_ingestion_and_code_status(user, session),
    }


async def retrieve_all_pending_codes_async(
    user: User,
    session: Session,
    leetcode_session: str,
    csrf_token: Optional[str] = None,
    batch_size: int = 40,
    max_batches: int = 100,
    concurrency: int = 4,
) -> Dict[str, Any]:
    """
    Loops through the entire pending/retryable code retrieval queue in rate-limited async batches
    until all accessible submissions are retrieved or max_batches is reached.
    """
    total_processed = 0
    total_succeeded = 0
    total_failed = 0

    for _ in range(max_batches):
        res = await retrieve_submission_codes_async(
            user=user,
            session=session,
            leetcode_session=leetcode_session,
            csrf_token=csrf_token,
            batch_limit=batch_size,
            include_failed=True,
            concurrency=concurrency,
        )
        if res.get("status") == "error" or res.get("processed", 0) == 0:
            break
        total_processed += res["processed"]
        total_succeeded += res["succeeded"]
        total_failed += res["failed"]
        # Stop if an entire batch failed (e.g. session cookie expired mid-run)
        if res["succeeded"] == 0 and res["failed"] == res["processed"]:
            break
        await asyncio.sleep(0.35)

    return {
        "status": "success",
        "processed": total_processed,
        "succeeded": total_succeeded,
        "failed": total_failed,
        "coverage": get_ingestion_and_code_status(user, session),
    }


def get_ingestion_and_code_status(user: User, session: Session) -> Dict[str, Any]:
    """Returns import coverage, submission status breakdown, code retrieval stats, and latest sync job."""
    total_submissions = session.query(LeetCodeSubmission).filter_by(user_id=user.id).count()

    status_rows = (
        session.query(LeetCodeSubmission.status_code, func.count(LeetCodeSubmission.id))
        .filter_by(user_id=user.id)
        .group_by(LeetCodeSubmission.status_code)
        .all()
    )
    status_breakdown = {code: int(cnt) for code, cnt in status_rows}

    code_rows = (
        session.query(LeetCodeSubmission.code_fetch_status, func.count(LeetCodeSubmission.id))
        .filter_by(user_id=user.id)
        .group_by(LeetCodeSubmission.code_fetch_status)
        .all()
    )
    code_breakdown = {st: int(cnt) for st, cnt in code_rows}
    analysis_rows = (
        session.query(LeetCodeSubmission.analysis_status, func.count(LeetCodeSubmission.id))
        .filter_by(user_id=user.id)
        .group_by(LeetCodeSubmission.analysis_status)
        .all()
    )
    analysis_breakdown = {st: int(cnt) for st, cnt in analysis_rows}
    failed_code_rows = (
        session.query(SubmissionCodeRecord.attempts_count)
        .join(LeetCodeSubmission, SubmissionCodeRecord.submission_id == LeetCodeSubmission.id)
        .filter(
            LeetCodeSubmission.user_id == user.id,
            LeetCodeSubmission.code_fetch_status == "FAILED",
        )
        .all()
    )
    inaccessible_count = sum(1 for (attempts,) in failed_code_rows if attempts >= 3)
    retryable_failed_count = len(failed_code_rows) - inaccessible_count

    distinct_attempted = (
        session.query(LeetCodeSubmission.title_slug)
        .filter_by(user_id=user.id)
        .distinct()
        .count()
    )
    distinct_ac = (
        session.query(LeetCodeSubmission.title_slug)
        .filter_by(user_id=user.id, status_code="AC")
        .distinct()
        .count()
    )
    lc_reported = int(user.total_solved or 0)
    coverage_pct = round(min(100.0, (distinct_ac / lc_reported) * 100.0), 1) if lc_reported > 0 else 0.0

    latest_job = (
        session.query(SyncJob)
        .filter_by(user_id=user.id)
        .order_by(SyncJob.started_at.desc())
        .first()
    )

    return {
        "total_submissions_stored": total_submissions,
        "status_breakdown": status_breakdown,
        "distinct_problems_attempted": distinct_attempted,
        "distinct_ac_problems": distinct_ac,
        "leetcode_reported_solved": lc_reported,
        "import_coverage_percentage": coverage_pct,
        "code_retrieval": {
            "pending": code_breakdown.get("PENDING", 0),
            "success": code_breakdown.get("SUCCESS", 0),
            "failed": code_breakdown.get("FAILED", 0),
            "retryable_failed": retryable_failed_count,
            "inaccessible": inaccessible_count,
            "coverage_percentage": round(
                code_breakdown.get("SUCCESS", 0) * 100.0 / total_submissions,
                1,
            ) if total_submissions else 0.0,
        },
        "analysis": {
            "pending": analysis_breakdown.get("PENDING", 0),
            "done": analysis_breakdown.get("DONE", 0),
            "skipped": analysis_breakdown.get("SKIPPED", 0),
            "coverage_percentage": round(
                analysis_breakdown.get("DONE", 0) * 100.0 / code_breakdown.get("SUCCESS", 1),
                1,
            ) if code_breakdown.get("SUCCESS", 0) else 0.0,
        },
        "latest_sync_job": (
            {
                "job_id": str(latest_job.id),
                "status": latest_job.status,
                "cursor_offset": latest_job.cursor_offset,
                "pages_fetched": latest_job.pages_fetched,
                "total_discovered": latest_job.total_discovered,
                "total_inserted": latest_job.total_inserted,
                "total_skipped_dup": latest_job.total_skipped_dup,
                "resumable": latest_job.status in ("PAUSED", "FAILED"),
                "error_message": latest_job.error_message,
                "started_at": latest_job.started_at.isoformat() if latest_job.started_at else None,
                "completed_at": latest_job.completed_at.isoformat() if latest_job.completed_at else None,
            }
            if latest_job
            else None
        ),
    }
