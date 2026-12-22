import React from 'react';
import { motion } from 'framer-motion';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  RadarChart,
  Radar,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import {
  Target,
  Search,
  ExternalLink,
  BarChart3,
  Award,
  Briefcase,
  TrendingUp,
  Clock,
  CheckCircle,
  AlertCircle,
} from 'lucide-react';
import { MetricTile, SectionHeader, EmptyState, getDiffStyle, getThemeTokens } from '../theme';

export function ProblemsView({
  theme,
  user,
  analytics,
  problemsList,
  problemsTotal,
  loadingProblems,
  problemSearch,
  problemTopicFilter,
  problemDiffFilter,
  problemStatusFilter,
  problemPageOffset,
  onChangeSearch,
  onChangeTopic,
  onChangeDiff,
  onChangeStatus,
  onChangeOffset,
  onSearch,
  onNavigate,
  onOpenFeedbackModal,
}) {
  const tokens = getThemeTokens(theme);

  return (
    <motion.div
      key="problems"
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -10 }}
      className="saas-card"
      style={{ padding: '1.5rem' }}
    >
      <SectionHeader
        icon={Target}
        iconColor="#6366f1"
        title={`DSA Problem Catalog (${problemsTotal} matching)`}
        subtitle="Filter by topic, difficulty, or solve source across the synced LeetCode catalog"
        actions={
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <div style={{ position: 'relative' }}>
              <Search size={14} style={{ position: 'absolute', left: '0.65rem', top: '50%', transform: 'translateY(-50%)', color: tokens.textMuted }} />
              <input
                type="text"
                value={problemSearch}
                onChange={(e) => onChangeSearch(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && onSearch()}
                placeholder="Search title..."
                className="saas-input"
                style={{ padding: '0.45rem 0.7rem 0.45rem 2rem', fontSize: '0.84rem' }}
              />
            </div>
            <select
              value={problemTopicFilter}
              onChange={(e) => {
                onChangeOffset(0);
                onChangeTopic(e.target.value);
              }}
              className="saas-input"
              style={{ padding: '0.45rem 0.65rem', fontSize: '0.84rem' }}
            >
              <option value="">All Topics</option>
              {Object.keys(analytics?.skills || {}).map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
            <select
              value={problemDiffFilter}
              onChange={(e) => {
                onChangeOffset(0);
                onChangeDiff(e.target.value);
              }}
              className="saas-input"
              style={{ padding: '0.45rem 0.65rem', fontSize: '0.84rem' }}
            >
              <option value="">All Difficulties</option>
              <option value="Easy">Easy</option>
              <option value="Medium">Medium</option>
              <option value="Hard">Hard</option>
            </select>
            <select
              value={problemStatusFilter}
              onChange={(e) => {
                onChangeOffset(0);
                onChangeStatus(e.target.value);
              }}
              className="saas-input"
              style={{ padding: '0.45rem 0.65rem', fontSize: '0.84rem' }}
            >
              <option value="unsolved">Unsolved</option>
              <option value="leetcode_solved">Solved on LeetCode</option>
              <option value="platform_solved">Solved on Platform</option>
              <option value="solved">All Solved</option>
              <option value="">All Status</option>
            </select>
            <button onClick={onSearch} className="saas-btn-primary" style={{ padding: '0.45rem 0.9rem', fontSize: '0.84rem' }}>
              Search
            </button>
          </div>
        }
      />

      {(problemStatusFilter === 'solved' || problemStatusFilter === 'leetcode_solved' || problemStatusFilter === 'platform_solved') && user && (
        <div
          className="saas-subcard"
          style={{
            borderColor: 'rgba(99, 102, 241, 0.35)',
            background: 'rgba(99, 102, 241, 0.08)',
            padding: '0.7rem 1rem',
            marginBottom: '1rem',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '0.6rem',
            fontSize: '0.82rem',
          }}
        >
          <span style={{ color: tokens.textSecondary }}>
            Showing <strong style={{ color: tokens.textPrimary }}>{problemsTotal}</strong> tracked problem(s) · LeetCode total:{' '}
            <strong style={{ color: '#10b981' }}>{user.total_solved}</strong> · Platform-only solves:{' '}
            <strong style={{ color: '#f59e0b' }}>{user.platform_only_solved_count ?? 0}</strong>.
          </span>
          <button
            onClick={() => onNavigate('settings')}
            className="saas-btn-primary"
            style={{ padding: '0.32rem 0.75rem', fontSize: '0.78rem' }}
          >
            Sync Full LeetCode History →
          </button>
        </div>
      )}

      {loadingProblems ? (
        <p style={{ color: tokens.textSecondary, fontSize: '0.88rem' }}>Loading catalog...</p>
      ) : problemsList.length === 0 ? (
        <EmptyState icon={Target} title="No matching problems" description="Try clearing your search or changing filters." />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          {problemsList.map((p) => (
            <div
              key={p.problem_id}
              className="saas-subcard"
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                padding: '0.8rem 1rem',
                gap: '1rem',
                flexWrap: 'wrap',
              }}
            >
              <div>
                <a
                  href={`https://leetcode.com/problems/${p.title_slug}/`}
                  target="_blank"
                  rel="noreferrer"
                  style={{ color: tokens.textPrimary, textDecoration: 'none', fontWeight: 600, fontSize: '0.92rem' }}
                >
                  #{p.problem_id}. {p.title} <ExternalLink size={12} style={{ verticalAlign: 'middle', opacity: 0.7 }} />
                </a>
                <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', marginTop: '0.3rem' }}>
                  {(p.topics || []).map((t) => (
                    <span
                      key={t}
                      style={{
                        fontSize: '0.7rem',
                        padding: '0.12rem 0.48rem',
                        borderRadius: '0.35rem',
                        background: 'rgba(99, 102, 241, 0.14)',
                        color: tokens.accent,
                        fontWeight: 600,
                      }}
                    >
                      {t}
                    </span>
                  ))}
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                <span
                  style={{
                    background: getDiffStyle(p.difficulty).bg,
                    color: getDiffStyle(p.difficulty).text,
                    border: `1px solid ${getDiffStyle(p.difficulty).border}`,
                    padding: '0.2rem 0.6rem',
                    borderRadius: '999px',
                    fontSize: '0.74rem',
                    fontWeight: 700,
                  }}
                >
                  {p.difficulty}
                </span>
                {p.is_solved ? (
                  <span style={{ color: p.solved_source === 'PLATFORM_ATTEMPT' ? '#f59e0b' : '#10b981', fontSize: '0.78rem', fontWeight: 700 }}>
                    {p.solved_source === 'PLATFORM_ATTEMPT' ? 'Solved (Platform)' : 'Solved (LeetCode)'}
                  </span>
                ) : (
                  <button
                    onClick={() => onOpenFeedbackModal('solve', p.problem_id, p.title)}
                    className="saas-btn-primary"
                    style={{ padding: '0.38rem 0.75rem', fontSize: '0.78rem' }}
                  >
                    Log Attempt
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '1.1rem' }}>
        <button
          disabled={problemPageOffset === 0}
          onClick={() => onChangeOffset(Math.max(0, problemPageOffset - 20))}
          style={{
            background: 'var(--bg-subcard)',
            border: '1px solid var(--border-subtle)',
            color: tokens.textPrimary,
            padding: '0.45rem 0.9rem',
            borderRadius: '0.5rem',
            cursor: 'pointer',
            opacity: problemPageOffset === 0 ? 0.4 : 1,
          }}
        >
          Previous
        </button>
        <span className="font-mono" style={{ fontSize: '0.8rem', color: tokens.textSecondary }}>
          Showing {problemsTotal === 0 ? 0 : problemPageOffset + 1}–{Math.min(problemsTotal, problemPageOffset + 20)} of {problemsTotal}
        </span>
        <button
          disabled={problemPageOffset + 20 >= problemsTotal}
          onClick={() => onChangeOffset(problemPageOffset + 20)}
          style={{
            background: 'var(--bg-subcard)',
            border: '1px solid var(--border-subtle)',
            color: tokens.textPrimary,
            padding: '0.45rem 0.9rem',
            borderRadius: '0.5rem',
            cursor: 'pointer',
            opacity: problemPageOffset + 20 >= problemsTotal ? 0.4 : 1,
          }}
        >
          Next
        </button>
      </div>
    </motion.div>
  );
}

export function AnalyticsView({ theme, analytics, aiReport, interviewHistory }) {
  const tokens = getThemeTokens(theme);
  const profile = aiReport?.learning_profile;
  const trendData = profile?.improvement_trend || [];
  const diffPerf = profile?.difficulty_performance;
  const statusBreakdown = aiReport?.ingestion_and_code?.status_breakdown || {};
  const verdictData = Object.entries(statusBreakdown).map(([status, count]) => ({ status, count }));
  const topStruggles = profile?.problem_performance_top_struggles || [];

  const diffChartData = ['Easy', 'Medium', 'Hard'].map((d) => {
    const sub = diffPerf?.[d];
    const plat = analytics?.accuracy_by_difficulty?.[d];
    return {
      difficulty: d,
      leetcode_ac: sub?.ac ?? 0,
      leetcode_attempts: sub?.attempts ?? 0,
      platform_solved: plat?.correct ?? 0,
      platform_attempts: plat?.attempts ?? 0,
    };
  });

  return (
    <motion.div
      key="analytics"
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -10 }}
      style={{ display: 'flex', flexDirection: 'column', gap: '1.35rem' }}
    >
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: '1rem' }}>
        <MetricTile
          label="Platform Accuracy"
          value={analytics ? `${Math.round((analytics.overall_accuracy || 0) * 100)}%` : '—'}
          sub={`${analytics?.total_correct ?? 0} solved`}
          icon={CheckCircle}
          accent="#10b981"
        />
        <MetricTile label="Total Attempts" value={analytics?.total_attempts ?? 0} sub="Logged on platform" icon={BarChart3} accent="#3b82f6" />
        <MetricTile label="Avg Bandit Reward" value={analytics?.average_reward ?? 0} sub="RL feedback signal" icon={TrendingUp} accent="#8b5cf6" />
        <MetricTile label="Avg Solve Time" value={`${analytics?.average_time_minutes ?? 0}m`} sub="Per attempt" icon={Clock} accent="#f59e0b" />
        <MetricTile
          label="Avg Interview"
          value={analytics?.completed_interviews_count ? `${Math.round((analytics.average_interview_score || 0) * 100)}%` : '—'}
          sub={`${analytics?.completed_interviews_count ?? 0} completed`}
          icon={Award}
          accent="#ec4899"
        />
      </div>

      {/* Pulsar-Style Trend & Difficulty Charts */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: '1.25rem' }}>
        <div className="saas-card" style={{ padding: '1.45rem' }}>
          <SectionHeader icon={TrendingUp} iconColor="#6366f1" title="Weekly Submission Activity & AC" subtitle="From ingested LeetCode submission history" />
          {trendData.length === 0 ? (
            <EmptyState icon={TrendingUp} title="No submission timeline yet" description="Ingest your LeetCode submissions in AI Lab to view weekly activity & accuracy trends." />
          ) : (
            <div style={{ width: '100%', height: '240px' }}>
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={trendData}>
                  <defs>
                    <linearGradient id="gradAttempts" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#6366f1" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#6366f1" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="gradAc" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10b981" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke={tokens.gridStroke} />
                  <XAxis dataKey="period" stroke={tokens.textSecondary} fontSize={11} />
                  <YAxis stroke={tokens.textSecondary} fontSize={11} />
                  <Tooltip
                    contentStyle={{
                      background: tokens.tooltipBg,
                      border: `1px solid ${tokens.tooltipBorder}`,
                      borderRadius: '0.6rem',
                      color: tokens.textPrimary,
                    }}
                  />
                  <Area type="monotone" dataKey="attempts" name="Total Attempts" stroke="#6366f1" strokeWidth={2} fill="url(#gradAttempts)" />
                  <Area type="monotone" dataKey="ac" name="Accepted (AC)" stroke="#10b981" strokeWidth={2} fill="url(#gradAc)" />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="saas-card" style={{ padding: '1.45rem' }}>
          <SectionHeader icon={BarChart3} iconColor="#f59e0b" title="Difficulty Performance" subtitle="Accepted vs total attempts across Easy, Medium & Hard" />
          <div style={{ width: '100%', height: '240px' }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={diffChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke={tokens.gridStroke} />
                <XAxis dataKey="difficulty" stroke={tokens.textSecondary} fontSize={12} />
                <YAxis stroke={tokens.textSecondary} fontSize={12} />
                <Tooltip
                  contentStyle={{
                    background: tokens.tooltipBg,
                    border: `1px solid ${tokens.tooltipBorder}`,
                    borderRadius: '0.6rem',
                    color: tokens.textPrimary,
                  }}
                />
                <Bar dataKey="leetcode_attempts" name="LC Attempts" fill="#6366f1" radius={[5, 5, 0, 0]} />
                <Bar dataKey="leetcode_ac" name="LC Accepted" fill="#10b981" radius={[5, 5, 0, 0]} />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Topic Mastery Grid & Competency Radar */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: '1.25rem' }}>
        <div className="saas-card" style={{ padding: '1.5rem' }}>
          <SectionHeader icon={Target} iconColor="#10b981" title="Topic Mastery Scores" subtitle="Live UserSkill state updated by every attempt" />
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: '0.6rem' }}>
            {Object.entries(analytics?.skills || {}).map(([topic, score]) => (
              <div key={topic} className="saas-subcard" style={{ padding: '0.65rem 0.85rem', fontSize: '0.83rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: tokens.textSecondary }}>{topic}</span>
                  <strong className="font-mono" style={{ color: score >= 0.7 ? '#10b981' : score >= 0.5 ? '#f59e0b' : '#ef4444' }}>
                    {Math.round(score * 100)}%
                  </strong>
                </div>
                <div style={{ width: '100%', background: tokens.gridStroke, height: '5px', borderRadius: '3px', marginTop: '0.4rem', overflow: 'hidden' }}>
                  <div
                    style={{
                      width: `${Math.min(100, Math.round(score * 100))}%`,
                      background: score >= 0.7 ? '#10b981' : score >= 0.5 ? '#f59e0b' : '#ef4444',
                      height: '100%',
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="saas-card" style={{ padding: '1.5rem' }}>
          <SectionHeader icon={Award} iconColor="#8b5cf6" title="Competency Radar (0–100)" subtitle="Visual profile balance" />
          <div style={{ width: '100%', height: '275px' }}>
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

      {/* Verdict Distribution & Top Struggled Problems */}
      {(verdictData.length > 0 || topStruggles.length > 0) && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '1.25rem' }}>
          <div className="saas-card" style={{ padding: '1.45rem' }}>
            <SectionHeader icon={BarChart3} iconColor="#8b5cf6" title="Submission Verdict Distribution" subtitle="AC, WA, TLE, RE & CE breakdown across ingested history" />
            <div style={{ width: '100%', height: '220px' }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={verdictData}>
                  <CartesianGrid strokeDasharray="3 3" stroke={tokens.gridStroke} />
                  <XAxis dataKey="status" stroke={tokens.textSecondary} fontSize={12} />
                  <YAxis stroke={tokens.textSecondary} fontSize={12} />
                  <Tooltip
                    contentStyle={{
                      background: tokens.tooltipBg,
                      border: `1px solid ${tokens.tooltipBorder}`,
                      borderRadius: '0.6rem',
                      color: tokens.textPrimary,
                    }}
                  />
                  <Bar dataKey="count" name="Submissions" fill="#8b5cf6" radius={[5, 5, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="saas-card" style={{ padding: '1.45rem' }}>
            <SectionHeader icon={AlertCircle} iconColor="#ef4444" title="Most Challenging Problems" subtitle="Problems with highest WA / TLE retry counts" />
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              {topStruggles.slice(0, 6).map((p, idx) => (
                <div key={idx} className="saas-subcard" style={{ padding: '0.6rem 0.85rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.82rem' }}>
                  <span>
                    <strong>#{p.problem_id || '—'} {p.title}</strong> · <span style={{ color: getDiffStyle(p.difficulty).text }}>{p.difficulty}</span>
                  </span>
                  <span className="font-mono" style={{ fontSize: '0.75rem', color: '#f59e0b', fontWeight: 700 }}>
                    {p.ac_count} AC / {p.wa_count} WA / {p.tle_count} TLE
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Recent Attempts, Mock Interview History & Top Struggles */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '1.25rem' }}>
        <div className="saas-card" style={{ padding: '1.35rem' }}>
          <h3 style={{ fontSize: '1rem', marginTop: 0, marginBottom: '0.85rem', color: tokens.textPrimary }}>Recent Problem Attempts</h3>
          {(analytics?.recent_attempts || []).length === 0 ? (
            <EmptyState icon={AlertCircle} title="No platform attempts yet" description="Log a solve or failure from Recommendations or Problems." />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              {analytics.recent_attempts.slice(0, 8).map((a) => (
                <div key={a.attempt_id} className="saas-subcard" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.65rem 0.85rem', fontSize: '0.83rem' }}>
                  <span>
                    <strong>#{a.problem_id} {a.title}</strong> · <span style={{ color: getDiffStyle(a.difficulty).text }}>{a.difficulty}</span>
                  </span>
                  <span className="font-mono" style={{ color: a.success ? '#10b981' : '#ef4444', fontWeight: 700 }}>
                    {a.success ? 'Solved' : 'Failed'} ({Math.round((a.time_spent_seconds || 0) / 60)}m · R:{a.computed_reward ?? '—'})
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="saas-card" style={{ padding: '1.35rem' }}>
          <h3 style={{ fontSize: '1rem', marginTop: 0, marginBottom: '0.85rem', color: tokens.textPrimary }}>Mock Interview History</h3>
          {interviewHistory.length === 0 ? (
            <EmptyState icon={Award} title="No mock interviews yet" description="Complete an AI Mock Interview to see your performance index here." />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              {interviewHistory.slice(0, 8).map((m) => (
                <div key={m.interview_id} className="saas-subcard" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.65rem 0.85rem', fontSize: '0.83rem' }}>
                  <div>
                    <strong>{m.problems?.[0]?.title || m.interview_type}</strong>
                    <div style={{ fontSize: '0.74rem', color: tokens.textSecondary }}>
                      {(m.target_topics || []).join(', ')} · {m.status}
                    </div>
                  </div>
                  <strong className="font-mono" style={{ color: m.overall_performance_index >= 0.7 ? '#10b981' : '#f59e0b' }}>
                    {m.overall_performance_index != null ? `${Math.round(m.overall_performance_index * 100)}/100` : m.status}
                  </strong>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </motion.div>
  );
}

export function RoadmapView({ theme, roadmap }) {
  const tokens = getThemeTokens(theme);

  return (
    <motion.div
      key="roadmap"
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -10 }}
      style={{ display: 'flex', flexDirection: 'column', gap: '1.35rem' }}
    >
      <div className="saas-card" style={{ padding: '1.5rem' }}>
        <SectionHeader icon={Briefcase} iconColor="#10b981" title="Target Company Readiness Index" subtitle="Calculated from your live topic mastery and prerequisite coverage" />
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: '1rem' }}>
          {(roadmap?.target_companies || []).map((c) => (
            <div key={c.company} className="saas-subcard" style={{ padding: '1.2rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h4 style={{ fontSize: '1.05rem', color: tokens.textPrimary, margin: 0 }}>{c.company}</h4>
                <span className="font-mono" style={{ fontSize: '1.4rem', fontWeight: 800, color: c.readiness_percentage >= 70 ? '#10b981' : '#f59e0b' }}>
                  {c.readiness_percentage}%
                </span>
              </div>
              <div style={{ width: '100%', background: tokens.gridStroke, height: '6px', borderRadius: '3px', overflow: 'hidden', margin: '0.65rem 0' }}>
                <div style={{ width: `${c.readiness_percentage}%`, background: c.readiness_percentage >= 70 ? '#10b981' : '#f59e0b', height: '100%' }} />
              </div>
              <p style={{ fontSize: '0.78rem', color: tokens.textSecondary, margin: '0.4rem 0' }}>{c.description}</p>
              {c.topic_mastery_percentage != null && (
                <div style={{ fontSize: '0.74rem', color: tokens.textSecondary, marginTop: '0.3rem' }}>
                  Aligned Topic Mastery: <strong style={{ color: tokens.textPrimary }}>{c.topic_mastery_percentage}%</strong>
                </div>
              )}
              {c.unmet_prerequisites?.length > 0 ? (
                <div style={{ fontSize: '0.74rem', color: '#f59e0b', marginTop: '0.4rem' }}>
                  Focus next: <strong>{c.unmet_prerequisites.join(', ')}</strong>
                </div>
              ) : (
                <div style={{ fontSize: '0.74rem', color: '#10b981', marginTop: '0.4rem', fontWeight: 600 }}>
                  All key topic prerequisites met
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      <div className="saas-card" style={{ padding: '1.5rem' }}>
        <SectionHeader icon={Target} iconColor="#f59e0b" title="Priority Skill Gaps & Practice Plan" subtitle="Topics below 75% mastery with curated practice targets" />
        {(roadmap?.skill_gap || []).length === 0 ? (
          <p style={{ color: '#10b981', margin: 0, fontWeight: 600 }}>All tracked topics are above 75% mastery!</p>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '1rem' }}>
            {roadmap.skill_gap.map((gap) => (
              <div key={gap.topic} className="saas-subcard" style={{ padding: '1.1rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong style={{ color: tokens.textPrimary }}>{gap.topic}</strong>
                  <span className="font-mono" style={{ color: '#f59e0b', fontWeight: 700, fontSize: '0.84rem' }}>
                    {Math.round(gap.current_mastery * 100)}% → {Math.round(gap.target_mastery * 100)}%
                  </span>
                </div>
                <div style={{ width: '100%', background: tokens.gridStroke, height: '5px', borderRadius: '3px', margin: '0.5rem 0 0.75rem', overflow: 'hidden' }}>
                  <div style={{ width: `${Math.round(gap.current_mastery * 100)}%`, background: '#f59e0b', height: '100%' }} />
                </div>
                <div style={{ fontSize: '0.75rem', color: tokens.textSecondary, marginBottom: '0.45rem' }}>
                  Recommended {gap.recommended_difficulty} Practice:
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                  {(gap.practice_problems || []).map((pp) => (
                    <a
                      key={pp.problem_id}
                      href={`https://leetcode.com/problems/${pp.title_slug}/`}
                      target="_blank"
                      rel="noreferrer"
                      style={{ fontSize: '0.8rem', color: tokens.accent, textDecoration: 'none', display: 'flex', justifyContent: 'space-between' }}
                    >
                      <span>#{pp.problem_id} {pp.title}</span>
                      <span style={{ color: getDiffStyle(pp.difficulty).text, fontWeight: 600 }}>{pp.difficulty}</span>
                    </a>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </motion.div>
  );
}
