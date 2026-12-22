import React, { useState } from 'react';
import { motion } from 'framer-motion';
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
} from 'recharts';
import {
  Code2,
  Cpu,
  CalendarClock,
  RefreshCw,
  AlertTriangle,
  CheckCircle,
  Sparkles,
  ExternalLink,
  Terminal,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import { MetricTile, SectionHeader, EmptyState, getDiffStyle, getThemeTokens } from '../theme';

export function CodeAnalysisView({
  theme,
  aiReport,
  aiLoading,
  aiActionMsg,
  onRunAnalysis,
  onRefresh,
}) {
  const tokens = getThemeTokens(theme);
  const [tierFilter, setTierFilter] = useState('all');
  const summary = aiReport?.learning_profile?.code_analysis_summary;
  const ing = aiReport?.ingestion_and_code;
  const tiers = summary?.complexity_tiers || { optimal: 0, acceptable: 0, inefficient: 0 };
  const totalTiers = (tiers.optimal || 0) + (tiers.acceptable || 0) + (tiers.inefficient || 0);

  const pieData = [
    { name: 'Optimal', value: tiers.optimal || 0, color: '#10b981' },
    { name: 'Acceptable', value: tiers.acceptable || 0, color: '#3b82f6' },
    { name: 'Inefficient', value: tiers.inefficient || 0, color: '#ef4444' },
  ];

  const recentFindings = (summary?.recent_findings || []).filter(
    (f) => tierFilter === 'all' || f.complexity_tier === tierFilter
  );

  return (
    <motion.div
      key="analysis"
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -10 }}
      style={{ display: 'flex', flexDirection: 'column', gap: '1.35rem' }}
    >
      <div className="saas-card" style={{ padding: '1.5rem' }}>
        <SectionHeader
          icon={Code2}
          iconColor="#8b5cf6"
          title="AI Code Analysis & Evidence"
          subtitle="AST-backed complexity estimation, algorithmic pattern detection, and line-level code evidence"
          actions={
            <>
              <button
                onClick={onRefresh}
                style={{
                  background: 'var(--bg-subcard)',
                  border: '1px solid var(--border-subtle)',
                  color: tokens.textPrimary,
                  padding: '0.48rem 0.85rem',
                  borderRadius: '0.55rem',
                  cursor: 'pointer',
                  fontSize: '0.82rem',
                  fontWeight: 600,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.35rem',
                }}
              >
                <RefreshCw size={13} /> Refresh
              </button>
              <button
                onClick={onRunAnalysis}
                disabled={aiLoading}
                className="saas-btn-primary"
                style={{ padding: '0.5rem 1rem', fontSize: '0.82rem' }}
              >
                {aiLoading ? 'Analyzing...' : 'Run Pending AI Analysis'}
              </button>
            </>
          }
        />

        {aiActionMsg && (
          <div className="saas-subcard" style={{ padding: '0.65rem 0.9rem', fontSize: '0.83rem', color: tokens.accent, marginBottom: '1rem' }}>
            {aiActionMsg}
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '1rem' }}>
          <MetricTile
            label="Analyzed Submissions"
            value={summary?.analyzed_count ?? 0}
            sub={`${summary?.pending_analysis_count ?? 0} pending`}
            icon={Code2}
            accent="#8b5cf6"
          />
          <MetricTile
            label="Analysis Coverage"
            value={`${ing?.analysis?.coverage_percentage ?? ing?.code_analysis?.coverage_pct ?? 0}%`}
            sub={`of ${summary?.total_submissions ?? 0} total`}
            icon={CheckCircle}
            accent="#10b981"
          />
          <MetricTile
            label="Avg Code Quality"
            value={`${Math.round((summary?.average_code_quality ?? 0) * 100)}%`}
            sub="Composite quality score"
            icon={Sparkles}
            accent="#3b82f6"
          />
          <MetricTile
            label="Inefficient Solutions"
            value={tiers.inefficient ?? 0}
            sub="Optimization targets"
            icon={AlertTriangle}
            accent="#ef4444"
            alert={(tiers.inefficient ?? 0) > 0}
          />
        </div>
      </div>

      {/* Complexity Tiers Donut & Top Patterns / Mistakes */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '1.25rem' }}>
        <div className="saas-card" style={{ padding: '1.45rem' }}>
          <SectionHeader icon={Cpu} iconColor="#06b6d4" title="Complexity Tier Distribution" subtitle="Breakdown of analyzed submissions" />
          {totalTiers === 0 ? (
            <EmptyState icon={Code2} title="No analyzed code yet" description="Ingest submissions and fetch code in AI Lab, then run AI Analysis." />
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
              <div style={{ width: '190px', height: '190px' }}>
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={pieData} dataKey="value" nameKey="name" innerRadius={52} outerRadius={78} paddingAngle={3}>
                      {pieData.map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        background: tokens.tooltipBg,
                        border: `1px solid ${tokens.tooltipBorder}`,
                        borderRadius: '0.6rem',
                        color: tokens.textPrimary,
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                {pieData.map((d) => {
                  const pct = totalTiers > 0 ? Math.round((d.value / totalTiers) * 100) : 0;
                  return (
                    <div key={d.name} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.85rem' }}>
                      <span style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: tokens.textPrimary }}>
                        <span style={{ width: '9px', height: '9px', borderRadius: '999px', background: d.color }} />
                        {d.name}
                      </span>
                      <span className="font-mono" style={{ color: tokens.textSecondary }}>
                        <strong style={{ color: tokens.textPrimary }}>{d.value}</strong> ({pct}%)
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="saas-card" style={{ padding: '1.45rem' }}>
          <SectionHeader icon={AlertTriangle} iconColor="#f59e0b" title="Detected Patterns & Mistakes" subtitle="Aggregated across stored code findings" />
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
            <div>
              <div style={{ fontSize: '0.73rem', fontWeight: 700, color: tokens.textMuted, marginBottom: '0.45rem' }}>TOP PATTERNS</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
                {(summary?.top_patterns || []).length === 0 ? (
                  <span style={{ fontSize: '0.82rem', color: tokens.textSecondary }}>No patterns recorded yet.</span>
                ) : (
                  summary.top_patterns.map((p) => (
                    <span
                      key={p.pattern}
                      style={{
                        fontSize: '0.76rem',
                        padding: '0.25rem 0.6rem',
                        borderRadius: '0.45rem',
                        background: 'rgba(99, 102, 241, 0.14)',
                        color: tokens.accent,
                        fontWeight: 600,
                      }}
                    >
                      {p.pattern} · {p.count}
                    </span>
                  ))
                )}
              </div>
            </div>

            <div>
              <div style={{ fontSize: '0.73rem', fontWeight: 700, color: tokens.textMuted, marginBottom: '0.45rem' }}>RECURRING MISTAKES</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                {(summary?.recurring_mistakes || []).length === 0 ? (
                  <span style={{ fontSize: '0.82rem', color: tokens.textSecondary }}>No recurring mistakes flagged.</span>
                ) : (
                  summary.recurring_mistakes.slice(0, 5).map((m) => (
                    <div
                      key={m.mistake}
                      className="saas-subcard"
                      style={{ padding: '0.5rem 0.75rem', display: 'flex', justifyContent: 'space-between', fontSize: '0.81rem' }}
                    >
                      <span style={{ color: tokens.textPrimary }}>{m.mistake}</span>
                      <span className="font-mono" style={{ color: '#ef4444', fontWeight: 700 }}>{m.count}x</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Recent Findings with Line-Level Code Evidence */}
      <div className="saas-card" style={{ padding: '1.5rem' }}>
        <SectionHeader
          icon={Terminal}
          iconColor="#10b981"
          title="Recent Code Findings & Evidence"
          subtitle="Line-level static/AST observations linked to submission IDs"
          actions={
            <div style={{ display: 'flex', gap: '0.35rem' }}>
              {['all', 'optimal', 'acceptable', 'inefficient'].map((tf) => (
                <button
                  key={tf}
                  onClick={() => setTierFilter(tf)}
                  style={{
                    padding: '0.3rem 0.65rem',
                    borderRadius: '0.45rem',
                    border: '1px solid var(--border-subtle)',
                    background: tierFilter === tf ? 'var(--accent-primary)' : 'var(--bg-subcard)',
                    color: tierFilter === tf ? '#fff' : tokens.textSecondary,
                    fontSize: '0.75rem',
                    fontWeight: 600,
                    textTransform: 'capitalize',
                    cursor: 'pointer',
                  }}
                >
                  {tf}
                </button>
              ))}
            </div>
          }
        />
        {recentFindings.length === 0 ? (
          <EmptyState icon={Terminal} title="No findings available" description="Run AI Analysis after retrieving submission source code to inspect line-level evidence." />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            {recentFindings.map((f) => {
              const tierColor = f.complexity_tier === 'optimal' ? '#10b981' : f.complexity_tier === 'inefficient' ? '#ef4444' : '#3b82f6';
              return (
                <div key={f.submission_id} className="saas-subcard" style={{ padding: '1.1rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.6rem', marginBottom: '0.6rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                      <span className="font-mono" style={{ fontSize: '0.75rem', padding: '0.18rem 0.5rem', borderRadius: '0.35rem', background: 'var(--bg-card)', border: '1px solid var(--border-subtle)', color: tokens.textPrimary }}>
                        {f.language || 'code'}
                      </span>
                      <span className="font-mono" style={{ fontSize: '0.75rem', fontWeight: 700, color: tierColor, textTransform: 'uppercase' }}>
                        {f.complexity_tier}
                      </span>
                      <span className="font-mono" style={{ fontSize: '0.75rem', color: tokens.textSecondary }}>
                        Time: {f.time_complexity} · Space: {f.space_complexity}
                      </span>
                      {f.analysis_engine && (
                        <span className="font-mono" style={{ fontSize: '0.7rem', padding: '0.12rem 0.45rem', borderRadius: '0.35rem', background: 'rgba(99, 102, 241, 0.14)', color: tokens.accent }}>
                          {f.analysis_engine} {f.confidence_score != null ? `(${Math.round(f.confidence_score * 100)}%)` : ''}
                        </span>
                      )}
                    </div>
                    <span className="font-mono" style={{ fontSize: '0.76rem', color: tokens.accentEmerald, fontWeight: 700 }}>
                      Quality: {Math.round((f.code_quality_score || 0) * 100)}%
                    </span>
                  </div>

                  <p style={{ margin: '0 0 0.65rem', fontSize: '0.85rem', color: tokens.textPrimary, lineHeight: 1.5 }}>{f.summary}</p>

                  {f.code_evidence && f.code_evidence.length > 0 && (
                    <pre
                      style={{
                        background: tokens.isDark ? '#07090e' : '#0f172a',
                        color: '#e2e8f0',
                        padding: '0.75rem 0.9rem',
                        borderRadius: '0.55rem',
                        fontSize: '0.76rem',
                        overflowX: 'auto',
                        margin: '0 0 0.6rem',
                        border: '1px solid rgba(148,163,184,0.18)',
                      }}
                    >
                      {f.code_evidence
                        .map((ev) => (typeof ev === 'string' ? ev : `L${ev.line ?? '?'}: ${ev.snippet || ev.reason || JSON.stringify(ev)}`))
                        .join('\n')}
                    </pre>
                  )}

                  {f.optimization_suggestions && f.optimization_suggestions.length > 0 && (
                    <div style={{ fontSize: '0.78rem', color: tokens.textSecondary }}>
                      <strong style={{ color: tokens.accentAmber }}>Suggestions:</strong> {f.optimization_suggestions.join(' · ')}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </motion.div>
  );
}

export function RevisionCenterView({
  theme,
  aiReport,
  aiLoading,
  aiActionMsg,
  onSyncRevisions,
  onCompleteRevision,
}) {
  const tokens = getThemeTokens(theme);
  const allRevs = aiReport?.due_revisions || [];
  const dueNow = allRevs.filter((r) => r.is_due);
  const upcoming = allRevs.filter((r) => !r.is_due);

  const renderRevCard = (rev, isDue) => (
    <div
      key={rev.revision_id || rev.problem_id}
      className="saas-subcard"
      style={{
        padding: '1rem 1.15rem',
        borderColor: isDue ? 'rgba(245, 158, 11, 0.45)' : undefined,
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '0.9rem',
      }}
    >
      <div style={{ flex: '1 1 280px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexWrap: 'wrap' }}>
          <a
            href={`https://leetcode.com/problems/${rev.title_slug}/`}
            target="_blank"
            rel="noreferrer"
            style={{ fontWeight: 700, fontSize: '0.96rem', color: tokens.textPrimary, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}
          >
            #{rev.problem_id}. {rev.title} <ExternalLink size={12} color={tokens.accent} />
          </a>
          <span
            style={{
              background: getDiffStyle(rev.difficulty).bg,
              color: getDiffStyle(rev.difficulty).text,
              padding: '0.15rem 0.5rem',
              borderRadius: '999px',
              fontSize: '0.7rem',
              fontWeight: 700,
            }}
          >
            {rev.difficulty}
          </span>
        </div>
        <div style={{ fontSize: '0.8rem', color: tokens.textSecondary, marginTop: '0.3rem' }}>{(rev.reason || '').replace(/Â·/g, '·')}</div>
        <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', marginTop: '0.45rem', fontSize: '0.73rem', color: tokens.textMuted }} className="font-mono">
          <span>Interval: {rev.interval_days}d</span>
          <span>Ease: {rev.ease_factor}</span>
          <span>Reps: {rev.repetitions}</span>
          <span>Priority: {rev.priority_score}</span>
        </div>
      </div>

      <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
        <button
          onClick={() => onCompleteRevision(rev.problem_id, 5)}
          style={{ background: '#10b981', color: '#fff', border: 'none', padding: '0.42rem 0.75rem', borderRadius: '0.45rem', fontSize: '0.76rem', fontWeight: 600, cursor: 'pointer' }}
        >
          Easy (5)
        </button>
        <button
          onClick={() => onCompleteRevision(rev.problem_id, 4)}
          style={{ background: '#3b82f6', color: '#fff', border: 'none', padding: '0.42rem 0.75rem', borderRadius: '0.45rem', fontSize: '0.76rem', fontWeight: 600, cursor: 'pointer' }}
        >
          Good (4)
        </button>
        <button
          onClick={() => onCompleteRevision(rev.problem_id, 2)}
          style={{ background: '#f59e0b', color: '#fff', border: 'none', padding: '0.42rem 0.75rem', borderRadius: '0.45rem', fontSize: '0.76rem', fontWeight: 600, cursor: 'pointer' }}
        >
          Hard (2)
        </button>
      </div>
    </div>
  );

  return (
    <motion.div
      key="revisions"
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -10 }}
      style={{ display: 'flex', flexDirection: 'column', gap: '1.35rem' }}
    >
      <div className="saas-card" style={{ padding: '1.5rem' }}>
        <SectionHeader
          icon={CalendarClock}
          iconColor="#f59e0b"
          title="SM-2 Revision Center"
          subtitle="Spaced-repetition queue automatically derived from WA/TLE struggles and code findings"
          actions={
            <button
              onClick={onSyncRevisions}
              disabled={aiLoading}
              className="saas-btn-primary"
              style={{ padding: '0.52rem 1rem', fontSize: '0.82rem' }}
            >
              {aiLoading ? 'Syncing...' : 'Sync Revisions from History'}
            </button>
          }
        />

        {aiActionMsg && (
          <div className="saas-subcard" style={{ padding: '0.65rem 0.9rem', fontSize: '0.83rem', color: tokens.accent, marginBottom: '1rem' }}>
            {aiActionMsg}
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '1rem' }}>
          <MetricTile label="Total Scheduled" value={allRevs.length} sub="Active SM-2 items" icon={CalendarClock} accent="#6366f1" />
          <MetricTile label="Due Now" value={dueNow.length} sub="Needs recall review" icon={AlertTriangle} accent="#f59e0b" alert={dueNow.length > 0} />
          <MetricTile label="Upcoming" value={upcoming.length} sub="Scheduled ahead" icon={CheckCircle} accent="#10b981" />
        </div>
      </div>

      <div className="saas-card" style={{ padding: '1.5rem' }}>
        <h3 style={{ margin: '0 0 0.9rem', fontSize: '1.05rem', color: tokens.textPrimary }}>Due Now ({dueNow.length})</h3>
        {dueNow.length === 0 ? (
          <EmptyState icon={CheckCircle} title="All caught up!" description="No revisions are overdue right now. Sync revisions after new submissions." />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            {dueNow.map((rev) => renderRevCard(rev, true))}
          </div>
        )}

        {upcoming.length > 0 && (
          <>
            <h3 style={{ margin: '1.5rem 0 0.9rem', fontSize: '1.05rem', color: tokens.textPrimary }}>Upcoming Scheduled ({upcoming.length})</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              {upcoming.map((rev) => renderRevCard(rev, false))}
            </div>
          </>
        )}
      </div>
    </motion.div>
  );
}

export function AiLabView({
  theme,
  aiReport,
  banditEval,
  aiLoading,
  pipelineBusy,
  aiActionMsg,
  aiLabCookie,
  lcConnection,
  onChangeCookie,
  onSaveConnection,
  onDisconnect,
  onRunIngestion,
  onFetchCode,
  onRunAnalysis,
  onSyncRevisions,
  onRefresh,
  onCompleteRevision,
  onEvaluateBandits,
}) {
  const tokens = getThemeTokens(theme);
  const [showRawJson, setShowRawJson] = useState(false);
  const ing = aiReport?.ingestion_and_code;
  const profile = aiReport?.learning_profile;
  const dueRevs = aiReport?.due_revisions || [];

  const evalChartData = (banditEval?.policies || []).map((p) => ({
    policy: p.policy || p.name,
    cumulative_reward: Number(p.cumulative_reward ?? p.total_reward ?? 0),
    cumulative_regret: Number(p.cumulative_regret ?? p.total_regret ?? 0),
  }));

  return (
    <motion.div
      key="ailab"
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -10 }}
      style={{ display: 'flex', flexDirection: 'column', gap: '1.35rem' }}
    >
      {/* Command-Code-inspired Pipeline Control Center */}
      <div className="saas-card" style={{ padding: '1.6rem' }}>
        <SectionHeader
          icon={Cpu}
          iconColor="#8b5cf6"
          title="Automated 4-Stage Intelligence Pipeline"
          subtitle="Submission Ingestion → Source Code Retrieval → AI Code Analysis → Learning Profile & SM-2 Revisions"
          actions={
            <button
              onClick={onRefresh}
              style={{
                background: 'var(--bg-subcard)',
                border: '1px solid var(--border-subtle)',
                color: tokens.textPrimary,
                padding: '0.48rem 0.85rem',
                borderRadius: '0.55rem',
                cursor: 'pointer',
                fontSize: '0.82rem',
                fontWeight: 600,
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
              }}
            >
              <RefreshCw size={13} /> Refresh Status
            </button>
          }
        />

        <form onSubmit={onRunIngestion} style={{ display: 'flex', gap: '0.7rem', flexWrap: 'wrap', alignItems: 'center', marginBottom: '1rem' }}>
          <input
            type="password"
            value={aiLabCookie}
            onChange={(e) => onChangeCookie(e.target.value)}
            placeholder="Paste LEETCODE_SESSION cookie (used for sync, never stored)..."
            className="saas-input font-mono"
            style={{ flex: '1 1 280px', padding: '0.68rem 0.9rem', fontSize: '0.82rem' }}
          />
          <button type="submit" disabled={pipelineBusy || aiLoading} className="saas-btn-primary" style={{ padding: '0.68rem 1.15rem', fontSize: '0.84rem' }}>
            {pipelineBusy ? 'Pipeline Running...' : 'Ingest Submissions (Auto Pipeline)'}
          </button>
          <button
            type="button"
            onClick={onFetchCode}
            disabled={aiLoading}
            style={{ background: '#0ea5e9', color: '#fff', border: 'none', padding: '0.68rem 1rem', borderRadius: '0.55rem', fontWeight: 600, cursor: 'pointer', fontSize: '0.84rem' }}
          >
            Fetch Code
          </button>
          <button
            type="button"
            onClick={onRunAnalysis}
            disabled={aiLoading}
            style={{ background: '#8b5cf6', color: '#fff', border: 'none', padding: '0.68rem 1rem', borderRadius: '0.55rem', fontWeight: 600, cursor: 'pointer', fontSize: '0.84rem' }}
          >
            Run AI Analysis
          </button>
          <button
            type="button"
            onClick={onSyncRevisions}
            disabled={aiLoading}
            style={{ background: '#10b981', color: '#fff', border: 'none', padding: '0.68rem 1rem', borderRadius: '0.55rem', fontWeight: 600, cursor: 'pointer', fontSize: '0.84rem' }}
          >
            Sync Revisions
          </button>
        </form>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.6rem', marginBottom: '0.85rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.79rem', color: lcConnection?.connected ? '#10b981' : tokens.textMuted, fontWeight: 600 }}>
            <ShieldCheck size={15} color={lcConnection?.connected ? '#10b981' : '#94a3b8'} />
            {lcConnection?.connected
              ? `LeetCode Session Connected (Encrypted at rest) — 1-click sync ready`
              : 'Public stats sync without a cookie; full submission history & code require a one-time LEETCODE_SESSION connection.'}
          </div>
          <div style={{ display: 'flex', gap: '0.45rem' }}>
            {!lcConnection?.connected ? (
              <button
                type="button"
                onClick={onSaveConnection}
                disabled={aiLoading || !aiLabCookie.trim()}
                style={{ background: 'rgba(16, 185, 129, 0.14)', border: '1px solid rgba(16, 185, 129, 0.4)', color: '#10b981', padding: '0.32rem 0.75rem', borderRadius: '0.45rem', fontSize: '0.76rem', fontWeight: 700, cursor: 'pointer' }}
              >
                Connect &amp; Save Encrypted
              </button>
            ) : (
              <button
                type="button"
                onClick={onDisconnect}
                style={{ background: 'rgba(239, 68, 68, 0.12)', border: '1px solid rgba(239, 68, 68, 0.35)', color: '#ef4444', padding: '0.32rem 0.75rem', borderRadius: '0.45rem', fontSize: '0.76rem', fontWeight: 700, cursor: 'pointer' }}
              >
                Disconnect Session
              </button>
            )}
          </div>
        </div>

        {aiActionMsg && (
          <div className="saas-subcard" style={{ padding: '0.7rem 0.95rem', fontSize: '0.83rem', color: tokens.accent, marginBottom: '1rem' }}>
            {aiActionMsg}
          </div>
        )}

        {ing && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(185px, 1fr))', gap: '0.9rem' }}>
            <MetricTile
              label="1. Ingested Submissions"
              value={ing.total_submissions_stored ?? ing.total_submissions ?? 0}
              sub={`${ing.distinct_problems_attempted ?? 0} problems (${ing.distinct_ac_problems ?? ing.distinct_problems_solved ?? 0} AC)`}
              icon={Terminal}
              accent="#6366f1"
            />
            <MetricTile
              label="2. Code Retrieval"
              value={ing.code_retrieval?.success ?? ing.code_retrieval?.retrieved ?? 0}
              sub={`Pending: ${ing.code_retrieval?.pending ?? 0} | Failed: ${ing.code_retrieval?.failed ?? 0}`}
              icon={Code2}
              accent="#0ea5e9"
            />
            <MetricTile
              label="3. AI Code Analysis"
              value={ing.analysis?.done ?? ing.code_analysis?.analyzed_submissions ?? 0}
              sub={`Coverage: ${ing.analysis?.coverage_percentage ?? ing.code_analysis?.coverage_pct ?? 0}% | Inefficient: ${profile?.code_analysis_summary?.complexity_tiers?.inefficient ?? ing.code_analysis?.inefficient_count ?? 0}`}
              icon={Sparkles}
              accent="#8b5cf6"
            />
            <MetricTile
              label="4. Latest Sync Job"
              value={(ing.latest_sync_job?.status || 'idle').toUpperCase()}
              sub={`Pages fetched: ${ing.latest_sync_job?.pages_fetched ?? 0}`}
              icon={Cpu}
              accent={(ing.latest_sync_job?.status || '').toUpperCase() === 'COMPLETED' ? '#10b981' : '#f59e0b'}
            />
          </div>
        )}
      </div>

      {/* Weak Topics & Quick Due Revisions */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '1.25rem' }}>
        <div className="saas-card" style={{ padding: '1.45rem' }}>
          <SectionHeader icon={TrendingUp} iconColor="#f59e0b" title="Learning Profile Weak Topics" subtitle="Lowest mastery topics from submissions & attempts" />
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
            {(profile?.topic_weaknesses || []).length === 0 ? (
              <EmptyState icon={TrendingUp} title="No weak topics computed yet" description="Run ingestion & analysis to populate your learning profile." />
            ) : (
              profile.topic_weaknesses.map((t) => (
                <div key={t.topic} className="saas-subcard" style={{ padding: '0.75rem 0.9rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <strong style={{ fontSize: '0.88rem', color: tokens.textPrimary }}>{t.topic}</strong>
                    <div style={{ fontSize: '0.74rem', color: tokens.textSecondary }}>
                      Attempts: {t.submission_attempts ?? 0} · AC Rate: {t.submission_accuracy != null ? `${Math.round(t.submission_accuracy * 100)}%` : '—'}
                    </div>
                  </div>
                  <span className="font-mono" style={{ color: '#f59e0b', fontWeight: 700, fontSize: '0.86rem' }}>
                    {Math.round((t.mastery_score ?? 0) * 100)}%
                  </span>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="saas-card" style={{ padding: '1.45rem' }}>
          <SectionHeader icon={CalendarClock} iconColor="#10b981" title={`Due Revisions (${dueRevs.length})`} subtitle="Quick SM-2 recall actions" />
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
            {dueRevs.length === 0 ? (
              <EmptyState icon={CalendarClock} title="No revisions due" description="Click Sync Revisions after ingesting submissions." />
            ) : (
              dueRevs.slice(0, 5).map((rev) => (
                <div key={rev.problem_id} className="saas-subcard" style={{ padding: '0.75rem 0.9rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                  <div style={{ minWidth: 0 }}>
                    <strong style={{ fontSize: '0.86rem', color: tokens.textPrimary }}>#{rev.problem_id} {rev.title}</strong>
                    <div style={{ fontSize: '0.73rem', color: tokens.textSecondary }}>{(rev.reason || '').replace(/Â·/g, '·')} (Interval: {rev.interval_days}d)</div>
                  </div>
                  <div style={{ display: 'flex', gap: '0.35rem', flexShrink: 0 }}>
                    <button
                      onClick={() => onCompleteRevision(rev.problem_id, 5)}
                      style={{ background: '#10b981', color: '#fff', border: 'none', padding: '0.35rem 0.6rem', borderRadius: '0.4rem', fontSize: '0.74rem', fontWeight: 600, cursor: 'pointer' }}
                    >
                      Easy
                    </button>
                    <button
                      onClick={() => onCompleteRevision(rev.problem_id, 2)}
                      style={{ background: '#f59e0b', color: '#fff', border: 'none', padding: '0.35rem 0.6rem', borderRadius: '0.4rem', fontSize: '0.74rem', fontWeight: 600, cursor: 'pointer' }}
                    >
                      Hard
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* RL Bandit Evaluation */}
      <div className="saas-card" style={{ padding: '1.5rem' }}>
        <SectionHeader
          icon={Sparkles}
          iconColor="#6366f1"
          title="RL Bandit Policy Evaluation"
          subtitle="Compare LinUCB vs Thompson Sampling vs Random on simulated learner populations"
          actions={
            <>
              {banditEval && (
                <button
                  onClick={() => setShowRawJson(!showRawJson)}
                  style={{ background: 'var(--bg-subcard)', border: '1px solid var(--border-subtle)', color: tokens.textSecondary, padding: '0.45rem 0.8rem', borderRadius: '0.5rem', fontSize: '0.78rem', cursor: 'pointer' }}
                >
                  {showRawJson ? 'Hide JSON' : 'Inspect JSON'}
                </button>
              )}
              <button onClick={onEvaluateBandits} disabled={aiLoading} className="saas-btn-primary" style={{ padding: '0.48rem 0.95rem', fontSize: '0.82rem' }}>
                Evaluate Policies
              </button>
            </>
          }
        />

        {banditEval ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            {evalChartData.length > 0 && (
              <div style={{ width: '100%', height: '240px' }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={evalChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke={tokens.gridStroke} />
                    <XAxis dataKey="policy" stroke={tokens.textSecondary} fontSize={12} />
                    <YAxis stroke={tokens.textSecondary} fontSize={12} />
                    <Tooltip
                      contentStyle={{
                        background: tokens.tooltipBg,
                        border: `1px solid ${tokens.tooltipBorder}`,
                        borderRadius: '0.6rem',
                        color: tokens.textPrimary,
                      }}
                    />
                    <Bar dataKey="cumulative_reward" name="Cumulative Reward" fill="#10b981" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="cumulative_regret" name="Cumulative Regret" fill="#f59e0b" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
            {showRawJson && (
              <pre className="saas-subcard font-mono" style={{ padding: '0.9rem', fontSize: '0.76rem', overflowX: 'auto', margin: 0, color: tokens.textPrimary }}>
                {JSON.stringify(banditEval, null, 2)}
              </pre>
            )}
          </div>
        ) : (
          <EmptyState icon={Sparkles} title="Policy benchmark not run yet" description="Click 'Evaluate Policies' to compare LinUCB, Thompson Sampling, and Random baselines." />
        )}
      </div>
    </motion.div>
  );
}
