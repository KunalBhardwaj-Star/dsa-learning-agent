from collections import defaultdict
from typing import Any, Dict, List
from sqlalchemy.orm import Session

from backend.db.models import (
    Attempt,
    CodeAnalysisFinding,
    LeetCodeSubmission,
    Problem,
    ProblemTopic,
    Topic,
    User,
    UserSkill,
)
from backend.services.code_analysis_service import get_code_analysis_summary


def build_learning_profile(user: User, session: Session) -> Dict[str, Any]:
    """
    Phase 4: Comprehensive Learning Profile computed from ingested LeetCode submissions,
    platform attempts, topic mappings, and cached AI code analysis findings.
    Covers:
      1. Problem-level performance
      2. Topic-wise strengths and weaknesses
      3. Difficulty-wise performance
      4. Attempt patterns & improvement over time
    """
    submissions = (
        session.query(LeetCodeSubmission)
        .filter_by(user_id=user.id)
        .order_by(LeetCodeSubmission.submitted_at.asc())
        .all()
    )
    attempts = (
        session.query(Attempt)
        .filter_by(user_id=user.id)
        .order_by(Attempt.created_at.asc())
        .all()
    )

    # Preload problems & topics
    all_qids = {
        int(s.frontend_question_id) for s in submissions if s.frontend_question_id
    } | {int(a.frontend_question_id) for a in attempts}

    prob_map: Dict[int, Problem] = {}
    prob_topics: Dict[int, List[str]] = defaultdict(list)
    if all_qids:
        for p in session.query(Problem).filter(Problem.frontend_question_id.in_(all_qids)).all():
            prob_map[int(p.frontend_question_id)] = p
        rows = (
            session.query(ProblemTopic.frontend_question_id, Topic.name)
            .join(Topic, ProblemTopic.topic_id == Topic.id)
            .filter(ProblemTopic.frontend_question_id.in_(all_qids))
            .all()
        )
        for qid, tname in rows:
            prob_topics[int(qid)].append(tname)

    # 1. Problem-level performance
    per_problem = defaultdict(lambda: {
        "title": "",
        "title_slug": "",
        "difficulty": "Medium",
        "topics": [],
        "total_attempts": 0,
        "ac_count": 0,
        "wa_count": 0,
        "tle_count": 0,
        "other_fail_count": 0,
        "best_runtime_ms": None,
        "first_try_ac": False,
        "last_status": None,
    })

    # 2. Difficulty-wise performance
    diff_stats = {
        "Easy": {"attempts": 0, "ac": 0, "wa": 0, "tle": 0},
        "Medium": {"attempts": 0, "ac": 0, "wa": 0, "tle": 0},
        "Hard": {"attempts": 0, "ac": 0, "wa": 0, "tle": 0},
    }

    # 3. Topic-wise submission performance
    topic_sub_stats = defaultdict(lambda: {"attempts": 0, "ac": 0, "wa": 0, "tle": 0})

    # 4. Chronological weekly/batch accuracy trend
    weekly_buckets = defaultdict(lambda: {"attempts": 0, "ac": 0})

    for s in submissions:
        qid = int(s.frontend_question_id) if s.frontend_question_id else s.title_slug
        prob = prob_map.get(int(s.frontend_question_id)) if s.frontend_question_id else None
        diff = (
            prob.difficulty.value if (prob and hasattr(prob.difficulty, "value"))
            else (str(prob.difficulty) if prob else "Medium")
        )
        topics = prob_topics.get(int(s.frontend_question_id), []) if s.frontend_question_id else []

        entry = per_problem[qid]
        entry["problem_id"] = int(s.frontend_question_id) if s.frontend_question_id else None
        entry["title"] = s.title
        entry["title_slug"] = s.title_slug
        entry["difficulty"] = diff
        entry["topics"] = topics
        if entry["total_attempts"] == 0 and s.status_code == "AC":
            entry["first_try_ac"] = True
        entry["total_attempts"] += 1
        entry["last_status"] = s.status_code

        if s.status_code == "AC":
            entry["ac_count"] += 1
        elif s.status_code == "WA":
            entry["wa_count"] += 1
        elif s.status_code == "TLE":
            entry["tle_count"] += 1
        else:
            entry["other_fail_count"] += 1

        if s.runtime_ms is not None:
            if entry["best_runtime_ms"] is None or s.runtime_ms < entry["best_runtime_ms"]:
                entry["best_runtime_ms"] = s.runtime_ms

        ds = diff_stats.get(diff, diff_stats["Medium"])
        ds["attempts"] += 1
        if s.status_code == "AC":
            ds["ac"] += 1
        elif s.status_code == "WA":
            ds["wa"] += 1
        elif s.status_code == "TLE":
            ds["tle"] += 1

        for tname in topics:
            ts = topic_sub_stats[tname]
            ts["attempts"] += 1
            if s.status_code == "AC":
                ts["ac"] += 1
            elif s.status_code == "WA":
                ts["wa"] += 1
            elif s.status_code == "TLE":
                ts["tle"] += 1

        if s.submitted_at:
            week_key = s.submitted_at.strftime("%Y-W%W")
            weekly_buckets[week_key]["attempts"] += 1
            if s.status_code == "AC":
                weekly_buckets[week_key]["ac"] += 1

    # Merge UserSkill scores with submission-level topic metrics
    skills = (
        session.query(Topic.name, UserSkill.skill_score)
        .join(UserSkill, Topic.id == UserSkill.topic_id)
        .filter(UserSkill.user_id == user.id)
        .all()
    )
    topic_performance = []
    for tname, score in skills:
        ts = topic_sub_stats.get(tname, {"attempts": 0, "ac": 0, "wa": 0, "tle": 0})
        acc = round(ts["ac"] / ts["attempts"], 3) if ts["attempts"] > 0 else None
        topic_performance.append(
            {
                "topic": tname,
                "mastery_score": round(float(score), 3),
                "submission_attempts": ts["attempts"],
                "submission_ac": ts["ac"],
                "submission_wa": ts["wa"],
                "submission_tle": ts["tle"],
                "submission_accuracy": acc,
            }
        )
    topic_performance.sort(key=lambda x: x["mastery_score"])

    difficulty_performance = {}
    for d, ds in diff_stats.items():
        difficulty_performance[d] = {
            "attempts": ds["attempts"],
            "ac": ds["ac"],
            "wa": ds["wa"],
            "tle": ds["tle"],
            "accuracy": round(ds["ac"] / ds["attempts"], 3) if ds["attempts"] > 0 else 0.0,
        }

    # Problem-level struggles (problems requiring multiple tries or still unsolved)
    problem_list = list(per_problem.values())
    problem_list.sort(key=lambda x: (x["wa_count"] + x["tle_count"], x["total_attempts"]), reverse=True)

    # Improvement over time
    trend = []
    for wk in sorted(weekly_buckets.keys())[-12:]:
        b = weekly_buckets[wk]
        trend.append(
            {
                "period": wk,
                "attempts": b["attempts"],
                "ac": b["ac"],
                "accuracy_pct": round((b["ac"] / b["attempts"]) * 100.0, 1) if b["attempts"] > 0 else 0.0,
            }
        )

    total_subs = len(submissions)
    total_ac = sum(1 for s in submissions if s.status_code == "AC")
    total_tle = sum(1 for s in submissions if s.status_code == "TLE")
    total_wa = sum(1 for s in submissions if s.status_code == "WA")

    code_summary = get_code_analysis_summary(user, session)
    tiers = code_summary.get("complexity_tiers", {})
    total_analyzed = sum(tiers.values()) or 0
    inefficient_rate = round(tiers.get("inefficient", 0) / total_analyzed, 3) if total_analyzed > 0 else 0.0

    return {
        "user_id": str(user.id),
        "username": user.username,
        "total_submissions_analyzed_in_profile": total_subs,
        "overall_submission_accuracy": round(total_ac / total_subs, 3) if total_subs > 0 else 0.0,
        "tle_rate": round(total_tle / total_subs, 3) if total_subs > 0 else 0.0,
        "wa_rate": round(total_wa / total_subs, 3) if total_subs > 0 else 0.0,
        "inefficient_code_rate": inefficient_rate,
        "topic_strengths": topic_performance[-5:][::-1],
        "topic_weaknesses": topic_performance[:5],
        "all_topics": topic_performance,
        "difficulty_performance": difficulty_performance,
        "problem_performance_top_struggles": problem_list[:15],
        "improvement_trend": trend,
        "code_analysis_summary": code_summary,
    }
