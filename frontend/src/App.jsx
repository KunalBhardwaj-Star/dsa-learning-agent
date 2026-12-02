import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import Editor from '@monaco-editor/react';
import {
  Radar,
  RadarChart,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import {
  Play,
  RefreshCw,
  Send,
  Sparkles,
  Code,
  MessageSquare,
  Award,
  ExternalLink,
  User as UserIcon,
  ShieldCheck,
  Settings,
  Briefcase,
  LogOut,
  X,
  HelpCircle,
  ChevronDown,
  ChevronUp,
  ListOrdered,
  Sun,
  Moon,
  Video,
  VideoOff,
  Mic,
  MicOff,
  Clock,
  FileText,
  BarChart2,
  Cpu,
  Search,
  AlertCircle,
  CheckCircle,
  Flame,
  Target,
  Upload,
} from 'lucide-react';

const API_BASE = import.meta.env.VITE_API_BASE || 'http://localhost:8000';
const WS_BASE = API_BASE.replace(/^http/, 'ws');

const DEFAULT_STARTER_CODE = {
  Java: '// Write your solution here\nclass Solution {\n    public void solve() {\n        \n    }\n}',
  Python: '# Write your solution here\nclass Solution:\n    def solve(self):\n        pass\n',
  'C++': '// Write your solution here\nclass Solution {\npublic:\n    void solve() {\n        \n    }\n};\n',
  JavaScript: '// Write your solution here\nvar solve = function() {\n    \n};\n',
};

export default function App() {
  const [theme, setTheme] = useState(localStorage.getItem('theme') || 'dark');
  const [authStep, setAuthStep] = useState('login'); // 'login' | 'signup' | 'otp' | 'onboarding' | 'dashboard'
  const [token, setToken] = useState(localStorage.getItem('access_token') || '');
  const [user, setUser] = useState(null);
  const [authError, setAuthError] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [devOtpHint, setDevOtpHint] = useState('');

  // Form Inputs
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [leetcodeHandle, setLeetcodeHandle] = useState('');
  const [preferredLanguage, setPreferredLanguage] = useState('Java');

  // Navigation & Global Banner State
  const [activeSection, setActiveSection] = useState('overview');
  const [statusBanner, setStatusBanner] = useState(null); // { type: 'success'|'error', text: string }

  // Dashboard Data States (real DB data, null until loaded)
  const [recommendation, setRecommendation] = useState(null);
  const [strategy, setStrategy] = useState('linucb');
  const [analytics, setAnalytics] = useState(null);
  const [roadmap, setRoadmap] = useState(null);
  const [interviewHistory, setInterviewHistory] = useState([]);
  const [syncAudit, setSyncAudit] = useState(null);

  const [loadingRec, setLoadingRec] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [showTop5, setShowTop5] = useState(false);
  const [lastSyncTime, setLastSyncTime] = useState(null);

  // Problem Browser State
  const [problemsList, setProblemsList] = useState([]);
  const [problemsTotal, setProblemsTotal] = useState(0);
  const [loadingProblems, setLoadingProblems] = useState(false);
  const [problemSearch, setProblemSearch] = useState('');
  const [problemTopicFilter, setProblemTopicFilter] = useState('');
  const [problemDiffFilter, setProblemDiffFilter] = useState('');
  const [problemStatusFilter, setProblemStatusFilter] = useState('unsolved');
  const [problemPageOffset, setProblemPageOffset] = useState(0);

  // Attempt Feedback & Timer State
  const [showAttemptModal, setShowAttemptModal] = useState(false);
  const [pendingAction, setPendingAction] = useState('solve');
  const [pendingProblemId, setPendingProblemId] = useState(null);
  const [pendingProblemTitle, setPendingProblemTitle] = useState('');
  const [timeSpentMinutes, setTimeSpentMinutes] = useState(15);
  const [submissionCount, setSubmissionCount] = useState(1);
  const [hintsUsedCount, setHintsUsedCount] = useState(0);
  const [attemptStartTime, setAttemptStartTime] = useState(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [submittingFeedback, setSubmittingFeedback] = useState(false);

  // Manual Import & Full Session Sync State
  const [importText, setImportText] = useState('');
  const [importingSolved, setImportingSolved] = useState(false);
  const [lcSessionCookie, setLcSessionCookie] = useState('');
  const [fullSyncing, setFullSyncing] = useState(false);

  // AI Interview State & WebSocket
  const [interview, setInterview] = useState(null);
  const [interviewType, setInterviewType] = useState('DSA');
  const [interviewDiff, setInterviewDiff] = useState('Medium');
  const [interviewDuration, setInterviewDuration] = useState(45);
  const [interviewPhase, setInterviewPhase] = useState('PSEUDOCODE');
  const [phaseTimeRemaining, setPhaseTimeRemaining] = useState(600);
  const [pseudocode, setPseudocode] = useState('// Outline your algorithm approach, data structures, and complexity here');
  const [code, setCode] = useState(DEFAULT_STARTER_CODE.Java);
  const [startingInterview, setStartingInterview] = useState(false);

  // Media Controls
  const [isVideoOn, setIsVideoOn] = useState(false);
  const [isMicOn, setIsMicOn] = useState(false);
  const videoRef = useRef(null);

  // Chat & Realtime State
  const [chatMessages, setChatMessages] = useState([]);
  const [userInput, setUserInput] = useState('');
  const [isWsConnected, setIsWsConnected] = useState(false);
  const [selectedHintLevel, setSelectedHintLevel] = useState('SMALL_NUDGE');
  const [interviewEvaluating, setInterviewEvaluating] = useState(false);
  const [evalReport, setEvalReport] = useState(null);
  const [showScriptModal, setShowScriptModal] = useState(false);

  const wsRef = useRef(null);
  const chatEndRef = useRef(null);
  const [settingsMsg, setSettingsMsg] = useState({ type: '', text: '' });

  const showToast = (type, text) => {
    setStatusBanner({ type, text });
    setTimeout(() => {
      setStatusBanner((prev) => (prev && prev.text === text ? null : prev));
    }, 4500);
  };

  const toggleTheme = () => {
    const nextTheme = theme === 'dark' ? 'light' : 'dark';
    setTheme(nextTheme);
    localStorage.setItem('theme', nextTheme);
  };

  // Fetch user on initial load if token exists
  useEffect(() => {
    if (token) {
      fetchCurrentUser(token);
    }
    return () => {
      if (wsRef.current) wsRef.current.close();
    };
  }, []);

  // Refresh recommendation when switching to recommendation tab or changing strategy
  useEffect(() => {
    if (authStep === 'dashboard' && activeSection === 'recommendation' && token) {
      fetchRecommendation(token, strategy);
    }
    if (authStep === 'dashboard' && activeSection === 'analytics' && token) {
      fetchAnalytics(token);
      fetchInterviewHistory(token);
    }
    if (authStep === 'dashboard' && activeSection === 'roadmap' && token) {
      fetchRoadmap(token);
    }
    if (authStep === 'dashboard' && activeSection === 'settings' && token) {
      fetchSyncAudit(token);
    }
  }, [activeSection, strategy]);

  // Fetch problems when filters change
  useEffect(() => {
    if (authStep === 'dashboard' && activeSection === 'problems' && token) {
      fetchProblems(token);
    }
  }, [activeSection, problemTopicFilter, problemDiffFilter, problemStatusFilter, problemPageOffset]);

  // Live solve timer for recommendation
  useEffect(() => {
    if (!attemptStartTime) {
      setElapsedSeconds(0);
      return;
    }
    const interval = setInterval(() => {
      setElapsedSeconds(Math.floor((Date.now() - attemptStartTime) / 1000));
    }, 1000);
    return () => clearInterval(interval);
  }, [attemptStartTime]);

  // Handle Webcam Stream only when explicitly enabled in AI Interview
  useEffect(() => {
    if (activeSection === 'interview' && isVideoOn) {
      navigator.mediaDevices
        ?.getUserMedia({ video: true, audio: isMicOn })
        .then((stream) => {
          if (videoRef.current) videoRef.current.srcObject = stream;
        })
        .catch((err) => {
          console.warn('Camera preview unavailable:', err);
          setIsVideoOn(false);
        });
    } else if (videoRef.current && videoRef.current.srcObject) {
      const tracks = videoRef.current.srcObject.getTracks();
      tracks.forEach((track) => track.stop());
      videoRef.current.srcObject = null;
    }
  }, [activeSection, isVideoOn]);

  // Timed Phase Management for Mock Interview
  useEffect(() => {
    let timer = null;
    if (interview && phaseTimeRemaining > 0) {
      timer = setInterval(() => setPhaseTimeRemaining((prev) => prev - 1), 1000);
    } else if (interview && phaseTimeRemaining === 0 && interviewPhase === 'PSEUDOCODE') {
      setInterviewPhase('CODING');
      const codingSecs = Math.max(600, ((interview.time_limit_minutes || 45) - 10) * 60);
      setPhaseTimeRemaining(codingSecs);
      setChatMessages((prev) => [
        ...prev,
        {
          speaker: 'SYSTEM_AI',
          message_text: 'Phase 1 Complete! Proceed to implement your solution in the Code Editor.',
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
    }
    return () => clearInterval(timer);
  }, [interview, phaseTimeRemaining, interviewPhase]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatMessages]);

  const handleUnauthorized = () => {
    localStorage.removeItem('access_token');
    setToken('');
    setUser(null);
    setAuthStep('login');
  };

  const fetchCurrentUser = async (authToken = token) => {
    const activeToken = authToken || localStorage.getItem('access_token');
    if (!activeToken) return;
    try {
      const res = await fetch(`${API_BASE}/users/me`, {
        headers: { Authorization: `Bearer ${activeToken}` },
      });
      if (res.ok) {
        const u = await res.json();
        setUser(u);
        setLeetcodeHandle(u.leetcode_handle || '');
        const lang = u.preferred_language || 'Java';
        setPreferredLanguage(lang);
        setCode(DEFAULT_STARTER_CODE[lang] || DEFAULT_STARTER_CODE.Java);
        if (u.last_synced_at) setLastSyncTime(new Date(u.last_synced_at));
        setAuthStep('dashboard');
        fetchDashboardData(activeToken);
      } else if (res.status === 401) {
        handleUnauthorized();
      } else {
        setAuthError('Failed to load profile from backend.');
      }
    } catch (err) {
      setAuthError('Cannot reach backend server at ' + API_BASE);
    }
  };

  const fetchDashboardData = (authToken = token) => {
    fetchRecommendation(authToken, strategy);
    fetchAnalytics(authToken);
    fetchRoadmap(authToken);
    fetchInterviewHistory(authToken);
  };

  const fetchRecommendation = async (authToken = token, strat = strategy) => {
    setLoadingRec(true);
    try {
      const res = await fetch(`${API_BASE}/recommendations/next?strategy=${encodeURIComponent(strat)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      });
      if (res.ok) {
        const data = await res.json();
        setRecommendation(data);
      } else if (res.status === 401) {
        handleUnauthorized();
      }
    } catch (err) {
      showToast('error', 'Failed to fetch recommendation.');
    } finally {
      setLoadingRec(false);
    }
  };

  const fetchAnalytics = async (authToken = token) => {
    try {
      const res = await fetch(`${API_BASE}/analytics/me`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (res.ok) {
        setAnalytics(await res.json());
      }
    } catch (err) {
      console.error('Failed to fetch analytics:', err);
    }
  };

  const fetchRoadmap = async (authToken = token) => {
    try {
      const res = await fetch(`${API_BASE}/roadmap/me`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (res.ok) {
        setRoadmap(await res.json());
      }
    } catch (err) {
      console.error('Failed to fetch roadmap:', err);
    }
  };

  const fetchInterviewHistory = async (authToken = token) => {
    try {
      const res = await fetch(`${API_BASE}/interviews/history`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (res.ok) {
        const data = await res.json();
        setInterviewHistory(data.history || []);
      }
    } catch (err) {
      console.error('Failed to fetch interview history:', err);
    }
  };

  const fetchSyncAudit = async (authToken = token) => {
    try {
      const res = await fetch(`${API_BASE}/users/me/sync-audit`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (res.ok) {
        setSyncAudit(await res.json());
      }
    } catch (err) {
      console.error('Failed to fetch sync audit:', err);
    }
  };

  const fetchProblems = async (authToken = token, customSearch = problemSearch) => {
    setLoadingProblems(true);
    try {
      const params = new URLSearchParams({
        limit: '20',
        offset: String(problemPageOffset),
      });
      if (customSearch.trim()) params.set('search', customSearch.trim());
      if (problemTopicFilter) params.set('topic', problemTopicFilter);
      if (problemDiffFilter) params.set('difficulty', problemDiffFilter);
      if (problemStatusFilter) params.set('status', problemStatusFilter);

      const res = await fetch(`${API_BASE}/problems?${params.toString()}`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (res.ok) {
        const data = await res.json();
        setProblemsList(data.items || []);
        setProblemsTotal(data.total || 0);
      }
    } catch (err) {
      showToast('error', 'Failed to load problems catalog.');
    } finally {
      setLoadingProblems(false);
    }
  };

  // --- AUTH HANDLERS ---
  const handleLogin = async (e) => {
    e.preventDefault();
    setAuthError('');
    setAuthLoading(true);
    try {
      const res = await fetch(`${API_BASE}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: (email || username).trim(), password }),
      });
      const data = await res.json();
      if (res.ok && data.access_token) {
        localStorage.setItem('access_token', data.access_token);
        setToken(data.access_token);
        await fetchCurrentUser(data.access_token);
      } else {
        setAuthError(data.detail || 'Invalid username/email or password.');
      }
    } catch (err) {
      setAuthError('Cannot reach backend server. Ensure FastAPI is running on ' + API_BASE);
    } finally {
      setAuthLoading(false);
    }
  };

  const handleRegister = async (e) => {
    e.preventDefault();
    setAuthError('');
    setAuthLoading(true);
    try {
      const res = await fetch(`${API_BASE}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), username: username.trim(), password }),
      });
      const data = await res.json();
      if (res.ok) {
        setDevOtpHint(data.dev_mode && data.otp_code ? data.otp_code : '');
        setOtpCode('');
        setAuthStep('otp');
      } else {
        setAuthError(data.detail || 'Registration failed.');
      }
    } catch (err) {
      setAuthError('Connection error during registration.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleVerifyOTP = async (e) => {
    e.preventDefault();
    setAuthError('');
    setAuthLoading(true);
    try {
      const res = await fetch(`${API_BASE}/auth/verify-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), otp_code: otpCode.trim() }),
      });
      const data = await res.json();
      if (res.ok && data.access_token) {
        localStorage.setItem('access_token', data.access_token);
        setToken(data.access_token);
        setDevOtpHint('');
        setAuthStep('onboarding');
      } else {
        setAuthError(data.detail || 'OTP verification failed.');
      }
    } catch (err) {
      setAuthError('Connection error during OTP verification.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleCompleteOnboarding = async (e) => {
    if (e) e.preventDefault();
    setAuthError('');
    setSyncing(true);
    try {
      const res = await fetch(`${API_BASE}/users/profile`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ leetcode_handle: leetcodeHandle.trim(), preferred_language: preferredLanguage }),
      });
      const data = await res.json();
      if (res.ok) {
        await fetchCurrentUser(token);
      } else {
        setAuthError(data.detail || 'LeetCode profile not found or sync failed.');
      }
    } catch (err) {
      setAuthError('Failed to complete onboarding.');
    } finally {
      setSyncing(false);
    }
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    setSettingsMsg({ type: '', text: '' });
    setSyncing(true);
    try {
      const res = await fetch(`${API_BASE}/users/profile`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          leetcode_handle: leetcodeHandle.trim(),
          preferred_language: preferredLanguage,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setSettingsMsg({ type: 'success', text: 'Preferences saved and LeetCode profile synchronized.' });
        setLastSyncTime(new Date());
        await fetchCurrentUser(token);
        await fetchSyncAudit(token);
      } else {
        setSettingsMsg({ type: 'error', text: data.detail || 'Failed to update profile.' });
      }
    } catch (err) {
      setSettingsMsg({ type: 'error', text: 'Network error while saving settings.' });
    } finally {
      setSyncing(false);
    }
  };

  const handleImportSolved = async (e) => {
    e.preventDefault();
    const trimmed = importText.trim();
    if (!trimmed) return;
    const items = (trimmed.startsWith('{') || trimmed.startsWith('['))
      ? [trimmed]
      : trimmed.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean);
    if (!items.length) return;
    setImportingSolved(true);
    try {
      const res = await fetch(`${API_BASE}/leetcode/import-solved`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ problems: items }),
      });
      const data = await res.json();
      if (res.ok) {
        showToast('success', `Imported ${data.added} new solved problem(s) (${data.already_solved} already tracked).`);
        setImportText('');
        fetchDashboardData(token);
        fetchSyncAudit(token);
      } else {
        showToast('error', data.detail || 'Import failed.');
      }
    } catch (err) {
      showToast('error', 'Failed to import solved problems.');
    } finally {
      setImportingSolved(false);
    }
  };

  const handleFullSessionSync = async (e) => {
    e.preventDefault();
    if (!lcSessionCookie.trim()) return;
    setFullSyncing(true);
    try {
      const res = await fetch(`${API_BASE}/leetcode/sync-full`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ leetcode_session: lcSessionCookie.trim() }),
      });
      const data = await res.json();
      if (res.ok) {
        showToast('success', `Synced ${data.discovered_on_leetcode} solved problems from LeetCode (${data.added} newly added)!`);
        setLcSessionCookie('');
        await fetchCurrentUser(token);
        await fetchSyncAudit(token);
        if (activeSection === 'problems') await fetchProblems(token);
      } else {
        showToast('error', data.detail || 'Full session sync failed.');
      }
    } catch (err) {
      showToast('error', 'Network error during full LeetCode sync.');
    } finally {
      setFullSyncing(false);
    }
  };

  const handleLogout = () => {
    if (wsRef.current) wsRef.current.close();
    localStorage.removeItem('access_token');
    setToken('');
    setUser(null);
    setRecommendation(null);
    setAnalytics(null);
    setRoadmap(null);
    setInterview(null);
    setAuthStep('login');
  };

  const handleSyncLeetCode = async () => {
    setSyncing(true);
    try {
      const res = await fetch(`${API_BASE}/leetcode/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (res.ok && data.status === 'success') {
        setLastSyncTime(new Date());
        showToast('success', `Synced ${data.leetcode_handle}: ${data.total_solved} solved, Streak ${data.current_streak || 0}d.`);
        await fetchCurrentUser(token);
        if (activeSection === 'problems') await fetchProblems(token);
      } else if (res.status === 401) {
        handleUnauthorized();
      } else {
        showToast('error', data.message || data.detail || 'LeetCode sync failed.');
      }
    } catch (err) {
      showToast('error', 'Network error during LeetCode sync.');
    } finally {
      setSyncing(false);
    }
  };

  // --- RECOMMENDATION FEEDBACK HANDLERS ---
  const openFeedbackModal = (action, probId = null, probTitle = '') => {
    const targetId = probId || recommendation?.problem_id;
    const targetTitle = probTitle || recommendation?.title || '';
    if (!targetId) return;

    if (action === 'skip') {
      submitFeedback('skip', 0, targetId);
      return;
    }
    const autoMinutes = attemptStartTime
      ? Math.max(1, Math.round((Date.now() - attemptStartTime) / 60000))
      : 15;
    setPendingProblemId(targetId);
    setPendingProblemTitle(targetTitle);
    setPendingAction(action);
    setTimeSpentMinutes(autoMinutes);
    setSubmissionCount(1);
    setHintsUsedCount(0);
    setShowAttemptModal(true);
  };

  const submitFeedback = async (action, timeMinutes, qidOverride = null) => {
    const qid = qidOverride || pendingProblemId || recommendation?.problem_id;
    if (!qid) return;
    setSubmittingFeedback(true);
    try {
      const res = await fetch(`${API_BASE}/recommendations/feedback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          frontend_question_id: qid,
          action,
          time_spent_seconds: Math.max(60, (timeMinutes || 1) * 60),
          submission_count: submissionCount || 1,
          hints_used: hintsUsedCount || 0,
        }),
      });
      const data = await res.json();
      setShowAttemptModal(false);
      setAttemptStartTime(null);
      if (res.ok) {
        if (action === 'skip') {
          showToast('success', 'Skipped candidate; fetching next recommendation.');
        } else {
          const rVal = data.reward?.r_total !== undefined ? ` (Reward: ${data.reward.r_total})` : '';
          showToast('success', `Recorded attempt & updated bandit model${rVal}.`);
        }
        fetchDashboardData(token);
        if (activeSection === 'problems') fetchProblems(token);
      } else {
        showToast('error', data.detail || 'Could not record attempt.');
      }
    } catch (err) {
      setShowAttemptModal(false);
      showToast('error', 'Failed to submit feedback.');
    } finally {
      setSubmittingFeedback(false);
    }
  };

  // --- MOCK INTERVIEW REAL API & WEBSOCKET HANDLERS ---
  const connectInterviewWebSocket = (interviewId) => {
    if (wsRef.current) {
      wsRef.current.close();
    }
    const ws = new WebSocket(`${WS_BASE}/ws/v1/interview/${interviewId}`);
    ws.onopen = () => setIsWsConnected(true);
    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data.event === 'message') {
          setChatMessages((prev) => [
            ...prev,
            {
              speaker: 'SYSTEM_AI',
              message_text: data.message_text,
              hint_given: data.hint_given,
              timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            },
          ]);
        } else if (data.event === 'error') {
          showToast('error', data.message || 'Interview stream error.');
        }
      } catch (e) {
        console.error('WebSocket parse error:', e);
      }
    };
    ws.onerror = () => setIsWsConnected(false);
    ws.onclose = () => setIsWsConnected(false);
    wsRef.current = ws;
  };

  const startMockInterview = async () => {
    setStartingInterview(true);
    setEvalReport(null);
    try {
      const res = await fetch(`${API_BASE}/interviews/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          interview_type: interviewType,
          difficulty: interviewDiff,
          duration_minutes: interviewDuration,
          target_topics: null,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setInterview(data);
        setInterviewPhase('PSEUDOCODE');
        setPhaseTimeRemaining(600);
        setPseudocode('// Outline your algorithm approach, data structures, and complexity here');
        setCode(DEFAULT_STARTER_CODE[preferredLanguage] || DEFAULT_STARTER_CODE.Java);
        setChatMessages([
          {
            speaker: 'SYSTEM_AI',
            message_text: data.initial_message,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          },
        ]);
        connectInterviewWebSocket(data.interview_id);
        setActiveSection('interview');
      } else {
        showToast('error', data.detail || 'Could not start mock interview.');
      }
    } catch (err) {
      showToast('error', 'Failed to connect to interview service.');
    } finally {
      setStartingInterview(false);
    }
  };

  const sendChatMessage = (hintType = null) => {
    if (!interview) return;
    const trimmed = userInput.trim();
    if (!trimmed && !hintType) return;

    const displayUserMsg = hintType
      ? `[Requested ${hintType.replace('_', ' ')}] ${trimmed}`.trim()
      : trimmed;

    setChatMessages((prev) => [
      ...prev,
      {
        speaker: 'USER',
        message_text: displayUserMsg,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      },
    ]);

    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          message: trimmed,
          hint_requested: hintType || null,
        })
      );
    } else {
      showToast('error', 'WebSocket disconnected. Reconnecting...');
      connectInterviewWebSocket(interview.interview_id);
    }
    setUserInput('');
  };

  const finishMockInterview = async () => {
    if (!interview) return;
    setInterviewEvaluating(true);
    try {
      const res = await fetch(`${API_BASE}/interviews/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          interview_id: interview.interview_id,
          submitted_code: code,
          pseudocode,
        }),
      });
      const report = await res.json();
      if (res.ok) {
        if (wsRef.current) wsRef.current.close();
        setEvalReport({
          ...report,
          overall_display: `${Math.round((report.overall_performance_index || 0) * 100)}/100`,
          comm_display: `${Math.round((report.communication_score || 0) * 100)}/100`,
          code_display: `${Math.round((report.code_quality_score || 0) * 100)}/100`,
          time_display: `${Math.round((report.time_management_score || 0) * 100)}/100`,
        });
        fetchDashboardData(token);
      } else {
        showToast('error', report.detail || 'Interview evaluation failed.');
      }
    } catch (err) {
      showToast('error', 'Network error submitting mock interview.');
    } finally {
      setInterviewEvaluating(false);
    }
  };

  const getMonacoLang = (lang) => {
    const l = (lang || '').toLowerCase();
    if (l === 'c++' || l === 'cpp') return 'cpp';
    if (l === 'javascript' || l === 'js') return 'javascript';
    if (l === 'python') return 'python';
    return 'java';
  };

  const formatTimer = (secs) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const getDiffColor = (diff) => {
    if (diff === 'Easy') return { bg: 'rgba(16, 185, 129, 0.15)', text: '#10b981' };
    if (diff === 'Medium') return { bg: 'rgba(245, 158, 11, 0.15)', text: '#f59e0b' };
    return { bg: 'rgba(239, 68, 68, 0.15)', text: '#ef4444' };
  };

  // Dynamic Theme Palette
  const isDark = theme === 'dark';
  const styles = {
    bg: isDark ? '#080c14' : '#f8fafc',
    cardBg: isDark ? '#0f172a' : '#ffffff',
    cardBorder: isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.08)',
    subCardBg: isDark ? '#030712' : '#f1f5f9',
    textPrimary: isDark ? '#f8fafc' : '#0f172a',
    textSecondary: isDark ? '#94a3b8' : '#64748b',
    navBg: isDark ? 'rgba(15, 23, 42, 0.88)' : 'rgba(255, 255, 255, 0.88)',
    inputBg: isDark ? '#030712' : '#ffffff',
    glow: isDark ? '0 10px 30px -10px rgba(99, 102, 241, 0.25)' : '0 10px 30px -10px rgba(99, 102, 241, 0.12)',
  };

  const ThemeToggle = () => (
    <motion.button
      whileHover={{ scale: 1.08 }}
      whileTap={{ scale: 0.92 }}
      onClick={toggleTheme}
      style={{
        background: isDark ? '#1e293b' : '#e2e8f0',
        border: 'none',
        color: isDark ? '#f59e0b' : '#6366f1',
        padding: '0.55rem',
        borderRadius: '50%',
        cursor: 'pointer',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
      title={`Switch to ${isDark ? 'Light' : 'Dark'} Mode`}
    >
      {isDark ? <Sun size={18} /> : <Moon size={18} />}
    </motion.button>
  );

  const activeProblem = interview?.problems?.[0];

  return (
    <div
      style={{
        background: styles.bg,
        color: styles.textPrimary,
        minHeight: '100vh',
        display: 'flex',
        flexDirection: 'column',
        fontFamily: "'Inter', system-ui, sans-serif",
      }}
    >
      {/* GLOBAL TOAST BANNER */}
      <AnimatePresence>
        {statusBanner && (
          <motion.div
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            style={{
              position: 'fixed',
              top: '1rem',
              right: '1.5rem',
              zIndex: 200,
              background: statusBanner.type === 'error' ? '#991b1b' : '#065f46',
              color: '#fff',
              padding: '0.75rem 1.15rem',
              borderRadius: '0.65rem',
              boxShadow: '0 10px 25px rgba(0,0,0,0.35)',
              display: 'flex',
              alignItems: 'center',
              gap: '0.6rem',
              fontSize: '0.88rem',
              fontWeight: 600,
              maxWidth: '420px',
            }}
          >
            {statusBanner.type === 'error' ? <AlertCircle size={18} /> : <CheckCircle size={18} />}
            <span>{statusBanner.text}</span>
            <button onClick={() => setStatusBanner(null)} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer', marginLeft: '0.25rem' }}>
              <X size={15} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence mode="wait">
        {/* STEP 1: AUTHENTICATION (LOGIN / SIGNUP) */}
        {(authStep === 'login' || authStep === 'signup') && (
          <motion.div
            key="auth"
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.97 }}
            style={{
              flex: 1,
              display: 'flex',
              justifyContent: 'center',
              alignItems: 'center',
              padding: '2rem',
              background: isDark
                ? 'radial-gradient(circle at 50% 0%, #1e1b4b 0%, #080c14 100%)'
                : 'radial-gradient(circle at 50% 0%, #e0e7ff 0%, #f8fafc 100%)',
            }}
          >
            <div style={{ position: 'absolute', top: '2rem', right: '2rem' }}>
              <ThemeToggle />
            </div>

            <motion.div
              style={{
                maxWidth: '440px',
                width: '100%',
                padding: '2.5rem',
                background: styles.cardBg,
                border: `1px solid ${styles.cardBorder}`,
                boxShadow: styles.glow,
                borderRadius: '1.25rem',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '0.75rem', marginBottom: '1.75rem' }}>
                <div style={{ width: '42px', height: '42px', borderRadius: '0.75rem', background: 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontWeight: 800 }}>
                  DSA
                </div>
                <span style={{ fontSize: '1.35rem', fontWeight: 800, color: styles.textPrimary }}>
                  DSA Learning Agent
                </span>
              </div>

              <div style={{ display: 'flex', marginBottom: '1.5rem', background: styles.subCardBg, padding: '0.3rem', borderRadius: '0.75rem', gap: '0.25rem' }}>
                <button
                  type="button"
                  style={{ flex: 1, padding: '0.6rem', borderRadius: '0.5rem', background: authStep === 'login' ? '#4f46e5' : 'transparent', color: authStep === 'login' ? '#fff' : styles.textSecondary, fontWeight: 600, border: 'none', cursor: 'pointer' }}
                  onClick={() => { setAuthStep('login'); setAuthError(''); }}
                >
                  Log In
                </button>
                <button
                  type="button"
                  style={{ flex: 1, padding: '0.6rem', borderRadius: '0.5rem', background: authStep === 'signup' ? '#4f46e5' : 'transparent', color: authStep === 'signup' ? '#fff' : styles.textSecondary, fontWeight: 600, border: 'none', cursor: 'pointer' }}
                  onClick={() => { setAuthStep('signup'); setAuthError(''); }}
                >
                  Sign Up
                </button>
              </div>

              {authError && (
                <div style={{ background: 'rgba(239, 68, 68, 0.15)', border: '1px solid rgba(239, 68, 68, 0.4)', color: '#ef4444', padding: '0.75rem', borderRadius: '0.5rem', fontSize: '0.85rem', marginBottom: '1rem' }}>
                  {authError}
                </div>
              )}

              <form onSubmit={authStep === 'login' ? handleLogin : handleRegister}>
                {authStep === 'signup' && (
                  <div style={{ marginBottom: '1rem' }}>
                    <label style={{ fontSize: '0.75rem', color: styles.textSecondary, display: 'block', marginBottom: '0.35rem', fontWeight: 700 }}>
                      USERNAME
                    </label>
                    <input
                      type="text"
                      required
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="your_username"
                      style={{ width: '100%', boxSizing: 'border-box', background: styles.inputBg, border: `1px solid ${styles.cardBorder}`, color: styles.textPrimary, padding: '0.75rem 1rem', borderRadius: '0.5rem', outline: 'none' }}
                    />
                  </div>
                )}

                <div style={{ marginBottom: '1rem' }}>
                  <label style={{ fontSize: '0.75rem', color: styles.textSecondary, display: 'block', marginBottom: '0.35rem', fontWeight: 700 }}>
                    {authStep === 'login' ? 'EMAIL OR USERNAME' : 'EMAIL ADDRESS'}
                  </label>
                  <input
                    type={authStep === 'signup' ? 'email' : 'text'}
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder={authStep === 'login' ? 'starbuggs or email@example.com' : 'you@example.com'}
                    style={{ width: '100%', boxSizing: 'border-box', background: styles.inputBg, border: `1px solid ${styles.cardBorder}`, color: styles.textPrimary, padding: '0.75rem 1rem', borderRadius: '0.5rem', outline: 'none' }}
                  />
                </div>

                <div style={{ marginBottom: '1.5rem' }}>
                  <label style={{ fontSize: '0.75rem', color: styles.textSecondary, display: 'block', marginBottom: '0.35rem', fontWeight: 700 }}>
                    PASSWORD
                  </label>
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    style={{ width: '100%', boxSizing: 'border-box', background: styles.inputBg, border: `1px solid ${styles.cardBorder}`, color: styles.textPrimary, padding: '0.75rem 1rem', borderRadius: '0.5rem', outline: 'none' }}
                  />
                </div>

                <motion.button
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.98 }}
                  type="submit"
                  disabled={authLoading}
                  style={{ width: '100%', background: 'linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%)', color: '#fff', border: 'none', padding: '0.85rem', borderRadius: '0.5rem', fontWeight: 700, cursor: 'pointer', opacity: authLoading ? 0.7 : 1 }}
                >
                  {authLoading
                    ? 'Please wait...'
                    : authStep === 'login'
                      ? 'Sign In to Dashboard'
                      : 'Create Account & Send OTP'}
                </motion.button>
              </form>
            </motion.div>
          </motion.div>
        )}

        {/* STEP 1B: OTP VERIFICATION */}
        {authStep === 'otp' && (
          <motion.div
            key="otp"
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            style={{ flex: 1, display: 'flex', justifyContent: 'center', alignItems: 'center', padding: '2rem' }}
          >
            <div style={{ maxWidth: '440px', width: '100%', padding: '2.5rem', background: styles.cardBg, border: `1px solid ${styles.cardBorder}`, borderRadius: '1.25rem', boxShadow: styles.glow }}>
              <div style={{ textAlign: 'center', marginBottom: '1.5rem' }}>
                <ShieldCheck color="#10b981" size={44} style={{ margin: '0 auto 0.5rem' }} />
                <h2 style={{ margin: 0, fontSize: '1.4rem' }}>Verify Email OTP</h2>
                <p style={{ fontSize: '0.85rem', color: styles.textSecondary, marginTop: '0.4rem' }}>
                  Enter the 6-digit verification code for <strong>{email}</strong>.
                </p>
              </div>

              {devOtpHint && (
                <div style={{ background: 'rgba(59, 130, 246, 0.12)', border: '1px solid rgba(59, 130, 246, 0.35)', borderRadius: '0.5rem', padding: '0.75rem', marginBottom: '1rem', textAlign: 'center' }}>
                  <span style={{ fontSize: '0.75rem', color: styles.textSecondary }}>Development Mode OTP:</span>
                  <div style={{ fontSize: '1.35rem', fontWeight: 800, color: '#3b82f6', letterSpacing: '0.25em' }}>{devOtpHint}</div>
                </div>
              )}

              {authError && (
                <div style={{ background: 'rgba(239, 68, 68, 0.15)', color: '#ef4444', padding: '0.75rem', borderRadius: '0.5rem', fontSize: '0.85rem', marginBottom: '1rem' }}>
                  {authError}
                </div>
              )}

              <form onSubmit={handleVerifyOTP}>
                <input
                  type="text"
                  required
                  maxLength={6}
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value)}
                  placeholder="Enter 6-digit OTP"
                  style={{ width: '100%', boxSizing: 'border-box', background: styles.inputBg, border: `1px solid ${styles.cardBorder}`, color: '#10b981', padding: '0.85rem', borderRadius: '0.5rem', fontSize: '1.4rem', textAlign: 'center', letterSpacing: '0.25rem', fontFamily: 'monospace', marginBottom: '1.25rem' }}
                />
                <button type="submit" disabled={authLoading} style={{ width: '100%', background: '#4f46e5', color: '#fff', border: 'none', padding: '0.85rem', borderRadius: '0.5rem', fontWeight: 700, cursor: 'pointer' }}>
                  {authLoading ? 'Verifying...' : 'Verify Account'}
                </button>
              </form>
            </div>
          </motion.div>
        )}

        {/* STEP 1C: LEETCODE ONBOARDING */}
        {authStep === 'onboarding' && (
          <motion.div
            key="onboarding"
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            style={{ flex: 1, display: 'flex', justifyContent: 'center', alignItems: 'center', padding: '2rem' }}
          >
            <div style={{ maxWidth: '480px', width: '100%', padding: '2.5rem', background: styles.cardBg, border: `1px solid ${styles.cardBorder}`, borderRadius: '1.25rem', boxShadow: styles.glow }}>
              <div style={{ textAlign: 'center', marginBottom: '1.5rem' }}>
                <Sparkles color="#8b5cf6" size={40} style={{ margin: '0 auto 0.5rem' }} />
                <h2 style={{ margin: 0, fontSize: '1.4rem' }}>Link LeetCode Profile</h2>
                <p style={{ fontSize: '0.85rem', color: styles.textSecondary, marginTop: '0.4rem' }}>
                  Connect your LeetCode username to initialize your live skill matrix and adaptive recommendations.
                </p>
              </div>

              {authError && (
                <div style={{ background: 'rgba(239, 68, 68, 0.15)', color: '#ef4444', padding: '0.75rem', borderRadius: '0.5rem', fontSize: '0.85rem', marginBottom: '1rem' }}>
                  {authError}
                </div>
              )}

              <form onSubmit={handleCompleteOnboarding}>
                <div style={{ marginBottom: '1rem' }}>
                  <label style={{ fontSize: '0.75rem', color: styles.textSecondary, display: 'block', marginBottom: '0.35rem', fontWeight: 700 }}>LEETCODE HANDLE</label>
                  <input
                    type="text"
                    required
                    value={leetcodeHandle}
                    onChange={(e) => setLeetcodeHandle(e.target.value)}
                    placeholder="e.g. starbuggs"
                    style={{ width: '100%', boxSizing: 'border-box', background: styles.inputBg, border: `1px solid ${styles.cardBorder}`, color: styles.textPrimary, padding: '0.75rem', borderRadius: '0.5rem' }}
                  />
                </div>
                <div style={{ marginBottom: '1.5rem' }}>
                  <label style={{ fontSize: '0.75rem', color: styles.textSecondary, display: 'block', marginBottom: '0.35rem', fontWeight: 700 }}>PREFERRED LANGUAGE</label>
                  <select
                    value={preferredLanguage}
                    onChange={(e) => setPreferredLanguage(e.target.value)}
                    style={{ width: '100%', background: styles.inputBg, border: `1px solid ${styles.cardBorder}`, color: styles.textPrimary, padding: '0.75rem', borderRadius: '0.5rem' }}
                  >
                    <option value="Java">Java</option>
                    <option value="Python">Python</option>
                    <option value="C++">C++</option>
                    <option value="JavaScript">JavaScript</option>
                  </select>
                </div>
                <button type="submit" disabled={syncing} style={{ width: '100%', background: '#4f46e5', color: '#fff', border: 'none', padding: '0.85rem', borderRadius: '0.5rem', fontWeight: 700, cursor: 'pointer' }}>
                  {syncing ? 'Syncing LeetCode Profile...' : 'Complete Onboarding'}
                </button>
              </form>
            </div>
          </motion.div>
        )}

        {/* STEP 2: MAIN DASHBOARD & WORKSTATION */}
        {authStep === 'dashboard' && (
          <motion.div
            key="dashboard"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            style={{ display: 'flex', flexDirection: 'column', flex: 1 }}
          >
            {/* Header Navbar */}
            <header
              style={{
                position: 'sticky',
                top: 0,
                zIndex: 50,
                background: styles.navBg,
                backdropFilter: 'blur(16px)',
                borderBottom: `1px solid ${styles.cardBorder}`,
                padding: '0.85rem 2rem',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '1rem',
                flexWrap: 'wrap',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', cursor: 'pointer' }} onClick={() => setActiveSection('overview')}>
                <div style={{ width: '32px', height: '32px', borderRadius: '0.5rem', background: 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontWeight: 800, fontSize: '0.85rem' }}>
                  DSA
                </div>
                <span style={{ fontWeight: 800, fontSize: '1.1rem', color: styles.textPrimary }}>
                  DSA Learning Agent
                </span>
              </div>

              <nav style={{ display: 'flex', background: styles.subCardBg, padding: '0.3rem', borderRadius: '0.75rem', border: `1px solid ${styles.cardBorder}`, gap: '0.2rem', flexWrap: 'wrap' }}>
                {['overview', 'recommendation', 'problems', 'interview', 'analytics', 'roadmap', 'settings'].map((tab) => (
                  <button
                    key={tab}
                    onClick={() => setActiveSection(tab)}
                    style={{
                      background: activeSection === tab ? '#4f46e5' : 'transparent',
                      color: activeSection === tab ? '#fff' : styles.textSecondary,
                      border: 'none',
                      padding: '0.45rem 0.85rem',
                      borderRadius: '0.5rem',
                      fontSize: '0.84rem',
                      fontWeight: 600,
                      cursor: 'pointer',
                      textTransform: 'capitalize',
                      transition: 'all 0.2s',
                    }}
                  >
                    {tab === 'interview' ? 'AI Interview' : tab}
                  </button>
                ))}
              </nav>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <ThemeToggle />

                {user && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', background: styles.subCardBg, padding: '0.35rem 0.85rem', borderRadius: '2rem', border: `1px solid ${styles.cardBorder}` }}>
                    <span style={{ color: styles.textPrimary, fontWeight: 600, fontSize: '0.84rem' }}>{user.leetcode_handle || user.username}</span>
                    <span style={{ fontSize: '0.78rem', color: styles.textSecondary, borderLeft: `1px solid ${styles.cardBorder}`, paddingLeft: '0.5rem' }}>
                      Rating: <strong style={{ color: '#f59e0b' }}>{user.contest_rating}</strong>
                    </span>
                    <span style={{ fontSize: '0.78rem', color: '#fb923c', display: 'flex', alignItems: 'center', gap: '0.2rem', fontWeight: 700 }}>
                      <Flame size={13} /> {user.current_streak || 0}d
                    </span>
                  </div>
                )}

                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
                  <motion.button
                    whileHover={{ scale: 1.03 }}
                    whileTap={{ scale: 0.97 }}
                    onClick={handleSyncLeetCode}
                    disabled={syncing}
                    style={{ background: '#10b981', color: '#fff', border: 'none', padding: '0.5rem 0.95rem', borderRadius: '0.5rem', fontWeight: 600, fontSize: '0.84rem', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.4rem' }}
                  >
                    <RefreshCw className={syncing ? 'animate-spin' : ''} size={14} />
                    {syncing ? 'Syncing...' : 'Sync Stats'}
                  </motion.button>
                  {lastSyncTime && (
                    <span style={{ fontSize: '0.68rem', color: styles.textSecondary, marginTop: '0.15rem' }}>
                      Synced {lastSyncTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  )}
                </div>

                <button
                  onClick={handleLogout}
                  style={{ background: 'transparent', border: 'none', color: styles.textSecondary, cursor: 'pointer', padding: '0.4rem' }}
                  title="Logout"
                >
                  <LogOut size={18} />
                </button>
              </div>
            </header>

            {/* Main Content */}
            <main style={{ padding: '1.75rem 2rem', maxWidth: '1450px', margin: '0 auto', width: '100%', boxSizing: 'border-box', flex: 1 }}>
              <AnimatePresence mode="wait">
                {/* SECTION A: OVERVIEW */}
                {activeSection === 'overview' && (
                  <motion.div
                    key="overview"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}
                  >
                    <div style={{ background: styles.cardBg, border: `1px solid ${styles.cardBorder}`, padding: '1.5rem', borderRadius: '1rem', boxShadow: styles.glow }}>
                      <h3 style={{ fontSize: '1.1rem', display: 'flex', alignItems: 'center', gap: '0.5rem', color: styles.textPrimary, margin: 0 }}>
                        <UserIcon color="#10b981" size={18} /> Profile Overview
                      </h3>

                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '1rem', marginTop: '1rem' }}>
                        {[
                          { label: 'TOTAL SOLVED', val: user?.total_solved ?? '—', color: styles.textPrimary },
                          { label: 'EASY SOLVED', val: user?.easy_solved ?? '—', color: '#10b981' },
                          { label: 'MEDIUM SOLVED', val: user?.medium_solved ?? '—', color: '#f59e0b' },
                          { label: 'HARD SOLVED', val: user?.hard_solved ?? '—', color: '#ef4444' },
                          { label: 'CONTEST RATING', val: user?.contest_rating ?? '—', color: '#8b5cf6' },
                          { label: 'STREAK (DAYS)', val: user?.current_streak ?? 0, color: '#fb923c' },
                        ].map((stat) => (
                          <div
                            key={stat.label}
                            style={{ background: styles.subCardBg, padding: '1.15rem', borderRadius: '0.75rem', textAlign: 'center', border: `1px solid ${styles.cardBorder}` }}
                          >
                            <span style={{ fontSize: '0.72rem', color: styles.textSecondary, fontWeight: 700 }}>{stat.label}</span>
                            <h2 style={{ fontSize: '2rem', color: stat.color, marginTop: '0.25rem', fontWeight: 800, margin: 0 }}>{stat.val}</h2>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: '1.5rem' }}>
                      <div style={{ background: styles.cardBg, border: `1px solid ${styles.cardBorder}`, padding: '1.5rem', borderRadius: '1rem' }}>
                        <h3 style={{ fontSize: '1.1rem', display: 'flex', alignItems: 'center', gap: '0.5rem', color: styles.textPrimary, margin: 0 }}>
                          <Sparkles color="#3b82f6" size={18} /> Next Recommended Problem
                        </h3>
                        {loadingRec && !recommendation ? (
                          <p style={{ color: styles.textSecondary, marginTop: '1.25rem' }}>Computing adaptive recommendation...</p>
                        ) : recommendation ? (
                          <div style={{ background: styles.subCardBg, padding: '1.25rem', borderRadius: '0.75rem', border: `1px solid ${styles.cardBorder}`, marginTop: '1rem' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                              <h2 style={{ fontSize: '1.15rem', color: styles.textPrimary, fontWeight: 700, margin: 0 }}>
                                #{recommendation.problem_id}. {recommendation.title}
                              </h2>
                              <span style={{ background: getDiffColor(recommendation.difficulty).bg, color: getDiffColor(recommendation.difficulty).text, padding: '0.25rem 0.6rem', borderRadius: '999px', fontSize: '0.75rem', fontWeight: 700 }}>
                                {recommendation.difficulty}
                              </span>
                            </div>
                            <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', marginTop: '0.6rem' }}>
                              {(recommendation.topics || []).map((t) => (
                                <span key={t} style={{ fontSize: '0.72rem', padding: '0.18rem 0.5rem', borderRadius: '0.35rem', background: 'rgba(99, 102, 241, 0.15)', color: '#818cf8', fontWeight: 600 }}>
                                  {t}
                                </span>
                              ))}
                            </div>
                            <p style={{ margin: '0.85rem 0', fontSize: '0.88rem', color: styles.textSecondary, lineHeight: '1.5' }}>
                              {recommendation.why_chosen}
                            </p>
                            <button
                              onClick={() => setActiveSection('recommendation')}
                              style={{ background: '#3b82f6', color: '#fff', border: 'none', width: '100%', padding: '0.65rem', borderRadius: '0.5rem', fontWeight: 600, cursor: 'pointer' }}
                            >
                              Open Recommendation Details
                            </button>
                          </div>
                        ) : (
                          <p style={{ color: styles.textSecondary, marginTop: '1rem' }}>No recommendation loaded yet.</p>
                        )}
                      </div>

                      <div style={{ background: styles.cardBg, border: `1px solid ${styles.cardBorder}`, padding: '1.5rem', borderRadius: '1rem' }}>
                        <h3 style={{ fontSize: '1.1rem', display: 'flex', alignItems: 'center', gap: '0.5rem', color: styles.textPrimary, margin: 0 }}>
                          <Award color="#8b5cf6" size={18} /> Skill Matrix Competency (0–100)
                        </h3>
                        <div style={{ width: '100%', height: '250px', marginTop: '0.5rem' }}>
                          <ResponsiveContainer width="100%" height="100%">
                            <RadarChart
                              data={(analytics?.radar_data || []).map((d) => ({
                                ...d,
                                score: d.score <= 1 ? Math.round(d.score * 100) : d.score,
                              }))}
                            >
                              <PolarGrid stroke={isDark ? '#334155' : '#cbd5e1'} />
                              <PolarAngleAxis dataKey="topic" stroke={styles.textSecondary} tick={{ fill: styles.textSecondary, fontSize: 10 }} />
                              <PolarRadiusAxis domain={[0, 100]} tick={false} axisLine={false} />
                              <Radar name="Competency" dataKey="score" stroke="#8b5cf6" fill="#8b5cf6" fillOpacity={0.4} />
                              <Tooltip />
                            </RadarChart>
                          </ResponsiveContainer>
                        </div>
                      </div>
                    </div>
                  </motion.div>
                )}

                {/* SECTION B: RECOMMENDATION ENGINE */}
                {activeSection === 'recommendation' && (
                  <motion.div
                    key="recommendation"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    style={{ maxWidth: '900px', margin: '0 auto', background: styles.cardBg, border: `1px solid ${styles.cardBorder}`, padding: '2rem', borderRadius: '1rem', boxShadow: styles.glow }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem', marginBottom: '1rem' }}>
                      <h3 style={{ fontSize: '1.25rem', display: 'flex', alignItems: 'center', gap: '0.5rem', color: styles.textPrimary, margin: 0 }}>
                        <Sparkles color="#3b82f6" size={22} /> Adaptive Bandit Recommendation
                      </h3>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <span style={{ fontSize: '0.78rem', color: styles.textSecondary, fontWeight: 600 }}>Policy:</span>
                        <select
                          value={strategy}
                          onChange={(e) => setStrategy(e.target.value)}
                          style={{ background: styles.inputBg, border: `1px solid ${styles.cardBorder}`, color: styles.textPrimary, padding: '0.4rem 0.75rem', borderRadius: '0.5rem', fontSize: '0.84rem' }}
                        >
                          <option value="linucb">LinUCB (Recommended)</option>
                          <option value="thompson">Linear Thompson Sampling</option>
                        </select>
                        <button
                          onClick={() => fetchRecommendation(token, strategy)}
                          disabled={loadingRec}
                          style={{ background: styles.subCardBg, border: `1px solid ${styles.cardBorder}`, color: styles.textPrimary, padding: '0.4rem 0.75rem', borderRadius: '0.5rem', cursor: 'pointer', fontSize: '0.82rem', fontWeight: 600 }}
                        >
                          {loadingRec ? 'Refreshing...' : 'Refresh'}
                        </button>
                      </div>
                    </div>

                    {recommendation ? (
                      <>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: styles.subCardBg, padding: '1.25rem', borderRadius: '0.75rem', border: `1px solid ${styles.cardBorder}` }}>
                          <div>
                            <h2 style={{ fontSize: '1.3rem', color: styles.textPrimary, margin: 0, fontWeight: 700 }}>
                              #{recommendation.problem_id}. {recommendation.title}
                            </h2>
                            <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', marginTop: '0.55rem' }}>
                              {(recommendation.topics || []).map((t) => (
                                <span key={t} style={{ fontSize: '0.75rem', padding: '0.2rem 0.55rem', borderRadius: '0.35rem', background: 'rgba(99, 102, 241, 0.16)', color: '#818cf8', fontWeight: 600 }}>
                                  {t}
                                </span>
                              ))}
                              <span style={{ fontSize: '0.75rem', color: styles.textSecondary, display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                                <Clock size={12} /> Est. {recommendation.expected_time_minutes || 25} min
                              </span>
                            </div>
                          </div>
                          <span style={{ background: getDiffColor(recommendation.difficulty).bg, color: getDiffColor(recommendation.difficulty).text, padding: '0.35rem 0.85rem', borderRadius: '999px', fontSize: '0.82rem', fontWeight: 700 }}>
                            {recommendation.difficulty}
                          </span>
                        </div>

                        <div style={{ background: isDark ? '#1e293b' : '#e0e7ff', padding: '1rem 1.25rem', borderRadius: '0.75rem', marginTop: '1rem', borderLeft: '4px solid #3b82f6' }}>
                          <strong style={{ color: '#3b82f6', display: 'block', marginBottom: '0.25rem' }}>Selection Rationale ({recommendation.strategy?.toUpperCase()}):</strong>
                          <p style={{ margin: 0, fontSize: '0.9rem', color: styles.textPrimary, lineHeight: '1.5' }}>{recommendation.why_chosen}</p>
                        </div>

                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '0.9rem', margin: '1.25rem 0' }}>
                          <div style={{ background: styles.subCardBg, padding: '0.95rem', borderRadius: '0.75rem', border: `1px solid ${styles.cardBorder}` }}>
                            <span style={{ fontSize: '0.72rem', color: styles.textSecondary, fontWeight: 700 }}>THETA REWARD</span>
                            <div style={{ fontWeight: 800, color: '#3b82f6', fontSize: '1.35rem', marginTop: '0.2rem' }}>{recommendation.theta_reward}</div>
                          </div>
                          <div style={{ background: styles.subCardBg, padding: '0.95rem', borderRadius: '0.75rem', border: `1px solid ${styles.cardBorder}` }}>
                            <span style={{ fontSize: '0.72rem', color: styles.textSecondary, fontWeight: 700 }}>EXPLORATION BONUS</span>
                            <div style={{ fontWeight: 800, color: '#8b5cf6', fontSize: '1.35rem', marginTop: '0.2rem' }}>{recommendation.exploration_bonus}</div>
                          </div>
                          <div style={{ background: styles.subCardBg, padding: '0.95rem', borderRadius: '0.75rem', border: `1px solid ${styles.cardBorder}` }}>
                            <span style={{ fontSize: '0.72rem', color: styles.textSecondary, fontWeight: 700 }}>ZPD WEAKNESS FIT</span>
                            <div style={{ fontWeight: 800, color: '#f59e0b', fontSize: '1.35rem', marginTop: '0.2rem' }}>{recommendation.pedagogical_bonus ?? 0}</div>
                          </div>
                          <div style={{ background: styles.subCardBg, padding: '0.95rem', borderRadius: '0.75rem', border: `1px solid ${styles.cardBorder}` }}>
                            <span style={{ fontSize: '0.72rem', color: styles.textSecondary, fontWeight: 700 }}>COMBINED SCORE</span>
                            <div style={{ fontWeight: 800, color: '#10b981', fontSize: '1.35rem', marginTop: '0.2rem' }}>{recommendation.ucb_score}</div>
                          </div>
                        </div>

                        {recommendation.top_5_rankings && (
                          <div style={{ marginBottom: '1.25rem', background: styles.subCardBg, borderRadius: '0.75rem', border: `1px solid ${styles.cardBorder}`, overflow: 'hidden' }}>
                            <button
                              onClick={() => setShowTop5(!showTop5)}
                              style={{ width: '100%', background: 'none', border: 'none', padding: '0.85rem 1rem', color: styles.textSecondary, cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.85rem', fontWeight: 600 }}
                            >
                              <span style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                                <ListOrdered size={16} color="#8b5cf6" /> Top 5 Ranked Candidates (Unsolved Pool: {recommendation.candidate_pool_size})
                              </span>
                              {showTop5 ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                            </button>
                            {showTop5 && (
                              <div style={{ borderTop: `1px solid ${styles.cardBorder}`, padding: '0.75rem 1rem' }}>
                                {recommendation.top_5_rankings.map((rank, i) => (
                                  <div key={rank.arm_id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.45rem 0', borderBottom: i < recommendation.top_5_rankings.length - 1 ? `1px solid ${styles.cardBorder}` : 'none', fontSize: '0.85rem', color: styles.textPrimary }}>
                                    <span>
                                      #{i + 1}. <strong>{rank.title}</strong> (#{rank.arm_id}) · <span style={{ color: getDiffColor(rank.difficulty).text }}>{rank.difficulty}</span> · {(rank.topics || []).join(', ')}
                                    </span>
                                    <strong style={{ color: '#10b981' }}>{rank.ucb_score}</strong>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}

                        <div style={{ display: 'flex', gap: '0.75rem', marginTop: '1.25rem', flexWrap: 'wrap', alignItems: 'center' }}>
                          <a
                            href={`https://leetcode.com/problems/${recommendation.title_slug}/`}
                            target="_blank"
                            rel="noreferrer"
                            onClick={() => setAttemptStartTime(Date.now())}
                            style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '0.4rem', padding: '0.7rem 1.25rem', background: '#10b981', color: '#fff', fontWeight: 700, borderRadius: '0.5rem' }}
                          >
                            Solve on LeetCode <ExternalLink size={14} />
                          </a>
                          {attemptStartTime && (
                            <span style={{ fontSize: '0.82rem', color: '#f59e0b', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                              <Clock size={14} /> Timer: {formatTimer(elapsedSeconds)}
                            </span>
                          )}
                          <button
                            style={{ padding: '0.7rem 1.25rem', background: '#4f46e5', color: '#fff', border: 'none', borderRadius: '0.5rem', fontWeight: 600, cursor: 'pointer' }}
                            onClick={() => openFeedbackModal('solve')}
                          >
                            Mark Solved
                          </button>
                          <button
                            style={{ background: '#ef4444', color: '#fff', border: 'none', padding: '0.7rem 1.25rem', borderRadius: '0.5rem', fontWeight: 600, cursor: 'pointer' }}
                            onClick={() => openFeedbackModal('mark_failed')}
                          >
                            Mark Failed
                          </button>
                          <button
                            style={{ background: styles.subCardBg, border: `1px solid ${styles.cardBorder}`, padding: '0.7rem 1.25rem', color: styles.textPrimary, borderRadius: '0.5rem', fontWeight: 600, cursor: 'pointer' }}
                            onClick={() => openFeedbackModal('skip')}
                          >
                            Skip Candidate
                          </button>
                        </div>
                      </>
                    ) : (
                      <p style={{ color: styles.textSecondary }}>Loading recommendation...</p>
                    )}
                  </motion.div>
                )}

                {/* SECTION B2: DSA PROBLEM CATALOG BROWSER */}
                {activeSection === 'problems' && (
                  <motion.div
                    key="problems"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    style={{ background: styles.cardBg, border: `1px solid ${styles.cardBorder}`, padding: '1.5rem', borderRadius: '1rem', boxShadow: styles.glow }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem', marginBottom: '1.25rem' }}>
                      <h3 style={{ margin: 0, fontSize: '1.2rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <Target color="#3b82f6" size={20} /> DSA Problem Catalog ({problemsTotal} matching)
                      </h3>
                      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                        <div style={{ display: 'flex', alignItems: 'center', background: styles.inputBg, border: `1px solid ${styles.cardBorder}`, borderRadius: '0.5rem', padding: '0 0.6rem' }}>
                          <Search size={14} color={styles.textSecondary} />
                          <input
                            type="text"
                            value={problemSearch}
                            onChange={(e) => setProblemSearch(e.target.value)}
                            onKeyDown={(e) => e.key === 'Enter' && fetchProblems(token, problemSearch)}
                            placeholder="Search title..."
                            style={{ background: 'transparent', border: 'none', color: styles.textPrimary, padding: '0.45rem 0.5rem', outline: 'none', fontSize: '0.85rem' }}
                          />
                        </div>
                        <select
                          value={problemTopicFilter}
                          onChange={(e) => { setProblemPageOffset(0); setProblemTopicFilter(e.target.value); }}
                          style={{ background: styles.inputBg, border: `1px solid ${styles.cardBorder}`, color: styles.textPrimary, padding: '0.45rem 0.65rem', borderRadius: '0.5rem', fontSize: '0.84rem' }}
                        >
                          <option value="">All Topics</option>
                          {Object.keys(analytics?.skills || {}).map((t) => (
                            <option key={t} value={t}>{t}</option>
                          ))}
                        </select>
                        <select
                          value={problemDiffFilter}
                          onChange={(e) => { setProblemPageOffset(0); setProblemDiffFilter(e.target.value); }}
                          style={{ background: styles.inputBg, border: `1px solid ${styles.cardBorder}`, color: styles.textPrimary, padding: '0.45rem 0.65rem', borderRadius: '0.5rem', fontSize: '0.84rem' }}
                        >
                          <option value="">All Difficulties</option>
                          <option value="Easy">Easy</option>
                          <option value="Medium">Medium</option>
                          <option value="Hard">Hard</option>
                        </select>
                        <select
                          value={problemStatusFilter}
                          onChange={(e) => { setProblemPageOffset(0); setProblemStatusFilter(e.target.value); }}
                          style={{ background: styles.inputBg, border: `1px solid ${styles.cardBorder}`, color: styles.textPrimary, padding: '0.45rem 0.65rem', borderRadius: '0.5rem', fontSize: '0.84rem' }}
                        >
                          <option value="unsolved">Unsolved</option>
                          <option value="leetcode_solved">Solved on LeetCode</option>
                          <option value="platform_solved">Solved on Platform</option>
                          <option value="solved">All Solved</option>
                          <option value="">All Status</option>
                        </select>
                        <button
                          onClick={() => { setProblemPageOffset(0); fetchProblems(token, problemSearch); }}
                          style={{ background: '#4f46e5', color: '#fff', border: 'none', padding: '0.45rem 0.85rem', borderRadius: '0.5rem', fontWeight: 600, cursor: 'pointer', fontSize: '0.84rem' }}
                        >
                          Search
                        </button>
                      </div>
                    </div>

                    {(problemStatusFilter === 'solved' || problemStatusFilter === 'leetcode_solved' || problemStatusFilter === 'platform_solved') && user && (
                      <div style={{ background: isDark ? 'rgba(59, 130, 246, 0.12)' : '#eff6ff', border: '1px solid rgba(59, 130, 246, 0.35)', borderRadius: '0.6rem', padding: '0.65rem 1rem', marginBottom: '1rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', fontSize: '0.82rem' }}>
                        <span style={{ color: styles.textSecondary }}>
                          Showing <strong style={{ color: styles.textPrimary }}>{problemsTotal}</strong> tracked problem(s) · LeetCode profile total: <strong style={{ color: '#10b981' }}>{user.total_solved}</strong> · Platform-only solves: <strong style={{ color: '#f59e0b' }}>{user.platform_only_solved_count ?? 0}</strong>.
                        </span>
                        <button
                          onClick={() => setActiveSection('settings')}
                          style={{ background: '#3b82f6', color: '#fff', border: 'none', padding: '0.3rem 0.7rem', borderRadius: '0.4rem', fontSize: '0.78rem', fontWeight: 600, cursor: 'pointer' }}
                        >
                          Sync Full LeetCode History →
                        </button>
                      </div>
                    )}

                    {loadingProblems ? (
                      <p style={{ color: styles.textSecondary }}>Loading catalog...</p>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                        {problemsList.map((p) => (
                          <div key={p.problem_id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.75rem 1rem', background: styles.subCardBg, border: `1px solid ${styles.cardBorder}`, borderRadius: '0.6rem', gap: '1rem', flexWrap: 'wrap' }}>
                            <div>
                              <a
                                href={`https://leetcode.com/problems/${p.title_slug}/`}
                                target="_blank"
                                rel="noreferrer"
                                style={{ color: styles.textPrimary, textDecoration: 'none', fontWeight: 600, fontSize: '0.92rem' }}
                              >
                                #{p.problem_id}. {p.title} <ExternalLink size={12} style={{ verticalAlign: 'middle', opacity: 0.7 }} />
                              </a>
                              <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', marginTop: '0.3rem' }}>
                                {(p.topics || []).map((t) => (
                                  <span key={t} style={{ fontSize: '0.7rem', padding: '0.12rem 0.45rem', borderRadius: '0.3rem', background: 'rgba(99, 102, 241, 0.14)', color: '#818cf8' }}>
                                    {t}
                                  </span>
                                ))}
                              </div>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                              <span style={{ background: getDiffColor(p.difficulty).bg, color: getDiffColor(p.difficulty).text, padding: '0.2rem 0.6rem', borderRadius: '999px', fontSize: '0.75rem', fontWeight: 700 }}>
                                {p.difficulty}
                              </span>
                              {p.is_solved ? (
                                <span style={{ color: p.solved_source === 'PLATFORM_ATTEMPT' ? '#f59e0b' : '#10b981', fontSize: '0.78rem', fontWeight: 700 }}>
                                  {p.solved_source === 'PLATFORM_ATTEMPT' ? 'Solved (Platform)' : 'Solved (LeetCode)'}
                                </span>
                              ) : (
                                <button
                                  onClick={() => openFeedbackModal('solve', p.problem_id, p.title)}
                                  style={{ background: '#4f46e5', color: '#fff', border: 'none', padding: '0.35rem 0.7rem', borderRadius: '0.4rem', fontSize: '0.78rem', fontWeight: 600, cursor: 'pointer' }}
                                >
                                  Log Attempt
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '1rem' }}>
                      <button
                        disabled={problemPageOffset === 0}
                        onClick={() => setProblemPageOffset(Math.max(0, problemPageOffset - 20))}
                        style={{ background: styles.subCardBg, border: `1px solid ${styles.cardBorder}`, color: styles.textPrimary, padding: '0.45rem 0.9rem', borderRadius: '0.5rem', cursor: 'pointer', opacity: problemPageOffset === 0 ? 0.4 : 1 }}
                      >
                        Previous
                      </button>
                      <span style={{ fontSize: '0.82rem', color: styles.textSecondary }}>
                        Showing {problemsTotal === 0 ? 0 : problemPageOffset + 1}–{Math.min(problemsTotal, problemPageOffset + 20)} of {problemsTotal}
                      </span>
                      <button
                        disabled={problemPageOffset + 20 >= problemsTotal}
                        onClick={() => setProblemPageOffset(problemPageOffset + 20)}
                        style={{ background: styles.subCardBg, border: `1px solid ${styles.cardBorder}`, color: styles.textPrimary, padding: '0.45rem 0.9rem', borderRadius: '0.5rem', cursor: 'pointer', opacity: problemPageOffset + 20 >= problemsTotal ? 0.4 : 1 }}
                      >
                        Next
                      </button>
                    </div>
                  </motion.div>
                )}

                {/* SECTION C: AI MOCK INTERVIEW WORKSTATION */}
                {activeSection === 'interview' && (
                  <motion.div
                    key="interview"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    style={{ display: 'flex', flexDirection: 'column', gap: '1rem', height: 'calc(100vh - 150px)' }}
                  >
                    <div style={{ padding: '0.85rem 1.25rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: styles.cardBg, border: `1px solid ${styles.cardBorder}`, borderRadius: '0.75rem', flexWrap: 'wrap', gap: '0.75rem' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
                        <h3 style={{ fontSize: '1.05rem', margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem', color: styles.textPrimary }}>
                          <MessageSquare color="#8b5cf6" size={20} /> AI Interview Studio
                        </h3>

                        {interview && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                            <span style={{ fontSize: '0.78rem', padding: '0.28rem 0.65rem', borderRadius: '0.5rem', background: interviewPhase === 'PSEUDOCODE' ? '#f59e0b' : '#3b82f6', color: '#fff', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                              <Clock size={13} />
                              {interviewPhase === 'PSEUDOCODE' ? 'Phase 1: Pseudocode' : 'Phase 2: Live Coding'} — {formatTimer(phaseTimeRemaining)}
                            </span>
                            {activeProblem && (
                              <span style={{ fontSize: '0.8rem', padding: '0.28rem 0.65rem', borderRadius: '0.5rem', background: styles.subCardBg, border: `1px solid ${styles.cardBorder}`, fontWeight: 600 }}>
                                #{activeProblem.frontend_question_id} {activeProblem.title} ({activeProblem.difficulty})
                              </span>
                            )}
                            {interviewPhase === 'PSEUDOCODE' && (
                              <button
                                onClick={() => {
                                  setInterviewPhase('CODING');
                                  setPhaseTimeRemaining(Math.max(600, ((interview.time_limit_minutes || 45) - 10) * 60));
                                }}
                                style={{ background: styles.subCardBg, border: `1px solid ${styles.cardBorder}`, color: styles.textPrimary, padding: '0.28rem 0.65rem', borderRadius: '0.5rem', fontSize: '0.78rem', cursor: 'pointer', fontWeight: 600 }}
                              >
                                Move to Coding IDE →
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center', flexWrap: 'wrap' }}>
                        {!interview && (
                          <>
                            <select value={interviewType} onChange={(e) => setInterviewType(e.target.value)} style={{ background: styles.inputBg, border: `1px solid ${styles.cardBorder}`, color: styles.textPrimary, padding: '0.4rem 0.65rem', borderRadius: '0.5rem', fontSize: '0.82rem' }}>
                              <option value="DSA">DSA</option>
                              <option value="Algorithms">Algorithms</option>
                            </select>
                            <select value={interviewDiff} onChange={(e) => setInterviewDiff(e.target.value)} style={{ background: styles.inputBg, border: `1px solid ${styles.cardBorder}`, color: styles.textPrimary, padding: '0.4rem 0.65rem', borderRadius: '0.5rem', fontSize: '0.82rem' }}>
                              <option value="Easy">Easy</option>
                              <option value="Medium">Medium</option>
                              <option value="Hard">Hard</option>
                            </select>
                          </>
                        )}
                        <select
                          value={preferredLanguage}
                          onChange={(e) => {
                            const nextLang = e.target.value;
                            setPreferredLanguage(nextLang);
                            if (!interview) setCode(DEFAULT_STARTER_CODE[nextLang] || DEFAULT_STARTER_CODE.Java);
                          }}
                          style={{ background: styles.inputBg, border: `1px solid ${styles.cardBorder}`, color: styles.textPrimary, padding: '0.4rem 0.7rem', borderRadius: '0.5rem', fontSize: '0.82rem' }}
                        >
                          <option value="Java">Java</option>
                          <option value="Python">Python</option>
                          <option value="C++">C++</option>
                          <option value="JavaScript">JavaScript</option>
                        </select>

                        {!interview ? (
                          <button
                            onClick={startMockInterview}
                            disabled={startingInterview}
                            style={{ padding: '0.45rem 1rem', background: '#4f46e5', color: '#fff', border: 'none', fontWeight: 600, borderRadius: '0.5rem', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.4rem' }}
                          >
                            <Play size={14} /> {startingInterview ? 'Starting...' : 'Start AI Interview'}
                          </button>
                        ) : (
                          <button
                            style={{ background: '#ef4444', color: '#fff', border: 'none', padding: '0.45rem 1rem', fontWeight: 600, borderRadius: '0.5rem', cursor: 'pointer' }}
                            onClick={finishMockInterview}
                            disabled={interviewEvaluating}
                          >
                            {interviewEvaluating ? 'Evaluating...' : 'Submit & Finish'}
                          </button>
                        )}
                      </div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '300px 1fr 390px', gap: '1rem', flex: 1, minHeight: 0 }}>
                      {/* Left: Cam & Pseudocode */}
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem', minHeight: 0 }}>
                        <div style={{ background: styles.cardBg, border: `1px solid ${styles.cardBorder}`, borderRadius: '0.75rem', overflow: 'hidden' }}>
                          <div style={{ position: 'relative', width: '100%', height: '150px', background: '#000', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                            <video ref={videoRef} autoPlay playsInline muted style={{ width: '100%', height: '100%', objectFit: 'cover', display: isVideoOn ? 'block' : 'none' }} />
                            {!isVideoOn && <VideoOff size={28} color="#64748b" />}
                            <div style={{ position: 'absolute', bottom: '0.5rem', left: '0.5rem', right: '0.5rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                              <span style={{ fontSize: '0.72rem', background: 'rgba(0,0,0,0.65)', color: '#fff', padding: '0.2rem 0.5rem', borderRadius: '0.25rem' }}>
                                {isVideoOn ? 'Camera Active' : 'Camera Off'}
                              </span>
                              <div style={{ display: 'flex', gap: '0.3rem' }}>
                                <button onClick={() => setIsVideoOn(!isVideoOn)} style={{ background: isVideoOn ? 'rgba(16, 185, 129, 0.85)' : 'rgba(100, 116, 139, 0.85)', border: 'none', color: '#fff', padding: '0.3rem', borderRadius: '0.25rem', cursor: 'pointer' }}>
                                  {isVideoOn ? <Video size={14} /> : <VideoOff size={14} />}
                                </button>
                                <button onClick={() => setIsMicOn(!isMicOn)} style={{ background: isMicOn ? 'rgba(16, 185, 129, 0.85)' : 'rgba(100, 116, 139, 0.85)', border: 'none', color: '#fff', padding: '0.3rem', borderRadius: '0.25rem', cursor: 'pointer' }}>
                                  {isMicOn ? <Mic size={14} /> : <MicOff size={14} />}
                                </button>
                              </div>
                            </div>
                          </div>
                          <div style={{ padding: '0.55rem 0.8rem', background: styles.subCardBg, display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.74rem', color: styles.textSecondary }}>
                            <span style={{ width: 8, height: 8, borderRadius: '50%', background: isWsConnected ? '#10b981' : '#64748b' }} />
                            {isWsConnected ? 'Socratic WebSocket Connected' : 'WebSocket Standby'}
                          </div>
                        </div>

                        <div style={{ flex: 1, background: styles.cardBg, border: `1px solid ${styles.cardBorder}`, borderRadius: '0.75rem', display: 'flex', flexDirection: 'column', padding: '0.85rem', minHeight: 0 }}>
                          <span style={{ fontSize: '0.83rem', fontWeight: 700, marginBottom: '0.45rem', color: styles.textPrimary, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                            <FileText size={15} color="#f59e0b" /> Phase 1: Pseudocode
                          </span>
                          <textarea
                            value={pseudocode}
                            onChange={(e) => setPseudocode(e.target.value)}
                            placeholder="Draft your algorithm logic here..."
                            style={{ flex: 1, width: '100%', boxSizing: 'border-box', background: styles.inputBg, border: `1px solid ${styles.cardBorder}`, color: styles.textPrimary, borderRadius: '0.5rem', padding: '0.7rem', fontSize: '0.83rem', fontFamily: 'monospace', resize: 'none', outline: 'none' }}
                          />
                        </div>
                      </div>

                      {/* Middle: Monaco Code Editor */}
                      <div style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden', background: styles.cardBg, border: `1px solid ${styles.cardBorder}`, borderRadius: '0.75rem' }}>
                        <div style={{ background: styles.subCardBg, padding: '0.6rem 1rem', borderBottom: `1px solid ${styles.cardBorder}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span style={{ fontSize: '0.84rem', color: styles.textSecondary, display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 600 }}>
                            <Code size={16} color="#3b82f6" /> Code Editor ({preferredLanguage})
                          </span>
                          {activeProblem && (
                            <a href={`https://leetcode.com/problems/${activeProblem.title_slug}/`} target="_blank" rel="noreferrer" style={{ fontSize: '0.78rem', color: '#818cf8', textDecoration: 'none' }}>
                              Problem Prompt ↗
                            </a>
                          )}
                        </div>
                        <div style={{ flex: 1, position: 'relative' }}>
                          <Editor
                            height="100%"
                            theme={isDark ? 'vs-dark' : 'light'}
                            language={getMonacoLang(preferredLanguage)}
                            value={code}
                            onChange={(val) => setCode(val || '')}
                            options={{
                              fontSize: 14,
                              minimap: { enabled: false },
                              scrollBeyondLastLine: false,
                              automaticLayout: true,
                              tabSize: 4,
                            }}
                          />
                        </div>
                      </div>

                      {/* Right: Socratic Dialogue Stream */}
                      <div style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden', background: styles.cardBg, border: `1px solid ${styles.cardBorder}`, borderRadius: '0.75rem' }}>
                        <div style={{ background: styles.subCardBg, padding: '0.55rem 0.9rem', borderBottom: `1px solid ${styles.cardBorder}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem' }}>
                          <span style={{ fontSize: '0.83rem', color: styles.textSecondary, display: 'flex', alignItems: 'center', gap: '0.35rem', fontWeight: 600 }}>
                            <Sparkles size={15} color="#8b5cf6" /> Socratic Stream
                          </span>
                          {interview && (
                            <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center' }}>
                              <select
                                value={selectedHintLevel}
                                onChange={(e) => setSelectedHintLevel(e.target.value)}
                                style={{ background: styles.inputBg, border: `1px solid ${styles.cardBorder}`, color: styles.textPrimary, fontSize: '0.72rem', padding: '0.2rem 0.35rem', borderRadius: '0.3rem' }}
                              >
                                <option value="CLARIFICATION">Clarify</option>
                                <option value="SMALL_NUDGE">Nudge</option>
                                <option value="APPROACH_OUTLINE">Outline</option>
                              </select>
                              <button
                                onClick={() => sendChatMessage(selectedHintLevel)}
                                style={{ background: 'rgba(139, 92, 246, 0.16)', border: '1px solid rgba(139, 92, 246, 0.4)', color: '#c084fc', padding: '0.2rem 0.55rem', borderRadius: '0.35rem', fontSize: '0.74rem', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.25rem', fontWeight: 600 }}
                              >
                                <HelpCircle size={12} /> Hint
                              </button>
                            </div>
                          )}
                        </div>

                        <div style={{ flex: 1, padding: '1rem', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.75rem', background: styles.bg }}>
                          {chatMessages.length === 0 ? (
                            <div style={{ textAlign: 'center', color: styles.textSecondary, marginTop: '4rem', fontSize: '0.88rem' }}>
                              Select difficulty and click <strong>Start AI Interview</strong> to begin a topic-targeted Socratic session.
                            </div>
                          ) : (
                            chatMessages.map((msg, idx) => (
                              <div
                                key={idx}
                                style={{
                                  alignSelf: msg.speaker === 'SYSTEM_AI' ? 'flex-start' : 'flex-end',
                                  maxWidth: '90%',
                                  background: msg.speaker === 'SYSTEM_AI' ? styles.subCardBg : '#4f46e5',
                                  color: msg.speaker === 'SYSTEM_AI' ? styles.textPrimary : '#ffffff',
                                  borderRadius: '0.65rem',
                                  padding: '0.7rem 0.95rem',
                                  border: msg.speaker === 'SYSTEM_AI' ? `1px solid ${styles.cardBorder}` : 'none',
                                }}
                              >
                                <div style={{ fontSize: '0.68rem', opacity: 0.75, marginBottom: '0.25rem', display: 'flex', justifyContent: 'space-between', gap: '1rem', fontWeight: 600 }}>
                                  <span>{msg.speaker === 'SYSTEM_AI' ? 'AI Interviewer' : user?.username}</span>
                                  <span>{msg.timestamp}</span>
                                </div>
                                <p style={{ margin: 0, fontSize: '0.86rem', lineHeight: '1.45', whiteSpace: 'pre-wrap' }}>{msg.message_text}</p>
                              </div>
                            ))
                          )}
                          <div ref={chatEndRef} />
                        </div>

                        <div style={{ padding: '0.7rem', background: styles.subCardBg, borderTop: `1px solid ${styles.cardBorder}`, display: 'flex', gap: '0.5rem' }}>
                          <input
                            type="text"
                            disabled={!interview}
                            value={userInput}
                            onChange={(e) => setUserInput(e.target.value)}
                            onKeyDown={(e) => e.key === 'Enter' && sendChatMessage(null)}
                            placeholder={interview ? 'Explain approach, complexity, or edge cases...' : 'Start session to connect...'}
                            style={{ flex: 1, background: styles.inputBg, border: `1px solid ${styles.cardBorder}`, color: styles.textPrimary, borderRadius: '0.5rem', padding: '0.55rem 0.75rem', fontSize: '0.84rem', outline: 'none' }}
                          />
                          <button
                            disabled={!interview}
                            onClick={() => sendChatMessage(null)}
                            style={{ padding: '0.55rem 0.9rem', background: '#4f46e5', color: '#fff', border: 'none', borderRadius: '0.5rem', cursor: 'pointer' }}
                          >
                            <Send size={15} />
                          </button>
                        </div>
                      </div>
                    </div>
                  </motion.div>
                )}

                {/* SECTION D: ANALYTICS */}
                {activeSection === 'analytics' && (
                  <motion.div
                    key="analytics"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}
                  >
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '1rem' }}>
                      {[
                        { label: 'PLATFORM ACCURACY', val: analytics ? `${Math.round((analytics.overall_accuracy || 0) * 100)}%` : '—', color: '#10b981' },
                        { label: 'TOTAL ATTEMPTS', val: analytics?.total_attempts ?? 0, color: '#3b82f6' },
                        { label: 'AVG BANDIT REWARD', val: analytics?.average_reward ?? 0, color: '#8b5cf6' },
                        { label: 'AVG SOLVE TIME', val: `${analytics?.average_time_minutes ?? 0}m`, color: '#f59e0b' },
                        { label: 'AVG INTERVIEW', val: analytics?.completed_interviews_count ? `${Math.round((analytics.average_interview_score || 0) * 100)}%` : '—', color: '#ec4899' },
                      ].map((kpi) => (
                        <div key={kpi.label} style={{ background: styles.cardBg, border: `1px solid ${styles.cardBorder}`, padding: '1rem', borderRadius: '0.85rem', textAlign: 'center' }}>
                          <span style={{ fontSize: '0.72rem', color: styles.textSecondary, fontWeight: 700 }}>{kpi.label}</span>
                          <div style={{ fontSize: '1.7rem', fontWeight: 800, color: kpi.color, marginTop: '0.2rem' }}>{kpi.val}</div>
                        </div>
                      ))}
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(380px, 1fr))', gap: '1.5rem' }}>
                      <div style={{ background: styles.cardBg, border: `1px solid ${styles.cardBorder}`, padding: '1.5rem', borderRadius: '1rem' }}>
                        <h3 style={{ fontSize: '1.1rem', marginTop: 0, marginBottom: '1rem', color: styles.textPrimary }}>Topic Mastery Scores</h3>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.6rem' }}>
                          {Object.entries(analytics?.skills || {}).map(([topic, score]) => (
                            <div key={topic} style={{ padding: '0.65rem 0.85rem', background: styles.subCardBg, border: `1px solid ${styles.cardBorder}`, borderRadius: '0.5rem', fontSize: '0.83rem' }}>
                              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                                <span style={{ color: styles.textSecondary }}>{topic}</span>
                                <strong style={{ color: score >= 0.7 ? '#10b981' : score >= 0.5 ? '#f59e0b' : '#ef4444' }}>{Math.round(score * 100)}%</strong>
                              </div>
                              <div style={{ width: '100%', background: isDark ? '#1e293b' : '#cbd5e1', height: '5px', borderRadius: '3px', marginTop: '0.35rem', overflow: 'hidden' }}>
                                <div style={{ width: `${Math.min(100, Math.round(score * 100))}%`, background: score >= 0.7 ? '#10b981' : score >= 0.5 ? '#f59e0b' : '#ef4444', height: '100%' }} />
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>

                      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                        <div style={{ background: styles.cardBg, border: `1px solid ${styles.cardBorder}`, padding: '1.5rem', borderRadius: '1rem' }}>
                          <h3 style={{ fontSize: '1.1rem', marginTop: 0, marginBottom: '0.75rem', color: styles.textPrimary }}>Competency Radar (0–100)</h3>
                          <div style={{ width: '100%', height: '270px' }}>
                            <ResponsiveContainer width="100%" height="100%">
                              <RadarChart
                                data={(analytics?.radar_data || []).map((d) => ({
                                  ...d,
                                  score: d.score <= 1 ? Math.round(d.score * 100) : d.score,
                                }))}
                              >
                                <PolarGrid stroke={isDark ? '#334155' : '#cbd5e1'} />
                                <PolarAngleAxis dataKey="topic" stroke={styles.textSecondary} tick={{ fill: styles.textSecondary, fontSize: 11 }} />
                                <PolarRadiusAxis domain={[0, 100]} tick={false} axisLine={false} />
                                <Radar name="Competency" dataKey="score" stroke="#8b5cf6" fill="#8b5cf6" fillOpacity={0.4} />
                                <Tooltip />
                              </RadarChart>
                            </ResponsiveContainer>
                          </div>
                        </div>

                        <div style={{ background: styles.cardBg, border: `1px solid ${styles.cardBorder}`, padding: '1.25rem', borderRadius: '1rem' }}>
                          <h4 style={{ margin: '0 0 0.75rem', fontSize: '0.95rem', color: styles.textPrimary }}>Accuracy by Difficulty (On-Platform)</h4>
                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.65rem' }}>
                            {['Easy', 'Medium', 'Hard'].map((d) => {
                              const st = analytics?.accuracy_by_difficulty?.[d] || { attempts: 0, correct: 0, accuracy: 0 };
                              return (
                                <div key={d} style={{ background: styles.subCardBg, padding: '0.75rem', borderRadius: '0.5rem', textAlign: 'center', border: `1px solid ${styles.cardBorder}` }}>
                                  <div style={{ fontSize: '0.75rem', fontWeight: 700, color: getDiffColor(d).text }}>{d}</div>
                                  <div style={{ fontSize: '1.25rem', fontWeight: 800, marginTop: '0.15rem' }}>{st.attempts ? `${Math.round(st.accuracy * 100)}%` : '—'}</div>
                                  <div style={{ fontSize: '0.72rem', color: styles.textSecondary }}>{st.correct}/{st.attempts} solved</div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Recent Attempts & Mock Interview History */}
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(380px, 1fr))', gap: '1.5rem' }}>
                      <div style={{ background: styles.cardBg, border: `1px solid ${styles.cardBorder}`, padding: '1.25rem', borderRadius: '1rem' }}>
                        <h3 style={{ fontSize: '1rem', marginTop: 0, marginBottom: '0.85rem', color: styles.textPrimary }}>Recent Problem Attempts</h3>
                        {(analytics?.recent_attempts || []).length === 0 ? (
                          <p style={{ color: styles.textSecondary, fontSize: '0.85rem' }}>No platform attempts logged yet.</p>
                        ) : (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                            {analytics.recent_attempts.slice(0, 8).map((a) => (
                              <div key={a.attempt_id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.6rem 0.8rem', background: styles.subCardBg, borderRadius: '0.5rem', fontSize: '0.83rem' }}>
                                <span>
                                  <strong>#{a.problem_id} {a.title}</strong> · <span style={{ color: getDiffColor(a.difficulty).text }}>{a.difficulty}</span>
                                </span>
                                <span style={{ color: a.success ? '#10b981' : '#ef4444', fontWeight: 700 }}>
                                  {a.success ? 'Solved' : 'Failed'} ({Math.round((a.time_spent_seconds || 0) / 60)}m · R:{a.computed_reward ?? '—'})
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      <div style={{ background: styles.cardBg, border: `1px solid ${styles.cardBorder}`, padding: '1.25rem', borderRadius: '1rem' }}>
                        <h3 style={{ fontSize: '1rem', marginTop: 0, marginBottom: '0.85rem', color: styles.textPrimary }}>Mock Interview History</h3>
                        {interviewHistory.length === 0 ? (
                          <p style={{ color: styles.textSecondary, fontSize: '0.85rem' }}>No mock interviews completed yet.</p>
                        ) : (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                            {interviewHistory.slice(0, 8).map((m) => (
                              <div key={m.interview_id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.6rem 0.8rem', background: styles.subCardBg, borderRadius: '0.5rem', fontSize: '0.83rem' }}>
                                <div>
                                  <strong>{m.problems?.[0]?.title || m.interview_type}</strong>
                                  <div style={{ fontSize: '0.74rem', color: styles.textSecondary }}>
                                    {(m.target_topics || []).join(', ')} · {m.status}
                                  </div>
                                </div>
                                <strong style={{ color: m.overall_performance_index >= 0.7 ? '#10b981' : '#f59e0b' }}>
                                  {m.overall_performance_index != null ? `${Math.round(m.overall_performance_index * 100)}/100` : m.status}
                                </strong>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </motion.div>
                )}

                {/* SECTION E: ROADMAP */}
                {activeSection === 'roadmap' && (
                  <motion.div
                    key="roadmap"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}
                  >
                    <div style={{ background: styles.cardBg, border: `1px solid ${styles.cardBorder}`, padding: '1.5rem', borderRadius: '1rem' }}>
                      <h3 style={{ fontSize: '1.2rem', color: styles.textPrimary, marginTop: 0, marginBottom: '1.25rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <Briefcase color="#10b981" size={22} /> Target Company Readiness Index
                      </h3>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem' }}>
                        {(roadmap?.target_companies || []).map((c) => (
                          <div key={c.company} style={{ background: styles.subCardBg, border: `1px solid ${styles.cardBorder}`, borderRadius: '0.75rem', padding: '1.25rem' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                              <h4 style={{ fontSize: '1.05rem', color: styles.textPrimary, margin: 0 }}>{c.company}</h4>
                              <span style={{ fontSize: '1.45rem', fontWeight: 800, color: c.readiness_percentage >= 70 ? '#10b981' : '#f59e0b' }}>
                                {c.readiness_percentage}%
                              </span>
                            </div>
                            <div style={{ width: '100%', background: isDark ? '#1e293b' : '#cbd5e1', height: '6px', borderRadius: '3px', overflow: 'hidden', margin: '0.65rem 0' }}>
                              <div style={{ width: `${c.readiness_percentage}%`, background: c.readiness_percentage >= 70 ? '#10b981' : '#f59e0b', height: '100%' }} />
                            </div>
                            <p style={{ fontSize: '0.78rem', color: styles.textSecondary, margin: '0.4rem 0' }}>{c.description}</p>
                            {c.topic_mastery_percentage != null && (
                              <div style={{ fontSize: '0.74rem', color: styles.textSecondary, marginTop: '0.3rem' }}>
                                Aligned Topic Mastery: <strong style={{ color: styles.textPrimary }}>{c.topic_mastery_percentage}%</strong>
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

                    <div style={{ background: styles.cardBg, border: `1px solid ${styles.cardBorder}`, padding: '1.5rem', borderRadius: '1rem' }}>
                      <h3 style={{ fontSize: '1.15rem', marginTop: 0, marginBottom: '1rem', color: styles.textPrimary }}>Priority Skill Gaps & Practice Plan</h3>
                      {(roadmap?.skill_gap || []).length === 0 ? (
                        <p style={{ color: '#10b981', margin: 0 }}>All tracked topics are above 75% mastery!</p>
                      ) : (
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '1rem' }}>
                          {roadmap.skill_gap.map((gap) => (
                            <div key={gap.topic} style={{ background: styles.subCardBg, border: `1px solid ${styles.cardBorder}`, borderRadius: '0.75rem', padding: '1.1rem' }}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <strong>{gap.topic}</strong>
                                <span style={{ color: '#f59e0b', fontWeight: 700, fontSize: '0.85rem' }}>
                                  {Math.round(gap.current_mastery * 100)}% → {Math.round(gap.target_mastery * 100)}%
                                </span>
                              </div>
                              <div style={{ width: '100%', background: isDark ? '#1e293b' : '#cbd5e1', height: '5px', borderRadius: '3px', margin: '0.5rem 0 0.75rem', overflow: 'hidden' }}>
                                <div style={{ width: `${Math.round(gap.current_mastery * 100)}%`, background: '#f59e0b', height: '100%' }} />
                              </div>
                              <div style={{ fontSize: '0.75rem', color: styles.textSecondary, marginBottom: '0.4rem' }}>
                                Recommended {gap.recommended_difficulty} Practice:
                              </div>
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                                {(gap.practice_problems || []).map((pp) => (
                                  <a
                                    key={pp.problem_id}
                                    href={`https://leetcode.com/problems/${pp.title_slug}/`}
                                    target="_blank"
                                    rel="noreferrer"
                                    style={{ fontSize: '0.8rem', color: '#818cf8', textDecoration: 'none', display: 'flex', justifyContent: 'space-between' }}
                                  >
                                    <span>#{pp.problem_id} {pp.title}</span>
                                    <span style={{ color: getDiffColor(pp.difficulty).text }}>{pp.difficulty}</span>
                                  </a>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </motion.div>
                )}

                {/* SECTION F: SETTINGS */}
                {activeSection === 'settings' && (
                  <motion.div
                    key="settings"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    style={{ maxWidth: '640px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '1.5rem' }}
                  >
                    <form onSubmit={handleSaveSettings} style={{ background: styles.cardBg, border: `1px solid ${styles.cardBorder}`, padding: '2rem', borderRadius: '1rem' }}>
                      <h3 style={{ fontSize: '1.2rem', color: styles.textPrimary, marginTop: 0, marginBottom: '1.25rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <Settings color="#8b5cf6" size={22} /> Account Settings
                      </h3>

                      {settingsMsg.text && (
                        <div style={{ padding: '0.75rem', borderRadius: '0.5rem', marginBottom: '1rem', fontSize: '0.85rem', background: settingsMsg.type === 'error' ? 'rgba(239,68,68,0.15)' : 'rgba(16,185,129,0.15)', color: settingsMsg.type === 'error' ? '#ef4444' : '#10b981' }}>
                          {settingsMsg.text}
                        </div>
                      )}

                      <div style={{ marginBottom: '1rem' }}>
                        <label style={{ display: 'block', fontSize: '0.75rem', color: styles.textSecondary, marginBottom: '0.4rem', fontWeight: 700 }}>LEETCODE HANDLE</label>
                        <input
                          type="text"
                          value={leetcodeHandle}
                          onChange={(e) => setLeetcodeHandle(e.target.value)}
                          style={{ width: '100%', boxSizing: 'border-box', background: styles.inputBg, border: `1px solid ${styles.cardBorder}`, color: styles.textPrimary, padding: '0.75rem', borderRadius: '0.5rem', outline: 'none' }}
                        />
                      </div>

                      <div style={{ marginBottom: '1.25rem' }}>
                        <label style={{ display: 'block', fontSize: '0.75rem', color: styles.textSecondary, marginBottom: '0.4rem', fontWeight: 700 }}>PREFERRED LANGUAGE</label>
                        <select
                          value={preferredLanguage}
                          onChange={(e) => setPreferredLanguage(e.target.value)}
                          style={{ width: '100%', background: styles.inputBg, border: `1px solid ${styles.cardBorder}`, color: styles.textPrimary, padding: '0.75rem', borderRadius: '0.5rem' }}
                        >
                          <option value="Java">Java</option>
                          <option value="Python">Python</option>
                          <option value="C++">C++</option>
                          <option value="JavaScript">JavaScript</option>
                        </select>
                      </div>

                      <button type="submit" disabled={syncing} style={{ background: '#4f46e5', color: '#fff', border: 'none', width: '100%', padding: '0.8rem', borderRadius: '0.5rem', fontWeight: 700, cursor: 'pointer' }}>
                        {syncing ? 'Saving & Syncing...' : 'Save Preferences'}
                      </button>
                    </form>

                    <form onSubmit={handleFullSessionSync} style={{ background: styles.cardBg, border: `1px solid ${styles.cardBorder}`, padding: '1.75rem', borderRadius: '1rem' }}>
                      <h4 style={{ margin: '0 0 0.5rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <RefreshCw size={18} color="#3b82f6" /> Sync All 600+ Solved Problems (LEETCODE_SESSION)
                      </h4>
                      <p style={{ fontSize: '0.82rem', color: styles.textSecondary, margin: '0 0 0.85rem', lineHeight: '1.45' }}>
                        LeetCode&apos;s public API hides your older individual solved problems. Paste your browser&apos;s <code>LEETCODE_SESSION</code> cookie (used once, never stored) to sync all solved problems into your Problem Catalog &amp; Recommendation filter.
                      </p>
                      <input
                        type="password"
                        value={lcSessionCookie}
                        onChange={(e) => setLcSessionCookie(e.target.value)}
                        placeholder="Paste LEETCODE_SESSION cookie value..."
                        style={{ width: '100%', boxSizing: 'border-box', background: styles.inputBg, border: `1px solid ${styles.cardBorder}`, color: styles.textPrimary, padding: '0.7rem', borderRadius: '0.5rem', marginBottom: '0.85rem', fontFamily: 'monospace', fontSize: '0.84rem' }}
                      />
                      <button type="submit" disabled={fullSyncing} style={{ background: '#3b82f6', color: '#fff', border: 'none', padding: '0.65rem 1.2rem', borderRadius: '0.5rem', fontWeight: 600, cursor: 'pointer' }}>
                        {fullSyncing ? 'Syncing All Solved Problems...' : 'Sync Full Solved History'}
                      </button>
                    </form>

                    <form onSubmit={handleImportSolved} style={{ background: styles.cardBg, border: `1px solid ${styles.cardBorder}`, padding: '1.75rem', borderRadius: '1rem' }}>
                      <h4 style={{ margin: '0 0 0.5rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <Upload size={18} color="#10b981" /> Import Solved Problem IDs / Slugs
                      </h4>
                      <p style={{ fontSize: '0.82rem', color: styles.textSecondary, margin: '0 0 0.85rem' }}>
                        If your older LeetCode submissions aren&apos;t in LeetCode&apos;s public 20-item feed, paste comma-separated problem IDs or slugs (e.g., <code>1, 15, two-sum, 200</code>) to exclude them from recommendations.
                      </p>
                      <textarea
                        rows={3}
                        value={importText}
                        onChange={(e) => setImportText(e.target.value)}
                        placeholder="1, 2, 15, 200, longest-increasing-subsequence"
                        style={{ width: '100%', boxSizing: 'border-box', background: styles.inputBg, border: `1px solid ${styles.cardBorder}`, color: styles.textPrimary, padding: '0.7rem', borderRadius: '0.5rem', marginBottom: '0.85rem', fontFamily: 'monospace', fontSize: '0.84rem' }}
                      />
                      <button type="submit" disabled={importingSolved} style={{ background: '#10b981', color: '#fff', border: 'none', padding: '0.65rem 1.2rem', borderRadius: '0.5rem', fontWeight: 600, cursor: 'pointer' }}>
                        {importingSolved ? 'Importing...' : 'Import Solved Problems'}
                      </button>
                    </form>

                    {syncAudit && (
                      <div style={{ background: styles.cardBg, border: `1px solid ${styles.cardBorder}`, padding: '1.5rem', borderRadius: '1rem', fontSize: '0.84rem' }}>
                        <h4 style={{ margin: '0 0 0.75rem' }}>Sync & Catalog Audit</h4>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem', color: styles.textSecondary }}>
                          <span>Catalog Problems: <strong style={{ color: styles.textPrimary }}>{syncAudit.total_catalog_problems}</strong></span>
                          <span>LeetCode Solved: <strong style={{ color: styles.textPrimary }}>{syncAudit.leetcode_reported_total_solved}</strong></span>
                          <span>Platform Tracked Solved: <strong style={{ color: styles.textPrimary }}>{syncAudit.platform_tracked_solved}</strong></span>
                          <span>Candidate Pool: <strong style={{ color: '#10b981' }}>{syncAudit.final_recommendation_candidate_count}</strong></span>
                        </div>
                      </div>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </main>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ATTEMPT FEEDBACK MODAL */}
      {showAttemptModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.8)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100, padding: '1.5rem' }}>
          <div style={{ maxWidth: '430px', width: '100%', padding: '1.75rem', background: styles.cardBg, border: `1px solid ${styles.cardBorder}`, borderRadius: '1rem', boxShadow: styles.glow }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
              <h3 style={{ margin: 0, fontSize: '1.1rem' }}>
                {pendingAction === 'mark_failed' ? 'Record Failed Attempt' : 'Record Solved Attempt'}
              </h3>
              <button style={{ background: 'none', border: 'none', color: styles.textSecondary, cursor: 'pointer' }} onClick={() => setShowAttemptModal(false)}>
                <X size={18} />
              </button>
            </div>
            <p style={{ fontSize: '0.85rem', color: styles.textSecondary, marginTop: 0 }}>
              #{pendingProblemId}. <strong>{pendingProblemTitle}</strong>
            </p>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '0.75rem', marginBottom: '1.25rem' }}>
              <div>
                <label style={{ fontSize: '0.72rem', color: styles.textSecondary, display: 'block', marginBottom: '0.3rem', fontWeight: 700 }}>MINUTES</label>
                <input
                  type="number"
                  min={1}
                  max={180}
                  value={timeSpentMinutes}
                  onChange={(e) => setTimeSpentMinutes(parseInt(e.target.value, 10) || 1)}
                  style={{ width: '100%', boxSizing: 'border-box', background: styles.inputBg, border: `1px solid ${styles.cardBorder}`, color: styles.textPrimary, padding: '0.55rem', borderRadius: '0.4rem' }}
                />
              </div>
              <div>
                <label style={{ fontSize: '0.72rem', color: styles.textSecondary, display: 'block', marginBottom: '0.3rem', fontWeight: 700 }}>SUBMISSIONS</label>
                <input
                  type="number"
                  min={1}
                  max={25}
                  value={submissionCount}
                  onChange={(e) => setSubmissionCount(parseInt(e.target.value, 10) || 1)}
                  style={{ width: '100%', boxSizing: 'border-box', background: styles.inputBg, border: `1px solid ${styles.cardBorder}`, color: styles.textPrimary, padding: '0.55rem', borderRadius: '0.4rem' }}
                />
              </div>
              <div>
                <label style={{ fontSize: '0.72rem', color: styles.textSecondary, display: 'block', marginBottom: '0.3rem', fontWeight: 700 }}>HINTS USED</label>
                <input
                  type="number"
                  min={0}
                  max={10}
                  value={hintsUsedCount}
                  onChange={(e) => setHintsUsedCount(parseInt(e.target.value, 10) || 0)}
                  style={{ width: '100%', boxSizing: 'border-box', background: styles.inputBg, border: `1px solid ${styles.cardBorder}`, color: styles.textPrimary, padding: '0.55rem', borderRadius: '0.4rem' }}
                />
              </div>
            </div>

            <button
              disabled={submittingFeedback}
              onClick={() => submitFeedback(pendingAction, timeSpentMinutes)}
              style={{ width: '100%', background: pendingAction === 'mark_failed' ? '#ef4444' : '#4f46e5', color: '#fff', border: 'none', padding: '0.75rem', borderRadius: '0.5rem', fontWeight: 700, cursor: 'pointer' }}
            >
              {submittingFeedback ? 'Updating Bandit...' : 'Submit Attempt & Update Model'}
            </button>
          </div>
        </div>
      )}

      {/* POST-INTERVIEW PERFORMANCE REPORT MODAL */}
      {evalReport && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100, padding: '2rem' }}>
          <motion.div
            initial={{ opacity: 0, scale: 0.94 }}
            animate={{ opacity: 1, scale: 1 }}
            style={{ maxWidth: '920px', width: '100%', maxHeight: '90vh', overflowY: 'auto', padding: '2rem', background: styles.cardBg, border: `1px solid ${styles.cardBorder}`, borderRadius: '1rem', boxShadow: styles.glow }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: `1px solid ${styles.cardBorder}`, paddingBottom: '1rem' }}>
              <h2 style={{ fontSize: '1.35rem', margin: 0, color: styles.textPrimary, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Award color="#10b981" size={24} /> Post-Interview Evaluation Report
              </h2>
              <button onClick={() => setShowScriptModal(true)} style={{ background: '#4f46e5', border: 'none', color: '#fff', padding: '0.5rem 1rem', borderRadius: '0.5rem', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 600 }}>
                <FileText size={16} /> View Transcript
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0.9rem', margin: '1.25rem 0' }}>
              <div style={{ background: styles.subCardBg, padding: '0.95rem', borderRadius: '0.75rem', border: `1px solid ${styles.cardBorder}`, textAlign: 'center' }}>
                <span style={{ fontSize: '0.72rem', color: styles.textSecondary, fontWeight: 700 }}>OVERALL INDEX</span>
                <h2 style={{ fontSize: '1.65rem', color: '#10b981', margin: '0.25rem 0 0' }}>{evalReport.overall_display}</h2>
              </div>
              <div style={{ background: styles.subCardBg, padding: '0.95rem', borderRadius: '0.75rem', border: `1px solid ${styles.cardBorder}`, textAlign: 'center' }}>
                <span style={{ fontSize: '0.72rem', color: styles.textSecondary, fontWeight: 700 }}>COMMUNICATION</span>
                <h2 style={{ fontSize: '1.65rem', color: '#3b82f6', margin: '0.25rem 0 0' }}>{evalReport.comm_display}</h2>
              </div>
              <div style={{ background: styles.subCardBg, padding: '0.95rem', borderRadius: '0.75rem', border: `1px solid ${styles.cardBorder}`, textAlign: 'center' }}>
                <span style={{ fontSize: '0.72rem', color: styles.textSecondary, fontWeight: 700 }}>CODE QUALITY</span>
                <h2 style={{ fontSize: '1.65rem', color: '#f59e0b', margin: '0.25rem 0 0' }}>{evalReport.code_display}</h2>
              </div>
              <div style={{ background: styles.subCardBg, padding: '0.95rem', borderRadius: '0.75rem', border: `1px solid ${styles.cardBorder}`, textAlign: 'center' }}>
                <span style={{ fontSize: '0.72rem', color: styles.textSecondary, fontWeight: 700 }}>EST. COMPLEXITY</span>
                <h2 style={{ fontSize: '1.25rem', color: '#8b5cf6', margin: '0.35rem 0 0' }}>{evalReport.time_complexity} / {evalReport.space_complexity}</h2>
              </div>
            </div>

            <div style={{ background: styles.subCardBg, padding: '1.2rem', borderRadius: '0.75rem', border: `1px solid ${styles.cardBorder}`, marginBottom: '1.25rem' }}>
              <h4 style={{ fontSize: '0.95rem', margin: '0 0 0.75rem', color: styles.textPrimary, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <BarChart2 size={17} color="#3b82f6" /> Estimated Complexity Scaling (N vs Operations)
              </h4>
              <div style={{ width: '100%', height: '200px' }}>
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={evalReport.complexity_graph_data || []}>
                    <CartesianGrid strokeDasharray="3 3" stroke={isDark ? '#334155' : '#e2e8f0'} />
                    <XAxis dataKey="n" stroke={styles.textSecondary} />
                    <YAxis stroke={styles.textSecondary} />
                    <Tooltip />
                    <Area type="monotone" dataKey="time" name="Time (ops)" stroke="#f59e0b" fill="#f59e0b" fillOpacity={0.2} />
                    <Area type="monotone" dataKey="space" name="Space (mem)" stroke="#8b5cf6" fill="#8b5cf6" fillOpacity={0.2} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div style={{ background: styles.subCardBg, padding: '1.2rem', borderRadius: '0.75rem', border: `1px solid ${styles.cardBorder}`, marginBottom: '1.25rem' }}>
              <h4 style={{ fontSize: '0.95rem', margin: '0 0 0.45rem', color: styles.textPrimary, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Cpu size={17} color="#10b981" /> Evaluation Summary
              </h4>
              <p style={{ fontSize: '0.88rem', color: styles.textSecondary, margin: 0 }}>
                {evalReport.evaluation_feedback} Elapsed: {evalReport.elapsed_minutes} min · Hints used: {evalReport.hints_used}.
              </p>
            </div>

            <button
              style={{ width: '100%', background: '#4f46e5', color: '#fff', border: 'none', padding: '0.75rem', borderRadius: '0.5rem', fontWeight: 700, cursor: 'pointer' }}
              onClick={() => { setEvalReport(null); setInterview(null); setActiveSection('analytics'); }}
            >
              Close & View Analytics
            </button>
          </motion.div>
        </div>
      )}

      {/* FULL SCRIPT TRANSCRIPT MODAL */}
      {showScriptModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 110, padding: '2rem' }}>
          <div style={{ maxWidth: '750px', width: '100%', maxHeight: '80vh', overflowY: 'auto', padding: '2rem', background: styles.cardBg, border: `1px solid ${styles.cardBorder}`, borderRadius: '1rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem', borderBottom: `1px solid ${styles.cardBorder}`, paddingBottom: '0.75rem' }}>
              <h3 style={{ fontSize: '1.15rem', margin: 0, color: styles.textPrimary }}>Full Interview Transcript</h3>
              <button style={{ background: 'none', border: 'none', color: styles.textSecondary, cursor: 'pointer' }} onClick={() => setShowScriptModal(false)}>
                <X size={20} />
              </button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              {chatMessages.map((msg, idx) => (
                <div key={idx} style={{ background: styles.subCardBg, padding: '0.9rem', borderRadius: '0.5rem', border: `1px solid ${styles.cardBorder}` }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.74rem', color: styles.textSecondary, fontWeight: 700, marginBottom: '0.3rem' }}>
                    <span>{msg.speaker === 'SYSTEM_AI' ? 'AI INTERVIEWER' : `CANDIDATE (${user?.username || 'User'})`}</span>
                    <span>{msg.timestamp}</span>
                  </div>
                  <p style={{ margin: 0, fontSize: '0.88rem', color: styles.textPrimary, lineHeight: '1.5', whiteSpace: 'pre-wrap' }}>{msg.message_text}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
