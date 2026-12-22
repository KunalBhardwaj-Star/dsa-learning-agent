import enum
import uuid
from datetime import datetime, timezone
from typing import List, Optional

from sqlalchemy import (
    BigInteger,
    Column,
    String,
    Integer,
    Boolean,
    Float,
    Text,
    DateTime,
    ForeignKey,
    Enum as SQLEnum,
    JSON,
    PrimaryKeyConstraint,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import UUID, JSONB
from sqlalchemy.orm import declarative_base, relationship

Base = declarative_base()


class DifficultyLevel(str, enum.Enum):
    EASY = "Easy"
    MEDIUM = "Medium"
    HARD = "Hard"


class InterviewStatus(str, enum.Enum):
    SCHEDULED = "SCHEDULED"
    IN_PROGRESS = "IN_PROGRESS"
    COMPLETED = "COMPLETED"
    ABANDONED = "ABANDONED"


class HintLevel(str, enum.Enum):
    CLARIFICATION = "CLARIFICATION"
    SMALL_NUDGE = "SMALL_NUDGE"
    APPROACH_OUTLINE = "APPROACH_OUTLINE"
    FULL_SOLUTION = "FULL_SOLUTION"


class User(Base):
    __tablename__ = "users"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    email = Column(String(255), unique=True, nullable=False, index=True)
    username = Column(String(100), unique=True, nullable=False, index=True)
    password_hash = Column(String(255), nullable=False)
    is_email_verified = Column(Boolean, default=False)
    tenant_id = Column(UUID(as_uuid=True), nullable=True, default=uuid.uuid4, index=True)
    leetcode_handle = Column(String(100), unique=True, nullable=True, index=True)
    preferred_language = Column(String(20), default="Java")
    contest_rating = Column(Integer, nullable=True, default=None)
    global_ranking = Column(Integer, nullable=True)
    user_avatar = Column(Text, nullable=True)
    easy_solved = Column(Integer, default=0)
    medium_solved = Column(Integer, default=0)
    hard_solved = Column(Integer, default=0)
    total_solved = Column(Integer, default=0)
    current_streak = Column(Integer, default=0)
    total_active_days = Column(Integer, default=0)
    last_synced_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    email_verifications = relationship("EmailVerification", back_populates="user", cascade="all, delete-orphan")
    password_resets = relationship("PasswordReset", back_populates="user", cascade="all, delete-orphan")
    refresh_tokens = relationship("RefreshToken", back_populates="user", cascade="all, delete-orphan")
    skills = relationship("UserSkill", back_populates="user", cascade="all, delete-orphan")
    attempts = relationship("Attempt", back_populates="user", cascade="all, delete-orphan")
    solved_problems = relationship("UserSolvedProblem", back_populates="user", cascade="all, delete-orphan")
    interviews = relationship("MockInterview", back_populates="user", cascade="all, delete-orphan")


class EmailVerification(Base):
    __tablename__ = "email_verifications"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    email = Column(String(255), nullable=False)
    otp_code = Column(String(6), nullable=False)
    verification_token = Column(String(255), unique=True, nullable=False)
    expires_at = Column(DateTime(timezone=True), nullable=False)
    is_used = Column(Boolean, default=False)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    user = relationship("User", back_populates="email_verifications")


class PasswordReset(Base):
    __tablename__ = "password_resets"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    reset_token = Column(String(255), unique=True, nullable=False)
    expires_at = Column(DateTime(timezone=True), nullable=False)
    is_used = Column(Boolean, default=False)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    user = relationship("User", back_populates="password_resets")


class RefreshToken(Base):
    __tablename__ = "refresh_tokens"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    token = Column(Text, unique=True, nullable=False)
    expires_at = Column(DateTime(timezone=True), nullable=False)
    revoked = Column(Boolean, default=False)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    user = relationship("User", back_populates="refresh_tokens")


class Problem(Base):
    __tablename__ = "problems"

    frontend_question_id = Column(Integer, primary_key=True)
    title = Column(String(255), nullable=False)
    title_slug = Column(String(255), nullable=False)
    difficulty = Column(SQLEnum(DifficultyLevel, values_callable=lambda obj: [e.value for e in obj]), nullable=False)
    expected_time_minutes = Column(Integer, default=30)
    description_html = Column(Text, nullable=True)
    description_text = Column(Text, nullable=True)
    examples = Column(JSONB, nullable=True)
    constraints = Column(JSONB, nullable=True)
    starter_code = Column(JSONB, nullable=True)
    sample_test_cases = Column(JSONB, nullable=True)
    content_fetched_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    topics = relationship("ProblemTopic", back_populates="problem", cascade="all, delete-orphan")
    attempts = relationship("Attempt", back_populates="problem", cascade="all, delete-orphan")
    solved_by_users = relationship("UserSolvedProblem", back_populates="problem", cascade="all, delete-orphan")
    bandit_params = relationship("BanditParam", back_populates="problem", uselist=False, cascade="all, delete-orphan")


class Topic(Base):
    __tablename__ = "topics"

    id = Column(Integer, primary_key=True, autoincrement=True)
    name = Column(String(100), unique=True, nullable=False)

    problems = relationship("ProblemTopic", back_populates="topic", cascade="all, delete-orphan")
    user_skills = relationship("UserSkill", back_populates="topic", cascade="all, delete-orphan")


class ProblemTopic(Base):
    __tablename__ = "problem_topics"

    frontend_question_id = Column(Integer, ForeignKey("problems.frontend_question_id", ondelete="CASCADE"), primary_key=True)
    topic_id = Column(Integer, ForeignKey("topics.id", ondelete="CASCADE"), primary_key=True)

    problem = relationship("Problem", back_populates="topics")
    topic = relationship("Topic", back_populates="problems")


class UserSkill(Base):
    __tablename__ = "user_skills"

    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    topic_id = Column(Integer, ForeignKey("topics.id", ondelete="CASCADE"), primary_key=True)
    skill_score = Column(Float, default=0.5)
    last_practiced_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    user = relationship("User", back_populates="skills")
    topic = relationship("Topic", back_populates="user_skills")


class Attempt(Base):
    __tablename__ = "attempts"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    frontend_question_id = Column(Integer, ForeignKey("problems.frontend_question_id", ondelete="CASCADE"), nullable=False)
    time_spent_seconds = Column(Integer, nullable=False)
    success = Column(Boolean, nullable=False)
    submission_count = Column(Integer, default=1)
    hints_used = Column(Integer, default=0)
    computed_reward = Column(Float, nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    user = relationship("User", back_populates="attempts")
    problem = relationship("Problem", back_populates="attempts")


class BanditParam(Base):
    __tablename__ = "bandit_params"

    arm_id = Column(Integer, ForeignKey("problems.frontend_question_id", ondelete="CASCADE"), primary_key=True)
    matrix_a = Column(JSONB, nullable=False)
    vector_b = Column(JSONB, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))

    problem = relationship("Problem", back_populates="bandit_params")


class UserBanditParam(Base):
    __tablename__ = "user_bandit_params"

    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, index=True)
    arm_id = Column(Integer, ForeignKey("problems.frontend_question_id", ondelete="CASCADE"), primary_key=True, index=True)
    matrix_a = Column(JSONB, nullable=False)
    vector_b = Column(JSONB, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))


