import os
import sys
import uuid
import logging
from contextlib import asynccontextmanager
from typing import Optional, Dict, Any, List

from fastapi import FastAPI, HTTPException, Query, WebSocket, WebSocketDisconnect, Depends, Header, Body, BackgroundTasks
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from sqlalchemy.orm import Session
import jwt

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from backend.db.database import (
    get_db,
    SessionLocal,
    engine,
    ACTIVE_DATABASE_URL,
    verify_database_connection,
    ensure_schema_columns,
)
from backend.db.models import (
    Base,
    User,
    Problem,
    Topic,
    ProblemTopic,
    UserSkill,
    Attempt,
    MockInterview,
    MockInterviewTranscript,
    DifficultyLevel,
    UserSolvedProblem,
    InterviewStatus,
    LeetCodeSubmission,
    SubmissionCodeRecord,
    SyncJob,
    CodeAnalysisFinding,
    RevisionSchedule,
)
from backend.services.auth_service import (
    register_user,
    verify_user_otp,
    login_user,
    SECRET_KEY,
    ALGORITHM,
)
from backend.services.recommendation_service import (
    recommend_next_problem,
    get_user_context_vector,
    evaluate_bandit_policies,
)
from backend.services.attempt_service import record_problem_attempt
from backend.services.leetcode_account_service import (
    disconnect_leetcode_account,
    get_leetcode_connection_status,
    get_saved_leetcode_credentials,
    save_leetcode_connection,
)
from backend.services.leetcode_sync import (
    sync_leetcode_activity,
    sync_leetcode_catalog,
    import_solved_problems,
    sync_full_solved_with_session,
)
from backend.services.submission_ingestion_service import (
    ingest_leetcode_submissions,
    retrieve_submission_codes_async,
    retrieve_all_pending_codes_async,
    get_ingestion_and_code_status,
)
from backend.services.code_analysis_service import (
    run_pending_code_analysis,
    get_code_analysis_summary,
)
from backend.services.learning_profile_service import build_learning_profile
from backend.services.revision_service import (
    sync_revision_schedule,
    get_due_revisions,
    record_revision_outcome,
)
from backend.services.pipeline_service import trigger_full_pipeline_background
from backend.services.mock_interview_service import (
    create_mock_interview,
    generate_socratic_response,
    complete_mock_interview,
    run_interview_code,
)
from backend.services.roadmap_service import generate_personalized_roadmap
from backend.services.scheduler import start_scheduler, stop_scheduler

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("MainApp")


@asynccontextmanager
async def lifespan(app: FastAPI):
    verify_database_connection()
    logger.info(f"Initializing database tables on startup. Active DATABASE_URL: {ACTIVE_DATABASE_URL}")
    Base.metadata.create_all(bind=engine)
    ensure_schema_columns()

    db = SessionLocal()
    try:
        topic_count = db.query(Topic).count()
        if topic_count == 0:
            logger.info("Database taxonomy empty. Initializing DB schema and seeding LeetCode catalog...")
            from backend.db.seed_db import init_and_seed_db
            init_and_seed_db()
    except Exception as e:
        logger.error(f"Startup init check error: {e}")
    finally:
        db.close()

    start_scheduler(interval_minutes=15)
    yield
    stop_scheduler()


