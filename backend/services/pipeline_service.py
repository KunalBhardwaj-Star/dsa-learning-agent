import asyncio
import logging
import threading
import uuid
from datetime import datetime, timezone
from typing import Optional

from backend.db.database import SessionLocal
from backend.db.models import SyncJob, User
from backend.services.code_analysis_service import run_pending_code_analysis
from backend.services.leetcode_sync import sync_leetcode_activity
from backend.services.revision_service import sync_revision_schedule
from backend.services.submission_ingestion_service import (
    ingest_leetcode_submissions,
    retrieve_all_pending_codes_async,
)

logger = logging.getLogger("PipelineService")


def run_full_pipeline_sync(
    user_id: uuid.UUID,
    leetcode_session: Optional[str] = None,
    csrf_token: Optional[str] = None,
    resume_job_id: Optional[str] = None,
    max_pages: int = 500,
) -> dict:
    """
    Executes the complete automated pipeline in order:
      1. Ingest all available LeetCode submissions (paginated, checkpointed, deduplicated)
      2. Fetch source code asynchronously for all accessible pending submissions
      3. Run AI/AST code analysis on retrieved code (storing line-level evidence)
      4. Refresh revision schedules & user learning profile / LeetCode stats
    """
    db = SessionLocal()
    pipeline_job = SyncJob(
        user_id=user_id,
        job_type="AUTO_PIPELINE",
        status="RUNNING",
        started_at=datetime.now(timezone.utc),
    )
    db.add(pipeline_job)
    db.commit()

    try:
        user = db.query(User).filter_by(id=user_id).first()
        if not user:
            pipeline_job.status = "FAILED"
            pipeline_job.error_message = "User not found."
            db.commit()
            return {"status": "error", "message": "User not found."}

        # Step 1: Full Submission Ingestion
        logger.info("Pipeline Step 1 (Ingestion) starting for user=%s", user.username)
        ingest_res = ingest_leetcode_submissions(
            user=user,
            session=db,
            leetcode_session=leetcode_session,
            csrf_token=csrf_token,
            resume_job_id=resume_job_id,
            max_pages=max_pages,
        )
        pipeline_job.total_discovered = ingest_res.get("discovered", 0)
        pipeline_job.total_inserted = ingest_res.get("inserted", 0)
        pipeline_job.total_skipped_dup = ingest_res.get("skipped_duplicates", 0)
        pipeline_job.pages_fetched = ingest_res.get("pages_fetched", 0)
        db.commit()

        # Step 2: Async Source Code Retrieval (when LEETCODE_SESSION is supplied)
        code_res = {"processed": 0, "succeeded": 0, "failed": 0}
        if leetcode_session and leetcode_session.strip():
            logger.info("Pipeline Step 2 (Code Fetch) starting for user=%s", user.username)
            code_res = asyncio.run(
                retrieve_all_pending_codes_async(
                    user=user,
                    session=db,
                    leetcode_session=leetcode_session,
                    csrf_token=csrf_token,
                )
            )

        # Step 3: AI Code Analysis on all retrieved code
        logger.info("Pipeline Step 3 (AI Analysis) starting for user=%s", user.username)
        analysis_res = run_pending_code_analysis(
            user=user,
            session=db,
            batch_limit=200,
            force=False,
            process_all=True,
        )

        # Step 4: Refresh Revision Schedule & LeetCode Profile Skills
        logger.info("Pipeline Step 4 (Revisions & Profile) starting for user=%s", user.username)
        rev_res = sync_revision_schedule(user=user, session=db)
        if user.leetcode_handle:
            try:
                sync_leetcode_activity(username_or_id=user.id, session=db)
            except Exception as lc_exc:
                logger.warning("Profile refresh during pipeline skipped: %s", lc_exc)

        pipeline_job.status = "PAUSED" if ingest_res.get("resumable") else "COMPLETED"
        pipeline_job.completed_at = datetime.now(timezone.utc)
        if ingest_res.get("status") in ("partial", "error") and ingest_res.get("message"):
            pipeline_job.error_message = str(ingest_res["message"])[:500]
        db.commit()

        return {
            "status": "success" if pipeline_job.status == "COMPLETED" else "partial",
            "pipeline_job_id": str(pipeline_job.id),
            "ingestion": ingest_res,
            "code_retrieval": code_res,
            "analysis": analysis_res,
            "revisions": {"created": rev_res.get("created", 0), "updated": rev_res.get("updated", 0)},
        }
    except Exception as exc:
        logger.exception("Automated pipeline failed for user_id=%s", user_id)
        pipeline_job.status = "FAILED"
        pipeline_job.error_message = "Pipeline execution failed; check server logs."
        db.commit()
        return {"status": "error", "message": str(exc), "pipeline_job_id": str(pipeline_job.id)}
    finally:
        db.close()


def trigger_full_pipeline_background(
    user_id: uuid.UUID,
    leetcode_session: Optional[str] = None,
    csrf_token: Optional[str] = None,
    resume_job_id: Optional[str] = None,
    max_pages: int = 500,
) -> str:
    """Spawns the automated 4-stage pipeline in a daemon background thread if not already running for this user."""
    db = SessionLocal()
    try:
        active = (
            db.query(SyncJob)
            .filter_by(user_id=user_id, job_type="AUTO_PIPELINE", status="RUNNING")
            .first()
        )
        if active:
            return f"already_running:{active.id}"
    finally:
        db.close()

    t = threading.Thread(
        target=run_full_pipeline_sync,
        args=(user_id, leetcode_session, csrf_token, resume_job_id, max_pages),
        daemon=True,
    )
    t.start()
    return "started"
