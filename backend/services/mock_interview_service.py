import ast
import random
import re
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from sqlalchemy import not_
from sqlalchemy.orm import Session

from backend.db.models import (
    Attempt,
    DifficultyLevel,
    HintLevel,
    InterviewStatus,
    MockInterview,
    MockInterviewTranscript,
    Problem,
    ProblemTopic,
    Topic,
    User,
    UserSkill,
    UserSolvedProblem,
)
from backend.services.attempt_service import record_problem_attempt
from backend.services.code_runner_service import execute_interview_code
from backend.services.problem_content_service import ensure_problem_content
from backend.services.topic_utils import normalize_topic_name

TOPIC_GUIDANCE: Dict[str, Dict[str, str]] = {
    "Heap": {
        "nudge": "Think about maintaining a bounded k-element min-heap or max-heap as you stream through the elements.",
        "outline": "1. Define heap ordering (min-heap vs max-heap). 2. Push elements while maintaining size/invariant in O(log k). 3. Extract the target result from the heap.",
        "edge_cases": "What happens when k exceeds the input size, or when duplicate priorities exist?",
    },
    "DP": {
        "nudge": "Identify the overlapping subproblems and what minimal state (index, remaining capacity, or last choice) uniquely defines a subproblem.",
        "outline": "1. Define dp[state] clearly in words. 2. Write the recurrence relation and base cases. 3. Choose top-down memoization or bottom-up tabulation and optimize space if only the previous row is needed.",
        "edge_cases": "Check empty/zero-length base cases, negative values, and integer overflow on state transitions.",
    },
    "Graphs": {
        "nudge": "Model the entities as nodes and relationships as edges, then decide between BFS (shortest unweighted path), DFS (connectivity/cycles), or topological sort.",
        "outline": "1. Build adjacency list + visited set (or in-degree array). 2. Traverse from source nodes while guarding against cycles. 3. Aggregate connected component or shortest-path results.",
        "edge_cases": "Have you accounted for disconnected components, self-loops, or cycles in a directed graph?",
    },
    "Trees": {
        "nudge": "Decide whether pre-order, in-order, post-order DFS, or level-order BFS gives you the subtree information you need at each node.",
        "outline": "1. Handle null root base case. 2. Recurse on left/right subtrees (or use a BFS queue). 3. Combine child results cleanly at the parent node.",
        "edge_cases": "Consider skewed trees (O(N) recursion depth), single-node trees, and negative node values.",
    },
    "Sliding Window": {
        "nudge": "Maintain a dynamic window [left, right] with a frequency map or counter; expand right and shrink left only while the window invariant is violated.",
        "outline": "1. Initialize left=0 and window state. 2. Advance right pointer and update state. 3. Shrink left while invalid and record the optimal window.",
        "edge_cases": "Verify empty string/array behavior and when no valid window exists at all.",
    },
    "Two Pointers": {
        "nudge": "If the array is sorted (or can be sorted), try placing pointers at both ends or using slow/fast pointers to eliminate the inner loop.",
        "outline": "1. Initialize pointer positions. 2. Move pointers monotonically based on comparison against target/invariant. 3. Stop when pointers cross.",
        "edge_cases": "How do you skip duplicates safely and handle arrays of length 0 or 1?",
    },
    "BinarySearch": {
        "nudge": "Look for a monotonic predicate f(mid) so you can discard half the search space each iteration in O(log N).",
        "outline": "1. Define inclusive/exclusive bounds [low, high]. 2. Check mid safely via low + (high - low) // 2. 3. Narrow bounds without infinite loops.",
        "edge_cases": "Watch out for off-by-one termination (low < high vs low <= high) and single-element inputs.",
    },
    "Hashing": {
        "nudge": "Can you trade O(N) auxiliary space with a hash map or hash set to turn repeated O(N) lookups into O(1) average time?",
        "outline": "1. Choose key/value representation. 2. Query complement or seen state in one pass. 3. Update map after checking to avoid self-pairing.",
        "edge_cases": "Check duplicate keys, hash collisions/mutable keys, and empty collections.",
    },
    "Stack": {
        "nudge": "Think about whether a LIFO stack or a monotonic increasing/decreasing stack tracks unresolved elements until a matching/greater element appears.",
        "outline": "1. Push indices/values onto stack. 2. Pop while current element violates monotonic or matching rule. 3. Process remaining stack elements at the end.",
        "edge_cases": "Check unmatched opening tokens remaining on the stack at the end of traversal.",
    },
}


