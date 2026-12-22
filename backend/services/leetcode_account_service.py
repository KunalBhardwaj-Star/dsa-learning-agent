import base64
import hashlib
import os
from datetime import datetime, timezone
from typing import Any, Dict, Optional

import httpx
from cryptography.fernet import Fernet, InvalidToken
from sqlalchemy.orm import Session

from backend.db.models import LeetCodeAccountConnection, User
from backend.services.auth_service import SECRET_KEY

LEETCODE_GRAPHQL_URL = "https://leetcode.com/graphql"


def _get_fernet() -> Fernet:
    raw_key = os.getenv("LEETCODE_CREDENTIAL_ENCRYPTION_KEY", "").strip()
    if raw_key:
        return Fernet(raw_key.encode("ascii"))
    derived = base64.urlsafe_b64encode(hashlib.sha256(SECRET_KEY.encode("utf-8")).digest())
    return Fernet(derived)


def validate_leetcode_session(leetcode_session: str, csrf_token: Optional[str] = None) -> Dict[str, Any]:
    if not leetcode_session or not leetcode_session.strip():
        raise ValueError("LEETCODE_SESSION cookie is required.")
    cookies = {"LEETCODE_SESSION": leetcode_session.strip()}
    if csrf_token and csrf_token.strip():
        cookies["csrftoken"] = csrf_token.strip()

    query = "query { userStatus { isSignedIn username } }"
    try:
        resp = httpx.post(
            LEETCODE_GRAPHQL_URL,
            json={"query": query},
            cookies=cookies,
            headers={
                "Content-Type": "application/json",
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
                "Referer": "https://leetcode.com/",
            },
            timeout=8.0,
        )
        if resp.status_code == 200:
            st = (resp.json().get("data") or {}).get("userStatus") or {}
            if not st.get("isSignedIn"):
                return {"valid": False, "username": None, "reason": "Session cookie is expired or not signed in."}
            return {"valid": True, "username": st.get("username")}
    except Exception as exc:
        return {"valid": False, "username": None, "reason": f"Validation request failed: {exc}"}
    return {"valid": False, "username": None, "reason": "Could not validate session with LeetCode."}


def save_leetcode_connection(
    user: User,
    session: Session,
    leetcode_session: str,
    csrf_token: Optional[str] = None,
    validate: bool = True,
) -> Dict[str, Any]:
    if validate:
        val = validate_leetcode_session(leetcode_session, csrf_token)
        if not val.get("valid"):
            raise ValueError(val.get("reason") or "Invalid or expired LeetCode session.")

    fernet = _get_fernet()
    enc_sess = fernet.encrypt(leetcode_session.strip().encode("utf-8")).decode("ascii")
    enc_csrf = fernet.encrypt(csrf_token.strip().encode("utf-8")).decode("ascii") if csrf_token and csrf_token.strip() else None

    now = datetime.now(timezone.utc)
    conn = session.query(LeetCodeAccountConnection).filter_by(user_id=user.id).first()
    if not conn:
        conn = LeetCodeAccountConnection(
            user_id=user.id,
            encrypted_session=enc_sess,
            encrypted_csrf=enc_csrf,
            status="CONNECTED",
            last_validated_at=now,
        )
        session.add(conn)
    else:
        conn.encrypted_session = enc_sess
        conn.encrypted_csrf = enc_csrf
        conn.status = "CONNECTED"
        conn.last_validated_at = now

    session.commit()
    return {
        "connected": True,
        "status": conn.status,
        "last_validated_at": conn.last_validated_at.isoformat(),
    }


def get_saved_leetcode_credentials(user_id: Any, session: Session) -> Optional[Dict[str, Optional[str]]]:
    conn = session.query(LeetCodeAccountConnection).filter_by(user_id=user_id).first()
    if not conn or conn.status == "DISCONNECTED":
        return None
    fernet = _get_fernet()
    try:
        sess_val = fernet.decrypt(conn.encrypted_session.encode("ascii")).decode("utf-8")
        csrf_val = fernet.decrypt(conn.encrypted_csrf.encode("ascii")).decode("utf-8") if conn.encrypted_csrf else None
        return {"leetcode_session": sess_val, "csrf_token": csrf_val}
    except InvalidToken:
        conn.status = "EXPIRED"
        session.commit()
        return None


def get_leetcode_connection_status(user: User, session: Session) -> Dict[str, Any]:
    conn = session.query(LeetCodeAccountConnection).filter_by(user_id=user.id).first()
    if not conn:
        return {"connected": False, "status": "DISCONNECTED", "last_validated_at": None}
    return {
        "connected": conn.status == "CONNECTED",
        "status": conn.status,
        "last_validated_at": conn.last_validated_at.isoformat() if conn.last_validated_at else None,
    }


def disconnect_leetcode_account(user: User, session: Session) -> Dict[str, Any]:
    conn = session.query(LeetCodeAccountConnection).filter_by(user_id=user.id).first()
    if conn:
        session.delete(conn)
        session.commit()
    return {"connected": False, "status": "DISCONNECTED"}
