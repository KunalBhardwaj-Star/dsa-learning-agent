from datetime import datetime, timezone
import logging
import math
import uuid
from typing import Any, Dict, List, Optional, Union

import numpy as np
from sqlalchemy import not_
from sqlalchemy.orm import Session

from app.ml.bandit import LinUCB, LinearThompsonSampling
from app.ml.context_engine import compute_decay_factor, construct_context_vector
from backend.db.models import (
    Attempt,
    CodeAnalysisFinding,
    DifficultyLevel,
    LeetCodeSubmission,
    Problem,
    ProblemTopic,
    RevisionSchedule,
    Topic,
    User,
    UserBanditParam,
    UserSkill,
    UserSolvedProblem,
)
from backend.services.attempt_service import get_consecutive_failures
from backend.services.prerequisite_graph import evaluate_candidate_readiness

logger = logging.getLogger("RecommendationService")


def _resolve_user(user_or_id: Union[User, uuid.UUID, str], session: Session) -> User:
    if isinstance(user_or_id, User):
        user = user_or_id
    elif isinstance(user_or_id, uuid.UUID):
        user = session.query(User).filter_by(id=user_or_id).first()
    else:
        try:
            uid = uuid.UUID(str(user_or_id))
            user = session.query(User).filter_by(id=uid).first()
        except Exception:
            user = session.query(User).filter_by(leetcode_handle=str(user_or_id)).first()

    if not user:
        raise ValueError(f"User '{user_or_id}' not found.")
    return user


def _determine_target_difficulty(
    total_solved: int,
    acc_20: float,
    contest_rating: float,
    consecutive_failures: int,
) -> str:
    """Determines the learner's overall target difficulty level based on history and accuracy."""
    if consecutive_failures >= 3:
        return "Easy"
    if total_solved < 25 or acc_20 < 0.45:
        return "Easy"
    if (total_solved >= 250 and acc_20 >= 0.70) or contest_rating >= 1750:
        return "Hard" if acc_20 >= 0.80 else "Medium"
    return "Medium"


