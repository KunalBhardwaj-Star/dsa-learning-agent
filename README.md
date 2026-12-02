# DSA Learning Agent

Adaptive Data Structures & Algorithms (DSA) Learning Platform powered by FastAPI, PostgreSQL, React, and Contextual Bandits (`LinUCB` & `LinearThompsonSampling`).

---

## Key Features & Upgraded Architecture

### 1. Data Integrity & LeetCode Synchronization (`backend/services/leetcode_sync.py`)
- **20 Canonical Topics**: Normalized taxonomy (`backend/services/topic_utils.py`) covering `Arrays`, `Strings`, `LinkedList`, `Stack`, `Queue`, `Hashing`, `BinarySearch`, `Trees`, `Trie`, `Heap`, `Graphs`, `UnionFind`, `DP`, `Greedy`, `Backtracking`, `BitManipulation`, `Math`, `Design`, `Two Pointers`, `Sliding Window`.
- **100% Problem-Topic Coverage**: All 4,073+ catalog problems are mapped in `problem_topics` via LeetCode GraphQL `topicTags` with title-keyword fallback (`scripts/populate_problem_topics.py`).
- **Live LeetCode GraphQL Sync**:
  - Syncs `total_solved`, `easy_solved`, `medium_solved`, `hard_solved`, `contest_rating`, `global_ranking`, `current_streak`, `total_active_days`, and `last_synced_at`.
  - Deduplicates and stores accepted submissions in `user_solved_problems`.
  - Computes diminishing-returns topic mastery (`0.30 + 0.65 * (1 - exp(-count / 35))`) blended with on-platform `Attempt` performance.
  - Supports manual fallback import of solved problem IDs/slugs via `POST /leetcode/import-solved`.
  - Background scheduler (`backend/services/scheduler.py`) runs every 15 minutes and safely skips users without a linked handle.
  - Catalog sync (`sync_leetcode_catalog`) updates modified problem metadata and preserves existing catalog rows on network failure.

### 2. Adaptive Recommendation Engine (`app/ml/bandit.py`, `app/ml/reward_engine.py`, `backend/services/recommendation_service.py`)
- **8-Dimensional Context Vector**: `[acc_20, s_graph, s_dp, s_tree, s_greedy, norm_contest_rating, z_speed, decay_factor]` (`app/ml/context_engine.py`).
- **Decomposed LinUCB & Linear Thompson Sampling**:
  - Default `strategy=linucb` (measured 85.0% cumulative regret reduction vs random baseline on `data/simulator.py`).
  - Optional `strategy=thompson` (`LinearThompsonSampling`, 35.5% regret reduction) sharing the same PostgreSQL `bandit_params` `(A_a, b_a)` posterior sufficient statistics.
  - Returns true decomposed `theta_reward`, `exploration_bonus`, `pedagogical_bonus`, and `ucb_score`.
- **Zone of Proximal Development (ZPD) & Weakness Targeting**:
  - Excludes all already-solved problems (`UserSolvedProblem` + successful `Attempt`s).
  - Targets weak topics and matches difficulty (`Easy` / `Medium` / `Hard`) to learner mastery and recent accuracy, with automatic step-down after 3+ consecutive failures.
- **Difficulty- & Growth-Aware Reward (`compute_composite_reward`)**:
  - Scales rewards by difficulty (`Easy=1.0`, `Medium=1.25`, `Hard=1.5`) and adds a weak-topic growth bonus when solving problems in topics below 55% mastery.

### 3. Analytics & Personalized Roadmap (`backend/main.py`, `backend/services/roadmap_service.py`)
- **Accurate Analytics (`/analytics/me`)**: Combines platform-tracked solved problems and synced LeetCode totals (`total_solved`, `easy_solved`, `medium_solved`, `hard_solved`), 0–100 `radar_data`, `accuracy_by_difficulty`, `average_reward`, `average_time_minutes`, `current_streak`, `recent_attempts`, and `completed_interviews_count`.
- **Company Readiness & Skill Gap Roadmap (`/roadmap/me`)**: Normalizes topic aliases across Google, Microsoft, Amazon, Meta, and Adobe requirements, and provides concrete unsolved practice problems for each skill gap.

### 4. Socratic AI Mock Interview Studio (`backend/services/mock_interview_service.py`)
- **Topic-Targeted Selection**: Selects unsolved problems matching the user's #1 weakest topic and requested difficulty.
- **Real-Time WebSocket Socratic Dialogue (`/ws/v1/interview/{interview_id}`)**: Context-aware, non-repeating interviewer prompts and tiered hints (`CLARIFICATION`, `SMALL_NUDGE`, `APPROACH_OUTLINE`, `FULL_SOLUTION`) grounded in the active problem.
- **Structural Code Evaluation**: Evaluates communication, structural code quality (syntax, functions, control flow, data structures), time management, and asymptotic complexity growth, feeding performance back into LinUCB.

### 5. Frontend & Security (`frontend/src/App.jsx`, `backend/services/auth_service.py`)
- **Strict JWT + Email OTP Auth**: Enforces email OTP verification before login, removes mock token / fake user fallbacks, and enforces interview session ownership (`403` on unauthorized access).
- **Full-Stack React UI**: Includes Monaco Code Editor, LinUCB/Thompson strategy switcher, Problem Catalog Browser (`GET /problems`), live solve timer & attempt feedback modal, real WebSocket Interview Studio, Analytics dashboard, Roadmap practice links, and Settings with LeetCode sync & manual solved import.

---

## Setup & Running Locally

### Prerequisites
- Python 3.12+ with virtual environment (`e:\dsa-learning-agent\venv`)
- PostgreSQL running on `127.0.0.1:5432` (configured in `.env`)
- Node.js 18+ for the React frontend

### Start Backend
```powershell
cd e:\dsa-learning-agent
.\venv\Scripts\uvicorn.exe backend.main:app --host 0.0.0.0 --port 8000 --reload
```
API docs available at `http://localhost:8000/docs`.

### Start Frontend
```powershell
cd e:\dsa-learning-agent\frontend
npm run dev
```
App runs at `http://localhost:5173`.

### Populate / Refresh Problem Topics (if needed)
```powershell
cd e:\dsa-learning-agent
.\venv\Scripts\python.exe scripts/populate_problem_topics.py
```

### Run Tests
```powershell
cd e:\dsa-learning-agent
.\venv\Scripts\python.exe -W ignore tests/test_platform_upgrades.py -v
.\venv\Scripts\python.exe -W ignore test_system.py -v
```
