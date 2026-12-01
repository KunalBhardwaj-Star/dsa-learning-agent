"""
populate_problem_topics.py
--------------------------
Fetches topic tags from LeetCode GraphQL API and populates the problem_topics table.
Run from project root with:
    e:\dsa-learning-agent\venv\Scripts\python.exe scripts/populate_problem_topics.py

Fallback: keyword-based title matching when GraphQL fails.
"""

import os
import sys
import time
import requests
from math import exp

# Allow imports from project root
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from backend.db.database import SessionLocal
from backend.db.models import Problem, Topic, ProblemTopic

# ---------------------------------------------------------------------------
# LeetCode tag → our Topic ID mapping
# ---------------------------------------------------------------------------
TAG_TO_TOPIC_ID = {
    "array": 1, "matrix": 1,
    "string": 2,
    "linked-list": 3,
    "stack": 4, "monotonic-stack": 4,
    "queue": 5, "monotonic-queue": 5,
    "hash-table": 6, "hash-map": 6,
    "binary-search": 7,
    "tree": 8, "binary-tree": 8, "binary-search-tree": 8, "n-ary-tree": 8,
    "trie": 9,
    "heap": 10, "priority-queue": 10, "heap-priority-queue": 10,
    "graph": 11, "breadth-first-search": 11, "depth-first-search": 11,
    "union-find": 12,
    "dynamic-programming": 13, "memoization": 13,
    "greedy": 14,
    "backtracking": 15,
    "bit-manipulation": 16, "bitmask": 16,
    "math": 17, "number-theory": 17,
    "design": 18, "iterator": 18,
    "two-pointers": 19,
    "sliding-window": 20,
}

