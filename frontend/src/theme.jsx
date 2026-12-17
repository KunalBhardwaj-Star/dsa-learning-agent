import React from 'react';

export function getThemeTokens(theme) {
  const isDark = theme !== 'light';
  return {
    isDark,
    bgCanvas: 'var(--bg-canvas)',
    bgSidebar: 'var(--bg-sidebar)',
    bgTopbar: 'var(--bg-topbar)',
    cardBg: 'var(--bg-card)',
    subCardBg: 'var(--bg-subcard)',
    inputBg: 'var(--bg-input)',
    cardBorder: 'var(--border-subtle)',
    borderStrong: 'var(--border-strong)',
    textPrimary: 'var(--text-primary)',
    textSecondary: 'var(--text-secondary)',
    textMuted: 'var(--text-muted)',
    accent: isDark ? '#6366f1' : '#4f46e5',
    accentPurple: isDark ? '#8b5cf6' : '#7c3aed',
    accentCyan: isDark ? '#06b6d4' : '#0891b2',
    accentEmerald: isDark ? '#10b981' : '#059669',
    accentAmber: isDark ? '#f59e0b' : '#d97706',
    accentRose: isDark ? '#ef4444' : '#dc2626',
    gridStroke: isDark ? '#1e293b' : '#e2e8f0',
    tooltipBg: isDark ? '#0f172a' : '#ffffff',
    tooltipBorder: isDark ? '#334155' : '#cbd5e1',
  };
}

export function getDiffStyle(diff) {
  if (diff === 'Easy') return { bg: 'rgba(16, 185, 129, 0.14)', text: '#10b981', border: 'rgba(16, 185, 129, 0.35)' };
  if (diff === 'Medium') return { bg: 'rgba(245, 158, 11, 0.14)', text: '#f59e0b', border: 'rgba(245, 158, 11, 0.35)' };
  return { bg: 'rgba(239, 68, 68, 0.14)', text: '#ef4444', border: 'rgba(239, 68, 68, 0.35)' };
}

export function MetricTile({ label, value, sub, icon: Icon, accent = '#6366f1', alert = false }) {
  return (
    <div
      className="saas-card saas-card-interactive"
      style={{
        padding: '1.15rem 1.2rem',
        borderColor: alert ? 'rgba(239, 68, 68, 0.55)' : undefined,
        background: alert ? 'linear-gradient(180deg, rgba(239, 68, 68, 0.08), var(--bg-card))' : undefined,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        gap: '0.65rem',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: '0.72rem', fontWeight: 700, letterSpacing: '0.04em', color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
          {label}
        </span>
        {Icon && (
          <div
            style={{
              width: '30px',
              height: '30px',
              borderRadius: '0.55rem',
              background: `${accent}1e`,
              border: `1px solid ${accent}40`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: accent,
            }}
          >
            <Icon size={15} />
          </div>
        )}
      </div>
      <div>
        <div style={{ fontSize: '1.75rem', fontWeight: 800, color: alert ? '#ef4444' : 'var(--text-primary)', lineHeight: 1.15 }}>
          {value}
        </div>
        {sub && (
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.25rem' }}>
            {sub}
          </div>
        )}
      </div>
    </div>
  );
}

export function SectionHeader({ icon: Icon, iconColor = '#6366f1', title, subtitle, actions }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem', marginBottom: '1.25rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
        {Icon && (
          <div
            style={{
              width: '38px',
              height: '38px',
              borderRadius: '0.75rem',
              background: `${iconColor}1c`,
              border: `1px solid ${iconColor}44`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: iconColor,
            }}
          >
            <Icon size={20} />
          </div>
        )}
        <div>
          <h2 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 700, color: 'var(--text-primary)' }}>{title}</h2>
          {subtitle && (
            <p style={{ margin: '0.15rem 0 0', fontSize: '0.82rem', color: 'var(--text-secondary)' }}>{subtitle}</p>
          )}
        </div>
      </div>
      {actions && <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>{actions}</div>}
    </div>
  );
}

export function EmptyState({ icon: Icon, title, description, action }) {
  return (
    <div className="saas-subcard" style={{ padding: '2rem', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.6rem' }}>
      {Icon && <Icon size={28} style={{ color: 'var(--text-muted)' }} />}
      <div style={{ fontWeight: 700, fontSize: '0.95rem', color: 'var(--text-primary)' }}>{title}</div>
      {description && <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', maxWidth: '420px' }}>{description}</div>}
      {action && <div style={{ marginTop: '0.4rem' }}>{action}</div>}
    </div>
  );
}