def get_user_context_vector(user_or_id: Union[User, uuid.UUID, str], session: Session) -> Dict[str, Any]:
    """
    Constructs user's 8-dimensional context vector x_{u,t} dynamically from PostgreSQL.
    Features: [ acc_20, S_graph, S_dp, S_tree, S_greedy, contest_rating, Z_speed, decay_factor ]^T
    Also returns rich skill metadata (all 20 canonical topics, weakest topics, target difficulty).
    """
    user = _resolve_user(user_or_id, session)
    user_id = user.id

    skills = (
        session.query(Topic.name, UserSkill.skill_score)
        .join(UserSkill, Topic.id == UserSkill.topic_id)
        .filter(UserSkill.user_id == user_id)
        .all()
    )
    skill_map = {name.lower(): float(score) for name, score in skills}
    display_skill_map = {name: round(float(score), 4) for name, score in skills}

    def compute_category_skill(keywords: List[str], default_score: float = 0.35) -> float:
        matching_scores = [
            score
            for topic_name, score in skill_map.items()
            if any(kw in topic_name for kw in keywords)
        ]
        return float(sum(matching_scores) / len(matching_scores)) if matching_scores else default_score

    s_graph = compute_category_skill(["graph", "union", "bfs", "dfs"])
    s_dp = compute_category_skill(["dp", "dynamic", "backtracking"])
    s_tree = compute_category_skill(["tree", "trie", "heap"])
    s_greedy = compute_category_skill(["greedy", "binary", "two pointer", "sliding"])

    recent_attempts = (
        session.query(Attempt)
        .filter_by(user_id=user_id)
        .order_by(Attempt.created_at.desc())
        .limit(20)
        .all()
    )

    recent_lc_subs = (
        session.query(LeetCodeSubmission)
        .filter_by(user_id=user_id)
        .order_by(LeetCodeSubmission.submitted_at.desc())
        .limit(25)
        .all()
    )

    if recent_attempts:
        acc_20 = float(sum(1 for a in recent_attempts if a.success) / len(recent_attempts))
        prob_ids = [a.frontend_question_id for a in recent_attempts]
        exp_map = {
            p.frontend_question_id: (p.expected_time_minutes or 30) * 60
            for p in session.query(Problem).filter(Problem.frontend_question_id.in_(prob_ids)).all()
        }
        speed_ratios = []
        for a in recent_attempts:
            exp_sec = exp_map.get(a.frontend_question_id, 1800)
            ratio = max(0.0, min(1.0, 1.0 - (a.time_spent_seconds / max(1, exp_sec))))
            speed_ratios.append(ratio)
        z_speed = float(sum(speed_ratios) / len(speed_ratios))
        last_practiced_at = recent_attempts[0].created_at
        if recent_lc_subs:
            lc_acc = sum(1 for s in recent_lc_subs if s.status_code == "AC") / len(recent_lc_subs)
            acc_20 = float(0.6 * acc_20 + 0.4 * lc_acc)
    elif recent_lc_subs:
        acc_20 = float(sum(1 for s in recent_lc_subs if s.status_code == "AC") / len(recent_lc_subs))
        z_speed = 0.55
        last_practiced_at = recent_lc_subs[0].submitted_at
    else:
        total_lc = user.total_solved or 0
        if total_lc > 0:
            acc_20 = float(
                min(
                    0.95,
                    max(
                        0.45,
                        (
                            (user.easy_solved or 0) * 0.85
                            + (user.medium_solved or 0) * 0.72
                            + (user.hard_solved or 0) * 0.58
                        )
                        / float(total_lc),
                    ),
                )
            )
        else:
            acc_20 = 0.50
        z_speed = 0.50
        last_practiced_at = getattr(user, "last_synced_at", None)

    inefficient_count = (
        session.query(CodeAnalysisFinding)
        .filter_by(user_id=user_id, complexity_tier="inefficient")
        .count()
    )
    due_revisions_count = (
        session.query(RevisionSchedule)
        .filter(
            RevisionSchedule.user_id == user_id,
            RevisionSchedule.next_review_at <= datetime.now(timezone.utc),
        )
        .count()
    )

    decay_factor = float(compute_decay_factor(last_practiced_at))
    contest_rating = float(user.contest_rating) if user.contest_rating is not None else 1200.0

    x_ut = construct_context_vector(
        acc_20=acc_20,
        s_graph=s_graph,
        s_dp=s_dp,
        s_tree=s_tree,
        s_greedy=s_greedy,
        contest_rating=contest_rating,
        z_speed=z_speed,
        decay_factor=decay_factor,
    )

    x_ut_list = [float(val) for val in x_ut.flatten().tolist()] if hasattr(x_ut, "tolist") else [float(val) for val in x_ut]
    weakest_topics = [
        {"topic": name, "score": round(score, 3)}
        for name, score in sorted(display_skill_map.items(), key=lambda item: item[1])[:4]
    ]
    overall_skill_avg = (
        round(sum(display_skill_map.values()) / len(display_skill_map), 3)
        if display_skill_map
        else 0.35
    )

    return {
        "context_vector": x_ut_list,
        "acc_20": round(float(acc_20), 3),
        "s_graph": round(float(s_graph), 3),
        "s_dp": round(float(s_dp), 3),
        "s_tree": round(float(s_tree), 3),
        "s_greedy": round(float(s_greedy), 3),
        "contest_rating": round(float(contest_rating), 1),
        "z_speed": round(float(z_speed), 3),
        "decay_factor": round(float(decay_factor), 3),
        "overall_skill_avg": overall_skill_avg,
        "weakest_topics": weakest_topics,
        "inefficient_findings_count": inefficient_count,
        "due_revisions_count": due_revisions_count,
        "skill_map": skill_map,
    }