# ---------------------------------------------------------------------------
# Keyword → Topic ID fallback mapping for title-based matching
# ---------------------------------------------------------------------------
TITLE_KEYWORD_MAP = [
    (["two sum", "three sum", "four sum", "k sum", "subarray", "array", "matrix", "rotate", "spiral", "search in sorted", "merge sorted", "product", "maximum subarray"], 1),
    (["string", "palindrome", "anagram", "substring", "word", "character", "sentence", "reverse string", "edit distance", "longest common", "regular expression", "wildcard"], 2),
    (["linked list", "reverse nodes", "merge k lists", "cycle", "reorder list"], 3),
    (["stack", "parentheses", "valid parentheses", "evaluate", "daily temperatures", "asteroid"], 4),
    (["queue", "sliding window maximum", "task scheduler", "design queue"], 5),
    (["hash", "two sum", "group anagrams", "top k frequent", "contains duplicate", "isomorphic"], 6),
    (["binary search", "search in rotated", "find minimum in rotated", "peak element", "kth smallest", "median of two"], 7),
    (["binary tree", "tree", "bst", "inorder", "preorder", "postorder", "level order", "height", "diameter", "path sum", "lowest common ancestor", "serialize"], 8),
    (["trie", "implement trie", "word search ii", "add and search word", "replace words", "stream of characters"], 9),
    (["heap", "priority queue", "k closest", "find median", "task scheduler", "merge k sorted"], 10),
    (["graph", "number of islands", "clone graph", "course schedule", "pacific atlantic", "longest consecutive", "alien dictionary", "word ladder"], 11),
    (["union find", "number of provinces", "redundant connection", "surrounded regions", "accounts merge"], 12),
    (["dynamic programming", "dp", "fibonacci", "climbing stairs", "coin change", "house robber", "longest increasing subsequence", "edit distance", "knapsack", "unique paths", "decode ways"], 13),
    (["greedy", "jump game", "interval", "meeting rooms", "gas station", "candy", "task scheduler"], 14),
    (["backtracking", "permutation", "combination", "subset", "n-queens", "sudoku", "word search"], 15),
    (["bit manipulation", "single number", "counting bits", "number of 1 bits", "reverse bits", "missing number", "power of two"], 16),
    (["math", "pow", "sqrt", "prime", "factorial", "count primes", "happy number", "plus one", "reverse integer", "roman"], 17),
    (["design", "lru cache", "lfu cache", "implement stack", "implement queue", "min stack", "serialize"], 18),
    (["two pointer", "two pointers", "three pointer", "move zeroes", "container with most water", "trapping rain", "remove duplicates"], 19),
    (["sliding window", "longest substring", "minimum window", "find all anagrams", "permutation in string"], 20),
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


def fetch_page(skip: int, limit: int = 100):
    """Fetch one page of problems from LeetCode GraphQL."""
    variables = {
        "categorySlug": "all-code-essentials",
        "skip": skip,
        "limit": limit,
        "filters": {},
    }
    try:
        resp = requests.post(
            LEETCODE_GRAPHQL_URL,
            json={"query": GRAPHQL_QUERY, "variables": variables},
            headers=GRAPHQL_HEADERS,
            timeout=15,
        )
        if resp.status_code == 200:
            data = resp.json()
            pql = data.get("data", {}).get("problemsetQuestionList", {})
            return pql.get("questions", []), pql.get("total", 0)
        else:
            print(f"  HTTP {resp.status_code} for skip={skip}")
    except Exception as e:
        print(f"  Request error at skip={skip}: {e}")
    return [], 0


def graphql_tag_map_for_problems(limit_per_page: int = 100):
    """
    Returns dict: { frontend_question_id (int) -> [topic_ids] }
    fetched from LeetCode GraphQL in pages.
    """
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
            tags = q.get("topicTags", [])
            topic_ids = set()
            for tag in tags:
                slug = tag.get("slug", "")
                tid = TAG_TO_TOPIC_ID.get(slug)
                if tid:
                    topic_ids.add(tid)
            if topic_ids:
                result[qid] = list(topic_ids)

        fetched_so_far = skip + len(questions)
        print(f"  Fetched {fetched_so_far}/{total} problems, mapped {len(result)} so far.")

        if total and fetched_so_far >= total:
            break
        if len(questions) < limit_per_page:
            break

        skip += limit_per_page
        time.sleep(0.3)  # Respect rate limits

    return result


def title_keyword_fallback(problems):
    """
    For problems with no GraphQL tags, assign topic IDs based on title keyword matching.
    Returns dict: { frontend_question_id -> [topic_ids] }
    """
    result = {}
    for p in problems:
        lower_title = p.title.lower()
        topic_ids = set()
        for keywords, tid in TITLE_KEYWORD_MAP:
            if any(kw in lower_title for kw in keywords):
                topic_ids.add(tid)
        if not topic_ids:
            # Default to Arrays as general fallback
            topic_ids.add(1)
        result[int(p.frontend_question_id)] = list(topic_ids)
    return result


def populate_problem_topics():
    """Main entry point: populate problem_topics table."""
    session = SessionLocal()
    try:
        # 1. Load all problems from DB
        all_problems = session.query(Problem).all()
        total_probs = len(all_problems)
        print(f"\nFound {total_probs} problems in database.")

        # Check existing mappings
        existing_count = session.query(ProblemTopic).count()
        print(f"Existing problem_topics rows: {existing_count}")

        # 2. Verify all topic IDs exist in DB
        topics_in_db = {t.id: t.name for t in session.query(Topic).all()}
        print(f"Topics in DB: {topics_in_db}")

        # 3. Try GraphQL fetch
        graphql_map = {}
        try:
            graphql_map = graphql_tag_map_for_problems()
            print(f"\nGraphQL returned topic mappings for {len(graphql_map)} problems.")
        except Exception as e:
            print(f"\nGraphQL fetch failed entirely: {e}")
            print("Will use keyword fallback for all problems.")

        # 4. Determine which problems need fallback
        all_problem_ids = {int(p.frontend_question_id) for p in all_problems}
        no_mapping_ids = all_problem_ids - set(graphql_map.keys())
        needs_fallback = [p for p in all_problems if int(p.frontend_question_id) in no_mapping_ids]

        print(f"\nProblems with GraphQL tags: {len(graphql_map)}")
        print(f"Problems needing keyword fallback: {len(needs_fallback)}")

        fallback_map = title_keyword_fallback(needs_fallback) if needs_fallback else {}

        # 5. Merge maps
        combined_map = {**graphql_map, **fallback_map}
        print(f"Total problems with topic assignments: {len(combined_map)}")

        # 6. Clear existing mappings and bulk insert
        print("\nClearing existing problem_topics...")
        session.query(ProblemTopic).delete()
        session.flush()

        inserted = 0
        skipped = 0
        for qid, topic_ids in combined_map.items():
            # Only insert if the problem exists in DB
            if qid not in all_problem_ids:
                skipped += 1
                continue
            for tid in topic_ids:
                # Only insert if topic exists in DB
                if tid not in topics_in_db:
                    continue
                pt = ProblemTopic(
                    frontend_question_id=qid,
                    topic_id=tid,
                )
                session.add(pt)
                inserted += 1

        session.commit()
        print(f"\n✅ Done! Inserted {inserted} problem_topic rows.")
        print(f"   Skipped {skipped} problems not in DB.")

        # Verification
        final_count = session.query(ProblemTopic).count()
        print(f"   Verification — problem_topics table now has: {final_count} rows.")

        # Sample output
        from sqlalchemy.orm import joinedload
        sample = (
            session.query(ProblemTopic)
            .join(Problem)
            .join(Topic)
            .limit(10)
            .all()
        )
        print("\nSample entries:")
        for s in sample:
            print(f"  Problem {s.frontend_question_id} → Topic ID {s.topic_id}")

    except Exception as e:
        session.rollback()
        print(f"\n❌ Error: {e}")
        raise
    finally:
        session.close()


if __name__ == "__main__":
    populate_problem_topics()
