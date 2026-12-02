from typing import Dict, Optional


DIFFICULTY_MULTIPLIER = {
    "Easy": 1.0,
    "Medium": 1.25,
    "Hard": 1.5,
}


def compute_composite_reward(
    success: bool,
    time_spent_seconds: int,
    expected_time_minutes: int = 30,
    submission_count: int = 1,
    hints_used: int = 0,
    is_repeat: bool = False,
    w1: float = 1.0,
    w2: float = 1.0,
    w3: float = 1.0,
    w4: float = 1.0,
    w5: float = 1.0,
    difficulty: Optional[str] = None,
    topic_skill: Optional[float] = None,
) -> Dict[str, float]:
    """
    Computes Composite Learning Gain Reward per SRS Section 3.3, enhanced with
    difficulty weighting and weak-topic growth bonuses:
      R_total = diff_mult * (w1*R_status + w2*R_speed + w3*R_first_try) + R_growth - w4*P_hints - w5*P_repeat

    Bounded in [-2.0, +3.0].
    """
    diff_key = (difficulty or "Easy").capitalize()
    diff_mult = DIFFICULTY_MULTIPLIER.get(diff_key, 1.0)

    if success:
        r_status = 1.0 * diff_mult
    else:
        # Softer penalty on Hard challenges compared to Easy fundamentals
        fail_scale = 1.0 if diff_key == "Easy" else (0.85 if diff_key == "Medium" else 0.70)
        r_status = -0.5 * fail_scale

    t_actual = float(max(1, time_spent_seconds))
    t_expected = float(max(1, (expected_time_minutes or 30) * 60))
    r_speed = max(0.0, 1.0 - (t_actual / t_expected)) * 0.5 if success else 0.0

    r_first_try = (1.0 if submission_count <= 1 else 0.0) if success else 0.0

    # Weak-topic growth bonus: solving problems in weak domains (< 0.55 mastery) yields extra learning gain
    r_growth = 0.0
    if success and topic_skill is not None and topic_skill < 0.55:
        r_growth = round(0.35 * ((0.55 - max(0.0, float(topic_skill))) / 0.55), 4)

    p_hints = 0.25 * float(max(0, hints_used))
    p_repeat = 0.5 if is_repeat else 0.0

    r_total = (w1 * r_status) + (w2 * r_speed) + (w3 * r_first_try) + r_growth - (w4 * p_hints) - (w5 * p_repeat)
    r_total_clamped = max(-2.0, min(3.0, float(r_total)))

    return {
        "r_total": round(r_total_clamped, 4),
        "raw_r_total": round(float(r_total), 4),
        "r_status": round(r_status, 4),
        "r_speed": round(r_speed, 4),
        "r_first_try": round(r_first_try, 4),
        "r_growth": round(r_growth, 4),
        "p_hints": round(p_hints, 4),
        "p_repeat": round(p_repeat, 4),
        "difficulty_multiplier": diff_mult,
    }