def _pedagogical_score(
    problem: Problem,
    problem_topics: List[str],
    user_skill_map: Dict[str, float],
    target_difficulty: str,
    total_solved: int,
    acc_20: float,
    recently_failed_ids: set,
    due_revision_ids: Optional[set] = None,
) -> Dict[str, Any]:
    """
    Computes difficulty-aware + topic-weakness + prerequisite-readiness alignment bonus
    so bandit selection respects the learner's Zone of Proximal Development (ZPD) and
    concept prerequisite graph.
    """
    diff_str = problem.difficulty.value if hasattr(problem.difficulty, "value") else str(problem.difficulty)

    readiness = evaluate_candidate_readiness(
        problem_topics=problem_topics,
        user_skill_map=user_skill_map,
        total_solved=total_solved,
    )

    # 1. Topic weakness alignment
    if problem_topics:
        topic_scores = [user_skill_map.get(t.lower(), 0.35) for t in problem_topics]
        min_topic_skill = min(topic_scores)
        weakest_idx = topic_scores.index(min_topic_skill)
        focus_topic = problem_topics[weakest_idx]
        weakness_boost = max(0.0, 0.75 - min_topic_skill) * 1.65
    else:
        min_topic_skill = 0.50
        focus_topic = "DSA"
        weakness_boost = 0.0

    # 2. Per-topic Zone of Proximal Development (ZPD) difficulty fit
    if min_topic_skill < 0.45:
        local_target = "Easy" if total_solved < 50 or acc_20 < 0.55 else "Medium"
    elif min_topic_skill < 0.72:
        local_target = "Medium"
    else:
        local_target = "Hard" if (target_difficulty == "Hard" or (total_solved >= 200 and acc_20 >= 0.65)) else "Medium"

    # Also enforce global cold-start / accuracy safety
    if total_solved < 25 or acc_20 < 0.45:
        local_target = "Easy"

    is_experienced = total_solved >= 150 and acc_20 >= 0.55
    diff_bonus_table = {
        ("Easy", "Easy"): 0.22,
        ("Easy", "Medium"): 0.06,
        ("Easy", "Hard"): -0.35,
        ("Medium", "Easy"): -0.25 if is_experienced else 0.05,
        ("Medium", "Medium"): 0.26,
        ("Medium", "Hard"): 0.04 if is_experienced else -0.10,
        ("Hard", "Easy"): -0.35,
        ("Hard", "Medium"): 0.14,
        ("Hard", "Hard"): 0.28,
    }
    diff_bonus = diff_bonus_table.get((local_target, diff_str), 0.0)

    # 3. Prerequisite readiness & gradual concept introduction
    prereq_adj = 0.12 if readiness["prerequisites_met"] else (-0.45 * len(readiness["missing_prerequisites"]))
    novelty_adj = -0.18 if readiness["unfamiliar_concepts"] >= 2 else 0.0
    revision_boost = 0.15 if (due_revision_ids and problem.frontend_question_id in due_revision_ids) else 0.0

    # 4. Mild classic-problem preference on cold start
    classic_prior = 0.04 / (1.0 + math.log1p(max(1, problem.frontend_question_id)) / 3.0)

    # 5. Slight cooldown on problems just failed once/twice unless struggling mode kicks in
    cooldown = -0.08 if problem.frontend_question_id in recently_failed_ids else 0.0

    total_pedagogical = weakness_boost + diff_bonus + prereq_adj + novelty_adj + revision_boost + classic_prior + cooldown
    return {
        "pedagogical_bonus": float(total_pedagogical),
        "weakness_boost": float(weakness_boost),
        "difficulty_bonus": float(diff_bonus),
        "focus_topic": focus_topic,
        "focus_topic_skill": float(min_topic_skill),
        "local_target_difficulty": local_target,
        "prerequisites_met": readiness["prerequisites_met"],
        "missing_prerequisites": readiness["missing_prerequisites"],
        "readiness_score": readiness["readiness_score"],
        "is_cold_start_appropriate": readiness["is_cold_start_appropriate"],
    }


