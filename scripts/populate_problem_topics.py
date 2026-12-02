"""
populate_problem_topics.py
--------------------------
1. Normalizes duplicate topic names in `topics` table (preserving user_skills and problem_topics).
2. Fetches topic tags from LeetCode GraphQL API and populates `problem_topics` for all problems.
3. Falls back to title keyword matching only for problems with no GraphQL tags.

Run from project root with:
    .\\venv\\Scripts\\python.exe scripts/populate_problem_topics.py
"""

import os
import sys
import time
import requests
from sqlalchemy.dialects.postgresql import insert as pg_insert

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from backend.db.database import SessionLocal
from backend.db.models import Problem, Topic, ProblemTopic, UserSkill
from backend.services.topic_utils import LEETCODE_SLUG_TO_TOPIC, CANONICAL_TOPICS

DUPLICATE_TOPIC_MERGES = {
    "Linked List": "LinkedList",
    "Binary Search": "BinarySearch",
    "Dynamic Programming": "DP",
    "Bit Manipulation": "BitManipulation",
}

TITLE_KEYWORD_MAP = [
    (["two sum", "three sum", "four sum", "k sum", "subarray", "array", "matrix", "rotate", "spiral", "merge sorted", "product", "maximum subarray", "intervals", "sort"], "Arrays"),
    (["string", "palindrome", "anagram", "substring", "word", "character", "sentence", "reverse string", "edit distance", "longest common", "regular expression", "wildcard"], "Strings"),
    (["linked list", "reverse nodes", "merge k lists", "cycle", "reorder list", "node"], "LinkedList"),
    (["stack", "parentheses", "valid parentheses", "evaluate", "daily temperatures", "asteroid", "calculator"], "Stack"),
    (["queue", "sliding window maximum", "task scheduler", "design queue", "circular"], "Queue"),
    (["hash", "two sum", "group anagrams", "top k frequent", "contains duplicate", "isomorphic", "frequency", "distinct"], "Hashing"),
    (["binary search", "search in rotated", "find minimum in rotated", "peak element", "kth smallest", "median of two", "koko", "capacity to ship"], "BinarySearch"),
    (["binary tree", "tree", "bst", "inorder", "preorder", "postorder", "level order", "height", "diameter", "path sum", "lowest common ancestor", "serialize"], "Trees"),
    (["trie", "implement trie", "word search ii", "add and search word", "replace words", "stream of characters", "prefix"], "Trie"),
    (["heap", "priority queue", "k closest", "find median", "kth largest", "merge k sorted"], "Heap"),
    (["graph", "number of islands", "clone graph", "course schedule", "pacific atlantic", "longest consecutive", "alien dictionary", "word ladder", "shortest path", "network", "connected"], "Graphs"),
    (["union find", "number of provinces", "redundant connection", "surrounded regions", "accounts merge", "disjoint"], "UnionFind"),
    (["dynamic programming", "dp", "fibonacci", "climbing stairs", "coin change", "house robber", "longest increasing subsequence", "knapsack", "unique paths", "decode ways", "partition", "ways to"], "DP"),
    (["greedy", "jump game", "interval", "meeting rooms", "gas station", "candy", "minimum number of arrows"], "Greedy"),
    (["backtracking", "permutation", "combination", "subset", "n-queens", "sudoku", "word search", "generate parentheses"], "Backtracking"),
    (["bit manipulation", "single number", "counting bits", "number of 1 bits", "reverse bits", "missing number", "power of two", "xor", "bitwise"], "BitManipulation"),
    (["math", "pow", "sqrt", "prime", "factorial", "count primes", "happy number", "plus one", "reverse integer", "roman", "gcd", "lcm", "divisible", "modulo"], "Math"),
    (["design", "lru cache", "lfu cache", "implement stack", "implement queue", "min stack", "iterator", "snapshot"], "Design"),
    (["two pointer", "two pointers", "move zeroes", "container with most water", "trapping rain", "remove duplicates", "3sum"], "Two Pointers"),
    (["sliding window", "longest substring", "minimum window", "find all anagrams", "permutation in string", "at most k"], "Sliding Window"),
]

LEETCODE_GRAPHQL_URL = "https://leetcode.com/graphql"

GRAPHQL_HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
    "Content-Type": "application/json",
    "Referer": "https://leetcode.com/problemset/all/",
}

