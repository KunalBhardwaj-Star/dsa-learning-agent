import React, { useState } from 'react';
import {
  LayoutDashboard,
  Sparkles,
  BookOpen,
  Code2,
  CalendarClock,
  BarChart3,
  Cpu,
  MessageSquareCode,
  Map,
  Settings,
  RefreshCw,
  Sun,
  Moon,
  LogOut,
  Search,
  Menu,
  X,
  CheckCircle,
  AlertCircle,
} from 'lucide-react';

const NAV_GROUPS = [
  {
    label: 'WORKSPACE',
    items: [
      { id: 'overview', label: 'Overview', icon: LayoutDashboard },
      { id: 'recommendation', label: 'Recommendations', icon: Sparkles },
      { id: 'problems', label: 'Problems', icon: BookOpen },
    ],
  },
  {
    label: 'INTELLIGENCE',
    items: [
      { id: 'analysis', label: 'AI Code Analysis', icon: Code2 },
      { id: 'revisions', label: 'Revision Center', icon: CalendarClock },
      { id: 'analytics', label: 'Analytics', icon: BarChart3 },
      { id: 'ailab', label: 'AI Lab Pipeline', icon: Cpu },
    ],
  },
  {
    label: 'PRACTICE & PLAN',
    items: [
      { id: 'interview', label: 'AI Interview', icon: MessageSquareCode },
      { id: 'roadmap', label: 'Roadmap', icon: Map },
    ],
  },
  {
    label: 'SYSTEM',
    items: [{ id: 'settings', label: 'Settings', icon: Settings }],
  },
];

const SECTION_META = {
  overview: { title: 'Workspace Overview', subtitle: 'Real-time mastery, streak, and next adaptive problem' },
  recommendation: { title: 'Adaptive Recommendations', subtitle: 'Contextual Bandit (LinUCB & Thompson Sampling) engine' },
  problems: { title: 'Problem Catalog', subtitle: 'Search, filter, and track LeetCode catalog progress' },
  analysis: { title: 'AI Code Analysis', subtitle: 'AST complexity tiers, patterns, and line-level evidence' },
  revisions: { title: 'Revision Center', subtitle: 'SM-2 spaced repetition queue built from submission history' },
  analytics: { title: 'Learning Analytics', subtitle: 'Submission trends, topic mastery, and difficulty breakdown' },
  ailab: { title: 'AI Lab Pipeline', subtitle: '4-stage automated ingestion, code fetch, analysis & bandit eval' },
  interview: { title: 'AI Mock Interview', subtitle: 'Live timed coding & system design workstation' },
  roadmap: { title: 'Target Company Roadmap', subtitle: 'Readiness index and priority skill-gap plan' },
  settings: { title: 'Workspace Settings', subtitle: 'LeetCode handle, full session sync & account preferences' },
};