app = FastAPI(
    title="DSA Learning Agent API",
    description="Production-Ready Adaptive DSA Platform with Dynamic Database Context, LinUCB/Thompson Bandits & AI Interview Studio",
    version="3.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ------------------------------------------------------------------
# Request / Response Schemas
# ------------------------------------------------------------------

class LiveSolvedQuestion(BaseModel):
    question_id: str
    title_slug: Optional[str] = None
    title: Optional[str] = None
    difficulty: Optional[str] = None


class LiveRecommendationRequest(BaseModel):
    solved_questions: List[LiveSolvedQuestion]


class RegisterRequest(BaseModel):
    email: str
    username: str
    password: str


class VerifyOTPRequest(BaseModel):
    email: str
    otp_code: str


class LoginRequest(BaseModel):
    identifier: str
    password: str


class UpdateProfileRequest(BaseModel):
    leetcode_handle: Optional[str] = None
    preferred_language: Optional[str] = None


class RecommendationFeedbackRequest(BaseModel):
    user_id: Optional[str] = None
    frontend_question_id: int
    action: str  # 'solve', 'mark_solved', 'mark_failed', 'skip', 'not_attempted'
    time_spent_seconds: Optional[int] = 900
    submission_count: Optional[int] = 1
    hints_used: Optional[int] = 0


class StartInterviewRequest(BaseModel):
    interview_type: Optional[str] = "DSA"
    role: Optional[str] = "Software Engineer"
    difficulty: Optional[str] = "Medium"
    duration_minutes: Optional[int] = 45
    target_topics: Optional[List[str]] = None


class RunInterviewCodeRequest(BaseModel):
    language: str = "Python"
    code: str
    custom_input: Optional[str] = None


class InterviewChatRequest(BaseModel):
    message: Optional[str] = ""
    hint_requested: Optional[str] = None
    code: Optional[str] = None
    language: Optional[str] = None


class ImportSolvedRequest(BaseModel):
    problems: List[str]


class FullSessionSyncRequest(BaseModel):
    leetcode_session: Optional[str] = None
    csrf_token: Optional[str] = None


class LeetCodeConnectionRequest(BaseModel):
    leetcode_session: str
    csrf_token: Optional[str] = None
    validate_session: Optional[bool] = True


class SubmissionIngestRequest(BaseModel):
    leetcode_session: Optional[str] = None
    csrf_token: Optional[str] = None
    resume_job_id: Optional[str] = None
    max_pages: Optional[int] = 500
    background: Optional[bool] = False
    auto_pipeline: Optional[bool] = False


class CodeRetrievalRequest(BaseModel):
    leetcode_session: Optional[str] = None
    csrf_token: Optional[str] = None
    batch_limit: Optional[int] = 40
    include_failed: Optional[bool] = True
    fetch_all: Optional[bool] = False


class CodeAnalysisRequest(BaseModel):
    batch_limit: Optional[int] = 200
    force: Optional[bool] = False
    process_all: Optional[bool] = True


class RevisionOutcomeRequest(BaseModel):
    frontend_question_id: int
    recall_quality: int = 4
    time_spent_seconds: Optional[int] = 600


# ------------------------------------------------------------------
# Auth Dependency & User Resolver
# ------------------------------------------------------------------

def get_current_user(
    authorization: Optional[str] = Header(None),
    db: Session = Depends(get_db),
) -> User:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(
            status_code=401,
            detail="Authentication credentials required.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    token = authorization[len("Bearer "):].strip()
    if not token:
        raise HTTPException(
            status_code=401,
            detail="Authentication token is missing.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        user_id = payload.get("sub")
        if not user_id:
            raise ValueError("Token has no subject.")
        user_uuid = uuid.UUID(str(user_id))
    except Exception:
        raise HTTPException(
            status_code=401,
            detail="Invalid or expired authentication token.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    user = db.query(User).filter_by(id=user_uuid).first()
    if user is None:
        raise HTTPException(
            status_code=401,
            detail="Authenticated user not found.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    return user


def resolve_user_flexible(identifier: str, db: Session) -> User:
    """Strictly resolves target user by UUID, leetcode_handle, username, or email."""
    user = None
    try:
        uid = uuid.UUID(identifier)
        user = db.query(User).filter_by(id=uid).first()
    except Exception:
        user = (
            db.query(User)
            .filter(
                (User.leetcode_handle == identifier)
                | (User.username == identifier)
                | (User.email == identifier.lower())
            )
            .first()
        )

    if not user:
        raise HTTPException(
            status_code=404,
            detail=f"User identifier '{identifier}' could not be resolved.",
        )

    return user


def _compute_solved_stats(target_user: User, db: Session) -> Dict[str, Any]:
    usp_rows = db.query(UserSolvedProblem).filter_by(user_id=target_user.id).all()
    usp_qids = {int(r.frontend_question_id) for r in usp_rows}
    leetcode_qids = {
        int(r.frontend_question_id)
        for r in usp_rows
        if r.source in ("LEETCODE_SESSION_SYNC", "LEETCODE_SYNC", "MANUAL_IMPORT")
    }
    lc_ac_qids = {
        int(qid)
        for (qid,) in db.query(LeetCodeSubmission.frontend_question_id)
        .filter(
            LeetCodeSubmission.user_id == target_user.id,
            LeetCodeSubmission.status_code == "AC",
            LeetCodeSubmission.frontend_question_id.isnot(None),
        )
        .all()
    }
    leetcode_qids.update(lc_ac_qids)
    att_qids = {
        int(qid)
        for (qid,) in db.query(Attempt.frontend_question_id).filter_by(user_id=target_user.id, success=True).all()
    }
    solved_qids = usp_qids | lc_ac_qids | att_qids
    platform_only_qids = solved_qids - leetcode_qids

    if solved_qids:
        solved_problems = db.query(Problem).filter(Problem.frontend_question_id.in_(solved_qids)).all()
        platform_total = len(solved_problems)
        platform_easy = sum(1 for p in solved_problems if p.difficulty == DifficultyLevel.EASY)
        platform_medium = sum(1 for p in solved_problems if p.difficulty == DifficultyLevel.MEDIUM)
        platform_hard = sum(1 for p in solved_problems if p.difficulty == DifficultyLevel.HARD)
    else:
        platform_total = platform_easy = platform_medium = platform_hard = 0

    has_lc = bool(target_user.leetcode_handle and (target_user.total_solved or 0) > 0)
    return {
        "solved_qids": solved_qids,
        "leetcode_qids": leetcode_qids,
        "platform_only_qids": platform_only_qids,
        "platform_solved_count": platform_total,
        "platform_only_solved_count": len(platform_only_qids),
        "total_solved": int(target_user.total_solved) if has_lc else max(platform_total, target_user.total_solved or 0),
        "easy_solved": int(target_user.easy_solved) if has_lc else max(platform_easy, target_user.easy_solved or 0),
        "medium_solved": int(target_user.medium_solved) if has_lc else max(platform_medium, target_user.medium_solved or 0),
        "hard_solved": int(target_user.hard_solved) if has_lc else max(platform_hard, target_user.hard_solved or 0),
    }


# ------------------------------------------------------------------
# Endpoints
# ------------------------------------------------------------------

@app.get("/health")
@app.get("/api/v1/health")
def health_check(db: Session = Depends(get_db)):
    try:
        user_count = db.query(User).count()
        problem_count = db.query(Problem).count()
        topic_links = db.query(ProblemTopic).count()
        db_status = f"healthy (registered_users: {user_count}, problems: {problem_count}, topic_links: {topic_links})"
    except Exception as e:
        db_status = f"unhealthy: {e}"

    return {"status": "ok", "database": db_status}


# --- AUTHENTICATION & ONBOARDING APIs ---

@app.post("/auth/register")
@app.post("/api/v1/auth/register")
def register_endpoint(req: RegisterRequest, db: Session = Depends(get_db)):
    try:
        return register_user(email=req.email, username=req.username, password=req.password, db=db)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@app.post("/auth/verify-otp")
@app.post("/auth/verify-email")
@app.post("/api/v1/auth/verify-otp")
def verify_otp_endpoint(req: VerifyOTPRequest, db: Session = Depends(get_db)):
    try:
        return verify_user_otp(email=req.email, otp_code=req.otp_code, db=db)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


import time as _time
_LAST_CATALOG_SYNC_TS: float = _time.time()


def _background_catalog_sync_if_stale():
    """Refreshes LeetCode catalog in background if stale (> 1h)."""
    global _LAST_CATALOG_SYNC_TS
    now_ts = _time.time()
    if (now_ts - _LAST_CATALOG_SYNC_TS) <= 3600:
        return
    _LAST_CATALOG_SYNC_TS = now_ts
    db = SessionLocal()
    try:
        sync_leetcode_catalog(db)
    except Exception as exc:
        logger.warning(f"Background catalog sync failed: {exc}")
    finally:
        db.close()


@app.post("/auth/login")
@app.post("/api/v1/auth/login")
def login_endpoint(req: LoginRequest, background_tasks: BackgroundTasks, db: Session = Depends(get_db)):
    try:
        res = login_user(identifier=req.identifier, password=req.password, db=db)
        user_id_str = res.get("user", {}).get("id")
        if user_id_str and res.get("user", {}).get("leetcode_handle"):
            try:
                sync_leetcode_activity(username_or_id=uuid.UUID(user_id_str), session=db)
            except Exception as sync_exc:
                logger.warning(f"Immediate login LeetCode sync skipped for user={user_id_str}: {sync_exc}")
        background_tasks.add_task(_background_catalog_sync_if_stale)
        return res
    except ValueError as e:
        raise HTTPException(status_code=401, detail=str(e))


# --- USER PROFILE & ONBOARDING APIs ---

@app.get("/users/me")
@app.get("/api/v1/users/me")
def get_current_user_profile(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    skills = (
        db.query(Topic.name, UserSkill.skill_score)
        .join(UserSkill, Topic.id == UserSkill.topic_id)
        .filter(UserSkill.user_id == user.id)
        .all()
    )
    solved_stats = _compute_solved_stats(user, db)
    last_synced = getattr(user, "last_synced_at", None)

    return {
        "user_id": str(user.id),
        "tenant_id": str(user.tenant_id) if getattr(user, "tenant_id", None) else str(user.id),
        "email": user.email,
        "username": user.username,
        "is_email_verified": user.is_email_verified,
        "leetcode_handle": user.leetcode_handle,
        "preferred_language": user.preferred_language,
        "user_avatar": user.user_avatar or f"https://ui-avatars.com/api/?name={user.username or user.leetcode_handle}",
        "global_ranking": user.global_ranking,
        "total_solved": solved_stats["total_solved"],
        "easy_solved": solved_stats["easy_solved"],
        "medium_solved": solved_stats["medium_solved"],
        "hard_solved": solved_stats["hard_solved"],
        "platform_solved_count": solved_stats["platform_solved_count"],
        "platform_only_solved_count": solved_stats["platform_only_solved_count"],
        "contest_rating": user.contest_rating,
        "current_streak": getattr(user, "current_streak", 0) or 0,
        "total_active_days": getattr(user, "total_active_days", 0) or 0,
        "last_synced_at": last_synced.isoformat() if last_synced else None,
        "skills": {s[0]: round(s[1], 3) for s in skills},
    }


@app.put("/users/profile")
@app.put("/api/v1/users/profile")
def update_user_profile(req: UpdateProfileRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    sync_result = None
    if req.leetcode_handle is not None:
        handle_clean = req.leetcode_handle.strip()
        if handle_clean:
            existing_other = (
                db.query(User)
                .filter(User.leetcode_handle == handle_clean, User.id != user.id)
                .first()
            )
            if existing_other:
                raise HTTPException(status_code=400, detail="This LeetCode handle is already linked to another account.")
            user.leetcode_handle = handle_clean
            db.flush()
            sync_result = sync_leetcode_activity(username_or_id=user.id, session=db)
            if sync_result.get("status") == "error":
                raise HTTPException(status_code=400, detail=sync_result.get("message", "LeetCode sync failed."))
        else:
            user.leetcode_handle = None

    if req.preferred_language:
        user.preferred_language = req.preferred_language.strip()

    db.commit()
    return {
        "status": "updated",
        "leetcode_handle": user.leetcode_handle,
        "preferred_language": user.preferred_language,
        "total_solved": user.total_solved,
        "contest_rating": user.contest_rating,
        "current_streak": getattr(user, "current_streak", 0) or 0,
        "sync_result": sync_result,
    }


# --- PROBLEM BROWSER APIs ---

@app.get("/problems")
@app.get("/api/v1/problems")
def list_problems(
    topic: Optional[str] = Query(None),
    difficulty: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    status: Optional[str] = Query(None),  # 'solved' | 'leetcode_solved' | 'platform_solved' | 'unsolved' | None
    limit: int = Query(25, ge=1, le=100),
    offset: int = Query(0, ge=0),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    usp_rows = db.query(UserSolvedProblem).filter_by(user_id=user.id).all()
    source_by_qid: Dict[int, str] = {int(r.frontend_question_id): r.source for r in usp_rows}
    for (qid,) in (
        db.query(LeetCodeSubmission.frontend_question_id)
        .filter(
            LeetCodeSubmission.user_id == user.id,
            LeetCodeSubmission.status_code == "AC",
            LeetCodeSubmission.frontend_question_id.isnot(None),
        )
        .all()
    ):
        source_by_qid.setdefault(int(qid), "LEETCODE_SUBMISSION_AC")
    for (qid,) in db.query(Attempt.frontend_question_id).filter_by(user_id=user.id, success=True).all():
        source_by_qid.setdefault(int(qid), "PLATFORM_ATTEMPT")

    solved_qids = set(source_by_qid.keys())
    leetcode_qids = {
        qid for qid, src in source_by_qid.items()
        if src in ("LEETCODE_SESSION_SYNC", "LEETCODE_SYNC", "MANUAL_IMPORT", "LEETCODE_SUBMISSION_AC")
    }
    platform_only_qids = solved_qids - leetcode_qids

    q = db.query(Problem)
    if topic:
        q = (
            q.join(ProblemTopic, Problem.frontend_question_id == ProblemTopic.frontend_question_id)
            .join(Topic, ProblemTopic.topic_id == Topic.id)
            .filter(Topic.name.ilike(topic.strip()))
        )
    if difficulty:
        diff_clean = difficulty.strip().capitalize()
        if diff_clean in ("Easy", "Medium", "Hard"):
            q = q.filter(Problem.difficulty == DifficultyLevel(diff_clean))
    if search:
        term = f"%{search.strip()}%"
        q = q.filter(Problem.title.ilike(term) | Problem.title_slug.ilike(term))
    if status == "solved":
        if solved_qids:
            q = q.filter(Problem.frontend_question_id.in_(solved_qids))
        else:
            return {"total": 0, "items": []}
    elif status == "leetcode_solved":
        if leetcode_qids:
            q = q.filter(Problem.frontend_question_id.in_(leetcode_qids))
        else:
            return {"total": 0, "items": []}
    elif status == "platform_solved":
        if platform_only_qids:
            q = q.filter(Problem.frontend_question_id.in_(platform_only_qids))
        else:
            return {"total": 0, "items": []}
    elif status == "unsolved" and solved_qids:
        q = q.filter(~Problem.frontend_question_id.in_(solved_qids))

    total = q.distinct().count()
    problems = q.distinct().order_by(Problem.frontend_question_id.asc()).offset(offset).limit(limit).all()

    prob_ids = [p.frontend_question_id for p in problems]
    topic_map: Dict[int, List[str]] = {}
    if prob_ids:
        rows = (
            db.query(ProblemTopic.frontend_question_id, Topic.name)
            .join(Topic, ProblemTopic.topic_id == Topic.id)
            .filter(ProblemTopic.frontend_question_id.in_(prob_ids))
            .all()
        )
        for qid, tname in rows:
            topic_map.setdefault(int(qid), []).append(tname)

    return {
        "total": total,
        "limit": limit,
        "offset": offset,
        "items": [
            {
                "problem_id": p.frontend_question_id,
                "title": p.title,
                "title_slug": p.title_slug,
                "difficulty": p.difficulty.value if hasattr(p.difficulty, "value") else str(p.difficulty),
                "expected_time_minutes": p.expected_time_minutes,
                "topics": topic_map.get(p.frontend_question_id, []),
                "is_solved": p.frontend_question_id in solved_qids,
                "solved_source": source_by_qid.get(p.frontend_question_id),
            }
            for p in problems
        ],
    }


# --- RECOMMENDATION ENGINE APIs ---

@app.get("/recommendations/next")
@app.post("/recommendations/next")
@app.post("/api/v1/recommendation/next")
def get_next_recommendation(
    user_id: Optional[str] = Query(None),
    strategy: str = Query("linucb"),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if user_id:
        target_user = resolve_user_flexible(user_id, db)
        if target_user.id != user.id:
            raise HTTPException(status_code=403, detail="Cross-user recommendation access is forbidden.")
    else:
        target_user = user
    return recommend_next_problem(user_id=target_user.id, session=db, strategy=strategy)


@app.post("/recommendations/feedback")
@app.post("/api/v1/attempts/submit")
def submit_recommendation_feedback(
    req: RecommendationFeedbackRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    allowed_actions = {"solve", "mark_solved", "mark_failed", "skip", "not_attempted"}

    if req.action not in allowed_actions:
        raise HTTPException(
            status_code=400,
            detail="Invalid action. Use solve, mark_solved, mark_failed, skip, or not_attempted.",
        )

    if req.action in {"skip", "not_attempted"}:
        return {
            "status": "skipped",
            "frontend_question_id": req.frontend_question_id,
            "attempt_recorded": False,
            "message": "No attempt recorded; failure count unchanged.",
        }

    if req.frontend_question_id <= 0:
        raise HTTPException(status_code=400, detail="Question ID must be a positive integer.")

    if req.user_id:
        target_user = resolve_user_flexible(req.user_id, db)
        if target_user.id != user.id:
            raise HTTPException(status_code=403, detail="Cannot submit feedback for another user.")
    else:
        target_user = user
    success = req.action in {"solve", "mark_solved"}

    try:
        return record_problem_attempt(
            user_id=target_user.id,
            frontend_question_id=req.frontend_question_id,
            time_spent_seconds=req.time_spent_seconds or 900,
            success=success,
            submission_count=req.submission_count or 1,
            hints_used=req.hints_used or 0,
            session=db,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/recommendations/next-live")
@app.post("/api/v1/recommendations/next-live")
def recommend_next_problem_live(
    payload: LiveRecommendationRequest,
    strategy: str = Query("linucb"),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not payload.solved_questions:
        raise HTTPException(status_code=400, detail="No solved question IDs were provided.")

    try:
        solved_ids = {int(q.question_id) for q in payload.solved_questions}
    except (ValueError, TypeError):
        raise HTTPException(status_code=400, detail="Invalid solved question ID.")

    if any(qid <= 0 for qid in solved_ids):
        raise HTTPException(status_code=400, detail="Question IDs must be positive integers.")

    try:
        return recommend_next_problem(user_id=user, session=db, live_solved_ids=solved_ids, strategy=strategy)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


# --- AI MOCK INTERVIEW APIs ---

@app.post("/interviews/start")
@app.post("/api/v1/interviews")
def start_interview_session(
    req: StartInterviewRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return create_mock_interview(
        user_id=user.id,
        target_topics=req.target_topics,
        time_limit_minutes=req.duration_minutes or 45,
        difficulty=req.difficulty or "Medium",
        interview_type=req.interview_type or "DSA",
        role=req.role or "Software Engineer",
        session=db,
    )


@app.post("/interviews/{interview_id}/run")
@app.post("/api/v1/interviews/{interview_id}/run")
def run_interview_code_endpoint(
    interview_id: str,
    req: RunInterviewCodeRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        iid = uuid.UUID(str(interview_id))
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid interview_id format.")
    mock = db.query(MockInterview).filter_by(id=iid).first()
    if not mock:
        raise HTTPException(status_code=404, detail="Mock interview not found.")
    if mock.user_id != user.id:
        raise HTTPException(status_code=403, detail="You do not own this mock interview session.")
    return run_interview_code(
        interview_id=iid,
        language=req.language,
        code=req.code,
        custom_input=req.custom_input,
        session=db,
    )


@app.post("/interviews/{interview_id}/chat")
@app.post("/api/v1/interviews/{interview_id}/chat")
def chat_interview_endpoint(
    interview_id: str,
    req: InterviewChatRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        iid = uuid.UUID(str(interview_id))
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid interview_id format.")
    mock = db.query(MockInterview).filter_by(id=iid).first()
    if not mock:
        raise HTTPException(status_code=404, detail="Mock interview not found.")
    if mock.user_id != user.id:
        raise HTTPException(status_code=403, detail="You do not own this mock interview session.")
    return generate_socratic_response(
        interview_id=iid,
        user_message=(req.message or "").strip(),
        requested_hint=req.hint_requested,
        current_code=req.code,
        language=req.language,
        session=db,
    )


@app.post("/interviews/submit")
@app.post("/api/v1/interviews/{interview_id}/finish")
def submit_interview_session(
    interview_id: Optional[str] = None,
    body: Optional[Dict[str, Any]] = Body(None),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    target_id = interview_id or (body.get("interview_id") if body else None)
    if not target_id:
        raise HTTPException(status_code=400, detail="interview_id required.")

    try:
        iid = uuid.UUID(str(target_id))
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid interview_id format.")

    mock = db.query(MockInterview).filter_by(id=iid).first()
    if not mock:
        raise HTTPException(status_code=404, detail="Mock interview not found.")
    if mock.user_id != user.id:
        raise HTTPException(status_code=403, detail="You do not own this mock interview session.")

    code = (body or {}).get("submitted_code") or ""
    pseudocode = (body or {}).get("pseudocode") or ""
    language = (body or {}).get("language") or "Python"
    return complete_mock_interview(interview_id=iid, submitted_code=code, pseudocode=pseudocode, language=language, session=db)


@app.get("/interviews/history")
def get_interview_history(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    interviews = db.query(MockInterview).filter_by(user_id=user.id).order_by(MockInterview.created_at.desc()).all()
    return {
        "user_id": str(user.id),
        "tenant_id": str(user.tenant_id) if getattr(user, "tenant_id", None) else str(user.id),
        "history": [
            {
                "interview_id": str(m.id),
                "interview_type": m.interview_type,
                "difficulty": m.difficulty.value if hasattr(m.difficulty, "value") else str(m.difficulty),
                "target_topics": (m.target_topics or {}).get("topics", []),
                "problems": (m.target_topics or {}).get("problems", []),
                "status": m.status.value,
                "overall_performance_index": m.overall_performance_index,
                "communication_score": m.communication_score,
                "code_quality_score": m.code_quality_score,
                "time_management_score": m.time_management_score,
                "created_at": m.created_at.isoformat(),
                "completed_at": m.completed_at.isoformat() if m.completed_at else None,
            }
            for m in interviews
        ],
    }


@app.get("/interviews/{interview_id}")
def get_interview_detail(
    interview_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        iid = uuid.UUID(interview_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid interview_id.")

    mock = db.query(MockInterview).filter_by(id=iid).first()
    if not mock:
        raise HTTPException(status_code=404, detail="Mock interview not found.")
    if mock.user_id != user.id:
        raise HTTPException(status_code=403, detail="Access denied.")

    transcripts = (
        db.query(MockInterviewTranscript)
        .filter_by(interview_id=iid)
        .order_by(MockInterviewTranscript.timestamp.asc())
        .all()
    )
    return {
        "interview_id": str(mock.id),
        "status": mock.status.value,
        "interview_type": mock.interview_type,
        "difficulty": mock.difficulty.value if hasattr(mock.difficulty, "value") else str(mock.difficulty),
        "target_topics": (mock.target_topics or {}).get("topics", []),
        "problems": (mock.target_topics or {}).get("problems", []),
        "transcripts": [
            {
                "speaker": t.speaker,
                "message_text": t.message_text,
                "hint_given": t.hint_given.value if t.hint_given else None,
                "timestamp": t.timestamp.isoformat(),
            }
            for t in transcripts
        ],
    }


# --- ROADMAP & ANALYTICS APIs ---

@app.get("/roadmap/me")
@app.get("/api/v1/roadmap/me")
def get_my_roadmap(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return generate_personalized_roadmap(user=user, session=db)


@app.get("/analytics/me")
@app.get("/api/v1/analytics/{user_id}")
def get_analytics(user_id: Optional[str] = None, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if user_id and user_id != "me":
        target_user = resolve_user_flexible(user_id, db)
        if target_user.id != user.id:
            raise HTTPException(status_code=403, detail="Cross-user analytics access is forbidden.")
    else:
        target_user = user

    skills = (
        db.query(Topic.name, UserSkill.skill_score)
        .join(UserSkill, Topic.id == UserSkill.topic_id)
        .filter(UserSkill.user_id == target_user.id)
        .order_by(Topic.name.asc())
        .all()
    )

    attempts_with_prob = (
        db.query(Attempt, Problem)
        .join(Problem, Attempt.frontend_question_id == Problem.frontend_question_id)
        .filter(Attempt.user_id == target_user.id)
        .order_by(Attempt.created_at.desc())
        .all()
    )

    total_attempts = len(attempts_with_prob)
    total_correct = sum(1 for a, _ in attempts_with_prob if a.success)
    overall_accuracy = (total_correct / total_attempts) if total_attempts > 0 else 0.0

    rewards = [float(a.computed_reward) for a, _ in attempts_with_prob if a.computed_reward is not None]
    average_reward = round(sum(rewards) / len(rewards), 3) if rewards else 0.0
    total_time_seconds = sum(int(a.time_spent_seconds or 0) for a, _ in attempts_with_prob)
    avg_time_minutes = round((total_time_seconds / total_attempts) / 60.0, 1) if total_attempts > 0 else 0.0

    accuracy_by_difficulty = {}
    for diff_label in ("Easy", "Medium", "Hard"):
        diff_attempts = [
            a
            for a, p in attempts_with_prob
            if (p.difficulty.value if hasattr(p.difficulty, "value") else str(p.difficulty)) == diff_label
        ]
        cnt = len(diff_attempts)
        corr = sum(1 for a in diff_attempts if a.success)
        accuracy_by_difficulty[diff_label] = {
            "attempts": cnt,
            "correct": corr,
            "accuracy": round(corr / cnt, 3) if cnt > 0 else 0.0,
        }

    solved_stats = _compute_solved_stats(target_user, db)
    sorted_skills = sorted(skills, key=lambda s: s[1])
    weakest_topics = [{"topic": s[0], "score": round(s[1], 3)} for s in sorted_skills[:5]]
    strongest_topics = [{"topic": s[0], "score": round(s[1], 3)} for s in sorted_skills[-5:][::-1]]

    completed_interviews = (
        db.query(MockInterview)
        .filter_by(user_id=target_user.id, status=InterviewStatus.COMPLETED)
        .all()
    )
    avg_interview_score = (
        round(
            sum(float(m.overall_performance_index or 0) for m in completed_interviews) / len(completed_interviews),
            3,
        )
        if completed_interviews
        else 0.0
    )

    radar_data = [{"topic": s[0], "score": round(s[1] * 100, 1)} for s in skills]
    last_synced = getattr(target_user, "last_synced_at", None)

    return {
        "user_id": str(target_user.id),
        "username": target_user.username,
        "leetcode_handle": target_user.leetcode_handle,
        "user_avatar": target_user.user_avatar or f"https://ui-avatars.com/api/?name={target_user.username or target_user.leetcode_handle}",
        "global_ranking": target_user.global_ranking,
        "total_solved": solved_stats["total_solved"],
        "easy_solved": solved_stats["easy_solved"],
        "medium_solved": solved_stats["medium_solved"],
        "hard_solved": solved_stats["hard_solved"],
        "platform_solved_count": solved_stats["platform_solved_count"],
        "platform_only_solved_count": solved_stats["platform_only_solved_count"],
        "contest_rating": target_user.contest_rating,
        "current_streak": getattr(target_user, "current_streak", 0) or 0,
        "total_active_days": getattr(target_user, "total_active_days", 0) or 0,
        "last_synced_at": last_synced.isoformat() if last_synced else None,
        "total_attempts": total_attempts,
        "total_correct": total_correct,
        "overall_accuracy": round(overall_accuracy, 3),
        "average_reward": average_reward,
        "average_time_minutes": avg_time_minutes,
        "total_time_minutes": round(total_time_seconds / 60.0, 1),
        "accuracy_by_difficulty": accuracy_by_difficulty,
        "weakest_topics": weakest_topics,
        "strongest_topics": strongest_topics,
        "completed_interviews_count": len(completed_interviews),
        "average_interview_score": avg_interview_score,
        "recent_attempts": [
            {
                "attempt_id": str(a.id),
                "problem_id": p.frontend_question_id,
                "title": p.title,
                "difficulty": p.difficulty.value if hasattr(p.difficulty, "value") else str(p.difficulty),
                "success": a.success,
                "time_spent_seconds": a.time_spent_seconds,
                "computed_reward": round(float(a.computed_reward), 3) if a.computed_reward is not None else None,
                "created_at": a.created_at.isoformat(),
            }
            for a, p in attempts_with_prob[:15]
        ],
        "radar_data": radar_data,
        "skills": {s[0]: round(s[1], 3) for s in skills},
    }


# --- LEETCODE SYNC & AUDIT ENDPOINTS ---

@app.post("/admin/sync-catalog")
@app.post("/api/v1/admin/sync-catalog")
def trigger_catalog_sync(db: Session = Depends(get_db)):
    return sync_leetcode_catalog(db)


@app.post("/leetcode/sync")
@app.post("/api/v1/leetcode/sync")
def trigger_leetcode_sync(
    background_tasks: BackgroundTasks,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    res = sync_leetcode_activity(username_or_id=user.id, session=db)
    background_tasks.add_task(_background_catalog_sync_if_stale)
    return res


@app.post("/leetcode/import-solved")
@app.post("/api/v1/leetcode/import-solved")
def import_leetcode_solved(
    req: ImportSolvedRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return import_solved_problems(user=user, identifiers=req.problems, session=db)


@app.get("/leetcode/connection")
@app.get("/api/v1/leetcode/connection")
def get_leetcode_connection_endpoint(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return get_leetcode_connection_status(user=user, session=db)


@app.post("/leetcode/connection")
@app.post("/api/v1/leetcode/connection")
def save_leetcode_connection_endpoint(
    req: LeetCodeConnectionRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        return save_leetcode_connection(
            user=user,
            session=db,
            leetcode_session=req.leetcode_session,
            csrf_token=req.csrf_token,
            validate=bool(req.validate_session),
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.delete("/leetcode/connection")
@app.delete("/api/v1/leetcode/connection")
def disconnect_leetcode_connection_endpoint(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return disconnect_leetcode_account(user=user, session=db)


@app.post("/leetcode/sync-full")
@app.post("/api/v1/leetcode/sync-full")
def sync_full_leetcode_solved(
    req: FullSessionSyncRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    sess_val = req.leetcode_session
    csrf_val = req.csrf_token
    if not sess_val:
        saved = get_saved_leetcode_credentials(user.id, db)
        if not saved:
            raise HTTPException(status_code=400, detail="LEETCODE_SESSION cookie required or connect your LeetCode account in Settings.")
        sess_val = saved["leetcode_session"]
        csrf_val = csrf_val or saved.get("csrf_token")
    res = sync_full_solved_with_session(
        user=user,
        leetcode_session=sess_val,
        csrf_token=csrf_val,
        session=db,
    )
    if res.get("status") == "error":
        raise HTTPException(status_code=400, detail=res.get("message", "Full sync failed."))
    return res


# --- PHASE 1-6: SUBMISSION INGESTION, ASYNC CODE RETRIEVAL, AI ANALYSIS, PROFILE & REVISION ---

@app.post("/submissions/ingest")
@app.post("/api/v1/submissions/ingest")
def ingest_submissions_endpoint(
    req: SubmissionIngestRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    sess_val = req.leetcode_session
    csrf_val = req.csrf_token
    if not sess_val:
        saved = get_saved_leetcode_credentials(user.id, db)
        if saved:
            sess_val = saved["leetcode_session"]
            csrf_val = csrf_val or saved.get("csrf_token")

    if req.background or req.auto_pipeline:
        trigger_full_pipeline_background(
            user_id=user.id,
            leetcode_session=sess_val,
            csrf_token=csrf_val,
            resume_job_id=req.resume_job_id,
            max_pages=max(1, min(500, req.max_pages or 500)),
        )
        return {
            "status": "started",
            "message": "Automated pipeline started in background (Ingestion -> Code Fetch -> AI Analysis -> Revisions).",
            "coverage": get_ingestion_and_code_status(user=user, session=db),
        }

    return ingest_leetcode_submissions(
        user=user,
        session=db,
        leetcode_session=sess_val,
        csrf_token=csrf_val,
        resume_job_id=req.resume_job_id,
        max_pages=max(1, min(500, req.max_pages or 500)),
    )


@app.post("/submissions/fetch-code")
@app.post("/api/v1/submissions/fetch-code")
async def fetch_submission_codes_endpoint(
    req: CodeRetrievalRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    sess_val = req.leetcode_session
    csrf_val = req.csrf_token
    if not sess_val:
        saved = get_saved_leetcode_credentials(user.id, db)
        if not saved:
            raise HTTPException(status_code=400, detail="LEETCODE_SESSION cookie required or connect your LeetCode account in Settings.")
        sess_val = saved["leetcode_session"]
        csrf_val = csrf_val or saved.get("csrf_token")

    if req.fetch_all:
        return await retrieve_all_pending_codes_async(
            user=user,
            session=db,
            leetcode_session=sess_val,
            csrf_token=csrf_val,
            batch_size=max(1, min(100, req.batch_limit or 40)),
        )

    return await retrieve_submission_codes_async(
        user=user,
        session=db,
        leetcode_session=sess_val,
        csrf_token=csrf_val,
        batch_limit=max(1, min(100, req.batch_limit or 40)),
        include_failed=bool(req.include_failed),
    )


@app.get("/submissions/status")
@app.get("/api/v1/submissions/status")
def get_submission_ingestion_status(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return get_ingestion_and_code_status(user=user, session=db)


@app.get("/submissions")
@app.get("/api/v1/submissions")
def list_user_submissions(
    status_code: Optional[str] = Query(None),
    code_fetch_status: Optional[str] = Query(None),
    limit: int = Query(25, ge=1, le=100),
    offset: int = Query(0, ge=0),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    q = db.query(LeetCodeSubmission).filter_by(user_id=user.id)
    if status_code:
        q = q.filter(LeetCodeSubmission.status_code == status_code.strip().upper())
    if code_fetch_status:
        q = q.filter(LeetCodeSubmission.code_fetch_status == code_fetch_status.strip().upper())

    total = q.count()
    items = q.order_by(LeetCodeSubmission.submitted_at.desc()).offset(offset).limit(limit).all()
    return {
        "total": total,
        "limit": limit,
        "offset": offset,
        "items": [
            {
                "id": str(s.id),
                "leetcode_submission_id": s.leetcode_submission_id,
                "problem_id": s.frontend_question_id,
                "title": s.title,
                "title_slug": s.title_slug,
                "status_display": s.status_display,
                "status_code": s.status_code,
                "lang": s.lang,
                "runtime_display": s.runtime_display,
                "memory_display": s.memory_display,
                "submitted_at": s.submitted_at.isoformat(),
                "code_fetch_status": s.code_fetch_status,
                "analysis_status": s.analysis_status,
            }
            for s in items
        ],
    }


@app.post("/analysis/run")
@app.post("/api/v1/analysis/run")
def run_code_analysis_endpoint(
    req: CodeAnalysisRequest = Body(default=CodeAnalysisRequest()),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return run_pending_code_analysis(
        user=user,
        session=db,
        batch_limit=max(1, min(200, req.batch_limit or 200)),
        force=bool(req.force),
        process_all=bool(req.process_all),
    )


@app.get("/analysis/summary")
@app.get("/api/v1/analysis/summary")
def get_code_analysis_summary_endpoint(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return get_code_analysis_summary(user=user, session=db)


@app.get("/learning-profile/me")
@app.get("/api/v1/learning-profile/me")
def get_learning_profile_endpoint(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return build_learning_profile(user=user, session=db)


@app.post("/revisions/sync")
@app.post("/api/v1/revisions/sync")
def sync_revisions_endpoint(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return sync_revision_schedule(user=user, session=db)


@app.get("/revisions/due")
@app.get("/api/v1/revisions/due")
def get_due_revisions_endpoint(
    limit: int = Query(20, ge=1, le=100),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return {"items": get_due_revisions(user=user, session=db, limit=limit)}


@app.post("/revisions/complete")
@app.post("/api/v1/revisions/complete")
def complete_revision_endpoint(
    req: RevisionOutcomeRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return record_revision_outcome(
        user=user,
        frontend_question_id=req.frontend_question_id,
        recall_quality=req.recall_quality,
        time_spent_seconds=req.time_spent_seconds or 600,
        session=db,
    )


@app.get("/recommendations/evaluate")
@app.get("/api/v1/recommendations/evaluate")
def evaluate_recommendations_endpoint(
    n_learners: int = Query(5, ge=2, le=20),
    n_rounds: int = Query(200, ge=50, le=500),
    user: User = Depends(get_current_user),
):
    return evaluate_bandit_policies(n_learners=n_learners, n_rounds=n_rounds)


@app.get("/ai-dashboard/report")
@app.get("/api/v1/ai-dashboard/report")
def get_ai_dashboard_report(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return {
        "ingestion_and_code": get_ingestion_and_code_status(user=user, session=db),
        "learning_profile": build_learning_profile(user=user, session=db),
        "due_revisions": get_due_revisions(user=user, session=db, limit=15),
    }


@app.get("/users/me/sync-audit")
@app.get("/users/{user_id}/sync-audit")
@app.get("/api/v1/users/{user_id}/sync-audit")
def get_user_sync_audit(
    user_id: Optional[str] = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if user_id and user_id != "me":
        try:
            requested_user_id = uuid.UUID(user_id)
        except (ValueError, TypeError, AttributeError):
            raise HTTPException(status_code=400, detail="Invalid user ID.")

        if requested_user_id != user.id:
            raise HTTPException(status_code=403, detail="You can only access your own sync audit.")

    total_catalog_problems = db.query(Problem).count()
    solved_ids = {
        row[0] for row in db.query(UserSolvedProblem.frontend_question_id).filter_by(user_id=user.id).all()
    }
    solved_ids.update(
        row[0]
        for row in db.query(LeetCodeSubmission.frontend_question_id)
        .filter(
            LeetCodeSubmission.user_id == user.id,
            LeetCodeSubmission.status_code == "AC",
            LeetCodeSubmission.frontend_question_id.isnot(None),
        )
        .all()
    )
    solved_ids.update(
        row[0] for row in db.query(Attempt.frontend_question_id).filter_by(user_id=user.id, success=True).all()
    )
    catalog_ids = {row[0] for row in db.query(Problem.frontend_question_id).all()}

    solved_present_in_catalog = len(solved_ids & catalog_ids)
    solved_missing_from_catalog = len(solved_ids - catalog_ids)
    final_recommendation_candidate_count = len(catalog_ids - solved_ids)

    return {
        "user_id": str(user.id),
        "tenant_id": str(user.tenant_id) if getattr(user, "tenant_id", None) else str(user.id),
        "leetcode_handle": user.leetcode_handle,
        "leetcode_reported_total_solved": user.total_solved or 0,
        "total_catalog_problems": total_catalog_problems,
        "current_user_total_solved": max(len(solved_ids), user.total_solved or 0),
        "platform_tracked_solved": len(solved_ids),
        "solved_problems_present_in_catalog": solved_present_in_catalog,
        "solved_problems_missing_from_catalog": solved_missing_from_catalog,
        "final_recommendation_candidate_count": final_recommendation_candidate_count,
    }


# --- WEBSOCKET LIVE AI MOCK INTERVIEW STREAMING ---

@app.websocket("/ws/v1/interview/{interview_id}")
async def websocket_interview_endpoint(websocket: WebSocket, interview_id: str):
    await websocket.accept()
    db = SessionLocal()
    try:
        iid = uuid.UUID(interview_id)
        mock = db.query(MockInterview).filter_by(id=iid).first()
        if not mock:
            await websocket.send_json({"event": "error", "message": "Interview session not found."})
            await websocket.close()
            return

        await websocket.send_json({
            "event": "connected",
            "interview_id": interview_id,
            "message": "Connected to Socratic AI Interviewer stream.",
        })

        while True:
            data = await websocket.receive_json()
            user_msg = (data.get("message") or data.get("message_text") or "").strip()
            hint_req = data.get("hint_requested", None)
            current_code = data.get("code", None)
            language = data.get("language", None)

            if not user_msg and not hint_req:
                continue

            response = generate_socratic_response(
                interview_id=iid,
                user_message=user_msg,
                requested_hint=str(hint_req) if hint_req else None,
                current_code=current_code,
                language=language,
                session=db,
            )

            await websocket.send_json({
                "event": "message",
                "speaker": "SYSTEM_AI",
                "message_text": response["message_text"],
                "hint_given": response["hint_given"],
                "timestamp": response["timestamp"],
            })
    except WebSocketDisconnect:
        logger.info(f"WebSocket disconnected for interview={interview_id}")
    except Exception as e:
        logger.error(f"WebSocket error for interview={interview_id}: {e}")
    finally:
        db.close()


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
