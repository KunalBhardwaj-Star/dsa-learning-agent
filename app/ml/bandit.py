import numpy as np
from typing import Dict, List, Tuple, Any, Optional


class LinUCB:
    """
    LinUCB Contextual Bandit Engine per SRS-DSA-2026-V2 Specifications.

    Feature Vector Dimension: d = 8
    Exploration Parameter: alpha = 0.25 (default)

    Equations:
      theta_a = A_a^(-1) * b_a
      p_{a,t} = theta_a^T * x_{u,t} + alpha * sqrt(x_{u,t}^T * A_a^(-1) * x_{u,t})
      a* = argmax_{a in A} p_{a,t}
    """

    def __init__(self, d: int = 8, alpha: float = 0.25, jitter: float = 1e-6):
        self.d = d
        self.alpha = alpha
        self.jitter = jitter

    def _get_identity(self) -> np.ndarray:
        return np.eye(self.d, dtype=np.float64)

    def _get_zero_vector(self) -> np.ndarray:
        return np.zeros((self.d, 1), dtype=np.float64)

    def score_arms(
        self,
        user_context: np.ndarray,
        candidate_arms: List[int],
        bandit_params: Dict[int, Dict[str, Any]],
    ) -> Dict[int, Dict[str, float]]:
        """
        Computes exact decomposed UCB components for every candidate arm:
          - expected_reward: theta_a^T * x_u
          - exploration_bonus: alpha * sqrt(x_u^T * A_a^{-1} * x_u)
          - ucb_score: expected_reward + exploration_bonus
        """
        x_u = np.asarray(user_context, dtype=np.float64).reshape((self.d, 1))
        eye_jitter = np.eye(self.d, dtype=np.float64) * self.jitter
        identity = self._get_identity()
        zero_vec = self._get_zero_vector()

        # Precompute default scores for untouched arms (A = I, b = 0)
        default_A_inv = np.linalg.inv(identity + eye_jitter)
        default_var = max(0.0, float((x_u.T @ default_A_inv @ x_u).item()))
        default_expl = float(self.alpha * np.sqrt(default_var))
        default_entry = {
            "expected_reward": 0.0,
            "exploration_bonus": default_expl,
            "ucb_score": default_expl,
        }

        detailed: Dict[int, Dict[str, float]] = {}
        for arm_id in candidate_arms:
            param = bandit_params.get(arm_id)
            if param and "matrix_a" in param and "vector_b" in param:
                A_a = np.asarray(param["matrix_a"], dtype=np.float64)
                b_a = np.asarray(param["vector_b"], dtype=np.float64).reshape((self.d, 1))
                # Fast check: untouched arm has zero b_a and identity A_a
                if not np.any(b_a) and np.allclose(A_a, identity):
                    detailed[arm_id] = dict(default_entry)
                    continue
                A_a_reg = A_a + eye_jitter
                # Solve A_a_reg * [theta, inv_x] = [b_a, x_u] in one linear solve
                rhs = np.hstack([b_a, x_u])
                sol = np.linalg.solve(A_a_reg, rhs)
                theta_a = sol[:, 0:1]
                A_inv_x = sol[:, 1:2]
                expected_reward = float((theta_a.T @ x_u).item())
                var_term = max(0.0, float((x_u.T @ A_inv_x).item()))
                exploration_bonus = float(self.alpha * np.sqrt(var_term))
                detailed[arm_id] = {
                    "expected_reward": expected_reward,
                    "exploration_bonus": exploration_bonus,
                    "ucb_score": expected_reward + exploration_bonus,
                }
            else:
                detailed[arm_id] = dict(default_entry)

        return detailed

    def select_arm(
        self,
        user_context: np.ndarray,
        candidate_arms: List[int],
        bandit_params: Dict[int, Dict[str, Any]],
    ) -> Tuple[int, float, Dict[int, float]]:
        """
        Selects optimal candidate arm maximizing upper confidence bound (p_{a,t}).
        Preserves original return signature: (best_arm_id, best_ucb_score, arm_scores_dict)
        """
        if not candidate_arms:
            return -1, -np.inf, {}

        detailed = self.score_arms(user_context, candidate_arms, bandit_params)
        scores = {arm_id: info["ucb_score"] for arm_id, info in detailed.items()}
        best_arm = max(scores, key=scores.get)
        return int(best_arm), float(scores[best_arm]), scores

    def update_arm(
        self,
        arm_id: int,
        user_context: np.ndarray,
        reward: float,
        current_A: Optional[np.ndarray] = None,
        current_b: Optional[np.ndarray] = None,
    ) -> Tuple[np.ndarray, np.ndarray]:
        """Updates LinUCB / Linear posterior sufficient statistics (A_a, b_a)."""
        x_u = np.asarray(user_context, dtype=np.float64).reshape((self.d, 1))

        A_a = self._get_identity() if current_A is None else np.asarray(current_A, dtype=np.float64)
        b_a = self._get_zero_vector() if current_b is None else np.asarray(current_b, dtype=np.float64).reshape((self.d, 1))

        updated_A = A_a + (x_u @ x_u.T)
        updated_b = b_a + (reward * x_u)
        return updated_A, updated_b