class LeetCodeAccountConnection(Base):
    __tablename__ = "leetcode_account_connections"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, unique=True, index=True)
    encrypted_session = Column(Text, nullable=False)
    encrypted_csrf = Column(Text, nullable=True)
    status = Column(String(32), default="CONNECTED", nullable=False)  # CONNECTED | EXPIRED | DISCONNECTED
    last_validated_at = Column(DateTime(timezone=True), nullable=True)
    updated_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))


class MockInterview(Base):
    __tablename__ = "mock_interviews"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    interview_type = Column(String(50), default="DSA")
    role = Column(String(80), nullable=True, default="Software Engineer")
    difficulty = Column(SQLEnum(DifficultyLevel, values_callable=lambda obj: [e.value for e in obj]), default=DifficultyLevel.MEDIUM)
    target_topics = Column(JSONB, nullable=False)
    status = Column(SQLEnum(InterviewStatus, values_callable=lambda obj: [e.value for e in obj]), default=InterviewStatus.IN_PROGRESS)
    time_limit_minutes = Column(Integer, default=45)
    started_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    completed_at = Column(DateTime(timezone=True), nullable=True)
    communication_score = Column(Float, nullable=True)
    code_quality_score = Column(Float, nullable=True)
    time_management_score = Column(Float, nullable=True)
    overall_performance_index = Column(Float, nullable=True)
    submitted_code = Column(Text, nullable=True)
    pseudocode = Column(Text, nullable=True)
    test_results = Column(JSONB, nullable=True)
    rubric_breakdown = Column(JSONB, nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    user = relationship("User", back_populates="interviews")
    transcripts = relationship("MockInterviewTranscript", back_populates="interview", cascade="all, delete-orphan")


class MockInterviewTranscript(Base):
    __tablename__ = "mock_interview_transcripts"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    interview_id = Column(UUID(as_uuid=True), ForeignKey("mock_interviews.id", ondelete="CASCADE"), nullable=False)
    speaker = Column(String(20), nullable=False)
    message_text = Column(Text, nullable=False)
    hint_given = Column(SQLEnum(HintLevel, values_callable=lambda obj: [e.value for e in obj]), nullable=True)
    timestamp = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    interview = relationship("MockInterview", back_populates="transcripts")


class UserSolvedProblem(Base):
    __tablename__ = "user_solved_problems"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    frontend_question_id = Column(Integer, ForeignKey("problems.frontend_question_id", ondelete="CASCADE"), nullable=False, index=True)
    solved_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    synced_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    source = Column(String(50), default="LEETCODE_SYNC")

    __table_args__ = (
        UniqueConstraint("user_id", "frontend_question_id", name="uq_user_solved_problem"),
    )

    user = relationship("User", back_populates="solved_problems")
    problem = relationship("Problem", back_populates="solved_by_users")


class LeetCodeSubmission(Base):
    __tablename__ = "leetcode_submissions"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    leetcode_submission_id = Column(BigInteger, nullable=False)
    frontend_question_id = Column(Integer, ForeignKey("problems.frontend_question_id", ondelete="SET NULL"), nullable=True, index=True)
    title = Column(String(255), nullable=False)
    title_slug = Column(String(255), nullable=False, index=True)
    status_display = Column(String(64), nullable=False)
    status_code = Column(String(16), nullable=False, index=True)
    lang = Column(String(40), nullable=True)
    runtime_display = Column(String(40), nullable=True)
    runtime_ms = Column(Integer, nullable=True)
    memory_display = Column(String(40), nullable=True)
    memory_mb = Column(Float, nullable=True)
    submitted_at = Column(DateTime(timezone=True), nullable=False, index=True)
    code_fetch_status = Column(String(20), default="PENDING", nullable=False, index=True)
    analysis_status = Column(String(20), default="PENDING", nullable=False, index=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    __table_args__ = (
        UniqueConstraint("user_id", "leetcode_submission_id", name="uq_user_lc_submission"),
    )

    code_record = relationship("SubmissionCodeRecord", back_populates="submission", uselist=False, cascade="all, delete-orphan")


class SubmissionCodeRecord(Base):
    __tablename__ = "submission_code_records"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    submission_id = Column(UUID(as_uuid=True), ForeignKey("leetcode_submissions.id", ondelete="CASCADE"), nullable=False, unique=True)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    source_code = Column(Text, nullable=True)
    runtime_percentile = Column(Float, nullable=True)
    memory_percentile = Column(Float, nullable=True)
    total_correct = Column(Integer, nullable=True)
    total_testcases = Column(Integer, nullable=True)
    runtime_error = Column(Text, nullable=True)
    compile_error = Column(Text, nullable=True)
    last_testcase = Column(Text, nullable=True)
    retrieval_status = Column(String(20), nullable=False)  # SUCCESS | FAILED
    error_message = Column(Text, nullable=True)
    attempts_count = Column(Integer, default=1, nullable=False)
    retrieved_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    submission = relationship("LeetCodeSubmission", back_populates="code_record")


class SyncJob(Base):
    __tablename__ = "sync_jobs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    job_type = Column(String(40), nullable=False)  # FULL_SUBMISSIONS | CODE_RETRIEVAL
    status = Column(String(20), nullable=False, default="RUNNING")  # RUNNING | PAUSED | COMPLETED | FAILED
    cursor_offset = Column(Integer, default=0, nullable=False)
    last_key = Column(String(255), nullable=True)
    total_discovered = Column(Integer, default=0, nullable=False)
    total_inserted = Column(Integer, default=0, nullable=False)
    total_skipped_dup = Column(Integer, default=0, nullable=False)
    pages_fetched = Column(Integer, default=0, nullable=False)
    error_message = Column(Text, nullable=True)
    started_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))
    completed_at = Column(DateTime(timezone=True), nullable=True)


