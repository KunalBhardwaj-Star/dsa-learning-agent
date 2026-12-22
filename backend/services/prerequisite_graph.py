from typing import Any, Dict, List, Tuple

# Canonical DSA Concept Prerequisite DAG:
# topic (lowercase) -> list of (prerequisite_topic_lowercase, min_mastery_threshold)
CONCEPT_PREREQUISITES: Dict[str, List[Tuple[str, float]]] = {
    "arrays": [],
    "strings": [],
    "hashing": [],
    "math": [],
    "bit manipulation": [],
    "sorting": [("arrays", 0.35)],
    "two pointers": [("arrays", 0.40), ("strings", 0.38)],
    "sliding window": [("arrays", 0.42), ("hashing", 0.38)],
    "stack": [("arrays", 0.38)],
    "queue": [("arrays", 0.38)],
    "linked list": [("arrays", 0.40)],
    "binary search": [("arrays", 0.42), ("sorting", 0.38)],
    "recursion": [("arrays", 0.40)],
    "trees": [("recursion", 0.42), ("queue", 0.38)],
    "heap": [("trees", 0.45), ("sorting", 0.40)],
    "trie": [("trees", 0.48), ("strings", 0.45)],
    "backtracking": [("recursion", 0.50)],
    "greedy": [("sorting", 0.45), ("arrays", 0.45)],
    "graphs": [("trees", 0.50), ("hashing", 0.45), ("queue", 0.42)],
    "union find": [("graphs", 0.48)],
    "dynamic programming": [("recursion", 0.50), ("arrays", 0.50)],
    "segment tree": [("trees", 0.55), ("binary search", 0.50)],
}

FOUNDATIONAL_TOPICS = {"arrays", "strings", "hashing", "math", "sorting", "two pointers", "stack", "queue"}


def evaluate_candidate_readiness(
    problem_topics: List[str],
    user_skill_map: Dict[str, float],
    total_solved: int = 0,
    cold_start_threshold: int = 10,
) -> Dict[str, Any]:
    """
    Evaluates whether the learner has demonstrated the prerequisite concepts
    required for a candidate problem, and computes a readiness score [0.0, 1.0].
    """
    if not problem_topics:
        return {
            "prerequisites_met": True,
            "missing_prerequisites": [],
            "unfamiliar_concepts": 0,
            "readiness_score": 0.65,
            "is_cold_start_appropriate": True,
        }

    norm_topics = [t.strip().lower() for t in problem_topics if t and t.strip()]
    missing: List[Dict[str, Any]] = []
    seen_prereqs = set()

    # Cold-start learners (< 10 solved) are guided to foundational topics first
    if total_solved < cold_start_threshold:
        non_foundational = [t for t in norm_topics if t not in FOUNDATIONAL_TOPICS]
        if non_foundational:
            for t in non_foundational:
                for prereq, req_score in CONCEPT_PREREQUISITES.get(t, [("arrays", 0.40)]):
                    actual = float(user_skill_map.get(prereq, 0.35))
                    if prereq not in seen_prereqs and actual < req_score:
                        seen_prereqs.add(prereq)
                        missing.append({"topic": prereq, "required": req_score, "actual": round(actual, 3)})

    for t in norm_topics:
        for prereq, req_score in CONCEPT_PREREQUISITES.get(t, []):
            if prereq in seen_prereqs:
                continue
            actual = float(user_skill_map.get(prereq, 0.35))
            if actual < req_score:
                seen_prereqs.add(prereq)
                missing.append({"topic": prereq, "required": req_score, "actual": round(actual, 3)})

    unfamiliar_concepts = sum(1 for t in norm_topics if float(user_skill_map.get(t, 0.35)) < 0.45)
    topic_scores = [float(user_skill_map.get(t, 0.35)) for t in norm_topics]
    avg_mastery = sum(topic_scores) / len(topic_scores)

    prereq_penalty = min(0.65, 0.25 * len(missing))
    novelty_penalty = 0.15 if unfamiliar_concepts >= 2 else 0.0
    readiness = max(0.05, min(0.98, 0.55 + (avg_mastery - 0.35) * 0.6 - prereq_penalty - novelty_penalty))

    return {
        "prerequisites_met": len(missing) == 0,
        "missing_prerequisites": missing,
        "unfamiliar_concepts": unfamiliar_concepts,
        "readiness_score": round(float(readiness), 3),
        "is_cold_start_appropriate": (total_solved >= cold_start_threshold) or all(t in FOUNDATIONAL_TOPICS for t in norm_topics),
    }
