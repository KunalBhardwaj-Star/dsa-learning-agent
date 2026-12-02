from typing import Any, Dict, List
from sqlalchemy.orm import Session
from sqlalchemy import not_

from backend.db.models import (
    Attempt,
    DifficultyLevel,
    Problem,
    ProblemTopic,
    Topic,
    User,
    UserSkill,
    UserSolvedProblem,
)
from backend.services.topic_utils import normalize_topic_name

# Standard target company requirements mapped against canonical database topics
COMPANY_REQUIREMENTS = {
    "Google": {
        "key_topics": ["DP", "Graphs", "Trees", "Arrays", "BinarySearch"],
        "target_solved": 350,
        "target_medium_hard": 250,
        "description": "High focus on complex Graph algorithms, Dynamic Programming optimizations, and Tree recursion.",
    },
    "Microsoft": {
        "key_topics": ["Trees", "LinkedList", "Strings", "Arrays", "Graphs"],
        "target_solved": 250,
        "target_medium_hard": 150,
        "description": "Heavy emphasis on Tree traversals, Linked Lists, HashMap design, and System fundamentals.",
    },
    "Amazon": {
        "key_topics": ["Heap", "Graphs", "Trees", "Hashing", "Greedy"],
        "target_solved": 300,
        "target_medium_hard": 200,
        "description": "Focus on Priority Queues, BFS/DFS Grid searches, Object-Oriented Design, and Scalability.",
    },
    "Meta": {
        "key_topics": ["BinarySearch", "Arrays", "Strings", "Trees", "DP"],
        "target_solved": 300,
        "target_medium_hard": 220,
        "description": "Emphasis on speed execution accuracy, Two Pointers, Monotonic Stacks, and Tree paths.",
    },
    "Adobe": {
        "key_topics": ["Arrays", "Strings", "DP", "Math", "Stack"],
        "target_solved": 200,
        "target_medium_hard": 120,
        "description": "Focus on String manipulations, Stack parsing, Math logic, and Array subarray techniques.",
    },
}


