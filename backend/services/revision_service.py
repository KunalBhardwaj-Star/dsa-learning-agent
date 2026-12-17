from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List
from sqlalchemy.orm import Session

from backend.db.models import (
    Attempt,
    CodeAnalysisFinding,
    LeetCodeSubmission,
    Problem,
    ProblemTopic,
    RevisionSchedule,
    Topic,
    User,
    UserSolvedProblem,
)
from backend.services.attempt_service import record_problem_attempt


def sync_revision_schedule(user: User, session: Session) -> Dict[str, Any]:
    """
    Phase 5: Generates and updates SM-2 spaced-repetition revision schedules from
    actual submission history (WA/TLE/RE struggles), inefficient code analysis findings,
    and staleness of solved problems.
    """
    now = datetime.now(timezone.utc)

    submissions = (
        session.query(LeetCodeSubmission)
        .filter(
            LeetCodeSubmission.user_id == user.id,
            LeetCodeSubmission.frontend_question_id.isnot(None),
        )
        .order_by(LeetCodeSubmission.submitted_at.asc())
        .all()
    )
    attempts = (
        session.query(Attempt)
        .filter_by(user_id=user.id)
        .order_by(Attempt.created_at.asc())
        .all()
    )
    findings_by_sub = {
        f.submission_id: f
        for f in session.query(CodeAnalysisFinding).filter_by(user_id=user.id).all()
    }

    agg = defaultdict(lambda: {
        "fails": 0,
        "tle": 0,
        "wa": 0,
        "inefficient": False,
        "last_dt": None,
        "solved": False,
    })

    for s in submissions:
        qid = int(s.frontend_question_id)
        rec = agg[qid]
        if s.status_code == "AC":
            rec["solved"] = True
        else:
            rec["fails"] += 1
            if s.status_code == "TLE":
                rec["tle"] += 1
            elif s.status_code == "WA":
                rec["wa"] += 1
        finding = findings_by_sub.get(s.id)
        if finding and finding.complexity_tier == "inefficient":
            rec["inefficient"] = True
        if s.submitted_at:
            dt = s.submitted_at if s.submitted_at.tzinfo else s.submitted_at.replace(tzinfo=timezone.utc)
            if rec["last_dt"] is None or dt > rec["last_dt"]:
                rec["last_dt"] = dt

    for a in attempts:
        qid = int(a.frontend_question_id)
        rec = agg[qid]
        if a.success:
            rec["solved"] = True
        else:
            rec["fails"] += 1
        if a.created_at:
            dt = a.created_at if a.created_at.tzinfo else a.created_at.replace(tzinfo=timezone.utc)
            if rec["last_dt"] is None or dt > rec["last_dt"]:
                rec["last_dt"] = dt

    for sp in session.query(UserSolvedProblem).filter_by(user_id=user.id).all():
        qid = int(sp.frontend_question_id)
        rec = agg[qid]
        rec["solved"] = True
        if rec["last_dt"] is None and sp.solved_at:
            rec["last_dt"] = sp.solved_at if sp.solved_at.tzinfo else sp.solved_at.replace(tzinfo=timezone.utc)

    existing_schedules = {
        rs.frontend_question_id: rs
        for rs in session.query(RevisionSchedule).filter_by(user_id=user.id).all()
    }

    created = 0
    updated = 0
    for qid, rec in agg.items():
        days_since = (now - rec["last_dt"]).total_seconds() / 86400.0 if rec["last_dt"] else 7.0
        needs_revision = rec["fails"] >= 1 or rec["inefficient"] or days_since >= 14.0
        if not needs_revision:
            continue

        priority = min(
            1.0,
            0.30
            + (0.15 * min(4, rec["fails"]))
            + (0.20 if rec["inefficient"] else 0.0)
            + (0.15 if days_since >= 14.0 else 0.0),
        )
        reasons = []
        if rec["tle"]:
            reasons.append(f"{rec['tle']} TLE")
        if rec["wa"]:
            reasons.append(f"{rec['wa']} WA")
        if rec["fails"] and not rec["tle"] and not rec["wa"]:
            reasons.append(f"{rec['fails']} failed attempt(s)")
        if rec["inefficient"]:
            reasons.append("inefficient time complexity detected")
        if days_since >= 14.0:
            reasons.append(f"idle {int(days_since)}d")
        reason_str = " · ".join(reasons) if reasons else "Spaced repetition review"

        if qid not in existing_schedules:
            is_immediate = rec["fails"] >= 2 or rec["inefficient"] or days_since >= 14.0
            next_due = now if is_immediate else (now + timedelta(days=3))
            session.add(
                RevisionSchedule(
                    user_id=user.id,
                    frontend_question_id=qid,
                    ease_factor=2.5 if rec["fails"] == 0 else max(1.6, 2.5 - 0.15 * rec["fails"]),
                    interval_days=1 if is_immediate else 3,
                    repetitions=0,
                    priority_score=round(priority, 3),
                    reason=reason_str,
                    status="DUE" if next_due <= now else "SCHEDULED",
                    next_review_at=next_due,
                )
            )
            created += 1
        else:
            rs = existing_schedules[qid]
            rs.priority_score = round(max(rs.priority_score, priority), 3)
            rs.reason = reason_str
            if rs.next_review_at:
                nra = rs.next_review_at if rs.next_review_at.tzinfo else rs.next_review_at.replace(tzinfo=timezone.utc)
                if nra <= now and rs.status != "MASTERED":
                    rs.status = "DUE"
            updated += 1

    session.commit()
    return {"created": created, "updated": updated, "due_queue": get_due_revisions(user, session)}