def _parse_difficulty(difficulty: Optional[str]) -> DifficultyLevel:
    d = (difficulty or "Medium").strip().lower()
    if d == "easy":
        return DifficultyLevel.EASY
    if d == "hard":
        return DifficultyLevel.HARD
    return DifficultyLevel.MEDIUM


def create_mock_interview(
    user_id: uuid.UUID,
    target_topics: Optional[List[str]] = None,
    time_limit_minutes: int = 45,
    difficulty: Optional[str] = "Medium",
    interview_type: Optional[str] = "DSA",
    role: Optional[str] = "Software Engineer",
    session: Session = None,
) -> Dict[str, Any]:
    """
    Creates a new AI Mock Interview Session.
    Dynamically selects weakest topics, matches unsolved problems by topic & difficulty,
    and initializes a problem-aware Socratic transcript.
    """
    if session is None:
        raise ValueError("Database session is required to create a mock interview.")

    user = session.query(User).filter_by(id=user_id).first()
    if not user:
        raise ValueError(f"User with id={user_id} not found.")

    diff_enum = _parse_difficulty(difficulty)

    # 1. Resolve target topics dynamically (normalize aliases)
    resolved_topics: List[str] = []
    if target_topics:
        for t in target_topics:
            canon = normalize_topic_name(t)
            if canon and canon not in resolved_topics:
                resolved_topics.append(canon)
    else:
        weak_topics_query = (
            session.query(Topic.name)
            .join(UserSkill, Topic.id == UserSkill.topic_id)
            .filter(UserSkill.user_id == user_id)
            .order_by(UserSkill.skill_score.asc())
            .limit(3)
            .all()
        )
        resolved_topics = [t[0] for t in weak_topics_query]
        if not resolved_topics:
            resolved_topics = [t[0] for t in session.query(Topic.name).limit(3).all()]

    # 2. Exclude already-solved problems first
    solved_qids = {
        int(qid)
        for (qid,) in session.query(UserSolvedProblem.frontend_question_id).filter_by(user_id=user_id).all()
    }
    solved_qids.update(
        int(qid)
        for (qid,) in session.query(Attempt.frontend_question_id).filter_by(user_id=user_id, success=True).all()
    )

    base_q = (
        session.query(Problem)
        .join(ProblemTopic, Problem.frontend_question_id == ProblemTopic.frontend_question_id)
        .join(Topic, ProblemTopic.topic_id == Topic.id)
        .filter(Topic.name.in_(resolved_topics))
        .distinct()
    )
    primary_topic_q = (
        session.query(Problem)
        .join(ProblemTopic, Problem.frontend_question_id == ProblemTopic.frontend_question_id)
        .join(Topic, ProblemTopic.topic_id == Topic.id)
        .filter(Topic.name == resolved_topics[0])
        .distinct()
        if resolved_topics
        else base_q
    )
    if solved_qids:
        unsolved_primary = primary_topic_q.filter(not_(Problem.frontend_question_id.in_(solved_qids)))
        unsolved_topic_probs = base_q.filter(not_(Problem.frontend_question_id.in_(solved_qids)))
    else:
        unsolved_primary = primary_topic_q
        unsolved_topic_probs = base_q

    candidate_problems = unsolved_primary.filter(Problem.difficulty == diff_enum).limit(40).all()
    if not candidate_problems:
        candidate_problems = unsolved_topic_probs.filter(Problem.difficulty == diff_enum).limit(40).all()
    if not candidate_problems:
        candidate_problems = unsolved_topic_probs.limit(40).all()
    if not candidate_problems:
        candidate_problems = base_q.filter(Problem.difficulty == diff_enum).limit(40).all()
    if not candidate_problems:
        candidate_problems = base_q.limit(40).all()
    if not candidate_problems:
        candidate_problems = session.query(Problem).filter(Problem.difficulty == diff_enum).limit(20).all()
    if not candidate_problems:
        raise ValueError("No problems available in PostgreSQL catalog to start a mock interview.")

    selected_problems = random.sample(candidate_problems, min(2, len(candidate_problems)))
    selected_payload = []
    for p in selected_problems:
        p_topics = [
            tname
            for (tname,) in session.query(Topic.name)
            .join(ProblemTopic, Topic.id == ProblemTopic.topic_id)
            .filter(ProblemTopic.frontend_question_id == p.frontend_question_id)
            .all()
        ]
        content_meta = ensure_problem_content(p, session)
        selected_payload.append(
            {
                "frontend_question_id": p.frontend_question_id,
                "title": p.title,
                "title_slug": p.title_slug,
                "difficulty": p.difficulty.value if hasattr(p.difficulty, "value") else str(p.difficulty),
                "expected_time_minutes": p.expected_time_minutes,
                "topics": p_topics,
                "description_text": content_meta["description_text"],
                "examples": content_meta["examples"],
                "constraints": content_meta["constraints"],
                "starter_code": content_meta["starter_code"],
                "sample_test_cases": content_meta["sample_test_cases"],
            }
        )

    primary = selected_payload[0]
    mock = MockInterview(
        user_id=user_id,
        interview_type=interview_type or "DSA",
        role=role or "Software Engineer",
        difficulty=diff_enum,
        target_topics={"topics": resolved_topics, "problems": selected_payload},
        status=InterviewStatus.IN_PROGRESS,
        time_limit_minutes=time_limit_minutes,
    )
    session.add(mock)
    session.flush()

    display_name = user.username or user.leetcode_handle or "Candidate"
    topic_str = ", ".join(primary["topics"] or resolved_topics)
    greeting_text = (
        f"Welcome {display_name} to your {role or 'Software Engineer'} {interview_type or 'DSA'} Mock Interview!\n"
        f"Problem: #{primary['frontend_question_id']} {primary['title']} ({primary['difficulty']}) — Topics: {topic_str}.\n"
        f"You can start coding directly in the editor, run sample tests anytime, or discuss your approach and time/space complexity here."
    )
    session.add(
        MockInterviewTranscript(
            interview_id=mock.id,
            speaker="SYSTEM_AI",
            message_text=greeting_text,
        )
    )
    session.commit()

    return {
        "interview_id": str(mock.id),
        "user_id": str(user_id),
        "interview_type": mock.interview_type,
        "role": mock.role,
        "difficulty": mock.difficulty.value,
        "status": mock.status.value,
        "time_limit_minutes": mock.time_limit_minutes,
        "target_topics": resolved_topics,
        "problems": selected_payload,
        "initial_message": greeting_text,
    }


