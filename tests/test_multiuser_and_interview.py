import os
import sys
import uuid
import unittest
from unittest.mock import patch
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from backend.db.database import SessionLocal, ensure_schema_columns, engine
from backend.db.models import Base, LeetCodeAccountConnection, Topic, User, UserBanditParam, UserSkill
from backend.main import app
from backend.services.auth_service import create_access_token, hash_password
from backend.services.prerequisite_graph import FOUNDATIONAL_TOPICS


class TestMultiUserAndInterview(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        ensure_schema_columns()
        Base.metadata.create_all(bind=engine)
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

    def _create_user(self, total_solved=0, contest_rating=None, skill_overrides=None):
        db = SessionLocal()
        try:
            rnd = uuid.uuid4().hex[:6]
            u = User(
                email=f"multi_{rnd}@example.com",
                username=f"multi_{rnd}",
                password_hash=hash_password("Pass123!"),
                is_email_verified=True,
                leetcode_handle=f"lc_m_{rnd}",
                total_solved=total_solved,
                contest_rating=contest_rating,
            )
            db.add(u)
            db.flush()
            for t in db.query(Topic).all():
                score = 0.35
                if skill_overrides and t.name.lower() in skill_overrides:
                    score = skill_overrides[t.name.lower()]
                db.add(UserSkill(user_id=u.id, topic_id=t.id, skill_score=score))
            db.commit()
            self.created_user_ids.append(u.id)
            token = create_access_token({"sub": str(u.id), "email": u.email})
            return u.id, {"Authorization": f"Bearer {token}"}
        finally:
            db.close()

    def test_beginner_cold_start_and_cross_user_isolation(self):
        uid_beg, h_beg = self._create_user(total_solved=0, contest_rating=None)
        uid_int, h_int = self._create_user(
            total_solved=65,
            contest_rating=1620,
            skill_overrides={"arrays": 0.75, "strings": 0.70, "hashing": 0.72, "recursion": 0.62, "trees": 0.58},
        )

        # Beginner receives empty workspace and no fake 1500 contest rating
        me_beg = self.client.get("/users/me", headers=h_beg)
        self.assertEqual(me_beg.status_code, 200)
        self.assertEqual(me_beg.json()["total_solved"], 0)
        self.assertIsNone(me_beg.json()["contest_rating"])

        # Beginner cold-start recommendation stays foundational & prerequisite-safe
        rec_beg = self.client.post("/recommendations/next?strategy=linucb", headers=h_beg)
        self.assertEqual(rec_beg.status_code, 200)
        rec_data = rec_beg.json()
        self.assertTrue(rec_data["prerequisites_met"])
        self.assertTrue(any(t.lower() in FOUNDATIONAL_TOPICS for t in (rec_data.get("topics") or [])))

        # Cross-user access must be forbidden (403)
        self.assertEqual(self.client.post(f"/recommendations/next?user_id={uid_int}", headers=h_beg).status_code, 403)
        self.assertEqual(self.client.get(f"/api/v1/analytics/{uid_int}", headers=h_beg).status_code, 403)

        # Submitting feedback for Beginner writes ONLY to Beginner's UserBanditParam
        fb = self.client.post(
            "/recommendations/feedback",
            headers=h_beg,
            json={"frontend_question_id": rec_data["problem_id"], "action": "solve", "time_spent_seconds": 300},
        )
        self.assertEqual(fb.status_code, 200)

        db = SessionLocal()
        try:
            self.assertEqual(db.query(UserBanditParam).filter_by(user_id=uid_beg).count(), 1)
            self.assertEqual(db.query(UserBanditParam).filter_by(user_id=uid_int).count(), 0)
        finally:
            db.close()

    def test_interview_code_execution_and_rubric(self):
        _, h = self._create_user(total_solved=30, contest_rating=1520)
        with patch("backend.services.problem_content_service.httpx.post") as mock_post:
            mock_post.return_value.status_code = 200
            mock_post.return_value.json.return_value = {
                "data": {
                    "question": {
                        "questionFrontendId": "1",
                        "title": "Two Sum",
                        "titleSlug": "two-sum",
                        "content": "<p>Given an array of integers nums and an integer target.</p><p>Example 1:</p><pre>Input: nums = [2,7,11,15], target = 9\nOutput: [0,1]</pre><p>Constraints:</p><ul><li>2 &lt;= nums.length &lt;= 10^4</li></ul>",
                        "exampleTestcaseList": ["[2,7,11,15]\n9"],
                        "metaData": '{"name": "solve", "params": []}',
                        "codeSnippets": [{"lang": "Python3", "code": "class Solution:\n    def solve(self, nums, target):\n        pass"}],
                    }
                }
            }
            start = self.client.post(
                "/interviews/start",
                headers=h,
                json={"interview_type": "DSA", "role": "Backend Engineer", "difficulty": "Easy", "duration_minutes": 45},
            )
        self.assertEqual(start.status_code, 200)
        iid = start.json()["interview_id"]

        run_res = self.client.post(
            f"/interviews/{iid}/run",
            headers=h,
            json={
                "language": "Python",
                "code": "class Solution:\n    def solve(self, nums, target):\n        seen = {}\n        for i, x in enumerate(nums):\n            if target - x in seen:\n                return [seen[target - x], i]\n            seen[x] = i\n        return []",
            },
        )
        self.assertEqual(run_res.status_code, 200)
        self.assertTrue(run_res.json()["executed"])

        sub_res = self.client.post(
            "/interviews/submit",
            headers=h,
            json={
                "interview_id": iid,
                "submitted_code": "class Solution:\n    def solve(self, nums, target):\n        seen = {}\n        for i, x in enumerate(nums):\n            if target - x in seen:\n                return [seen[target - x], i]\n            seen[x] = i\n        return []",
                "pseudocode": "Use a hash map for O(N) lookup.",
                "language": "Python",
            },
        )
        self.assertEqual(sub_res.status_code, 200)
        self.assertIn("rubric_breakdown", sub_res.json())
        self.assertIn("code_quality", sub_res.json()["rubric_breakdown"])

    def test_encrypted_leetcode_connection_endpoints(self):
        uid, h = self._create_user(total_solved=5)
        key = Fernet.generate_key().decode("ascii")
        cookie = f"lc-secret-{uuid.uuid4().hex}"
        with patch.dict(os.environ, {"LEETCODE_CREDENTIAL_ENCRYPTION_KEY": key}), \
             patch("backend.services.leetcode_account_service.validate_leetcode_session", return_value={"valid": True, "username": "demo"}):
            save_res = self.client.post(
                "/leetcode/connection",
                headers=h,
                json={"leetcode_session": cookie, "validate_session": True},
            )
            self.assertEqual(save_res.status_code, 200)
            self.assertTrue(save_res.json()["connected"])
            self.assertNotIn(cookie, str(save_res.json()))

            status_res = self.client.get("/leetcode/connection", headers=h)
            self.assertEqual(status_res.status_code, 200)
            self.assertTrue(status_res.json()["connected"])
            self.assertNotIn(cookie, str(status_res.json()))

            del_res = self.client.delete("/leetcode/connection", headers=h)
            self.assertEqual(del_res.status_code, 200)
            self.assertFalse(del_res.json()["connected"])


if __name__ == "__main__":
    unittest.main()