class LinearThompsonSampling(LinUCB):
    """
    Linear Thompson Sampling using the same PostgreSQL sufficient statistics (A_a, b_a).
    Samples theta_tilde ~ N(theta_hat, v^2 * A_a^{-1}) for stochastic exploration.
    """

    def __init__(self, d: int = 8, v_scale: float = 0.25, jitter: float = 1e-6, seed: Optional[int] = None):
        super().__init__(d=d, alpha=v_scale, jitter=jitter)
        self.v_scale = v_scale
        self.rng = np.random.default_rng(seed)

    def score_arms(
        self,
        user_context: np.ndarray,
        candidate_arms: List[int],
        bandit_params: Dict[int, Dict[str, Any]],
    ) -> Dict[int, Dict[str, float]]:
        x_u = np.asarray(user_context, dtype=np.float64).reshape((self.d, 1))
        eye_jitter = np.eye(self.d, dtype=np.float64) * self.jitter
        identity = self._get_identity()

        # For untouched arms (A = I, b = 0): mean = 0, std = v_scale * ||x_u||
        default_std = float(self.v_scale * np.linalg.norm(x_u))
        z_draws = self.rng.standard_normal(len(candidate_arms))

        detailed: Dict[int, Dict[str, float]] = {}
        for idx, arm_id in enumerate(candidate_arms):
            param = bandit_params.get(arm_id)
            if param and "matrix_a" in param and "vector_b" in param:
                A_a = np.asarray(param["matrix_a"], dtype=np.float64)
                b_a = np.asarray(param["vector_b"], dtype=np.float64).reshape((self.d, 1))
                if not np.any(b_a) and np.allclose(A_a, identity):
                    sample_bonus = float(z_draws[idx] * default_std)
                    detailed[arm_id] = {
                        "expected_reward": 0.0,
                        "exploration_bonus": sample_bonus,
                        "ucb_score": sample_bonus,
                    }
                    continue

                A_a_reg = A_a + eye_jitter
                rhs = np.hstack([b_a, x_u])
                sol = np.linalg.solve(A_a_reg, rhs)
                theta_hat = sol[:, 0:1]
                A_inv_x = sol[:, 1:2]
                expected_reward = float((theta_hat.T @ x_u).item())
                var_term = max(0.0, float((x_u.T @ A_inv_x).item()))
                std_term = self.v_scale * np.sqrt(var_term)
                sample_bonus = float(z_draws[idx] * std_term)
                detailed[arm_id] = {
                    "expected_reward": expected_reward,
                    "exploration_bonus": sample_bonus,
                    "ucb_score": expected_reward + sample_bonus,
                }
            else:
                sample_bonus = float(z_draws[idx] * default_std)
                detailed[arm_id] = {
                    "expected_reward": 0.0,
                    "exploration_bonus": sample_bonus,
                    "ucb_score": sample_bonus,
                }

        return detailed
