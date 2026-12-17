import os
import sys
import uuid
import unittest
from unittest.mock import MagicMock, patch
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from backend.db.database import SessionLocal
from backend.db.models import (
    CodeAnalysisFinding,
    LeetCodeSubmission,
    RevisionSchedule,
    SubmissionCodeRecord,
    SyncJob,
    Topic,
    User,
    UserSkill,
)
from backend.main import app
from backend.services.auth_service import create_access_token, hash_password


class TestAllSixPhases(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)
        cls.created_user_ids = []

    @classmethod
    def tearDownClass(cls):
        db = SessionLocal()
        try:
            for uid in cls.created_user_ids:
                u = db.query(User).filter_by(id=uid).first()
                if u:
                    db.delete(u)
            db.commit()
        finally:
            db.close()

    def _create_user(self):
        db = SessionLocal()
        try:
            rnd = uuid.uuid4().hex[:6]
            u = User(
                email=f"phase_{rnd}@example.com",
                username=f"phase_{rnd}",
                password_hash=hash_password("Pass123!"),
                is_email_verified=True,
                leetcode_handle=f"lc_{rnd}",
                total_solved=10,
            )
            db.add(u)
            db.flush()
            for t in db.query(Topic).all():
                db.add(UserSkill(user_id=u.id, topic_id=t.id, skill_score=0.45))
            db.commit()
            self.created_user_ids.append(u.id)
            token = create_access_token({"sub": str(u.id), "username": u.username, "email": u.email})
            return u.id, {"Authorization": f"Bearer {token}"}
        finally:
            db.close()

    def test_phases_1_to_6_end_to_end(self):
        uid, H = self._create_user()

        # --- PHASE 1: Paginated ingestion (AC, WA, TLE, MLE, RE, CE), dedup & resumable sync ---
        page1 = {
            "lastKey": "k1",
            "hasNext": True,
            "submissions": [
                {"id": "90001", "title": "Two Sum", "titleSlug": "two-sum", "statusDisplay": "Wrong Answer", "lang": "python3", "runtime": "N/A", "memory": "N/A", "timestamp": "1733000000"},
                {"id": "90002", "title": "Two Sum", "titleSlug": "two-sum", "statusDisplay": "Time Limit Exceeded", "lang": "python3", "runtime": "N/A", "memory": "N/A", "timestamp": "1733000100"},
                {"id": "90003", "title": "Two Sum", "titleSlug": "two-sum", "statusDisplay": "Accepted", "lang": "python3", "runtime": "3 ms", "memory": "17.2 MB", "timestamp": "1733000200"},
            ],
        }
        page2 = {
            "lastKey": None,
            "hasNext": False,
            "submissions": [
                {"id": "90004", "title": "3Sum", "titleSlug": "3sum", "statusDisplay": "Runtime Error", "lang": "python3", "runtime": "N/A", "memory": "N/A", "timestamp": "1733000300"},
                {"id": "90005", "title": "3Sum", "titleSlug": "3sum", "statusDisplay": "Compile Error", "lang": "cpp", "runtime": "N/A", "memory": "N/A", "timestamp": "1733000400"},
                {"id": "90006", "title": "3Sum", "titleSlug": "3sum", "statusDisplay": "Memory Limit Exceeded", "lang": "java", "runtime": "N/A", "memory": "N/A", "timestamp": "1733000500"},
            ],
        }

        # Simulate interruption after page 1, then resume on page 2
        with patch("backend.services.submission_ingestion_service._post_submission_page", side_effect=[(page1, None), (None, "Rate limited")]):
            r_part = self.client.post("/submissions/ingest", headers=H, json={"leetcode_session": "fake_sess", "max_pages": 10})
            self.assertEqual(r_part.status_code, 200)
            p_data = r_part.json()
            self.assertEqual(p_data["status"], "partial")
            self.assertTrue(p_data["resumable"])
            self.assertEqual(p_data["inserted"], 3)
            job_id = p_data["job_id"]

        with patch("backend.services.submission_ingestion_service._post_submission_page", side_effect=[(page2, None)]):
            r_res = self.client.post("/submissions/ingest", headers=H, json={"leetcode_session": "fake_sess", "resume_job_id": job_id})
            self.assertEqual(r_res.status_code, 200)
            res_data = r_res.json()
            self.assertEqual(res_data["status"], "success")
            self.assertEqual(res_data["discovered"], 6)
            self.assertEqual(res_data["inserted"], 6)

        # Re-ingesting page 1 must deduplicate on leetcode_submission_id
        with patch("backend.services.submission_ingestion_service._post_submission_page", side_effect=[(page1, None), (page2, None)]):
            r_dup = self.client.post("/submissions/ingest", headers=H, json={"leetcode_session": "fake_sess"})
            self.assertEqual(r_dup.status_code, 200)
            self.assertEqual(r_dup.json()["inserted"], 0)
            self.assertEqual(r_dup.json()["skipped_duplicates"], 6)

        # --- PHASE 2: Async source code retrieval stored separately ---
        async def fake_fetch_detail(client, sem, lc_sub_id, cookies, headers):
            if lc_sub_id == 90002:
                return lc_sub_id, {
                    "code": "def twoSum(nums, target):\n    for i in range(len(nums)):\n        for j in range(i+1, len(nums)):\n            if nums[i] + nums[j] == target:\n                return [i, j]\n",
                    "runtimePercentile": 10.0,
                    "memoryPercentile": 50.0,
                    "totalCorrect": 50,
                    "totalTestcases": 63,
                }, None
            if lc_sub_id == 90003:
                return lc_sub_id, {
                    "code": "def twoSum(nums, target):\n    seen = {}\n    for i, x in enumerate(nums):\n        if target - x in seen:\n            return [seen[target - x], i]\n        seen[x] = i\n",
                    "runtimePercentile": 92.5,
                    "memoryPercentile": 65.0,
                    "totalCorrect": 63,
                    "totalTestcases": 63,
                }, None
            if lc_sub_id == 90004:
                return lc_sub_id, None, "Unavailable"
            return lc_sub_id, {"code": "class Solution { void f() {} }", "totalCorrect": 0, "totalTestcases": 10}, None

        with patch("backend.services.submission_ingestion_service._fetch_single_submission_detail", side_effect=fake_fetch_detail):
            r_code = self.client.post("/submissions/fetch-code", headers=H, json={"leetcode_session": "fake_sess", "batch_limit": 20})
            self.assertEqual(r_code.status_code, 200)
            c_data = r_code.json()
            self.assertEqual(c_data["succeeded"], 5)
            self.assertEqual(c_data["failed"], 1)

        # --- PHASE 3: AI Code Analysis & Caching (with real line-level code_evidence) ---
        r_ana = self.client.post("/analysis/run", headers=H, json={"batch_limit": 50, "force": False, "process_all": True})
        self.assertEqual(r_ana.status_code, 200)
        a_data = r_ana.json()
        self.assertEqual(a_data["analyzed_now"], 5)  # 90004 had failed code retrieval -> NOT fabricated!
        self.assertGreaterEqual(a_data["summary"]["complexity_tiers"]["inefficient"], 1)
        self.assertGreaterEqual(a_data["summary"]["complexity_tiers"]["optimal"], 1)
        self.assertGreater(len(a_data["summary"]["recent_findings"][0]["code_evidence"]), 0)

        # Re-running without force must not re-analyze cached submissions
        r_ana2 = self.client.post("/analysis/run", headers=H, json={"batch_limit": 50, "force": False, "process_all": True})
        self.assertEqual(r_ana2.json()["analyzed_now"], 0)

        # --- PHASE 4: Learning Profile & Analytics ---
        r_prof = self.client.get("/learning-profile/me", headers=H)
        self.assertEqual(r_prof.status_code, 200)
        prof = r_prof.json()
        self.assertEqual(prof["total_submissions_analyzed_in_profile"], 6)
        self.assertGreater(prof["tle_rate"], 0.0)
        self.assertGreater(prof["inefficient_code_rate"], 0.0)
        self.assertGreater(len(prof["problem_performance_top_struggles"]), 0)

        # --- PHASE 5: Revision Engine, RL Context & Policy Evaluation ---
        r_revs = self.client.post("/revisions/sync", headers=H)
        self.assertEqual(r_revs.status_code, 200)
        rev_data = r_revs.json()
        self.assertGreaterEqual(rev_data["created"], 2)

        due_items = rev_data["due_queue"]
        target_qid = due_items[0]["problem_id"]
        r_comp = self.client.post("/revisions/complete", headers=H, json={"frontend_question_id": target_qid, "recall_quality": 5, "time_spent_seconds": 300})
        self.assertEqual(r_comp.status_code, 200)
        self.assertEqual(r_comp.json()["revision_status"], "SCHEDULED")

        r_rec = self.client.post("/recommendations/next?strategy=linucb", headers=H)
        self.assertEqual(r_rec.status_code, 200)
        self.assertIn("inefficient_findings_count", r_rec.json()["user_context"])

        r_eval = self.client.get("/recommendations/evaluate?n_learners=3&n_rounds=100", headers=H)
        self.assertEqual(r_eval.status_code, 200)
        self.assertEqual(len(r_eval.json()["policies"]), 3)

        # --- PHASE 6: AI Analysis Dashboard Report ---
        r_dash = self.client.get("/ai-dashboard/report", headers=H)
        self.assertEqual(r_dash.status_code, 200)
        dash = r_dash.json()
        self.assertEqual(dash["ingestion_and_code"]["total_submissions_stored"], 6)
        self.assertEqual(dash["learning_profile"]["code_analysis_summary"]["analyzed_count"], 5)

        filtered_analytics = self.client.get(
            "/analytics/me?difficulty=Easy",
            headers=H,
        )
        self.assertEqual(filtered_analytics.status_code, 200)
        filtered_series = filtered_analytics.json()
        self.assertEqual(
            sum(row["submissions"] for row in filtered_series["submission_activity"]),
            3,
        )
        self.assertEqual(
            sum(row["count"] for row in filtered_series["verdict_distribution"]),
            3,
        )
        self.assertTrue(
            all(item["title"] == "Two Sum" for item in filtered_series["attempts_per_solved_problem"])
        )

        # --- AUTOMATED 4-STAGE PIPELINE TEST ---
        from backend.services.pipeline_service import run_full_pipeline_sync
        uid2, _ = self._create_user()
        with patch("backend.services.submission_ingestion_service._post_submission_page", side_effect=[(page1, None), (page2, None)]), \
             patch("backend.services.submission_ingestion_service._fetch_single_submission_detail", side_effect=fake_fetch_detail):
            pipe_res = run_full_pipeline_sync(user_id=uid2, leetcode_session="fake_sess", max_pages=10)
            self.assertEqual(pipe_res["status"], "success")
            self.assertEqual(pipe_res["ingestion"]["inserted"], 6)
            self.assertEqual(pipe_res["code_retrieval"]["succeeded"], 5)
            self.assertEqual(pipe_res["analysis"]["analyzed_now"], 5)
            self.assertGreaterEqual(pipe_res["revisions"]["created"], 2)


if __name__ == "__main__":
    unittest.main()