def generate_personalized_roadmap(user: User, session: Session) -> Dict[str, Any]:
    """
    Generates a personalized DSA roadmap dynamically from PostgreSQL models.
    Calculates current position, skill gap analysis, topic recommendations with
    concrete practice problems, and target company readiness percentages.
    """
    if session is None:
        raise ValueError("Database session is required to generate personalized roadmap.")

    # 1. Fetch user topic skills dynamically from PostgreSQL (canonicalized)
    skills = (
        session.query(Topic.id, Topic.name, UserSkill.skill_score)
        .join(UserSkill, Topic.id == UserSkill.topic_id)
        .filter(UserSkill.user_id == user.id)
        .all()
    )
    skill_map: Dict[str, float] = {}
    display_name_map: Dict[str, str] = {}
    topic_id_by_lower: Dict[str, int] = {}

    for tid, tname, score in skills:
        canon = normalize_topic_name(tname) or tname
        key = canon.lower()
        skill_map[key] = float(score)
        display_name_map[key] = canon
        topic_id_by_lower[key] = tid

    # 2. Compute dynamic solved counts combining platform records & synced LeetCode totals
    solved_qids = {
        int(qid)
        for (qid,) in session.query(UserSolvedProblem.frontend_question_id).filter_by(user_id=user.id).all()
    }
    solved_qids.update(
        int(qid)
        for (qid,) in session.query(Attempt.frontend_question_id).filter_by(user_id=user.id, success=True).all()
    )

    if solved_qids:
        solved_problems = session.query(Problem).filter(Problem.frontend_question_id.in_(solved_qids)).all()
        total_solved = max(len(solved_problems), user.total_solved or 0)
        easy_solved = max(sum(1 for p in solved_problems if p.difficulty == DifficultyLevel.EASY), user.easy_solved or 0)
        medium_solved = max(sum(1 for p in solved_problems if p.difficulty == DifficultyLevel.MEDIUM), user.medium_solved or 0)
        hard_solved = max(sum(1 for p in solved_problems if p.difficulty == DifficultyLevel.HARD), user.hard_solved or 0)
    else:
        total_solved = user.total_solved or 0
        easy_solved = user.easy_solved or 0
        medium_solved = user.medium_solved or 0
        hard_solved = user.hard_solved or 0

    medium_hard_solved = medium_solved + hard_solved

    # 3. Dynamic Current Position
    strong_topics = [
        display_name_map[k]
        for k, score in sorted(skill_map.items(), key=lambda x: x[1], reverse=True)
        if score >= 0.75
    ]
    current_position = {
        "total_solved": total_solved,
        "easy_solved": easy_solved,
        "medium_solved": medium_solved,
        "hard_solved": hard_solved,
        "contest_rating": user.contest_rating or 1500,
        "strongest_domains": strong_topics[:4],
    }

    # 4. Dynamic Skill Gap Analysis with concrete practice problems
    skill_gap = []
    for key, score in skill_map.items():
        if score < 0.75:
            tid = topic_id_by_lower.get(key)
            target_diff = DifficultyLevel.EASY if score < 0.45 else DifficultyLevel.MEDIUM
            suggested_q = session.query(Problem).join(ProblemTopic).filter(ProblemTopic.topic_id == tid)
            if solved_qids:
                suggested_q = suggested_q.filter(not_(Problem.frontend_question_id.in_(solved_qids)))
            sample_probs = (
                suggested_q.filter(Problem.difficulty == target_diff)
                .order_by(Problem.frontend_question_id.asc())
                .limit(3)
                .all()
            )
            if not sample_probs and tid:
                sample_probs = (
                    session.query(Problem)
                    .join(ProblemTopic)
                    .filter(ProblemTopic.topic_id == tid)
                    .order_by(Problem.frontend_question_id.asc())
                    .limit(3)
                    .all()
                )

            skill_gap.append(
                {
                    "topic": display_name_map[key],
                    "current_mastery": round(score, 2),
                    "target_mastery": 0.85,
                    "gap_score": round(0.85 - score, 2),
                    "recommended_difficulty": target_diff.value,
                    "practice_problems": [
                        {
                            "problem_id": p.frontend_question_id,
                            "title": p.title,
                            "title_slug": p.title_slug,
                            "difficulty": p.difficulty.value if hasattr(p.difficulty, "value") else str(p.difficulty),
                        }
                        for p in sample_probs
                    ],
                }
            )

    skill_gap.sort(key=lambda x: x["gap_score"], reverse=True)

    # 5. Dynamic Topic Recommendations
    if skill_gap:
        recommended_topics = [item["topic"] for item in skill_gap[:4]]
    else:
        sorted_skills = sorted(skill_map.items(), key=lambda x: x[1])
        recommended_topics = [display_name_map[t[0]] for t in sorted_skills[:4]]

    # 6. Dynamic Target Company Readiness Calculation (with normalized topic lookup)
    company_readiness = []
    for company, req in COMPANY_REQUIREMENTS.items():
        solves_pct = min(100.0, (total_solved / req["target_solved"]) * 100.0)
        med_hard_pct = min(100.0, (medium_hard_solved / req["target_medium_hard"]) * 100.0)

        aligned_scores = []
        unmet_prereqs = []
        met_topics = []
        for topic_label in req["key_topics"]:
            canon_key = (normalize_topic_name(topic_label) or topic_label).lower()
            score = skill_map.get(canon_key, 0.35)
            aligned_scores.append(score)
            if score < 0.65:
                unmet_prereqs.append(topic_label)
            else:
                met_topics.append(topic_label)

        avg_topic_mastery = sum(aligned_scores) / len(aligned_scores) if aligned_scores else 0.35
        readiness_pct = int(round((0.35 * solves_pct) + (0.35 * med_hard_pct) + (0.30 * avg_topic_mastery * 100.0)))
        readiness_pct = min(99, max(5, readiness_pct))

        company_readiness.append(
            {
                "company": company,
                "readiness_percentage": readiness_pct,
                "topic_mastery_percentage": int(round(avg_topic_mastery * 100)),
                "key_topics": req["key_topics"],
                "met_topics": met_topics,
                "description": req["description"],
                "unmet_prerequisites": unmet_prereqs,
            }
        )

    company_readiness.sort(key=lambda x: x["readiness_percentage"], reverse=True)

    return {
        "user_id": str(user.id),
        "leetcode_handle": user.leetcode_handle,
        "current_position": current_position,
        "skill_gap": skill_gap[:6],
        "recommended_topics": recommended_topics,
        "target_companies": company_readiness,
    }
