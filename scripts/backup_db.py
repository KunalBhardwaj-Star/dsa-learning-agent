import os
import sys
import json
import datetime
from sqlalchemy import text

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from backend.db.database import engine

def backup_database():
    os.makedirs("backups", exist_ok=True)
    ts = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
    backup_path = f"backups/db_backup_{ts}.json"
    tables = [
        "users", "email_verifications", "password_resets", "refresh_tokens",
        "topics", "problems", "problem_topics", "user_skills", "attempts",
        "bandit_params", "mock_interviews", "mock_interview_transcripts",
        "user_solved_problems",
    ]
    dump = {}
    with engine.connect() as conn:
        for t in tables:
            rows = conn.execute(text(f"SELECT * FROM {t}")).mappings().all()
            dump[t] = [dict(r) for r in rows]
            print(f"Backed up {t}: {len(rows)} rows", flush=True)
    with open(backup_path, "w", encoding="utf-8") as f:
        json.dump(dump, f, default=str)
    print(f"Backup complete: {backup_path} ({os.path.getsize(backup_path)} bytes)", flush=True)

if __name__ == "__main__":
    backup_database()
