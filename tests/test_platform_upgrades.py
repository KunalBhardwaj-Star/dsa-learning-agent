import os
import sys
import uuid
import unittest
from unittest.mock import patch
import numpy as np
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.ml.bandit import LinUCB, LinearThompsonSampling
from app.ml.reward_engine import compute_composite_reward
from backend.db.database import SessionLocal
from backend.db.models import (
    Attempt,
    BanditParam,
    MockInterview,
    Problem,
    ProblemTopic,
    Topic,
    User,
    UserSkill,
    UserSolvedProblem,
)
from backend.main import app
from backend.services.auth_service import create_access_token, hash_password
from backend.services.leetcode_sync import import_solved_problems, sync_leetcode_activity, sync_leetcode_catalog
from backend.services.recommendation_service import recommend_next_problem
from backend.services.roadmap_service import generate_personalized_roadmap


class TestUpgradedDSAPlatform(unittest.TestCase):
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

    def _create_verified_test_user(self, db, suffix: str):
        u = User(
            email=f"qa_{suffix}@example.com",
            username=f"qa_{suffix}",
            password_hash=hash_password("StrongPass123!"),
            is_email_verified=True,
            leetcode_handle=None,
            total_solved=40,
            easy_solved=25,
            medium_solved=15,
            hard_solved=0,
        )
        db.add(u)
        db.flush()
        for t in db.query(Topic).all():
            score = 0.25 if t.name == "Heap" else 0.70
            db.add(UserSkill(user_id=u.id, topic_id=t.id, skill_score=score))
        db.commit()
        self.created_user_ids.append(u.id)
        token = create_access_token({"sub": str(u.id), "username": u.username, "email": u.email})
        return u, token

    def test_01_data_integrity_topics_and_coverage(self):
        db = SessionLocal()
        try:
            topics = [t.name for t in db.query(Topic).all()]
            self.assertEqual(len(topics), 20)
            for dup in ("Linked List", "Binary Search", "Dynamic Programming", "Bit Manipulation"):
                self.assertNotIn(dup, topics)

            prob_count = db.query(Problem).count()
            covered_count = db.query(ProblemTopic.frontend_question_id).distinct().count()
            self.assertGreaterEqual(prob_count, 4000)
            self.assertEqual(covered_count, prob_count, "Every problem must have at least one topic mapping.")
        finally:
            db.close()

    def test_02_auth_enforces_otp_verification_and_rejects_bad_tokens(self):
        rnd = uuid.uuid4().hex[:8]
        email = f"auth_{rnd}@example.com"
        username = f"auth_{rnd}"

        reg = self.client.post("/auth/register", json={"email": email, "username": username, "password": "Password123!"})
        self.assertEqual(reg.status_code, 200)
        reg_data = reg.json()
        self.assertEqual(reg_data["status"], "pending_verification")

        db = SessionLocal()
        u = db.query(User).filter_by(email=email).first()
        if u:
            self.created_user_ids.append(u.id)
        db.close()

        # Login before OTP verification must fail
        unverified_login = self.client.post("/auth/login", json={"identifier": email, "password": "Password123!"})
        self.assertEqual(unverified_login.status_code, 401)

        # Verify OTP
        ver = self.client.post("/auth/verify-otp", json={"email": email, "otp_code": reg_data["otp_code"]})
        self.assertEqual(ver.status_code, 200)
        self.assertIn("access_token", ver.json())

        # Login after verification succeeds
        verified_login = self.client.post("/auth/login", json={"identifier": email, "password": "Password123!"})
        self.assertEqual(verified_login.status_code, 200)
        self.assertEqual(verified_login.json()["status"], "authenticated")

        # Invalid/mock tokens must be rejected
        self.assertEqual(self.client.get("/users/me", headers={"Authorization": "Bearer mock_token"}).status_code, 401)
        self.assertEqual(self.client.get("/users/me").status_code, 401)

    def test_03_linucb_and_thompson_sampling_decomposed_scores(self):
        ctx = np.array([0.8, 0.7, 0.6, 0.4, 0.5, 0.5, 0.6, 0.9], dtype=np.float64)
        linucb = LinUCB(d=8, alpha=0.25)
        ts = LinearThompsonSampling(d=8, v_scale=0.25, seed=42)

        A1, b1 = linucb.update_arm(1, ctx, reward=2.2)
        params = {1: {"matrix_a": A1, "vector_b": b1}}

        ucb_det = linucb.score_arms(ctx, [1, 2], params)
        self.assertGreater(ucb_det[1]["expected_reward"], 0.0)
        self.assertEqual(ucb_det[2]["expected_reward"], 0.0)
        self.assertAlmostEqual(ucb_det[1]["ucb_score"], ucb_det[1]["expected_reward"] + ucb_det[1]["exploration_bonus"], places=6)

        ts_arm, _, _ = ts.select_arm(ctx, [1, 2], params)
        self.assertIn(ts_arm, [1, 2])

    def test_04_reward_engine_difficulty_and_weak_topic_bonus(self):
        r_easy = compute_composite_reward(True, 600, 15, difficulty="Easy", topic_skill=0.80)
        r_hard_weak = compute_composite_reward(True, 600, 40, difficulty="Hard", topic_skill=0.25)
        self.assertGreater(r_hard_weak["r_total"], r_easy["r_total"])
        self.assertGreater(r_hard_weak["r_growth"], 0.0)

    def test_05_recommendation_targets_weak_topic_and_excludes_solved(self):
        db = SessionLocal()
        try:
            u, token = self._create_verified_test_user(db, uuid.uuid4().hex[:6])
            H = {"Authorization": f"Bearer {token}"}

            rec1 = self.client.post("/recommendations/next?strategy=linucb", headers=H)
            self.assertEqual(rec1.status_code, 200)
            d1 = rec1.json()
            self.assertIn("Heap", d1["topics"], f"Expected weak topic Heap in {d1['topics']}")
            self.assertNotIn(d1["difficulty"], ["Hard"])

            # Mark solved via API and verify it is never re-recommended
            fb = self.client.post(
                "/recommendations/feedback",
                headers=H,
                json={"frontend_question_id": d1["problem_id"], "action": "solve", "time_spent_seconds": 720},
            )
            self.assertEqual(fb.status_code, 200)
            self.assertTrue(fb.json()["newly_solved"])

            rec2 = self.client.post("/recommendations/next?strategy=linucb", headers=H)
            self.assertEqual(rec2.status_code, 200)
            self.assertNotEqual(rec2.json()["problem_id"], d1["problem_id"])

            # Thompson strategy also works cleanly
            rec_ts = self.client.post("/recommendations/next?strategy=thompson", headers=H)
            self.assertEqual(rec_ts.status_code, 200)
            self.assertEqual(rec_ts.json()["strategy"], "thompson_sampling")
        finally:
            db.close()

    def test_06_analytics_and_roadmap_accuracy(self):
        db = SessionLocal()
        try:
            u, token = self._create_verified_test_user(db, uuid.uuid4().hex[:6])
            H = {"Authorization": f"Bearer {token}"}

            an = self.client.get("/analytics/me", headers=H)
            self.assertEqual(an.status_code, 200)
            an_data = an.json()
            self.assertEqual(an_data["total_solved"], 40)
            self.assertTrue(all(item["score"] <= 100 for item in an_data["radar_data"]))
            self.assertEqual(an_data["weakest_topics"][0]["topic"], "Heap")

            rm = self.client.get("/roadmap/me", headers=H)
            self.assertEqual(rm.status_code, 200)
            rm_data = rm.json()
            self.assertEqual(len(rm_data["target_companies"]), 5)
            amazon = next(c for c in rm_data["target_companies"] if c["company"] == "Amazon")
            self.assertIn("Heap", amazon["unmet_prerequisites"])
            heap_gap = next(g for g in rm_data["skill_gap"] if g["topic"] == "Heap")
            self.assertGreater(len(heap_gap["practice_problems"]), 0)
        finally:
            db.close()

    def test_07_mock_interview_end_to_end_and_ownership(self):
        db = SessionLocal()
        try:
            u1, token1 = self._create_verified_test_user(db, uuid.uuid4().hex[:6])
            u2, token2 = self._create_verified_test_user(db, uuid.uuid4().hex[:6])
            H1 = {"Authorization": f"Bearer {token1}"}
            H2 = {"Authorization": f"Bearer {token2}"}

            start = self.client.post(
                "/interviews/start",
                headers=H1,
                json={"interview_type": "DSA", "difficulty": "Medium", "duration_minutes": 45},
            )
            self.assertEqual(start.status_code, 200)
            idata = start.json()
            iid = idata["interview_id"]
            self.assertIn("Heap", idata["target_topics"])
            self.assertIn("Heap", idata["problems"][0]["topics"])

            with self.client.websocket_connect(f"/ws/v1/interview/{iid}") as ws:
                self.assertEqual(ws.receive_json()["event"], "connected")
                ws.send_json({"message": "I will use a min-heap of size k, O(N log k) time complexity."})
                ai1 = ws.receive_json()
                ws.send_json({"message": "", "hint_requested": "SMALL_NUDGE"})
                ai2 = ws.receive_json()
                self.assertNotEqual(ai1["message_text"], ai2["message_text"])
                self.assertIn(idata["problems"][0]["title"], ai1["message_text"])

            # Other user cannot submit or view someone else's interview
            forbidden = self.client.post("/interviews/submit", headers=H2, json={"interview_id": iid, "submitted_code": ""})
            self.assertEqual(forbidden.status_code, 403)

            submit = self.client.post(
                "/interviews/submit",
                headers=H1,
                json={
                    "interview_id": iid,
                    "pseudocode": "Use a min-heap of size k to keep top k elements.",
                    "submitted_code": "import heapq\nclass Solution:\n    def solve(self, nums, k):\n        h = []\n        for x in nums:\n            heapq.heappush(h, x)\n            if len(h) > k:\n                heapq.heappop(h)\n        return h[0]\n",
                },
            )
            self.assertEqual(submit.status_code, 200)
            sdata = submit.json()
            self.assertGreaterEqual(sdata["code_quality_score"], 0.70)
            self.assertEqual(sdata["time_complexity"], "O(N log N)")
        finally:
            db.close()

    def test_08_manual_import_deduplication_and_catalog_failure_preservation(self):
        db = SessionLocal()
        try:
            u, token = self._create_verified_test_user(db, uuid.uuid4().hex[:6])
            H = {"Authorization": f"Bearer {token}"}

            imp1 = self.client.post("/leetcode/import-solved", headers=H, json={"problems": ["1", "two-sum", "15"]})
            self.assertEqual(imp1.status_code, 200)
            self.assertEqual(imp1.json()["added"], 2)

            imp2 = self.client.post("/leetcode/import-solved", headers=H, json={"problems": ["1", "15"]})
            self.assertEqual(imp2.status_code, 200)
            self.assertEqual(imp2.json()["added"], 0)
            self.assertEqual(imp2.json()["already_solved"], 2)

            before_count = db.query(Problem).count()
            with patch("backend.services.leetcode_sync.fetch_leetcode_catalog_graphql", return_value=[]):
                res = sync_leetcode_catalog(db)
                self.assertEqual(res["status"], "failed")
            self.assertEqual(db.query(Problem).count(), before_count)
        finally:
            db.close()


if __name__ == "__main__":
    unittest.main()
