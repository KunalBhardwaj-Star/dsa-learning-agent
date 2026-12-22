import uuid
import numpy as np
from datetime import datetime, timezone
from typing import Dict, Any, Optional, Union
from sqlalchemy.orm import Session

from backend.db.models import (
    User,
    Problem,
    Topic,
    ProblemTopic,
    UserSkill,
    Attempt,
    BanditParam,
    UserBanditParam,
    UserSolvedProblem,
    DifficultyLevel,
)
from app.ml.reward_engine import compute_composite_reward
from app.ml.bandit import LinUCB


def get_consecutive_failures(
    user_id: uuid.UUID,
    frontend_question_id: int,
    session: Session,
) -> int:
    """Count consecutive failed attempts, starting from the latest attempt."""
    attempts = (
        session.query(Attempt.success)
        .filter_by(
            user_id=user_id,
            frontend_question_id=frontend_question_id,
        )
        .order_by(Attempt.created_at.desc(), Attempt.id.desc())
        .all()
    )

    failures = 0
    for (success,) in attempts:
        if success:
            break
        failures += 1

    return failures


def record_problem_attempt(
    user_id: Union[User, uuid.UUID, str],
    frontend_question_id: int,
    time_spent_seconds: int,
    success: bool,
    submission_count: int = 1,
    hints_used: int = 0,
    session: Session = None,
) -> Dict[str, Any]:
    """
    Logs problem attempt, computes difficulty & weak-topic-aware composite reward R_total,
    updates user skills & LinUCB/Thompson posterior sufficient statistics.
    """
    if session is None:
        raise ValueError("Database session is required to record an attempt.")

    from backend.services.recommendation_service import get_user_context_vector

    if isinstance(user_id, User):
        user = user_id
    elif isinstance(user_id, uuid.UUID):
        user = session.query(User).filter_by(id=user_id).first()
    else:
        try:
            uid = uuid.UUID(str(user_id))
            user = session.query(User).filter_by(id=uid).first()
        except Exception:
            user = session.query(User).filter_by(leetcode_handle=str(user_id)).first()

    if not user:
        raise ValueError(f"User '{user_id}' not found.")

    problem = session.query(Problem).filter_by(frontend_question_id=frontend_question_id).first()
    if not problem:
        raise ValueError(f"Problem with frontend_question_id={frontend_question_id} not found.")

    diff_str = problem.difficulty.value if hasattr(problem.difficulty, "value") else str(problem.difficulty)

    # 1. Compute user context vector BEFORE update
    context_info = get_user_context_vector(user, session)
    x_ut = context_info["context_vector"]

    # 2. Check if repeat attempt
    prev_attempt = (
        session.query(Attempt)
        .filter_by(user_id=user.id, frontend_question_id=frontend_question_id)
        .first()
    )
    is_repeat = prev_attempt is not None

    # 3. Fetch problem topics and current weakest topic skill for reward calculation
    prob_topics = (
        session.query(Topic)
        .join(ProblemTopic, Topic.id == ProblemTopic.topic_id)
        .filter(ProblemTopic.frontend_question_id == frontend_question_id)
        .all()
    )
    topic_scores = []
    for topic in prob_topics:
        us = session.query(UserSkill).filter_by(user_id=user.id, topic_id=topic.id).first()
        if us:
            topic_scores.append(float(us.skill_score))
    min_topic_skill = min(topic_scores) if topic_scores else None

    # 4. Compute Composite Learning Gain Reward
    reward_dict = compute_composite_reward(
        success=success,
        time_spent_seconds=time_spent_seconds,
        expected_time_minutes=problem.expected_time_minutes,
        submission_count=submission_count,
        hints_used=hints_used,
        is_repeat=is_repeat,
        difficulty=diff_str,
        topic_skill=min_topic_skill,
    )
    r_total = reward_dict["r_total"]

    # 5. Log attempt record in PostgreSQL
    attempt = Attempt(
        user_id=user.id,
        frontend_question_id=frontend_question_id,
        time_spent_seconds=time_spent_seconds,
        success=success,
        submission_count=submission_count,
        hints_used=hints_used,
        computed_reward=r_total,
    )
    session.add(attempt)

    newly_solved = False
    if success:
        existing_sp = (
            session.query(UserSolvedProblem)
            .filter_by(user_id=user.id, frontend_question_id=frontend_question_id)
            .first()
        )
        if not existing_sp:
            sp = UserSolvedProblem(
                user_id=user.id,
                frontend_question_id=frontend_question_id,
                source="PLATFORM_ATTEMPT",
            )
            session.add(sp)
            newly_solved = True
            user.total_solved = (user.total_solved or 0) + 1
            if problem.difficulty == DifficultyLevel.EASY:
                user.easy_solved = (user.easy_solved or 0) + 1
            elif problem.difficulty == DifficultyLevel.MEDIUM:
                user.medium_solved = (user.medium_solved or 0) + 1
            elif problem.difficulty == DifficultyLevel.HARD:
                user.hard_solved = (user.hard_solved or 0) + 1

    # 6. Difficulty-calibrated skill adjustment
    now = datetime.now(timezone.utc)
    if success:
        delta = 0.03 if diff_str == "Easy" else (0.05 if diff_str == "Medium" else 0.07)
    else:
        delta = -0.02 if diff_str in ("Easy", "Medium") else -0.015

    for topic in prob_topics:
        us = session.query(UserSkill).filter_by(user_id=user.id, topic_id=topic.id).first()
        if not us:
            us = UserSkill(user_id=user.id, topic_id=topic.id, skill_score=0.35)
            session.add(us)
        us.skill_score = float(max(0.05, min(0.98, us.skill_score + delta)))
        us.last_practiced_at = now

    # 7. Retrieve Per-User Bandit Params for this problem arm (isolated per user)
    bp = session.query(UserBanditParam).filter_by(user_id=user.id, arm_id=frontend_question_id).first()
    if not bp:
        A_orig = np.eye(8, dtype=np.float64)
        b_orig = np.zeros((8, 1), dtype=np.float64)
    else:
        A_orig = np.asarray(bp.matrix_a, dtype=np.float64)
        b_orig = np.asarray(bp.vector_b, dtype=np.float64).reshape((8, 1))

    # 8. Update posterior sufficient statistics (A_a, b_a)
    linucb = LinUCB(d=8)
    updated_A, updated_b = linucb.update_arm(
        arm_id=frontend_question_id,
        user_context=x_ut,
        reward=r_total,
        current_A=A_orig,
        current_b=b_orig,
    )

    if not bp:
        bp = UserBanditParam(
            user_id=user.id,
            arm_id=frontend_question_id,
            matrix_a=updated_A.tolist(),
            vector_b=updated_b.tolist(),
        )
        session.add(bp)
    else:
        bp.matrix_a = updated_A.tolist()
        bp.vector_b = updated_b.tolist()

    session.commit()

    return {
        "status": "success",
        "attempt_id": str(attempt.id),
        "user_id": str(user.id),
        "leetcode_handle": user.leetcode_handle,
        "frontend_question_id": frontend_question_id,
        "difficulty": diff_str,
        "success": success,
        "newly_solved": newly_solved,
        "reward": reward_dict,
        "updated_at": now.isoformat(),
    }