export default function SidebarLayout({
  theme,
  onToggleTheme,
  activeSection,
  onSelectSection,
  user,
  syncing,
  lastSyncTime,
  onSyncLeetCode,
  onLogout,
  statusBanner,
  onDismissBanner,
  onQuickSearch,
  dueRevisionsCount = 0,
  children,
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [quickQuery, setQuickQuery] = useState('');
  const meta = SECTION_META[activeSection] || SECTION_META.overview;

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    if (onQuickSearch) {
      onQuickSearch(quickQuery);
    }
  };

  const SidebarContent = (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        padding: '1.15rem 0.9rem',
        background: 'var(--bg-sidebar)',
        borderRight: '1px solid var(--border-subtle)',
      }}
    >
      {/* Brand */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0.25rem 0.45rem 1.2rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.7rem' }}>
          <div
            style={{
              width: '34px',
              height: '34px',
              borderRadius: '0.65rem',
              background: 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#fff',
              fontWeight: 800,
              fontSize: '0.82rem',
              boxShadow: '0 4px 14px rgba(99, 102, 241, 0.35)',
            }}
          >
            DSA
          </div>
          <div>
            <div style={{ fontWeight: 800, fontSize: '0.96rem', color: 'var(--text-primary)', letterSpacing: '-0.01em' }}>
              DSA Agent
            </div>
            <div style={{ fontSize: '0.65rem', fontWeight: 700, color: 'var(--accent-primary)', letterSpacing: '0.06em' }}>
              SAAS WORKSPACE
            </div>
          </div>
        </div>
        {mobileOpen && (
          <button
            onClick={() => setMobileOpen(false)}
            style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', padding: '0.25rem' }}
          >
            <X size={18} />
          </button>
        )}
      </div>

      {/* Nav Groups */}
      <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '1.15rem', paddingRight: '0.2rem' }}>
        {NAV_GROUPS.map((group) => (
          <div key={group.label}>
            <div
              style={{
                fontSize: '0.66rem',
                fontWeight: 700,
                color: 'var(--text-muted)',
                letterSpacing: '0.08em',
                padding: '0 0.65rem 0.45rem',
              }}
            >
              {group.label}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.22rem' }}>
              {group.items.map((item) => {
                const Icon = item.icon;
                const isActive = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      onSelectSection(item.id);
                      setMobileOpen(false);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      width: '100%',
                      padding: '0.58rem 0.75rem',
                      borderRadius: '0.6rem',
                      border: 'none',
                      cursor: 'pointer',
                      fontSize: '0.84rem',
                      fontWeight: isActive ? 600 : 500,
                      color: isActive ? '#ffffff' : 'var(--text-secondary)',
                      background: isActive
                        ? 'linear-gradient(135deg, var(--accent-primary), var(--accent-secondary))'
                        : 'transparent',
                      boxShadow: isActive ? '0 4px 14px rgba(99, 102, 241, 0.32)' : 'none',
                      transition: 'all 0.16s ease',
                    }}
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: '0.62rem' }}>
                      <Icon size={16} />
                      {item.label}
                    </span>
                    {item.id === 'revisions' && dueRevisionsCount > 0 && (
                      <span
                        style={{
                          fontSize: '0.68rem',
                          fontWeight: 700,
                          padding: '0.1rem 0.45rem',
                          borderRadius: '999px',
                          background: isActive ? 'rgba(255,255,255,0.22)' : 'rgba(245, 158, 11, 0.18)',
                          color: isActive ? '#ffffff' : '#f59e0b',
                        }}
                      >
                        {dueRevisionsCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {/* Bottom Workspace User Card */}
      {user && (
        <div className="saas-subcard" style={{ padding: '0.8rem', marginTop: '0.85rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', marginBottom: '0.65rem' }}>
            <img
              src={user.user_avatar || `https://ui-avatars.com/api/?name=${user.username}&background=6366f1&color=fff`}
              alt="avatar"
              style={{ width: '34px', height: '34px', borderRadius: '0.6rem', objectFit: 'cover', border: '1px solid var(--border-strong)' }}
            />
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {user.username}
              </div>
              <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                @{user.leetcode_handle || 'unlinked'}
              </div>
            </div>
          </div>
          <button
            onClick={onLogout}
            style={{
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '0.4rem',
              padding: '0.45rem',
              borderRadius: '0.5rem',
              border: '1px solid var(--border-subtle)',
              background: 'transparent',
              color: 'var(--text-secondary)',
              fontSize: '0.78rem',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <LogOut size={13} /> Sign out
          </button>
        </div>
      )}
    </div>
  );

  return (
    <div className="saas-backdrop" style={{ display: 'flex', minHeight: '100vh', width: '100%' }}>
      {/* Desktop Sidebar */}
      <aside className="saas-sidebar-desktop" style={{ width: '252px', flexShrink: 0, position: 'sticky', top: 0, height: '100vh' }}>
        {SidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 60,
            background: 'rgba(0,0,0,0.55)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
          }}
          onClick={() => setMobileOpen(false)}
        >
          <div style={{ width: '264px', height: '100%' }} onClick={(e) => e.stopPropagation()}>
            {SidebarContent}
          </div>
        </div>
      )}

      {/* Main Column */}
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
        {/* Topbar */}
        <header
          style={{
            position: 'sticky',
            top: 0,
            zIndex: 30,
            background: 'var(--bg-topbar)',
            backdropFilter: 'blur(12px)',
            borderBottom: '1px solid var(--border-subtle)',
            padding: '0.8rem 1.5rem',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '1rem',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
            <button
              className="saas-mobile-menu-btn"
              onClick={() => setMobileOpen(true)}
              style={{
                background: 'var(--bg-subcard)',
                border: '1px solid var(--border-subtle)',
                color: 'var(--text-primary)',
                padding: '0.45rem',
                borderRadius: '0.5rem',
                cursor: 'pointer',
              }}
            >
              <Menu size={18} />
            </button>
            <div>
              <h1 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 700, color: 'var(--text-primary)' }}>{meta.title}</h1>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{meta.subtitle}</div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', flexWrap: 'wrap' }}>
            <form onSubmit={handleSearchSubmit} style={{ position: 'relative' }}>
              <Search size={14} style={{ position: 'absolute', left: '0.7rem', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
              <input
                type="text"
                value={quickQuery}
                onChange={(e) => setQuickQuery(e.target.value)}
                placeholder="Search problems..."
                className="saas-input"
                style={{ padding: '0.45rem 0.75rem 0.45rem 2.1rem', fontSize: '0.8rem', width: '190px' }}
              />
            </form>

            {user?.leetcode_handle && (
              <button
                onClick={onSyncLeetCode}
                disabled={syncing}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  padding: '0.46rem 0.85rem',
                  borderRadius: '0.55rem',
                  border: '1px solid rgba(16, 185, 129, 0.35)',
                  background: 'rgba(16, 185, 129, 0.12)',
                  color: 'var(--accent-emerald)',
                  fontSize: '0.79rem',
                  fontWeight: 600,
                  cursor: syncing ? 'not-allowed' : 'pointer',
                }}
                title={lastSyncTime ? `Last synced ${lastSyncTime}` : 'Sync recent LeetCode activity'}
              >
                <RefreshCw size={13} className={syncing ? 'animate-spin' : ''} />
                {syncing ? 'Syncing...' : 'Sync LeetCode'}
              </button>
            )}

            <button
              onClick={onToggleTheme}
              title={`Switch to ${theme === 'dark' ? 'Light' : 'Dark'} Mode`}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.38rem',
                padding: '0.46rem 0.75rem',
                borderRadius: '0.55rem',
                border: '1px solid var(--border-subtle)',
                background: 'var(--bg-subcard)',
                color: 'var(--text-primary)',
                fontSize: '0.79rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {theme === 'dark' ? <Sun size={14} color="#f59e0b" /> : <Moon size={14} color="#6366f1" />}
              <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
            </button>
          </div>
        </header>

        {/* Status Banner */}
        {statusBanner && (
          <div style={{ padding: '0.9rem 1.5rem 0' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '0.75rem',
                padding: '0.75rem 1rem',
                borderRadius: '0.75rem',
                background: statusBanner.type === 'error' ? 'rgba(239, 68, 68, 0.12)' : 'rgba(16, 185, 129, 0.12)',
                border: `1px solid ${statusBanner.type === 'error' ? 'rgba(239, 68, 68, 0.35)' : 'rgba(16, 185, 129, 0.35)'}`,
                color: statusBanner.type === 'error' ? '#ef4444' : '#10b981',
                fontSize: '0.84rem',
                fontWeight: 600,
              }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                {statusBanner.type === 'error' ? <AlertCircle size={16} /> : <CheckCircle size={16} />}
                {statusBanner.text}
              </span>
              <button onClick={onDismissBanner} style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer' }}>
                <X size={15} />
              </button>
            </div>
          </div>
        )}

        {/* Workspace Content */}
        <main style={{ flex: 1, padding: '1.5rem', maxWidth: '1400px', width: '100%', margin: '0 auto' }}>
          {children}
        </main>
      </div>
    </div>
  );
}