def run_interview_code(
    interview_id: uuid.UUID,
    language: str,
    code: str,
    custom_input: Optional[str] = None,
    session: Session = None,
) -> Dict[str, Any]:
    """Executes candidate code against the interview problem's sample test cases or custom input."""
    if session is None:
        raise ValueError("Database session is required.")
    mock = session.query(MockInterview).filter_by(id=interview_id).first()
    if not mock:
        raise ValueError(f"Mock interview id={interview_id} not found.")

    problems = (mock.target_topics or {}).get("problems", [])
    primary = problems[0] if problems else {}
    sample_cases = primary.get("sample_test_cases") or []
    return execute_interview_code(
        language=language,
        code=code,
        sample_test_cases=sample_cases,
        custom_input=custom_input,
    )


def _pick_non_repeating(candidates: List[str], prior_ai_messages: List[str]) -> str:
    for msg in candidates:
        if msg not in prior_ai_messages:
            return msg
    return candidates[len(prior_ai_messages) % len(candidates)]


def generate_socratic_response(
    interview_id: uuid.UUID,
    user_message: str,
    requested_hint: Optional[str] = None,
    current_code: Optional[str] = None,
    language: Optional[str] = None,
    session: Session = None,
) -> Dict[str, Any]:
    """
    Generates a contextual, non-repeating Socratic interviewer response grounded in
    the actual interview problem, its topics, the candidate's live code, and the transcript.
    """
    if session is None:
        raise ValueError("Database session is required to process mock interview transcript.")

    mock = session.query(MockInterview).filter_by(id=interview_id).first()
    if not mock:
        raise ValueError(f"Mock interview id={interview_id} not found.")

    hint_enum = None
    if requested_hint:
        hint_key = str(requested_hint).strip().upper()
        if hint_key in HintLevel.__members__:
            hint_enum = HintLevel[hint_key]
        elif str(requested_hint).lower() in ("true", "1", "hint"):
            hint_enum = HintLevel.SMALL_NUDGE

    prior_transcripts = (
        session.query(MockInterviewTranscript)
        .filter_by(interview_id=interview_id)
        .order_by(MockInterviewTranscript.timestamp.asc())
        .all()
    )
    prior_ai_messages = [t.message_text for t in prior_transcripts if t.speaker == "SYSTEM_AI"]
    user_turn_count = sum(1 for t in prior_transcripts if t.speaker == "USER")

    session.add(
        MockInterviewTranscript(
            interview_id=interview_id,
            speaker="USER",
            message_text=user_message or (f"[Requested hint: {hint_enum.value}]" if hint_enum else ""),
            hint_given=hint_enum,
        )
    )

    problems = (mock.target_topics or {}).get("problems", [])
    primary = problems[0] if problems else {"frontend_question_id": 0, "title": "this challenge", "difficulty": "Medium", "topics": []}
    prob_title = primary.get("title", "this challenge")
    prob_topics = primary.get("topics") or (mock.target_topics or {}).get("topics", ["Arrays"])
    target_topic_list = (mock.target_topics or {}).get("topics", [])
    matched_targets = [t for t in prob_topics if t in target_topic_list]
    primary_topic = matched_targets[0] if matched_targets else (prob_topics[0] if prob_topics else "Arrays")
    guidance = TOPIC_GUIDANCE.get(
        primary_topic,
        {
            "nudge": f"Think about the core {primary_topic} invariant that lets you avoid redundant work in {prob_title}.",
            "outline": f"1. Start from brute-force for {prob_title}. 2. Eliminate repeated scans using {primary_topic}. 3. Verify edge cases.",
            "edge_cases": "Check empty inputs, single-element inputs, duplicates, and boundary indices.",
        },
    )

    if hint_enum == HintLevel.CLARIFICATION:
        response_text = (
            f"Clarification for '{prob_title}': Focus on input constraints and boundary conditions. "
            f"{guidance['edge_cases']}"
        )
    elif hint_enum == HintLevel.SMALL_NUDGE:
        response_text = f"Hint ({primary_topic}) for '{prob_title}': {guidance['nudge']}"
    elif hint_enum == HintLevel.APPROACH_OUTLINE:
        response_text = f"Approach Outline for '{prob_title}' ({primary_topic}): {guidance['outline']}"
    elif hint_enum == HintLevel.FULL_SOLUTION:
        response_text = (
            f"Structured Solution Strategy for '{prob_title}': {guidance['outline']} "
            f"Pay special attention to: {guidance['edge_cases']}"
        )
    else:
        # Try optional Gemini-powered code-aware interviewer when GEMINI_API_KEY is configured
        llm_reply = None
        gemini_key = os.getenv("GEMINI_API_KEY", "").strip()
        if gemini_key:
            try:
                from google import genai
                client = genai.Client(api_key=gemini_key)
                code_ctx = (current_code or "").strip()[:1800]
                prompt = (
                    f"You are a concise, encouraging technical interviewer conducting a {mock.role or 'Software Engineer'} "
                    f"coding interview on LeetCode problem '#{primary.get('frontend_question_id')} {prob_title}' ({primary.get('difficulty')}, topics: {', '.join(prob_topics)}).\n"
                    f"Candidate language: {language or 'Python'}.\n"
                    f"Candidate current code:\n```\n{code_ctx}\n```\n"
                    f"Candidate said: {user_message}\n"
                    f"Respond in 2-3 concise sentences: acknowledge their point/code, ask one sharp follow-up about edge cases, invariants, or complexity, and do not give away the full solution."
                )
                resp = client.models.generate_content(model="gemini-2.5-flash", contents=prompt)
                if getattr(resp, "text", None):
                    llm_reply = resp.text.strip()
            except Exception:
                llm_reply = None

        if llm_reply:
            response_text = llm_reply
        else:
            lower_msg = (user_message or "").lower()
            code_len = len((current_code or "").strip())
            if any(kw in lower_msg for kw in ["o(", "complexity", "big o", "space", "time", "log"]):
                candidates = [
                    f"Good complexity analysis for '{prob_title}'. Can you tighten the auxiliary space or explain the worst-case bound?",
                    f"Understood on the asymptotic bound. What input shape triggers your worst-case runtime in '{prob_title}'?",
                ]
            elif any(kw in lower_msg for kw in ["edge", "null", "empty", "duplicate", "overflow", "negative", "boundary"]):
                candidates = [
                    f"Good catch on edge cases. {guidance['edge_cases']} Walk me through a quick dry run on a minimal tricky input.",
                    f"Solid boundary awareness. Once you handle that edge case in '{prob_title}', test it against sample cases in the runner.",
                ]
            elif any(kw in lower_msg for kw in ["dp", "memo", "tabulation", "heap", "tree", "graph", "bfs", "dfs", "hash", "map", "pointer", "window", "stack", "binary search", "sort"]):
                candidates = [
                    f"Nice intuition applying that technique to '{prob_title}'. What is the invariant you maintain on each step, and what is the resulting time/space complexity?",
                    f"That direction fits {primary_topic} well. How does your {language or 'code'} implementation handle {guidance['edge_cases'].lower()}",
                ]
            elif code_len > 80 and any(kw in lower_msg for kw in ["check", "review", "code", "done", "ready", "bug", "error", "look"]):
                code_eval_live = _analyze_code_quality(current_code or "", "", prob_topics)
                candidates = [
                    f"I reviewed your {language or 'current'} code (est. {code_eval_live['time_complexity']} time, {code_eval_live['space_complexity']} space). {code_eval_live['feedback']} Have you clicked Run Tests yet?",
                    f"Your {language or 'solution'} looks structured (~{code_eval_live['time_complexity']}). Trace one edge case line-by-line to be sure there are no off-by-one issues.",
                ]
            elif any(kw in lower_msg for kw in ["class ", "def ", "public ", "function ", "for ", "while ", "return "]):
                candidates = [
                    f"Your code structure for '{prob_title}' is taking shape. Trace through one non-trivial example line by line to verify there are no off-by-one bugs.",
                    f"Clean implementation sketch. Could any branch or loop in your '{prob_title}' code perform redundant work on large inputs?",
                ]
            else:
                stage_prompts = [
                    f"For '{prob_title}' ({primary_topic}), start by stating a brute-force baseline and then explain what bottleneck you want to optimize.",
                    f"How does {primary_topic} help reduce the search space or repeated computation in '{prob_title}'?",
                    f"What will your time and space complexity be for '{prob_title}', and what edge cases could break a naive pass?",
                    f"Walk me through a concrete dry run of your algorithm on a small test case for '{prob_title}'.",
                ]
                candidates = [stage_prompts[min(user_turn_count, len(stage_prompts) - 1)], *stage_prompts]
            response_text = _pick_non_repeating(candidates, prior_ai_messages)

    session.add(
        MockInterviewTranscript(
            interview_id=interview_id,
            speaker="SYSTEM_AI",
            message_text=response_text,
            hint_given=hint_enum,
        )
    )
    session.commit()

    return {
        "interview_id": str(interview_id),
        "speaker": "SYSTEM_AI",
        "message_text": response_text,
        "hint_given": hint_enum.value if hint_enum else None,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


def _analyze_code_quality(code_text: str, pseudocode_text: str, prob_topics: List[str]) -> Dict[str, Any]:
    """Evaluates submitted code structurally and estimates asymptotic complexity."""
    cleaned = (code_text or "").strip()
    non_comment_lines = [
        line.strip()
        for line in cleaned.splitlines()
        if line.strip() and not line.strip().startswith(("//", "#", "/*", "*"))
    ]
    effective_code = "\n".join(non_comment_lines)
    lower_code = effective_code.lower()

    has_function = bool(re.search(r"\b(def |class |public |int |void |vector|function |const .*=>)", effective_code))
    has_return = "return" in lower_code
    has_loop_or_rec = any(kw in lower_code for kw in ["for ", "for(", "while ", "while(", "dfs(", "solve(", "dp["])
    has_conditional = any(kw in lower_code for kw in ["if ", "if(", "elif ", "else"])
    is_stub = len(effective_code) < 35 or "pass" in non_comment_lines or "return 0;" in lower_code and not has_loop_or_rec

    # Try Python AST check if code looks like Python
    syntax_bonus = 0.0
    if "def " in lower_code and "{" not in effective_code:
        try:
            ast.parse(cleaned)
            syntax_bonus = 0.12
        except SyntaxError:
            syntax_bonus = -0.10

    algo_terms = ["map", "dict", "set", "heapq", "priorityqueue", "deque", "queue", "stack", "dp", "mid", "left", "right", "visited", "memo"]
    uses_ds = any(t in lower_code for t in algo_terms)

    checklist_hits = sum([has_function, has_return, has_loop_or_rec, has_conditional, uses_ds])
    if not cleaned:
        code_score = 0.20
    elif is_stub:
        code_score = 0.38
    else:
        code_score = min(0.96, max(0.35, 0.28 + (checklist_hits * 0.12) + syntax_bonus + (0.05 if len(pseudocode_text.strip()) > 30 else 0.0)))

    # Estimate complexity from code structure
    loop_count = len(re.findall(r"\b(for|while)\b", lower_code))
    if "heapq" in lower_code or "priorityqueue" in lower_code or "sort(" in lower_code or "arrays.sort" in lower_code:
        time_comp = "O(N log N)"
        complexity_fn = lambda n: int(round(n * max(1, (n.bit_length() - 1))))
    elif loop_count >= 2 and ("mid" not in lower_code):
        # Heuristic check for nested vs sequential loops
        lines_indent = [(len(l) - len(l.lstrip()), l.strip().lower()) for l in cleaned.splitlines() if l.strip()]
        nested = False
        for i in range(len(lines_indent)):
            if re.match(r"^(for|while)\b", lines_indent[i][1]):
                for j in range(i + 1, min(i + 12, len(lines_indent))):
                    if lines_indent[j][0] > lines_indent[i][0] and re.match(r"^(for|while)\b", lines_indent[j][1]):
                        nested = True
                        break
        if nested:
            time_comp = "O(N^2)"
            complexity_fn = lambda n: n * n
        else:
            time_comp = "O(N)"
            complexity_fn = lambda n: n
    elif "mid" in lower_code and ("left" in lower_code or "low" in lower_code):
        time_comp = "O(log N)"
        complexity_fn = lambda n: max(1, n.bit_length())
    elif loop_count >= 1 or has_loop_or_rec:
        time_comp = "O(N)"
        complexity_fn = lambda n: n
    else:
        time_comp = "O(1)"
        complexity_fn = lambda n: 1

    space_comp = "O(N)" if uses_ds or "dp" in lower_code else "O(1)"
    space_fn = (lambda n: n) if space_comp == "O(N)" else (lambda n: 1)

    graph_data = [{"n": n, "time": complexity_fn(n), "space": space_fn(n)} for n in [10, 100, 1000, 10000]]
    topic_label = prob_topics[0] if prob_topics else "DSA"
    feedback = (
        f"Analyzed {len(non_comment_lines)} executable lines targeting {topic_label}. "
        f"{'Good use of structured data structures and control flow.' if uses_ds and not is_stub else 'Consider completing the core loop/data-structure logic and handling edge cases explicitly.'}"
    )

    return {
        "code_score": round(code_score, 2),
        "time_complexity": time_comp,
        "space_complexity": space_comp,
        "complexity_graph_data": graph_data,
        "feedback": feedback,
    }


def complete_mock_interview(
    interview_id: uuid.UUID,
    submitted_code: Optional[str] = None,
    pseudocode: Optional[str] = None,
    language: Optional[str] = "Python",
    session: Session = None,
) -> Dict[str, Any]:
    """
    Finalizes interview session, evaluates communication, code quality, and time management
    from actual transcripts & submitted code, and feeds performance back into LinUCB.
    """
    if session is None:
        raise ValueError("Database session is required to complete a mock interview.")

    mock = session.query(MockInterview).filter_by(id=interview_id).first()
    if not mock:
        raise ValueError(f"Mock interview id={interview_id} not found.")

    transcripts = (
        session.query(MockInterviewTranscript)
        .filter_by(interview_id=interview_id)
        .order_by(MockInterviewTranscript.timestamp.asc())
        .all()
    )
    hints_count = sum(1 for t in transcripts if t.speaker == "USER" and t.hint_given is not None)
    user_transcripts = [t for t in transcripts if t.speaker == "USER"]
    user_turns = len(user_transcripts)

    # 1. Dynamic Communication Score
    total_user_words = sum(len((t.message_text or "").split()) for t in user_transcripts)
    avg_words_per_turn = (total_user_words / user_turns) if user_turns > 0 else 0.0
    technical_mentions = sum(
        1
        for t in user_transcripts
        if any(
            kw in (t.message_text or "").lower()
            for kw in ["o(", "complexity", "space", "time", "dp", "tree", "graph", "heap", "edge", "invariant", "pointer", "hash"]
        )
    )
    if user_turns == 0 and not (pseudocode or "").strip():
        comm_score = 0.25
    else:
        pseudo_bonus = 0.10 if len((pseudocode or "").strip()) > 30 else 0.0
        comm_score = min(
            0.98,
            max(0.25, 0.30 + min(0.30, avg_words_per_turn * 0.015) + min(0.28, technical_mentions * 0.12) + pseudo_bonus - (hints_count * 0.06)),
        )

    # 2. Structural Code Quality & Live Test Execution
    problems = (mock.target_topics or {}).get("problems", [])
    primary_problem = problems[0] if problems else {}
    prob_topics = primary_problem.get("topics") or (mock.target_topics or {}).get("topics", [])
    code_eval = _analyze_code_quality(submitted_code or "", pseudocode or "", prob_topics)
    code_score = code_eval["code_score"]

    sample_cases = primary_problem.get("sample_test_cases") or []
    exec_result = execute_interview_code(
        language=language or "Python",
        code=submitted_code or "",
        sample_test_cases=sample_cases,
    )
    if exec_result.get("supported") and exec_result.get("results"):
        ran_ok = sum(1 for r in exec_result["results"] if r.get("status") == "RAN")
        total_cases = len(exec_result["results"])
        if total_cases > 0 and ran_ok == 0:
            code_score = min(code_score, 0.40)

    # 3. Time Management Score
    now = datetime.now(timezone.utc)
    started_at = mock.started_at
    if started_at.tzinfo is None:
        started_at = started_at.replace(tzinfo=timezone.utc)
    elapsed_minutes = max(0.5, (now - started_at).total_seconds() / 60.0)
    target_time = float(mock.time_limit_minutes or 45)

    if elapsed_minutes <= target_time:
        time_score = max(0.65, 1.0 - (elapsed_minutes / (target_time * 2.5)))
    else:
        time_score = max(0.35, 1.0 - (elapsed_minutes / (target_time * 1.5)))

    # 4. Composite Performance Index & 4-Dimension Scorecard
    overall_idx = round((0.35 * comm_score) + (0.45 * code_score) + (0.20 * time_score), 3)
    problem_solving_score = round(min(0.98, max(0.25, 0.55 * code_score + 0.45 * comm_score)), 2)
    lang_proficiency = round(min(0.98, max(0.25, code_score if exec_result.get("executed") else code_score * 0.9)), 2)
    rubric = {
        "code_quality": round(code_score, 2),
        "problem_solving": problem_solving_score,
        "language_proficiency": lang_proficiency,
        "technical_communication": round(comm_score, 2),
    }

    mock.status = InterviewStatus.COMPLETED
    mock.completed_at = now
    mock.communication_score = round(comm_score, 2)
    mock.code_quality_score = round(code_score, 2)
    mock.time_management_score = round(time_score, 2)
    mock.overall_performance_index = overall_idx
    mock.submitted_code = submitted_code
    mock.pseudocode = pseudocode
    mock.test_results = exec_result
    mock.rubric_breakdown = rubric

    # Feed real performance back into LinUCB & Attempt log
    if problems and primary_problem.get("frontend_question_id"):
        target_qid = int(primary_problem["frontend_question_id"])
        record_problem_attempt(
            user_id=mock.user_id,
            frontend_question_id=target_qid,
            time_spent_seconds=max(60, int(elapsed_minutes * 60)),
            success=(overall_idx >= 0.60 and code_score >= 0.55),
            submission_count=1,
            hints_used=hints_count,
            session=session,
        )

    session.commit()

    return {
        "interview_id": str(interview_id),
        "status": mock.status.value,
        "problem": primary_problem,
        "communication_score": mock.communication_score,
        "code_quality_score": mock.code_quality_score,
        "time_management_score": mock.time_management_score,
        "overall_performance_index": mock.overall_performance_index,
        "time_complexity": code_eval["time_complexity"],
        "space_complexity": code_eval["space_complexity"],
        "complexity_graph_data": code_eval["complexity_graph_data"],
        "evaluation_feedback": code_eval["feedback"],
        "test_results": exec_result,
        "rubric_breakdown": rubric,
        "hints_used": hints_count,
        "elapsed_minutes": round(elapsed_minutes, 1),
        "completed_at": mock.completed_at.isoformat(),
    }