GRAPHQL_QUERY = """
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


def normalize_duplicate_topics(session) -> dict:
    """Merges duplicate topic rows safely and returns {canonical_name: topic_id}."""
    for name in CANONICAL_TOPICS:
        if not session.query(Topic).filter_by(name=name).first():
            session.add(Topic(name=name))
    session.flush()

    for dup_name, canon_name in DUPLICATE_TOPIC_MERGES.items():
        dup_topic = session.query(Topic).filter_by(name=dup_name).first()
        canon_topic = session.query(Topic).filter_by(name=canon_name).first()
        if not dup_topic or not canon_topic or dup_topic.id == canon_topic.id:
            continue

        for us in session.query(UserSkill).filter_by(topic_id=dup_topic.id).all():
            existing = session.query(UserSkill).filter_by(user_id=us.user_id, topic_id=canon_topic.id).first()
            if existing:
                existing.skill_score = max(existing.skill_score, us.skill_score)
                session.delete(us)
            else:
                us.topic_id = canon_topic.id

        for pt in session.query(ProblemTopic).filter_by(topic_id=dup_topic.id).all():
            existing_pt = session.query(ProblemTopic).filter_by(
                frontend_question_id=pt.frontend_question_id, topic_id=canon_topic.id
            ).first()
            if existing_pt:
                session.delete(pt)
            else:
                pt.topic_id = canon_topic.id

        session.flush()
        session.delete(dup_topic)
        print(f"Merged duplicate topic '{dup_name}' -> '{canon_name}' (id={canon_topic.id})")

    session.commit()
    return {t.name: t.id for t in session.query(Topic).all()}


def fetch_page(skip: int, limit: int = 100, retries: int = 3):
    variables = {
        "categorySlug": "",
        "skip": skip,
        "limit": limit,
        "filters": {},
    }
    for attempt in range(retries):
        try:
            resp = requests.post(
                LEETCODE_GRAPHQL_URL,
                json={"query": GRAPHQL_QUERY, "variables": variables},
                headers=GRAPHQL_HEADERS,
                timeout=20,
            )
            if resp.status_code == 200:
                data = resp.json()
                pql = data.get("data", {}).get("problemsetQuestionList", {})
                return pql.get("questions", []), pql.get("total", 0)
            print(f"  HTTP {resp.status_code} at skip={skip} (attempt {attempt + 1})")
        except Exception as e:
            print(f"  Request error at skip={skip} (attempt {attempt + 1}): {e}")
        time.sleep(0.5 * (attempt + 1))
    return [], 0


def graphql_tag_map_for_problems(topic_name_to_id: dict, limit_per_page: int = 100):
    result = {}
    skip = 0
    total = None

    print("Fetching problem topic tags from LeetCode GraphQL...")
    while True:
        questions, page_total = fetch_page(skip, limit_per_page)
        if total is None:
            total = page_total
            print(f"  Total problems reported by API: {total}")

        if not questions:
            print(f"  No questions returned at skip={skip}, stopping.")
            break

        for q in questions:
            qid_str = q.get("frontendQuestionId", "")
            if not str(qid_str).isdigit():
                continue
            qid = int(qid_str)
            topic_ids = set()
            for tag in q.get("topicTags", []):
                slug = (tag.get("slug") or "").lower()
                canon_name = LEETCODE_SLUG_TO_TOPIC.get(slug)
                if canon_name and canon_name in topic_name_to_id:
                    topic_ids.add(topic_name_to_id[canon_name])
            if topic_ids:
                result[qid] = list(topic_ids)

        fetched_so_far = skip + len(questions)
        if skip % 500 == 0 or (total and fetched_so_far >= total):
            print(f"  Fetched {fetched_so_far}/{total} problems, mapped {len(result)} so far.", flush=True)

        if total and fetched_so_far >= total:
            break
        if len(questions) < limit_per_page:
            break

        skip += limit_per_page
        time.sleep(0.15)

    return result


def title_keyword_fallback(problems, topic_name_to_id: dict):
    result = {}
    default_tid = topic_name_to_id.get("Arrays", 1)
    for p in problems:
        lower_title = (p.title or "").lower()
        topic_ids = set()
        for keywords, canon_name in TITLE_KEYWORD_MAP:
            tid = topic_name_to_id.get(canon_name)
            if tid and any(kw in lower_title for kw in keywords):
                topic_ids.add(tid)
        if not topic_ids:
            topic_ids.add(default_tid)
        result[int(p.frontend_question_id)] = list(topic_ids)
    return result


def populate_problem_topics():
    session = SessionLocal()
    try:
        topic_name_to_id = normalize_duplicate_topics(session)
        print(f"Canonical topics in DB ({len(topic_name_to_id)}): {list(topic_name_to_id.keys())}")

        all_problems = session.query(Problem).all()
        all_problem_ids = {int(p.frontend_question_id) for p in all_problems}
        print(f"Found {len(all_problems)} problems in database.")

        graphql_map = graphql_tag_map_for_problems(topic_name_to_id)
        print(f"GraphQL returned topic mappings for {len(graphql_map)} problems.")

        mapped_in_db = set(graphql_map.keys()) & all_problem_ids
        missing_ids = all_problem_ids - mapped_in_db
        needs_fallback = [p for p in all_problems if int(p.frontend_question_id) in missing_ids]

        print(f"DB problems mapped via GraphQL: {len(mapped_in_db)}")
        print(f"DB problems needing keyword fallback: {len(needs_fallback)}")

        fallback_map = title_keyword_fallback(needs_fallback, topic_name_to_id) if needs_fallback else {}

        rows_to_insert = []
        for qid in all_problem_ids:
            tids = graphql_map.get(qid) or fallback_map.get(qid) or [topic_name_to_id.get("Arrays", 1)]
            for tid in set(tids):
                rows_to_insert.append({"frontend_question_id": qid, "topic_id": tid})

        print(f"Upserting {len(rows_to_insert)} problem_topics rows...")
        chunk_size = 2000
        for i in range(0, len(rows_to_insert), chunk_size):
            chunk = rows_to_insert[i : i + chunk_size]
            stmt = pg_insert(ProblemTopic).values(chunk).on_conflict_do_nothing(
                index_elements=["frontend_question_id", "topic_id"]
            )
            session.execute(stmt)
        session.commit()

        final_count = session.query(ProblemTopic).count()
        problems_covered = session.query(ProblemTopic.frontend_question_id).distinct().count()
        print(f"Done! problem_topics now has {final_count} rows covering {problems_covered}/{len(all_problems)} problems.")

    except Exception as e:
        session.rollback()
        print(f"Error: {e}")
        raise
    finally:
        session.close()


if __name__ == "__main__":
    populate_problem_topics()
