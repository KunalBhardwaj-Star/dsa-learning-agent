"""
Canonical DSA topic taxonomy, alias resolution, and LeetCode tag mapping.
Ensures consistent topic names across DB seeding, LeetCode sync, recommendations,
analytics, roadmap, and mock interviews.
"""

from typing import Dict, List, Optional

# 20 canonical topic names matching DB topics (IDs 1..20 after duplicate cleanup)
CANONICAL_TOPICS: List[str] = [
    "Arrays",
    "Strings",
    "LinkedList",
    "Stack",
    "Queue",
    "Hashing",
    "BinarySearch",
    "Trees",
    "Trie",
    "Heap",
    "Graphs",
    "UnionFind",
    "DP",
    "Greedy",
    "Backtracking",
    "BitManipulation",
    "Math",
    "Design",
    "Two Pointers",
    "Sliding Window",
]

# Maps any case-insensitive variant / human-readable name / LeetCode slug -> Canonical Topic Name
TOPIC_ALIASES: Dict[str, str] = {
    "arrays": "Arrays",
    "array": "Arrays",
    "matrix": "Arrays",
    "sorting": "Arrays",
    "simulation": "Arrays",
    "enumeration": "Arrays",
    "prefix-sum": "Arrays",
    "prefix sum": "Arrays",
    "quickselect": "Arrays",
    "strings": "Strings",
    "string": "Strings",
    "rolling-hash": "Strings",
    "string-matching": "Strings",
    "suffix-array": "Strings",
    "linkedlist": "LinkedList",
    "linked list": "LinkedList",
    "linked-list": "LinkedList",
    "doubly-linked-list": "LinkedList",
    "stack": "Stack",
    "monotonic-stack": "Stack",
    "monotonic stack": "Stack",
    "queue": "Queue",
    "monotonic-queue": "Queue",
    "monotonic queue": "Queue",
    "hashing": "Hashing",
    "hash-table": "Hashing",
    "hash table": "Hashing",
    "hash-map": "Hashing",
    "hash map": "Hashing",
    "counting": "Hashing",
    "binarysearch": "BinarySearch",
    "binary search": "BinarySearch",
    "binary-search": "BinarySearch",
    "trees": "Trees",
    "tree": "Trees",
    "binary-tree": "Trees",
    "binary tree": "Trees",
    "binary-search-tree": "Trees",
    "binary search tree": "Trees",
    "n-ary-tree": "Trees",
    "segment-tree": "Trees",
    "binary-indexed-tree": "Trees",
    "ordered-set": "Trees",
    "trie": "Trie",
    "tries": "Trie",
    "heap": "Heap",
    "heap (priority queue)": "Heap",
    "heap-priority-queue": "Heap",
    "priority-queue": "Heap",
    "priority queue": "Heap",
    "graphs": "Graphs",
    "graph": "Graphs",
    "depth-first-search": "Graphs",
    "breadth-first-search": "Graphs",
    "dfs": "Graphs",
    "bfs": "Graphs",
    "topological-sort": "Graphs",
    "shortest-path": "Graphs",
    "minimum-spanning-tree": "Graphs",
    "strongly-connected-component": "Graphs",
    "biconnected-component": "Graphs",
    "eulerian-circuit": "Graphs",
    "unionfind": "UnionFind",
    "union find": "UnionFind",
    "union-find": "UnionFind",
    "disjoint set": "UnionFind",
    "dp": "DP",
    "dynamic programming": "DP",
    "dynamic-programming": "DP",
    "memoization": "DP",
    "game-theory": "DP",
    "greedy": "Greedy",
    "backtracking": "Backtracking",
    "recursion": "Backtracking",
    "divide-and-conquer": "Backtracking",
    "bitmanipulation": "BitManipulation",
    "bit manipulation": "BitManipulation",
    "bit-manipulation": "BitManipulation",
    "bitmask": "BitManipulation",
    "math": "Math",
    "number-theory": "Math",
    "geometry": "Math",
    "combinatorics": "Math",
    "randomized": "Math",
    "brainteaser": "Math",
    "sweep-line": "Math",
    "line-sweep": "Math",
    "probability-and-statistics": "Math",
    "design": "Design",
    "iterator": "Design",
    "data-stream": "Design",
    "interactive": "Design",
    "two pointers": "Two Pointers",
    "two-pointers": "Two Pointers",
    "twopointers": "Two Pointers",
    "sliding window": "Sliding Window",
    "sliding-window": "Sliding Window",
    "slidingwindow": "Sliding Window",
}

# Mapping from LeetCode tag slugs specifically for sync & catalog tagging
LEETCODE_SLUG_TO_TOPIC: Dict[str, str] = {
    k: v for k, v in TOPIC_ALIASES.items()
}


def normalize_topic_name(name: Optional[str]) -> Optional[str]:
    """Resolves any topic name or LeetCode tag slug to its canonical topic name."""
    if not name:
        return None
    cleaned = name.strip()
    if cleaned in CANONICAL_TOPICS:
        return cleaned
    lowered = cleaned.lower()
    if lowered in TOPIC_ALIASES:
        return TOPIC_ALIASES[lowered]
    # Also try replacing underscores/spaces with hyphens or removing spaces
    compact = lowered.replace(" ", "").replace("-", "").replace("_", "")
    for alias, canonical in TOPIC_ALIASES.items():
        if alias.replace(" ", "").replace("-", "").replace("_", "") == compact:
            return canonical
    return cleaned