def get_due_revisions(user: User, session: Session, limit: int = 20) -> List[Dict[str, Any]]:
    now = datetime.now(timezone.utc)
    rows = (
        session.query(RevisionSchedule, Problem)
        .join(Problem, RevisionSchedule.frontend_question_id == Problem.frontend_question_id)
        .filter(RevisionSchedule.user_id == user.id)
        .order_by(
            (RevisionSchedule.next_review_at <= now).desc(),
            RevisionSchedule.priority_score.desc(),
            RevisionSchedule.next_review_at.asc(),
        )
        .limit(limit)
        .all()
    )

    qids = [p.frontend_question_id for _, p in rows]
    topic_map = defaultdict(list)
    if qids:
        for qid, tname in (
            session.query(ProblemTopic.frontend_question_id, Topic.name)
            .join(Topic, ProblemTopic.topic_id == Topic.id)
            .filter(ProblemTopic.frontend_question_id.in_(qids))
            .all()
        ):
            topic_map[int(qid)].append(tname)

    items = []
    for rs, p in rows:
        nra = rs.next_review_at if rs.next_review_at.tzinfo else rs.next_review_at.replace(tzinfo=timezone.utc)
        is_due = nra <= now
        items.append(
            {
                "revision_id": str(rs.id),
                "problem_id": p.frontend_question_id,
                "title": p.title,
                "title_slug": p.title_slug,
                "difficulty": p.difficulty.value if hasattr(p.difficulty, "value") else str(p.difficulty),
                "topics": topic_map.get(p.frontend_question_id, []),
                "priority_score": round(float(rs.priority_score), 3),
                "reason": rs.reason,
                "ease_factor": round(float(rs.ease_factor), 2),
                "interval_days": rs.interval_days,
                "repetitions": rs.repetitions,
                "status": "DUE" if is_due else rs.status,
                "is_due": is_due,
                "next_review_at": nra.isoformat(),
                "last_reviewed_at": rs.last_reviewed_at.isoformat() if rs.last_reviewed_at else None,
            }
        )
    return items


def record_revision_outcome(
    user: User,
    frontend_question_id: int,
    recall_quality: int,
    time_spent_seconds: int,
    session: Session,
) -> Dict[str, Any]:
    """
    Completes the Revision Feedback Loop:
    1. Updates SM-2 spaced-repetition interval & ease factor.
    2. Logs attempt & updates UserSkill + LinUCB BanditParam via `record_problem_attempt`.
    """
    q = max(0, min(5, int(recall_quality)))
    now = datetime.now(timezone.utc)

    rs = (
        session.query(RevisionSchedule)
        .filter_by(user_id=user.id, frontend_question_id=frontend_question_id)
        .first()
    )
    if not rs:
        rs = RevisionSchedule(
            user_id=user.id,
            frontend_question_id=frontend_question_id,
            ease_factor=2.5,
            interval_days=1,
            repetitions=0,
            priority_score=0.5,
            reason="Manual revision",
            status="DUE",
            next_review_at=now,
        )
        session.add(rs)

    if q < 3:
        rs.repetitions = 0
        rs.interval_days = 1
        rs.status = "DUE"
        rs.priority_score = min(1.0, rs.priority_score + 0.15)
    else:
        if rs.repetitions == 0:
            rs.interval_days = 1
        elif rs.repetitions == 1:
            rs.interval_days = 6
        else:
            rs.interval_days = int(round(rs.interval_days * rs.ease_factor))
        rs.repetitions += 1
        rs.status = "MASTERED" if rs.repetitions >= 4 and q >= 4 else "SCHEDULED"
        rs.priority_score = max(0.1, rs.priority_score - 0.1)

    rs.ease_factor = max(1.3, rs.ease_factor + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)))
    rs.last_reviewed_at = now
    rs.next_review_at = now + timedelta(days=rs.interval_days)

    attempt_res = record_problem_attempt(
        user_id=user.id,
        frontend_question_id=frontend_question_id,
        time_spent_seconds=max(60, time_spent_seconds),
        success=(q >= 3),
        submission_count=1,
        hints_used=0 if q >= 4 else (1 if q == 3 else 2),
        session=session,
    )

    session.commit()
    return {
        "status": "success",
        "frontend_question_id": frontend_question_id,
        "recall_quality": q,
        "next_review_at": rs.next_review_at.isoformat(),
        "interval_days": rs.interval_days,
        "ease_factor": round(rs.ease_factor, 2),
        "revision_status": rs.status,
        "bandit_update": attempt_res,
    }