def recommend_next_problem(
    user_id: Union[User, uuid.UUID, str],
    session: Session,
    alpha: float = 0.25,
    live_solved_ids: Optional[set] = None,
    strategy: str = "linucb",
) -> Dict[str, Any]:
    """
    Hybrid Contextual Bandit + Pedagogical ZPD Recommendation Engine.
    - Excludes all already-solved problems (`UserSolvedProblem` + successful `Attempt` + `live_solved_ids`).
    - Evaluates candidate arms using LinUCB (default) or Linear Thompson Sampling.
    - Combines bandit UCB/sampled score with topic weakness targeting & difficulty progression.
    - Returns real decomposed theta_reward, exploration_bonus, pedagogical_bonus, and clear rationale.
    """
    user = _resolve_user(user_id, session)

    context_info = get_user_context_vector(user, session)
    x_ut = np.array(context_info["context_vector"], dtype=np.float64).reshape(-1, 1)
    user_skill_map = context_info.get("skill_map", {})

    # 1. Fetch solved problem IDs dynamically
    solved_qids = {
        int(qid)
        for (qid,) in session.query(UserSolvedProblem.frontend_question_id).filter_by(user_id=user.id).all()
    }
    solved_qids.update(
        int(qid)
        for (qid,) in session.query(LeetCodeSubmission.frontend_question_id)
        .filter(
            LeetCodeSubmission.user_id == user.id,
            LeetCodeSubmission.status_code == "AC",
            LeetCodeSubmission.frontend_question_id.isnot(None),
        )
        .all()
    )
    solved_qids.update(
        int(qid)
        for (qid,) in session.query(Attempt.frontend_question_id).filter_by(user_id=user.id, success=True).all()
    )
    if live_solved_ids:
        solved_qids.update(int(qid) for qid in live_solved_ids)

    # 2. Check recent failure streak & recent failed IDs
    recent_user_attempts = (
        session.query(Attempt)
        .filter_by(user_id=user.id)
        .order_by(Attempt.created_at.desc(), Attempt.id.desc())
        .limit(5)
        .all()
    )
    latest_attempt = recent_user_attempts[0] if recent_user_attempts else None
    recently_failed_ids = {int(a.frontend_question_id) for a in recent_user_attempts if not a.success}

    consecutive_failures = 0
    struggling_qid = None
    if latest_attempt and not latest_attempt.success:
        consecutive_failures = int(get_consecutive_failures(user.id, latest_attempt.frontend_question_id, session))
        if consecutive_failures >= 3:
            struggling_qid = int(latest_attempt.frontend_question_id)

    # 3. Dynamic candidate pool query from PostgreSQL
    candidate_query = session.query(Problem)
    if solved_qids:
        candidate_query = candidate_query.filter(not_(Problem.frontend_question_id.in_(solved_qids)))

    if struggling_qid:
        struggling_prob = session.query(Problem).filter_by(frontend_question_id=struggling_qid).first()
        if struggling_prob and struggling_prob.difficulty != DifficultyLevel.EASY:
            target_topic_ids = [
                pt.topic_id
                for pt in session.query(ProblemTopic).filter_by(frontend_question_id=struggling_qid).all()
            ]
            easier_diff = (
                DifficultyLevel.EASY
                if struggling_prob.difficulty == DifficultyLevel.MEDIUM
                else DifficultyLevel.MEDIUM
            )
            fallback_candidates = (
                candidate_query.join(ProblemTopic)
                .filter(ProblemTopic.topic_id.in_(target_topic_ids), Problem.difficulty == easier_diff)
                .all()
                if target_topic_ids
                else []
            )
            unsolved_problems = fallback_candidates if fallback_candidates else candidate_query.all()
        else:
            unsolved_problems = candidate_query.all()
    else:
        unsolved_problems = candidate_query.all()

    if not unsolved_problems:
        try:
            from backend.services.leetcode_sync import sync_leetcode_catalog
            sync_leetcode_catalog(session)
            unsolved_problems = candidate_query.all()
        except Exception as exc:
            logger.error("Catalog sync on demand failed: %s", exc)

    if not unsolved_problems:
        return {
            "status": "no_unsolved_candidates",
            "message": "No unsolved problems currently available in catalog.",
            "candidate_pool_size": 0,
        }

    # 4. Preload problem -> topics map in a single query
    topic_rows = (
        session.query(ProblemTopic.frontend_question_id, Topic.name)
        .join(Topic, ProblemTopic.topic_id == Topic.id)
        .all()
    )
    prob_topic_map: Dict[int, List[str]] = {}
    for qid, tname in topic_rows:
        prob_topic_map.setdefault(int(qid), []).append(str(tname))

    total_solved_eff = max(len(solved_qids), user.total_solved or 0)
    due_revision_ids = {
        int(qid)
        for (qid,) in session.query(RevisionSchedule.frontend_question_id)
        .filter(
            RevisionSchedule.user_id == user.id,
            RevisionSchedule.next_review_at <= datetime.now(timezone.utc),
        )
        .all()
    }

    # Pre-ranking prerequisite & cold-start readiness filter (preserves fallback if too strict)
    prereq_filtered = []
    for p in unsolved_problems:
        r_info = evaluate_candidate_readiness(
            problem_topics=prob_topic_map.get(int(p.frontend_question_id), []),
            user_skill_map=user_skill_map,
            total_solved=total_solved_eff,
        )
        if r_info["prerequisites_met"] and r_info["is_cold_start_appropriate"]:
            prereq_filtered.append(p)
    if prereq_filtered:
        unsolved_problems = prereq_filtered

    candidate_arms = [int(p.frontend_question_id) for p in unsolved_problems]
    prob_by_id = {int(p.frontend_question_id): p for p in unsolved_problems}

    # 5. Query Per-User Bandit parameters from DB (isolated per user)
    params_rows = (
        session.query(UserBanditParam)
        .filter(UserBanditParam.user_id == user.id, UserBanditParam.arm_id.in_(candidate_arms))
        .all()
    )
    bandit_params = {int(bp.arm_id): {"matrix_a": bp.matrix_a, "vector_b": bp.vector_b} for bp in params_rows}

    # Generalized Hybrid LinUCB Prior: aggregate this user's own learned UserBanditParam rows
    # + their own Attempt/LeetCodeSubmission outcomes so untouched arms generalize from
    # the user's actual learning history (and remain 0.0 for brand-new cold-start users).
    all_user_bp = session.query(UserBanditParam).filter_by(user_id=user.id).all()
    shared_A = np.eye(8, dtype=np.float64)
    shared_b = np.zeros((8, 1), dtype=np.float64)
    has_shared_history = False

    for bp in all_user_bp:
        A_i = np.asarray(bp.matrix_a, dtype=np.float64)
        b_i = np.asarray(bp.vector_b, dtype=np.float64).reshape((8, 1))
        if np.any(b_i):
            shared_A += (A_i - np.eye(8, dtype=np.float64))
            shared_b += b_i
            has_shared_history = True

    if not has_shared_history:
        # Derive empirical reward prior from user's own Attempt or LeetCodeSubmission history
        user_atts = session.query(Attempt).filter_by(user_id=user.id).order_by(Attempt.created_at.desc()).limit(30).all()
        if user_atts:
            avg_r = sum(float(a.computed_reward if a.computed_reward is not None else (0.75 if a.success else -0.25)) for a in user_atts) / len(user_atts)
            shared_A += len(user_atts) * (x_ut @ x_ut.T) * 0.25
            shared_b += len(user_atts) * avg_r * x_ut * 0.25
            has_shared_history = True
        else:
            lc_recent = session.query(LeetCodeSubmission).filter_by(user_id=user.id).order_by(LeetCodeSubmission.submitted_at.desc()).limit(40).all()
            if lc_recent:
                ac_ratio = sum(1 for s in lc_recent if s.status_code == "AC") / len(lc_recent)
                emp_r = 0.2 + 0.9 * ac_ratio
                shared_A += 3.0 * (x_ut @ x_ut.T)
                shared_b += 3.0 * emp_r * x_ut
                has_shared_history = True

    shared_theta_reward = 0.0
    if has_shared_history:
        shared_theta = np.linalg.solve(shared_A + np.eye(8, dtype=np.float64) * 1e-6, shared_b)
        shared_theta_reward = float((shared_theta.T @ x_ut).item())

    # Adaptive alpha: tighten exploration slightly when struggling so recommendations stay grounded
    adjusted_alpha = float(max(0.08, alpha - (consecutive_failures * 0.04)))
    strategy_clean = (strategy or "linucb").strip().lower()

    if strategy_clean in ("thompson", "thompson_sampling", "ts"):
        bandit = LinearThompsonSampling(d=8, v_scale=adjusted_alpha)
        strategy_used = "thompson_sampling"
    else:
        bandit = LinUCB(d=8, alpha=adjusted_alpha)
        strategy_used = "linucb"

    bandit_details = bandit.score_arms(x_ut, candidate_arms, bandit_params)
    if has_shared_history and abs(shared_theta_reward) > 1e-9:
        for qid in candidate_arms:
            if qid not in bandit_params:
                p_topics = prob_topic_map.get(qid, [])
                topic_align = (
                    sum(user_skill_map.get(t.lower(), 0.35) for t in p_topics) / len(p_topics)
                    if p_topics
                    else 0.5
                )
                arm_prior_reward = shared_theta_reward * (0.75 + 0.5 * topic_align)
                bandit_details[qid]["expected_reward"] = arm_prior_reward
                bandit_details[qid]["ucb_score"] = arm_prior_reward + bandit_details[qid]["exploration_bonus"]

    # 6. Combine real bandit score with Pedagogical ZPD alignment
    target_difficulty = _determine_target_difficulty(
        total_solved=max(len(solved_qids), user.total_solved or 0),
        acc_20=context_info["acc_20"],
        contest_rating=context_info["contest_rating"],
        consecutive_failures=consecutive_failures,
    )

    combined_scores: Dict[int, float] = {}
    ped_info_map: Dict[int, Dict[str, Any]] = {}
    for p in unsolved_problems:
        qid = int(p.frontend_question_id)
        p_topics = prob_topic_map.get(qid, [])
        ped = _pedagogical_score(
            problem=p,
            problem_topics=p_topics,
            user_skill_map=user_skill_map,
            target_difficulty=target_difficulty,
            total_solved=total_solved_eff,
            acc_20=context_info["acc_20"],
            recently_failed_ids=recently_failed_ids,
            due_revision_ids=due_revision_ids,
        )
        b_info = bandit_details[qid]
        combined_scores[qid] = float(b_info["ucb_score"] + ped["pedagogical_bonus"])
        ped_info_map[qid] = ped

    best_arm_id = int(max(combined_scores, key=combined_scores.get))
    best_problem = prob_by_id[best_arm_id]
    best_bandit = bandit_details[best_arm_id]
    best_ped = ped_info_map[best_arm_id]
    topic_names = prob_topic_map.get(best_arm_id, [])

    diff_str = best_problem.difficulty.value if hasattr(best_problem.difficulty, "value") else str(best_problem.difficulty)
    focus_topic = best_ped["focus_topic"]
    topic_skill_score = best_ped["focus_topic_skill"]

    mode_desc = (
        "remedial step-down after recent failed attempts"
        if struggling_qid
        else (
            "exploitation of learned user-problem reward"
            if best_bandit["expected_reward"] > best_bandit["exploration_bonus"]
            else "guided exploration of your weakest skill boundary"
        )
    )

    rationale = (
        f"Selected via {strategy_used.upper()} ({mode_desc}): targets your {focus_topic} skill "
        f"({topic_skill_score:.0%} mastery) at {diff_str} difficulty "
        f"(recent accuracy: {context_info['acc_20']:.0%}, target zone: {best_ped['local_target_difficulty']})."
    )

    ranked = sorted(combined_scores.items(), key=lambda x: x[1], reverse=True)[:5]
    top_5_rankings = []
    for qid, score in ranked:
        p = prob_by_id[int(qid)]
        p_diff = p.difficulty.value if hasattr(p.difficulty, "value") else str(p.difficulty)
        top_5_rankings.append(
            {
                "arm_id": int(qid),
                "title": str(p.title),
                "title_slug": str(p.title_slug),
                "difficulty": p_diff,
                "topics": prob_topic_map.get(int(qid), []),
                "ucb_score": round(float(score), 4),
                "theta_reward": round(float(bandit_details[int(qid)]["expected_reward"]), 4),
                "exploration_bonus": round(float(bandit_details[int(qid)]["exploration_bonus"]), 4),
                "pedagogical_bonus": round(float(ped_info_map[int(qid)]["pedagogical_bonus"]), 4),
            }
        )

    if total_solved_eff < 25:
        learner_tier = "Beginner (Cold-Start)"
    elif total_solved_eff < 200 or context_info["acc_20"] < 0.60:
        learner_tier = "Intermediate"
    else:
        learner_tier = "Advanced"

    runner_up = top_5_rankings[1] if len(top_5_rankings) > 1 else None
    if runner_up:
        margin = round(float(combined_scores[best_arm_id] - runner_up["ucb_score"]), 4)
        why_more_appropriate = (
            f"Ranked #1 ({round(float(combined_scores[best_arm_id]), 4)}) ahead of #{runner_up['arm_id']} "
            f"{runner_up['title']} ({runner_up['ucb_score']}, +{margin} margin) due to stronger "
            f"{focus_topic} weakness alignment ({topic_skill_score:.0%}) and {best_ped['local_target_difficulty']} ZPD fit."
        )
    else:
        why_more_appropriate = f"Top eligible candidate in your {best_ped['local_target_difficulty']} ZPD pool."

    expected_outcome = (
        f"Strengthens {focus_topic} ({topic_skill_score:.0%} -> ~{min(98, round(topic_skill_score * 100) + 4)}%) "
        f"at {diff_str} difficulty with {best_ped['readiness_score']:.0%} prerequisite readiness."
    )

    # Relevant recent attempts/submissions on the targeted topic
    topic_problem_ids = {
        int(qid)
        for qid, tlist in prob_topic_map.items()
        if focus_topic in tlist
    }
    relevant_history = []
    if topic_problem_ids:
        for s in (
            session.query(LeetCodeSubmission)
            .filter(
                LeetCodeSubmission.user_id == user.id,
                LeetCodeSubmission.frontend_question_id.in_(topic_problem_ids),
            )
            .order_by(LeetCodeSubmission.submitted_at.desc())
            .limit(4)
            .all()
        ):
            relevant_history.append(
                {
                    "problem_id": s.frontend_question_id,
                    "title": s.title,
                    "status": s.status_code,
                    "language": s.lang,
                    "submitted_at": s.submitted_at.isoformat() if s.submitted_at else None,
                }
            )

    rec_type = "revision" if best_arm_id in due_revision_ids else "new"
    recommendation_flow = [
        {"step": "learning_state", "label": "Learning State", "value": f"{learner_tier} · {total_solved_eff} solved · {context_info['acc_20']:.0%} acc"},
        {"step": "prerequisite_filter", "label": "Prerequisite Filter", "value": f"{len(candidate_arms)} ready candidates"},
        {"step": "policy_scoring", "label": "Policy Scoring", "value": f"{strategy_used.upper()} (theta={round(float(best_bandit['expected_reward']), 3)})"},
        {"step": "zpd_alignment", "label": "ZPD & Weakness", "value": f"{focus_topic} ({topic_skill_score:.0%}) · {best_ped['local_target_difficulty']}"},
        {"step": "selected_problem", "label": "Selected Arm", "value": f"#{best_problem.frontend_question_id} ({rec_type})"},
    ]

    return {
        "problem_id": int(best_problem.frontend_question_id),
        "title": str(best_problem.title),
        "title_slug": str(best_problem.title_slug),
        "difficulty": str(diff_str),
        "expected_time_minutes": int(best_problem.expected_time_minutes or 20),
        "topics": topic_names,
        "arm_id": int(best_arm_id),
        "strategy": strategy_used,
        "learner_tier": learner_tier,
        "target_difficulty": best_ped["local_target_difficulty"],
        "is_solved": False,
        "theta_reward": round(float(best_bandit["expected_reward"]), 4),
        "exploration_bonus": round(float(best_bandit["exploration_bonus"]), 4),
        "pedagogical_bonus": round(float(best_ped["pedagogical_bonus"]), 4),
        "raw_bandit_score": round(float(best_bandit["ucb_score"]), 4),
        "ucb_score": round(float(combined_scores[best_arm_id]), 4),
        "candidate_pool_size": int(len(candidate_arms)),
        "consecutive_failures": int(consecutive_failures),
        "why_chosen": str(rationale),
        "why_more_appropriate_than_alternatives": why_more_appropriate,
        "expected_learning_outcome": expected_outcome,
        "relevant_previous_attempts": relevant_history,
        "recommendation_flow": recommendation_flow,
        "recommendation_type": rec_type,
        "prerequisites_met": best_ped["prerequisites_met"],
        "missing_prerequisites": best_ped["missing_prerequisites"],
        "readiness_score": best_ped["readiness_score"],
        "targeted_weakness": focus_topic,
        "top_5_rankings": top_5_rankings,
        "user_context": context_info,
    }


