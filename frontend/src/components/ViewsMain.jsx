import React from 'react';
import { motion } from 'framer-motion';
import {
  Radar,
  RadarChart,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  ResponsiveContainer,
  Tooltip,
} from 'recharts';
import {
  CheckCircle,
  Flame,
  Trophy,
  Target,
  Zap,
  Sparkles,
  Award,
  ExternalLink,
  Clock,
  ListOrdered,
  ChevronUp,
  ChevronDown,
  CalendarClock,
  Cpu,
  ArrowRight,
  RefreshCw,
} from 'lucide-react';
import { MetricTile, SectionHeader, EmptyState, getDiffStyle, getThemeTokens } from '../theme';

export function OverviewView({
  theme,
  user,
  recommendation,
  loadingRec,
  analytics,
  aiReport,
  onNavigate,
  onStartAttemptTimer,
}) {
  const tokens = getThemeTokens(theme);
  const dueRevs = aiReport?.due_revisions || [];
  const ing = aiReport?.ingestion_and_code;

  return (
    <motion.div
      key="overview"
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -10 }}
      style={{ display: 'flex', flexDirection: 'column', gap: '1.35rem' }}
    >
      {/* 6-Card Pulsar-Style KPI Strip */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: '1rem' }}>
        <MetricTile
          label="Total Solved"
          value={user?.total_solved ?? '—'}
          sub={`@${user?.leetcode_handle || 'unlinked'}`}
          icon={CheckCircle}
          accent="#6366f1"
        />
        <MetricTile
          label="Easy"
          value={user?.easy_solved ?? '—'}
          sub="Foundations"
          icon={Zap}
          accent="#10b981"
        />
        <MetricTile
          label="Medium"
          value={user?.medium_solved ?? '—'}
          sub="Core Patterns"
          icon={Target}
          accent="#f59e0b"
        />
        <MetricTile
          label="Hard"
          value={user?.hard_solved ?? '—'}
          sub="Advanced"
          icon={Trophy}
          accent="#ef4444"
        />
        <MetricTile
          label="Contest Rating"
          value={user?.contest_rating ?? '—'}
          sub="LeetCode Elo"
          icon={Award}
          accent="#8b5cf6"
        />
        <MetricTile
          label="Streak (Days)"
          value={user?.current_streak ?? 0}
          sub={`${analytics?.total_active_days ?? user?.total_active_days ?? 0} active days`}
          icon={Flame}
          accent="#fb923c"
        />
      </div>

      {/* Main 2-Column Bento: Next Recommended + Skill Radar */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: '1.25rem' }}>
        <div className="saas-card" style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
          <div>
            <SectionHeader
              icon={Sparkles}
              iconColor="#6366f1"
              title="Next Recommended Problem"
              subtitle="Selected by your active Contextual Bandit policy"
              actions={
                recommendation?.strategy && (
                  <span
                    className="font-mono"
                    style={{
                      fontSize: '0.72rem',
                      fontWeight: 700,
                      padding: '0.25rem 0.6rem',
                      borderRadius: '999px',
                      background: 'rgba(99, 102, 241, 0.14)',
                      color: tokens.accent,
                      border: '1px solid rgba(99, 102, 241, 0.3)',
                    }}
                  >
                    {recommendation.strategy.toUpperCase()}
                  </span>
                )
              }
            />

            {loadingRec && !recommendation ? (
              <p style={{ color: tokens.textSecondary, fontSize: '0.88rem' }}>Computing adaptive recommendation...</p>
            ) : recommendation ? (
              <div className="saas-subcard" style={{ padding: '1.2rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.75rem' }}>
                  <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 700, color: tokens.textPrimary }}>
                    #{recommendation.problem_id}. {recommendation.title}
                  </h3>
                  <span
                    style={{
                      background: getDiffStyle(recommendation.difficulty).bg,
                      color: getDiffStyle(recommendation.difficulty).text,
                      border: `1px solid ${getDiffStyle(recommendation.difficulty).border}`,
                      padding: '0.22rem 0.65rem',
                      borderRadius: '999px',
                      fontSize: '0.74rem',
                      fontWeight: 700,
                      flexShrink: 0,
                    }}
                  >
                    {recommendation.difficulty}
                  </span>
                </div>

                <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', marginTop: '0.65rem' }}>
                  {(recommendation.topics || []).map((t) => (
                    <span
                      key={t}
                      style={{
                        fontSize: '0.72rem',
                        padding: '0.18rem 0.55rem',
                        borderRadius: '0.4rem',
                        background: 'rgba(99, 102, 241, 0.14)',
                        color: tokens.accent,
                        fontWeight: 600,
                      }}
                    >
                      {t}
                    </span>
                  ))}
                </div>

                <p style={{ margin: '0.9rem 0 0', fontSize: '0.86rem', color: tokens.textSecondary, lineHeight: 1.55 }}>
                  {recommendation.why_chosen}
                </p>
              </div>
            ) : (
              <EmptyState icon={Sparkles} title="No recommendation yet" description="Sync your profile or open Recommendations to compute your next problem." />
            )}
          </div>

          {recommendation && (
            <div style={{ display: 'flex', gap: '0.75rem', marginTop: '1rem', flexWrap: 'wrap' }}>
              <button
                onClick={() => onNavigate('recommendation')}
                className="saas-btn-primary"
                style={{ flex: '1 1 180px', padding: '0.68rem 1rem', fontSize: '0.85rem' }}
              >
                Open Recommendation Details
              </button>
              <a
                href={`https://leetcode.com/problems/${recommendation.title_slug}/`}
                target="_blank"
                rel="noreferrer"
                onClick={onStartAttemptTimer}
                style={{
                  textDecoration: 'none',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.4rem',
                  padding: '0.68rem 1rem',
                  borderRadius: '0.6rem',
                  border: '1px solid rgba(16, 185, 129, 0.4)',
                  background: 'rgba(16, 185, 129, 0.12)',
                  color: tokens.accentEmerald,
                  fontWeight: 700,
                  fontSize: '0.85rem',
                }}
              >
                Solve <ExternalLink size={14} />
              </a>
            </div>
          )}
        </div>

        <div className="saas-card" style={{ padding: '1.5rem' }}>
          <SectionHeader
            icon={Award}
            iconColor="#8b5cf6"
            title="Skill Matrix Competency"
            subtitle="Normalized 0–100 topic mastery across your DSA profile"
          />
          <div style={{ width: '100%', height: '270px' }}>
            <ResponsiveContainer width="100%" height="100%">
              <RadarChart
                data={(analytics?.radar_data || []).map((d) => ({
                  ...d,
                  score: d.score <= 1 ? Math.round(d.score * 100) : d.score,
                }))}
              >
                <PolarGrid stroke={tokens.gridStroke} />
                <PolarAngleAxis dataKey="topic" stroke={tokens.textSecondary} tick={{ fill: tokens.textSecondary, fontSize: 10 }} />
                <PolarRadiusAxis domain={[0, 100]} tick={false} axisLine={false} />
                <Radar name="Competency" dataKey="score" stroke="#8b5cf6" fill="#8b5cf6" fillOpacity={0.35} />
                <Tooltip
                  contentStyle={{
                    background: tokens.tooltipBg,
                    border: `1px solid ${tokens.tooltipBorder}`,
                    borderRadius: '0.6rem',
                    color: tokens.textPrimary,
                  }}
                />
              </RadarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Bottom 2-Column Workspace Pulse: Due Revisions & AI Pipeline Coverage */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '1.25rem' }}>
        <div className="saas-card" style={{ padding: '1.4rem' }}>
          <SectionHeader
            icon={CalendarClock}
            iconColor="#f59e0b"
            title={`Due Revisions (${dueRevs.filter((r) => r.is_due).length})`}
            subtitle="Spaced repetition tasks generated from submission history"
            actions={
              <button
                onClick={() => onNavigate('revisions')}
                style={{
                  background: 'transparent',
                  border: '1px solid var(--border-subtle)',
                  color: tokens.textPrimary,
                  padding: '0.4rem 0.75rem',
                  borderRadius: '0.5rem',
                  fontSize: '0.78rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.35rem',
                }}
              >
                Open Center <ArrowRight size={13} />
              </button>
            }
          />
          {dueRevs.length === 0 ? (
            <EmptyState
              icon={CalendarClock}
              title="No revisions scheduled yet"
              description="Ingest submissions in AI Lab and sync revisions to build your SM-2 queue."
            />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
              {dueRevs.slice(0, 4).map((rev) => (
                <div
                  key={rev.revision_id || rev.problem_id}
                  className="saas-subcard"
                  style={{ padding: '0.75rem 0.9rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem' }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: '0.86rem', color: tokens.textPrimary, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      #{rev.problem_id} {rev.title}
                    </div>
                    <div style={{ fontSize: '0.74rem', color: tokens.textSecondary }}>{rev.reason}</div>
                  </div>
                  <span
                    style={{
                      fontSize: '0.72rem',
                      fontWeight: 700,
                      padding: '0.2rem 0.55rem',
                      borderRadius: '999px',
                      background: rev.is_due ? 'rgba(245, 158, 11, 0.16)' : 'rgba(16, 185, 129, 0.14)',
                      color: rev.is_due ? '#f59e0b' : '#10b981',
                      flexShrink: 0,
                    }}
                  >
                    {rev.is_due ? 'DUE' : `${rev.interval_days}d`}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="saas-card" style={{ padding: '1.4rem' }}>
          <SectionHeader
            icon={Cpu}
            iconColor="#06b6d4"
            title="AI Pipeline & Coverage"
            subtitle="Live database counts from your ingestion & code analysis pipeline"
            actions={
              <button
                onClick={() => onNavigate('ailab')}
                style={{
                  background: 'transparent',
                  border: '1px solid var(--border-subtle)',
                  color: tokens.textPrimary,
                  padding: '0.4rem 0.75rem',
                  borderRadius: '0.5rem',
                  fontSize: '0.78rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.35rem',
                }}
              >
                Open AI Lab <ArrowRight size={13} />
              </button>
            }
          />
          {ing ? (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '0.75rem' }}>
              <div className="saas-subcard" style={{ padding: '0.85rem' }}>
                <div style={{ fontSize: '0.72rem', color: tokens.textSecondary }}>Ingested Submissions</div>
                <div style={{ fontSize: '1.35rem', fontWeight: 800, color: tokens.textPrimary }}>{ing.total_submissions_stored ?? ing.total_submissions ?? 0}</div>
              </div>
              <div className="saas-subcard" style={{ padding: '0.85rem' }}>
                <div style={{ fontSize: '0.72rem', color: tokens.textSecondary }}>Code Retrieved</div>
                <div style={{ fontSize: '1.35rem', fontWeight: 800, color: tokens.accentCyan }}>{ing.code_retrieval?.success ?? ing.code_retrieval?.retrieved ?? 0}</div>
              </div>
              <div className="saas-subcard" style={{ padding: '0.85rem' }}>
                <div style={{ fontSize: '0.72rem', color: tokens.textSecondary }}>AI Analyzed</div>
                <div style={{ fontSize: '1.35rem', fontWeight: 800, color: tokens.accentPurple }}>
                  {ing.analysis?.done ?? ing.code_analysis?.analyzed_submissions ?? 0} ({ing.analysis?.coverage_percentage ?? ing.code_analysis?.coverage_pct ?? 0}%)
                </div>
              </div>
              <div className="saas-subcard" style={{ padding: '0.85rem' }}>
                <div style={{ fontSize: '0.72rem', color: tokens.textSecondary }}>Latest Sync Job</div>
                <div style={{ fontSize: '1.05rem', fontWeight: 800, color: (ing.latest_sync_job?.status || '').toUpperCase() === 'COMPLETED' ? tokens.accentEmerald : tokens.accentAmber, textTransform: 'uppercase', marginTop: '0.25rem' }}>
                  {ing.latest_sync_job?.status || 'idle'}
                </div>
              </div>
            </div>
          ) : (
            <EmptyState icon={Cpu} title="Pipeline status unavailable" description="Open AI Lab to run or inspect your automated submission pipeline." />
          )}
        </div>
      </div>
    </motion.div>
  );
}

export function RecommendationsView({
  theme,
  recommendation,
  strategy,
  onChangeStrategy,
  loadingRec,
  onRefresh,
  showTop5,
  onToggleTop5,
  attemptStartTime,
  elapsedSeconds,
  formatTimer,
  onStartAttemptTimer,
  onOpenFeedbackModal,
}) {
  const tokens = getThemeTokens(theme);
  const ctx = recommendation?.user_context || {};

  const flowNodes = recommendation?.recommendation_flow?.length
    ? recommendation.recommendation_flow.map((n, i) => {
        const colors = ['#6366f1', '#06b6d4', '#8b5cf6', '#f59e0b', '#10b981'];
        return { step: `${i + 1}. ${n.label}`, val: n.value, accent: colors[i % colors.length] };
      })
    : recommendation
      ? [
          { step: '1. Learning State', val: `${ctx.inefficient_findings_count ?? 0} inefficient`, accent: '#6366f1' },
          { step: '2. Candidate Pool', val: `${recommendation.candidate_pool_size ?? 0} unsolved`, accent: '#06b6d4' },
          { step: '3. Policy Scoring', val: (recommendation.strategy || strategy).toUpperCase(), accent: '#8b5cf6' },
          { step: '4. Selected Arm', val: `#${recommendation.problem_id} (${recommendation.difficulty})`, accent: '#10b981' },
          { step: '5. RL Feedback', val: 'Reward → Update', accent: '#f59e0b' },
        ]
      : [];

  const maxScoreRef = Math.max(
    0.5,
    Math.abs(recommendation?.theta_reward || 0),
    Math.abs(recommendation?.exploration_bonus || 0),
    Math.abs(recommendation?.pedagogical_bonus || 0),
    Math.abs(recommendation?.ucb_score || 0),
  );

  return (
    <motion.div
      key="recommendation"
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -10 }}
      style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', maxWidth: '1080px', margin: '0 auto' }}
    >
      <div className="saas-card" style={{ padding: '1.65rem' }}>
        <SectionHeader
          icon={Sparkles}
          iconColor="#6366f1"
          title="Adaptive Bandit Recommendation"
          subtitle="Live contextual multi-armed bandit selection tailored to your topic mastery & ZPD"
          actions={
            <>
              <span style={{ fontSize: '0.78rem', color: tokens.textSecondary, fontWeight: 600 }}>Policy:</span>
              <select
                value={strategy}
                onChange={(e) => onChangeStrategy(e.target.value)}
                className="saas-input"
                style={{ padding: '0.45rem 0.75rem', fontSize: '0.84rem' }}
              >
                <option value="linucb">LinUCB (Recommended)</option>
                <option value="thompson">Linear Thompson Sampling</option>
              </select>
              <button
                onClick={onRefresh}
                disabled={loadingRec}
                style={{
                  background: 'var(--bg-subcard)',
                  border: '1px solid var(--border-subtle)',
                  color: tokens.textPrimary,
                  padding: '0.45rem 0.85rem',
                  borderRadius: '0.55rem',
                  cursor: 'pointer',
                  fontSize: '0.82rem',
                  fontWeight: 600,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.35rem',
                }}
              >
                <RefreshCw size={13} />
                {loadingRec ? 'Refreshing...' : 'Refresh'}
              </button>
            </>
          }
        />

        {recommendation ? (
          <>
            {/* Dynamic RL Recommendation Flowchart */}
            <div className="saas-subcard" style={{ padding: '0.95rem 1rem', marginBottom: '1.25rem', overflowX: 'auto' }}>
              <div style={{ fontSize: '0.7rem', fontWeight: 700, color: tokens.textMuted, letterSpacing: '0.06em', marginBottom: '0.65rem' }}>
                LIVE RECOMMENDATION PIPELINE
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', minWidth: '640px' }}>
                {flowNodes.map((n, idx) => (
                  <React.Fragment key={n.step}>
                    <div
                      style={{
                        flex: 1,
                        padding: '0.55rem 0.75rem',
                        borderRadius: '0.6rem',
                        background: 'var(--bg-card)',
                        border: `1px solid ${n.accent}55`,
                      }}
                    >
                      <div style={{ fontSize: '0.68rem', color: tokens.textSecondary, fontWeight: 700 }}>{n.step}</div>
                      <div className="font-mono" style={{ fontSize: '0.78rem', fontWeight: 700, color: n.accent, marginTop: '0.15rem' }}>
                        {n.val}
                      </div>
                    </div>
                    {idx < flowNodes.length - 1 && <ArrowRight size={14} style={{ color: tokens.textMuted, flexShrink: 0 }} />}
                  </React.Fragment>
                ))}
              </div>
            </div>

            {/* Selected Problem Card */}
            <div className="saas-subcard" style={{ padding: '1.35rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
              <div style={{ flex: '1 1 320px' }}>
                <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', marginBottom: '0.45rem' }}>
                  {recommendation.learner_tier && (
                    <span className="font-mono" style={{ fontSize: '0.68rem', fontWeight: 700, padding: '0.16rem 0.55rem', borderRadius: '999px', background: 'rgba(6, 182, 212, 0.14)', color: tokens.accentCyan, border: '1px solid rgba(6, 182, 212, 0.35)' }}>
                      {recommendation.learner_tier}
                    </span>
                  )}
                  <span className="font-mono" style={{ fontSize: '0.68rem', fontWeight: 700, padding: '0.16rem 0.55rem', borderRadius: '999px', background: recommendation.recommendation_type === 'revision' ? 'rgba(245, 158, 11, 0.16)' : 'rgba(16, 185, 129, 0.14)', color: recommendation.recommendation_type === 'revision' ? '#f59e0b' : '#10b981', textTransform: 'uppercase' }}>
                    {recommendation.recommendation_type === 'revision' ? 'Spaced Revision' : 'New Problem'}
                  </span>
                  {recommendation.readiness_score != null && (
                    <span className="font-mono" style={{ fontSize: '0.68rem', fontWeight: 700, padding: '0.16rem 0.55rem', borderRadius: '999px', background: 'rgba(99, 102, 241, 0.14)', color: tokens.accent }}>
                      Readiness: {Math.round(recommendation.readiness_score * 100)}%
                    </span>
                  )}
                </div>
                <h3 style={{ margin: 0, fontSize: '1.35rem', fontWeight: 800, color: tokens.textPrimary }}>
                  #{recommendation.problem_id}. {recommendation.title}
                </h3>
                <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', marginTop: '0.6rem', alignItems: 'center' }}>
                  {(recommendation.topics || []).map((t) => (
                    <span
                      key={t}
                      style={{
                        fontSize: '0.75rem',
                        padding: '0.2rem 0.55rem',
                        borderRadius: '0.35rem',
                        background: 'rgba(99, 102, 241, 0.16)',
                        color: tokens.accent,
                        fontWeight: 600,
                      }}
                    >
                      {t}
                    </span>
                  ))}
                  {recommendation.expected_time_minutes != null && (
                    <span style={{ fontSize: '0.76rem', color: tokens.textSecondary, display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                      <Clock size={12} /> Est. {recommendation.expected_time_minutes} min
                    </span>
                  )}
                </div>
              </div>
              <span
                style={{
                  background: getDiffStyle(recommendation.difficulty).bg,
                  color: getDiffStyle(recommendation.difficulty).text,
                  border: `1px solid ${getDiffStyle(recommendation.difficulty).border}`,
                  padding: '0.38rem 0.9rem',
                  borderRadius: '999px',
                  fontSize: '0.82rem',
                  fontWeight: 700,
                }}
              >
                {recommendation.difficulty}
              </span>
            </div>

            {/* Rationale & Comparative Advantage Callout */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '0.9rem', marginTop: '1rem' }}>
              <div
                style={{
                  background: 'rgba(99, 102, 241, 0.09)',
                  border: '1px solid rgba(99, 102, 241, 0.28)',
                  borderLeft: '4px solid #6366f1',
                  padding: '1rem 1.15rem',
                  borderRadius: '0.75rem',
                }}
              >
                <strong style={{ color: tokens.accent, display: 'block', marginBottom: '0.25rem', fontSize: '0.84rem' }}>
                  Selection Rationale ({recommendation.strategy?.toUpperCase()})
                </strong>
                <p style={{ margin: 0, fontSize: '0.88rem', color: tokens.textPrimary, lineHeight: 1.5 }}>{recommendation.why_chosen}</p>
                {recommendation.expected_learning_outcome && (
                  <div style={{ marginTop: '0.5rem', fontSize: '0.79rem', color: tokens.textSecondary }}>
                    <strong style={{ color: tokens.accentEmerald }}>Expected Outcome:</strong> {recommendation.expected_learning_outcome}
                  </div>
                )}
              </div>

              {(recommendation.why_more_appropriate_than_alternatives || (recommendation.relevant_previous_attempts || []).length > 0) && (
                <div className="saas-subcard" style={{ padding: '1rem 1.15rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                  {recommendation.why_more_appropriate_than_alternatives && (
                    <div>
                      <strong style={{ color: tokens.accentPurple, display: 'block', marginBottom: '0.2rem', fontSize: '0.82rem' }}>
                        Why #1 Over Alternatives
                      </strong>
                      <p style={{ margin: 0, fontSize: '0.83rem', color: tokens.textSecondary, lineHeight: 1.45 }}>
                        {recommendation.why_more_appropriate_than_alternatives}
                      </p>
                    </div>
                  )}
                  {(recommendation.relevant_previous_attempts || []).length > 0 && (
                    <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: '0.45rem' }}>
                      <div style={{ fontSize: '0.72rem', fontWeight: 700, color: tokens.textMuted, marginBottom: '0.3rem' }}>
                        RECENT {recommendation.targeted_weakness?.toUpperCase()} HISTORY
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
                        {recommendation.relevant_previous_attempts.map((a, idx) => (
                          <span key={idx} className="font-mono" style={{ fontSize: '0.71rem', padding: '0.15rem 0.45rem', borderRadius: '0.35rem', background: 'var(--bg-card)', border: '1px solid var(--border-subtle)', color: a.status === 'AC' ? '#10b981' : '#f59e0b' }}>
                            #{a.problem_id} {a.status}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* 4 Bandit Score Breakdown Tiles with Visual Progress Bars */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '0.9rem', margin: '1.2rem 0' }}>
              {[
                { label: 'Theta Reward', val: recommendation.theta_reward, sub: 'Expected exploitation', color: '#3b82f6' },
                { label: 'Exploration Bonus', val: recommendation.exploration_bonus, sub: 'Uncertainty UCB', color: '#8b5cf6' },
                { label: 'ZPD Weakness Fit', val: recommendation.pedagogical_bonus ?? 0, sub: 'Pedagogical alignment', color: '#f59e0b' },
                { label: 'Combined Score', val: recommendation.ucb_score, sub: 'Final arm rank', color: '#10b981' },
              ].map((m) => (
                <div key={m.label} className="saas-card" style={{ padding: '1rem 1.1rem' }}>
                  <div style={{ fontSize: '0.71rem', fontWeight: 700, color: tokens.textSecondary, textTransform: 'uppercase' }}>{m.label}</div>
                  <div className="font-mono" style={{ fontSize: '1.45rem', fontWeight: 800, color: m.color, margin: '0.2rem 0' }}>{m.val}</div>
                  <div style={{ width: '100%', height: '4px', borderRadius: '999px', background: tokens.gridStroke, overflow: 'hidden', marginBottom: '0.3rem' }}>
                    <div style={{ width: `${Math.min(100, Math.max(4, Math.round((Math.abs(m.val || 0) / maxScoreRef) * 100)))}%`, height: '100%', background: m.color }} />
                  </div>
                  <div style={{ fontSize: '0.72rem', color: tokens.textMuted }}>{m.sub}</div>
                </div>
              ))}
            </div>

            {/* Top 5 Ranked Candidates */}
            {recommendation.top_5_rankings && (
              <div className="saas-subcard" style={{ marginBottom: '1.25rem', overflow: 'hidden' }}>
                <button
                  onClick={onToggleTop5}
                  style={{
                    width: '100%',
                    background: 'none',
                    border: 'none',
                    padding: '0.85rem 1rem',
                    color: tokens.textSecondary,
                    cursor: 'pointer',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    fontSize: '0.85rem',
                    fontWeight: 600,
                  }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                    <ListOrdered size={16} color="#8b5cf6" /> Top 5 Ranked Candidates (Unsolved Pool: {recommendation.candidate_pool_size})
                  </span>
                  {showTop5 ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                </button>
                {showTop5 && (
                  <div style={{ borderTop: '1px solid var(--border-subtle)', padding: '0.75rem 1rem' }}>
                    {recommendation.top_5_rankings.map((rank, i) => (
                      <div
                        key={rank.arm_id}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          padding: '0.5rem 0',
                          borderBottom: i < recommendation.top_5_rankings.length - 1 ? '1px solid var(--border-subtle)' : 'none',
                          fontSize: '0.85rem',
                          color: tokens.textPrimary,
                          gap: '0.75rem',
                        }}
                      >
                        <span>
                          #{i + 1}. <strong>{rank.title}</strong> (#{rank.arm_id}) ·{' '}
                          <span style={{ color: getDiffStyle(rank.difficulty).text, fontWeight: 600 }}>{rank.difficulty}</span> ·{' '}
                          <span style={{ color: tokens.textSecondary }}>{(rank.topics || []).join(', ')}</span>
                        </span>
                        <strong className="font-mono" style={{ color: tokens.accentEmerald }}>{rank.ucb_score}</strong>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Action Bar */}
            <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center' }}>
              <a
                href={`https://leetcode.com/problems/${recommendation.title_slug}/`}
                target="_blank"
                rel="noreferrer"
                onClick={onStartAttemptTimer}
                style={{
                  textDecoration: 'none',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  padding: '0.7rem 1.25rem',
                  background: '#10b981',
                  color: '#fff',
                  fontWeight: 700,
                  borderRadius: '0.6rem',
                  fontSize: '0.86rem',
                }}
              >
                Solve on LeetCode <ExternalLink size={14} />
              </a>
              {attemptStartTime && (
                <span className="font-mono" style={{ fontSize: '0.84rem', color: '#f59e0b', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                  <Clock size={14} /> {formatTimer(elapsedSeconds)}
                </span>
              )}
              <button
                className="saas-btn-primary"
                style={{ padding: '0.7rem 1.25rem', fontSize: '0.86rem' }}
                onClick={() => onOpenFeedbackModal('solve')}
              >
                Mark Solved
              </button>
              <button
                style={{
                  background: '#ef4444',
                  color: '#fff',
                  border: 'none',
                  padding: '0.7rem 1.25rem',
                  borderRadius: '0.6rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  fontSize: '0.86rem',
                }}
                onClick={() => onOpenFeedbackModal('mark_failed')}
              >
                Mark Failed
              </button>
              <button
                style={{
                  background: 'var(--bg-subcard)',
                  border: '1px solid var(--border-subtle)',
                  padding: '0.7rem 1.25rem',
                  color: tokens.textPrimary,
                  borderRadius: '0.6rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  fontSize: '0.86rem',
                }}
                onClick={() => onOpenFeedbackModal('skip')}
              >
                Skip Candidate
              </button>
            </div>
          </>
        ) : (
          <EmptyState icon={Sparkles} title="Loading recommendation..." description="Fetching your next personalized DSA problem." />
        )}
      </div>
    </motion.div>
  );
}