class CodeAnalysisFinding(Base):
    __tablename__ = "code_analysis_findings"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    submission_id = Column(UUID(as_uuid=True), ForeignKey("leetcode_submissions.id", ondelete="CASCADE"), nullable=False, unique=True)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    language = Column(String(40), nullable=True)
    detected_patterns = Column(JSONB, nullable=False, default=list)
    estimated_time_complexity = Column(String(40), nullable=False)
    estimated_space_complexity = Column(String(40), nullable=False)
    complexity_tier = Column(String(20), nullable=False)  # optimal | acceptable | inefficient
    code_quality_score = Column(Float, nullable=False)
    recurring_mistakes = Column(JSONB, nullable=False, default=list)
    optimization_suggestions = Column(JSONB, nullable=False, default=list)
    code_evidence = Column(JSONB, nullable=False, default=list)
    analysis_engine = Column(String(32), nullable=True, default="static")
    confidence_score = Column(Float, nullable=True, default=0.75)
    testcase_evidence = Column(JSONB, nullable=True)
    summary = Column(Text, nullable=False)
    analyzed_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))


class RevisionSchedule(Base):
    __tablename__ = "revision_schedules"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    frontend_question_id = Column(Integer, ForeignKey("problems.frontend_question_id", ondelete="CASCADE"), nullable=False, index=True)
    ease_factor = Column(Float, default=2.5, nullable=False)
    interval_days = Column(Integer, default=1, nullable=False)
    repetitions = Column(Integer, default=0, nullable=False)
    priority_score = Column(Float, default=0.5, nullable=False)
    reason = Column(Text, nullable=True)
    status = Column(String(20), default="DUE", nullable=False)  # DUE | SCHEDULED | MASTERED
    last_reviewed_at = Column(DateTime(timezone=True), nullable=True)
    next_review_at = Column(DateTime(timezone=True), nullable=False, index=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    __table_args__ = (
        UniqueConstraint("user_id", "frontend_question_id", name="uq_user_revision_problem"),
    )