def evaluate_bandit_policies(n_learners: int = 5, n_rounds: int = 200, seed: int = 42) -> Dict[str, Any]:
    """
    Evaluates LinUCB vs LinearThompsonSampling vs RandomBaseline on the platform's
    SyntheticLearner simulator and returns comparative cumulative regret metrics.
    """
    from bandit.policies.random_policy import RandomPolicy
    from data.simulator import (
        CONTEXT_DIM,
        N_ARMS,
        SyntheticLearner,
        arm_to_topic_difficulty,
        make_skill_population,
    )

    skills = make_skill_population(n_learners, seed=seed)

    def oracle_best(learner: SyntheticLearner) -> float:
        return max(learner.expected_reward(*arm_to_topic_difficulty(a)) for a in range(N_ARMS))

    def eval_linear_policy(cls, **kwargs) -> float:
        arms = list(range(N_ARMS))
        all_regrets = np.zeros((n_learners, n_rounds))
        for i, skill in enumerate(skills):
            learner = SyntheticLearner(skill=skill, rng=np.random.default_rng(seed + i))
            pol = cls(d=CONTEXT_DIM, **kwargs)
            params = {a: {"matrix_a": np.eye(CONTEXT_DIM), "vector_b": np.zeros((CONTEXT_DIM, 1))} for a in arms}
            for r in range(n_rounds):
                ctx = learner.get_context()
                best = oracle_best(learner)
                arm, _, _ = pol.select_arm(ctx, arms, params)
                chosen = learner.expected_reward(*arm_to_topic_difficulty(arm))
                rew = learner.take_action(arm)
                A, b = pol.update_arm(arm, ctx, rew, params[arm]["matrix_a"], params[arm]["vector_b"])
                params[arm] = {"matrix_a": A, "vector_b": b}
                all_regrets[i, r] = best - chosen
        return float(np.cumsum(all_regrets.mean(axis=0))[-1])

    rnd_regrets = np.zeros((n_learners, n_rounds))
    for i, skill in enumerate(skills):
        learner = SyntheticLearner(skill=skill, rng=np.random.default_rng(seed + i))
        pol = RandomPolicy(N_ARMS, seed=seed + i)
        for r in range(n_rounds):
            ctx = learner.get_context()
            best = oracle_best(learner)
            arm = pol.select_arm(ctx)
            chosen = learner.expected_reward(*arm_to_topic_difficulty(arm))
            rew = learner.take_action(arm)
            pol.update(arm, ctx, rew)
            rnd_regrets[i, r] = best - chosen

    random_cum = float(np.cumsum(rnd_regrets.mean(axis=0))[-1])
    linucb_cum = eval_linear_policy(LinUCB, alpha=0.25)
    ts_cum = eval_linear_policy(LinearThompsonSampling, v_scale=0.25, seed=seed)

    return {
        "n_learners": n_learners,
        "n_rounds": n_rounds,
        "policies": [
            {
                "name": "LinUCB (alpha=0.25)",
                "cumulative_regret": round(linucb_cum, 2),
                "regret_reduction_pct": round((1.0 - linucb_cum / random_cum) * 100.0, 1) if random_cum > 0 else 0.0,
            },
            {
                "name": "LinearThompsonSampling (v=0.25)",
                "cumulative_regret": round(ts_cum, 2),
                "regret_reduction_pct": round((1.0 - ts_cum / random_cum) * 100.0, 1) if random_cum > 0 else 0.0,
            },
            {
                "name": "RandomBaseline",
                "cumulative_regret": round(random_cum, 2),
                "regret_reduction_pct": 0.0,
            },
        ],
    }
