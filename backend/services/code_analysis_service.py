import ast
import logging
import re
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from sqlalchemy.orm import Session

from backend.db.models import (
    CodeAnalysisFinding,
    LeetCodeSubmission,
    Problem,
    SubmissionCodeRecord,
    User,
)

logger = logging.getLogger("CodeAnalysisService")


def _detect_python_ast_insights(code: str) -> Dict[str, Any]:
    """Deep AST inspection for Python submissions with exact line-level evidence."""
    insights: Dict[str, Any] = {
        "syntax_valid": True,
        "max_loop_depth": 0,
        "has_recursion": False,
        "has_memo": False,
        "has_early_return": False,
        "evidence": [],
    }
    try:
        tree = ast.parse(code)
    except SyntaxError as exc:
        insights["syntax_valid"] = False
        insights["evidence"].append({
            "line": exc.lineno or 1,
            "snippet": (code.splitlines()[exc.lineno - 1].strip()[:120] if exc.lineno and exc.lineno <= len(code.splitlines()) else ""),
            "finding": f"Python SyntaxError: {exc.msg}",
        })
        return insights

    lines = code.splitlines()

    def _snippet(lineno: Optional[int]) -> str:
        if lineno and 1 <= lineno <= len(lines):
            return lines[lineno - 1].strip()[:120]
        return ""

    def walk_depth(node: ast.AST, loop_depth: int, current_func: Optional[str]) -> None:
        if isinstance(node, ast.FunctionDef):
            current_func = node.name
            for dec in node.decorator_list:
                if "cache" in ast.dump(dec).lower() or "lru_cache" in ast.dump(dec).lower():
                    insights["has_memo"] = True
                    insights["evidence"].append({
                        "line": getattr(dec, "lineno", node.lineno),
                        "snippet": _snippet(getattr(dec, "lineno", node.lineno)),
                        "finding": "Memoization decorator detected",
                    })
        if isinstance(node, (ast.For, ast.While)):
            loop_depth += 1
            if loop_depth > insights["max_loop_depth"]:
                insights["max_loop_depth"] = loop_depth
            if loop_depth >= 2:
                insights["evidence"].append({
                    "line": node.lineno,
                    "snippet": _snippet(node.lineno),
                    "finding": f"Nested loop depth {loop_depth}",
                })
        if isinstance(node, ast.Call) and current_func:
            called = (
                node.func.id if isinstance(node.func, ast.Name)
                else (node.func.attr if isinstance(node.func, ast.Attribute) else None)
            )
            if called == current_func:
                insights["has_recursion"] = True
                insights["evidence"].append({
                    "line": node.lineno,
                    "snippet": _snippet(node.lineno),
                    "finding": f"Recursive call to {current_func}()",
                })
        if isinstance(node, ast.If) and loop_depth == 0:
            for sub in ast.walk(node):
                if isinstance(sub, ast.Return):
                    insights["has_early_return"] = True
                    break
        for child in ast.iter_child_nodes(node):
            walk_depth(child, loop_depth, current_func)

    walk_depth(tree, 0, None)
    return insights


def analyze_single_submission(
    sub: LeetCodeSubmission,
    code_rec: Optional[SubmissionCodeRecord],
    difficulty: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    """
    Analyzes actual retrieved source code + execution outcome into structured findings
    with supporting line-level code evidence. Returns None if no source code is available.
    """
    code = (code_rec.source_code if code_rec else "") or ""
    if not code.strip():
        return None

    lower = code.lower()
    raw_lines = code.splitlines()
    lang = (sub.lang or "unknown").lower()

    patterns: List[str] = []
    mistakes: List[str] = []
    suggestions: List[str] = []
    evidence: List[Dict[str, Any]] = []

    def _find_first_line(tokens: List[str], label: str) -> None:
        for idx, line in enumerate(raw_lines, 1):
            ll = line.lower()
            if any(tok in ll for tok in tokens):
                evidence.append({"line": idx, "snippet": line.strip()[:120], "finding": label})
                return

    if any(k in lower for k in ["dict(", "{}", "hashmap", "unordered_map", "hashset", "new map", "new set", "counter(", "defaultdict"]):
        patterns.append("Hash Table / Frequency Map")
        _find_first_line(["dict(", "{}", "hashmap", "unordered_map", "hashset", "new map", "new set", "counter(", "defaultdict"], "Hash-based O(1) lookup structure")
    if any(k in lower for k in ["heapq", "priorityqueue", "priority_queue"]):
        patterns.append("Heap / Priority Queue")
        _find_first_line(["heapq", "priorityqueue", "priority_queue"], "Heap / Priority Queue usage")
    if any(k in lower for k in ["deque", "queue<", "linkedlist<", "bfs"]):
        patterns.append("Queue / BFS")
        _find_first_line(["deque", "queue<", "bfs"], "Queue / BFS traversal")
    if any(k in lower for k in ["stack", ".pop()", "monotonic"]):
        patterns.append("Stack / Monotonic Stack")
    if any(k in lower for k in ["left", "right", "low", "high"]) and "mid" in lower:
        patterns.append("Binary Search")
        _find_first_line(["mid"], "Binary Search midpoint division")
    elif any(k in lower for k in ["left", "right", "slow", "fast"]):
        patterns.append("Two Pointers / Sliding Window")
    if any(k in lower for k in ["dp[", "dp =", "memo", "lru_cache", "@cache"]):
        patterns.append("Dynamic Programming")
        _find_first_line(["dp[", "dp =", "memo", "lru_cache", "@cache"], "DP state / memoization table")
    if any(k in lower for k in [".sort(", "sorted(", "arrays.sort", "std::sort"]):
        patterns.append("Sorting")
        _find_first_line([".sort(", "sorted(", "arrays.sort", "std::sort"], "O(N log N) sorting step")
    if any(k in lower for k in ["dfs", "visited", "adj", "union(", "find("]):
        patterns.append("Graph / Tree Traversal")

    is_python = "python" in lang or ("def " in lower and "{" not in code)
    ast_info = _detect_python_ast_insights(code) if is_python else None

    if ast_info:
        evidence.extend(ast_info["evidence"][:5])
        if not ast_info["syntax_valid"]:
            mistakes.append("Syntax error in Python source code")

    if ast_info and ast_info["syntax_valid"]:
        loop_depth = ast_info["max_loop_depth"]
        has_rec = ast_info["has_recursion"]
        has_memo = ast_info["has_memo"] or any(k in lower for k in ["memo", "dp", "cache"])
        has_guard = ast_info["has_early_return"]
    else:
        lines_ind = [(idx, len(l) - len(l.lstrip()), l.strip()) for idx, l in enumerate(raw_lines, 1) if l.strip()]
        loop_depth = 0
        for i, (lineno, ind, txt) in enumerate(lines_ind):
            if re.match(r"^(for|while)\b", txt.lower()):
                loop_depth = max(loop_depth, 1)
                for j in range(i + 1, min(i + 15, len(lines_ind))):
                    if lines_ind[j][1] > ind and re.match(r"^(for|while)\b", lines_ind[j][2].lower()):
                        loop_depth = max(loop_depth, 2)
                        evidence.append({"line": lines_ind[j][0], "snippet": lines_ind[j][2][:120], "finding": "Nested loop depth 2"})
                        break
        has_rec = "dfs(" in lower or "helper(" in lower or "solve(" in lower
        has_memo = any(k in lower for k in ["memo", "dp[", "cache"])
        has_guard = bool(re.search(r"\bif\s*\(?.*(empty|null|none|==\s*0|len\()", lower))

    if has_rec and "Recursion / Backtracking" not in patterns:
        patterns.append("Recursion / Backtracking")

    if loop_depth >= 3:
        time_comp = "O(N^3)"
        tier = "inefficient"
        mistakes.append("Triple-nested loops causing cubic time risk")
        suggestions.append("Reduce loop nesting via prefix sums, hashing, or sorting + two pointers.")
    elif loop_depth == 2:
        time_comp = "O(N^2)"
        if sub.status_code == "TLE":
            tier = "inefficient"
            mistakes.append("Quadratic O(N^2) nested loop triggered Time Limit Exceeded")
            suggestions.append("Replace inner linear scan with a Hash Map, Binary Search, or Sliding Window to reach O(N) or O(N log N).")
        else:
            tier = "inefficient" if (difficulty in ("Easy", "Medium") and "Dynamic Programming" not in patterns) else "acceptable"
            if tier == "inefficient":
                mistakes.append("Nested loop O(N^2) approach may not scale for large N")
                suggestions.append("Consider whether a hash table or two-pointer scan can eliminate the inner loop.")
    elif "Binary Search" in patterns:
        time_comp = "O(log N)" if loop_depth <= 1 else "O(N log N)"
        tier = "optimal"
    elif "Sorting" in patterns or "Heap / Priority Queue" in patterns:
        time_comp = "O(N log N)"
        tier = "optimal"
    elif has_rec and not has_memo and "Dynamic Programming" not in patterns:
        time_comp = "O(2^N)"
        tier = "inefficient" if sub.status_code == "TLE" else "acceptable"
        if sub.status_code == "TLE":
            mistakes.append("Unmemoized recursion caused exponential TLE")
            suggestions.append("Add memoization (@lru_cache / dp table) to cache overlapping subproblems.")
    elif loop_depth == 1 or patterns:
        time_comp = "O(N)"
        tier = "optimal"
    else:
        time_comp = "O(1)"
        tier = "optimal"

    uses_aux = any(
        p in patterns
        for p in ("Hash Table / Frequency Map", "Dynamic Programming", "Heap / Priority Queue", "Queue / BFS", "Stack / Monotonic Stack")
    )
    space_comp = "O(N)" if (uses_aux or has_rec) else "O(1)"

    if sub.status_code == "WA":
        if not has_guard:
            mistakes.append("Missing explicit empty/zero/null boundary check (WA risk)")
            suggestions.append("Add early guard checks for empty inputs, single-element cases, and boundary indices.")
        if code_rec and code_rec.last_testcase:
            mistakes.append("Failed edge/corner testcase on Wrong Answer")
            evidence.append({"line": 1, "snippet": f"Last failed testcase: {str(code_rec.last_testcase)[:90]}", "finding": "Failing testcase evidence"})
            suggestions.append("Dry-run your loop invariants and off-by-one conditions against the failing testcase.")
        if not mistakes:
            mistakes.append("Logical / edge-case mismatch (Wrong Answer)")
    elif sub.status_code == "MLE":
        mistakes.append("Excessive memory allocation (Memory Limit Exceeded)")
        suggestions.append("Optimize DP table space to 1D rolling array or release unused references.")
    elif sub.status_code == "RE":
        err_snip = code_rec.runtime_error[:120] if code_rec and code_rec.runtime_error else "index/null/recursion error"
        mistakes.append(f"Runtime failure: {err_snip}")
        suggestions.append("Verify array bounds, division-by-zero guards, and base cases before indexing.")
    elif sub.status_code == "CE":
        mistakes.append("Compilation error in submitted code")
        suggestions.append("Check imports, type signatures, and bracket/syntax matching.")

    if not has_guard and sub.status_code != "AC" and "Missing explicit empty/zero/null boundary check (WA risk)" not in mistakes:
        suggestions.append("Add explicit base-case and boundary guards at the top of the function.")

    if not patterns:
        patterns.append("Iterative / Direct Logic")

    base_q = 0.85 if sub.status_code == "AC" else 0.45
    if tier == "optimal":
        base_q += 0.10
    elif tier == "inefficient":
        base_q -= 0.18
    if code_rec and code_rec.runtime_percentile and code_rec.runtime_percentile >= 75:
        base_q += 0.04
    base_q -= min(0.25, 0.07 * len(mistakes))
    quality_score = round(max(0.10, min(0.99, base_q)), 3)

    summary = (
        f"{sub.title} ({sub.status_code}, {sub.lang or 'N/A'}): "
        f"Detected {', '.join(patterns[:3])}; estimated {time_comp} time / {space_comp} space ({tier})."
    )

    return {
        "language": sub.lang or "unknown",
        "detected_patterns": patterns,
        "estimated_time_complexity": time_comp,
        "estimated_space_complexity": space_comp,
        "complexity_tier": tier,
        "code_quality_score": quality_score,
        "recurring_mistakes": mistakes,
        "optimization_suggestions": suggestions,
        "code_evidence": evidence[:8],
        "summary": summary,
    }


def run_pending_code_analysis(
    user: User,
    session: Session,
    batch_limit: int = 200,
    force: bool = False,
    process_all: bool = False,
) -> Dict[str, Any]:
    """
    Phase 3: Runs AST + pattern + mistake analysis ONLY on submissions with actual retrieved
    source code (`code_fetch_status == 'SUCCESS'`), storing line-level code evidence in
    `code_analysis_findings`. Never fabricates findings when source code is missing.
    """
    analyzed_total = 0
    skipped_no_code = 0

    while True:
        q = session.query(LeetCodeSubmission).filter(
            LeetCodeSubmission.user_id == user.id,
            LeetCodeSubmission.code_fetch_status == "SUCCESS",
        )
        if not force:
            q = q.filter(LeetCodeSubmission.analysis_status == "PENDING")

        subs = q.order_by(LeetCodeSubmission.submitted_at.desc()).limit(batch_limit).all()
        if not subs:
            break

        qids = {s.frontend_question_id for s in subs if s.frontend_question_id}
        diff_map = {}
        if qids:
            for p in session.query(Problem).filter(Problem.frontend_question_id.in_(qids)).all():
                diff_map[p.frontend_question_id] = p.difficulty.value if hasattr(p.difficulty, "value") else str(p.difficulty)

        now = datetime.now(timezone.utc)
        batch_analyzed = 0
        for sub in subs:
            code_rec = session.query(SubmissionCodeRecord).filter_by(submission_id=sub.id).first()
            result = analyze_single_submission(sub, code_rec, difficulty=diff_map.get(sub.frontend_question_id))
            if result is None:
                sub.analysis_status = "SKIPPED"
                skipped_no_code += 1
                continue

            existing = session.query(CodeAnalysisFinding).filter_by(submission_id=sub.id).first()
            if existing:
                for k, v in result.items():
                    setattr(existing, k, v)
                existing.analysis_engine = "static"
                existing.confidence_score = 0.82 if (sub.lang or "").lower().startswith("python") else 0.70
                existing.testcase_evidence = (
                    {
                        "total_correct": code_rec.total_correct,
                        "total_testcases": code_rec.total_testcases,
                        "last_testcase": code_rec.last_testcase,
                    }
                    if code_rec and code_rec.total_testcases is not None
                    else {"status": "unavailable"}
                )
                existing.analyzed_at = now
            else:
                session.add(
                    CodeAnalysisFinding(
                        submission_id=sub.id,
                        user_id=user.id,
                        analysis_engine="static",
                        confidence_score=0.82 if (sub.lang or "").lower().startswith("python") else 0.70,
                        testcase_evidence=(
                            {
                                "total_correct": code_rec.total_correct,
                                "total_testcases": code_rec.total_testcases,
                                "last_testcase": code_rec.last_testcase,
                            }
                            if code_rec and code_rec.total_testcases is not None
                            else {"status": "unavailable"}
                        ),
                        analyzed_at=now,
                        **result,
                    )
                )
            sub.analysis_status = "DONE"
            batch_analyzed += 1
            analyzed_total += 1

        session.commit()
        if not process_all or batch_analyzed == 0 or force:
            break

    return {
        "status": "success",
        "analyzed_now": analyzed_total,
        "skipped_no_code": skipped_no_code,
        "summary": get_code_analysis_summary(user, session),
    }


def get_code_analysis_summary(user: User, session: Session) -> Dict[str, Any]:
    """Aggregates cached CodeAnalysisFinding records into patterns, complexity tiers, and recurring mistakes."""
    total_subs = session.query(LeetCodeSubmission).filter_by(user_id=user.id).count()
    done_subs = session.query(LeetCodeSubmission).filter_by(user_id=user.id, analysis_status="DONE").count()
    pending_subs = session.query(LeetCodeSubmission).filter_by(user_id=user.id, analysis_status="PENDING").count()

    findings = (
        session.query(CodeAnalysisFinding)
        .filter_by(user_id=user.id)
        .order_by(CodeAnalysisFinding.analyzed_at.desc())
        .all()
    )

    pattern_counts: Dict[str, int] = {}
    mistake_counts: Dict[str, int] = {}
    tier_counts: Dict[str, int] = {"optimal": 0, "acceptable": 0, "inefficient": 0}
    quality_scores: List[float] = []

    for f in findings:
        tier_counts[f.complexity_tier] = tier_counts.get(f.complexity_tier, 0) + 1
        quality_scores.append(float(f.code_quality_score))
        for pat in f.detected_patterns or []:
            pattern_counts[pat] = pattern_counts.get(pat, 0) + 1
        for m in f.recurring_mistakes or []:
            mistake_counts[m] = mistake_counts.get(m, 0) + 1

    top_patterns = [
        {"pattern": k, "count": v}
        for k, v in sorted(pattern_counts.items(), key=lambda x: x[1], reverse=True)[:8]
    ]
    top_mistakes = [
        {"mistake": k, "count": v}
        for k, v in sorted(mistake_counts.items(), key=lambda x: x[1], reverse=True)[:8]
    ]

    return {
        "total_submissions": total_subs,
        "analyzed_count": done_subs,
        "pending_analysis_count": pending_subs,
        "average_code_quality": round(sum(quality_scores) / len(quality_scores), 3) if quality_scores else 0.0,
        "complexity_tiers": tier_counts,
        "top_patterns": top_patterns,
        "recurring_mistakes": top_mistakes,
        "recent_findings": [
            {
                "submission_id": str(f.submission_id),
                "language": f.language,
                "detected_patterns": f.detected_patterns,
                "time_complexity": f.estimated_time_complexity,
                "space_complexity": f.estimated_space_complexity,
                "complexity_tier": f.complexity_tier,
                "code_quality_score": f.code_quality_score,
                "recurring_mistakes": f.recurring_mistakes,
                "optimization_suggestions": f.optimization_suggestions,
                "code_evidence": getattr(f, "code_evidence", []) or [],
                "analysis_engine": getattr(f, "analysis_engine", "static") or "static",
                "confidence_score": getattr(f, "confidence_score", 0.75),
                "testcase_evidence": getattr(f, "testcase_evidence", None) or {"status": "unavailable"},
                "summary": f.summary,
                "analyzed_at": f.analyzed_at.isoformat() if f.analyzed_at else None,
            }
            for f in findings[:10]
        ],
    }
