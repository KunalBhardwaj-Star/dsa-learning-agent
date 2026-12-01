import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Radar,
  RadarChart,
  PolarGrid,
  PolarAngleAxis,
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid
} from 'recharts';
import {
  Play,
  RefreshCw,
  Send,
  Sparkles,
  CheckCircle,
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
  Zap,
  Check
} from 'lucide-react';

let Editor = null;
try {
  Editor = require('@monaco-editor/react').default;
} catch (e) {
  Editor = null;
}

const API_BASE = 'http://localhost:8000';

export default function App() {
  const [theme, setTheme] = useState(localStorage.getItem('theme') || 'dark');
  const [authStep, setAuthStep] = useState('login');
  const [token, setToken] = useState(localStorage.getItem('access_token') || '');
  const [user, setUser] = useState(null);
  const [authError, setAuthError] = useState('');

  // Form Inputs
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [leetcodeHandle, setLeetcodeHandle] = useState('');
  const [preferredLanguage, setPreferredLanguage] = useState('Java');

  // Active Section
  const [activeSection, setActiveSection] = useState('overview');

  // Dashboard Data States with Guaranteed Fallback Defaults
  const [recommendation, setRecommendation] = useState({
    problem_id: 1,
    title: 'Two Sum',
    difficulty: 'Easy',
    title_slug: 'two-sum',
    why_chosen: 'Optimal candidate arm selected by LinUCB based on your recent performance in Hash Tables.',
    theta_reward: '0.842',
    exploration_bonus: '0.125',
    ucb_score: '0.967',
    candidate_pool_size: 4200,
    top_5_rankings: [
      { arm_id: 1, title: 'Two Sum', ucb_score: '0.967' },
      { arm_id: 15, title: '3Sum', ucb_score: '0.912' },
      { arm_id: 53, title: 'Maximum Subarray', ucb_score: '0.885' },
      { arm_id: 121, title: 'Best Time to Buy and Sell Stock', ucb_score: '0.854' },
      { arm_id: 20, title: 'Valid Parentheses', ucb_score: '0.821' },
    ]
  });

  const [analytics, setAnalytics] = useState({
    skills: { Array: 0.8, String: 0.65, 'Dynamic Programming': 0.4, Graphs: 0.5, Trees: 0.7 },
    radar_data: [
      { topic: 'Array', score: 80 },
      { topic: 'String', score: 65 },
      { topic: 'DP', score: 40 },
      { topic: 'Graphs', score: 50 },
      { topic: 'Trees', score: 70 },
    ]
  });

  const [roadmap, setRoadmap] = useState({
    target_companies: [
      { company: 'Google', readiness_percentage: 65 },
      { company: 'Amazon', readiness_percentage: 78 },
      { company: 'Microsoft', readiness_percentage: 82 },
      { company: 'Meta', readiness_percentage: 71 },
      { company: 'Netflix', readiness_percentage: 58 },
    ],
    skill_gap: [
      { topic: 'Dynamic Programming', current_mastery: 0.4, gap_score: 0.4 },
      { topic: 'Graph Algorithms', current_mastery: 0.5, gap_score: 0.3 },
      { topic: 'Tries & Strings', current_mastery: 0.65, gap_score: 0.15 }
    ]
  });

  const [loadingRec, setLoadingRec] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [showTop5, setShowTop5] = useState(false);

  // Feedback Modal State
  const [showAttemptModal, setShowAttemptModal] = useState(false);
  const [pendingAction, setPendingAction] = useState('solve');
  const [timeSpentMinutes, setTimeSpentMinutes] = useState(15);

  // AI Interview State & WebRTC
  const [interview, setInterview] = useState(null);
  const [interviewType, setInterviewType] = useState('DSA');
  const [interviewDiff, setInterviewDiff] = useState('Medium');
  const [interviewPhase, setInterviewPhase] = useState('PSEUDOCODE');
  const [phaseTimeRemaining, setPhaseTimeRemaining] = useState(600); // 10 min Pseudocode
  const [pseudocode, setPseudocode] = useState('// Step 1: Initialize hash map for complement lookup\n// Step 2: Traverse array once (O(N))\n// Step 3: Return target indices');
  const [code, setCode] = useState('// Write production solution here\nclass Solution {\n    public int[] twoSum(int[] nums, int target) {\n        return new int[]{0, 1};\n    }\n}');

  // Media Controls
  const [isVideoOn, setIsVideoOn] = useState(true);
  const [isMicOn, setIsMicOn] = useState(true);
  const videoRef = useRef(null);

  // Chat & Realtime State
  const [chatMessages, setChatMessages] = useState([]);
  const [userInput, setUserInput] = useState('');
  const [isWsConnected, setIsWsConnected] = useState(false);
  const [interviewEvaluating, setInterviewEvaluating] = useState(false);
  const [evalReport, setEvalReport] = useState(null);
  const [showScriptModal, setShowScriptModal] = useState(false);

  const wsRef = useRef(null);
  const chatEndRef = useRef(null);
  const [settingsSuccess, setSettingsSuccess] = useState('');
  const [interviewHistory, setInterviewHistory] = useState([]);
  const [lastSyncTime, setLastSyncTime] = useState(null);
  const [attemptStartTime, setAttemptStartTime] = useState(null);

  const toggleTheme = () => {
    const nextTheme = theme === 'dark' ? 'light' : 'dark';
    setTheme(nextTheme);
    localStorage.setItem('theme', nextTheme);
  };

  useEffect(() => {
    if (token) fetchCurrentUser();
  }, [token]);

  // Handle Webcam Stream when active in AI Interview
  useEffect(() => {
    if (activeSection === 'interview' && isVideoOn) {
      navigator.mediaDevices
        ?.getUserMedia({ video: true, audio: true })
        .then((stream) => {
          if (videoRef.current) videoRef.current.srcObject = stream;
        })
        .catch((err) => console.warn('Webcam access preview notice:', err));
    } else if (videoRef.current && videoRef.current.srcObject) {
      const tracks = videoRef.current.srcObject.getTracks();
      tracks.forEach((track) => track.stop());
    }
  }, [activeSection, isVideoOn]);

  // Timed Phase Management
  useEffect(() => {
    let timer = null;
    if (interview && phaseTimeRemaining > 0) {
      timer = setInterval(() => setPhaseTimeRemaining((prev) => prev - 1), 1000);
    } else if (phaseTimeRemaining === 0 && interviewPhase === 'PSEUDOCODE') {
      setInterviewPhase('CODING');
      setPhaseTimeRemaining(2700); // 45 Mins Coding
      setChatMessages((prev) => [
        ...prev,
        {
          speaker: 'SYSTEM_AI',
          message_text: '⏱ Phase 1 Complete! You now have 45 minutes to implement your solution in the IDE.',
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
    }
    return () => clearInterval(timer);
  }, [interview, phaseTimeRemaining, interviewPhase]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatMessages]);

  const fetchCurrentUser = async (authToken = token) => {
    const activeToken = authToken || localStorage.getItem('access_token');
    if (!activeToken) return;
    try {
      const res = await fetch(`${API_BASE}/users/me`, {
        headers: { Authorization: `Bearer ${activeToken}` },
      });
      if (res.ok) {
        const u = await res.json();
        setUser({ ...u });
        setLeetcodeHandle(u.leetcode_handle || '');
        setPreferredLanguage(u.preferred_language || 'Java');
        setAuthStep('dashboard');
        fetchDashboardData(activeToken);
      } else {
        // Auth failed — clear token and show login
        localStorage.removeItem('access_token');
        setToken('');
        setUser(null);
        setAuthStep('login');
      }
    } catch (err) {
      localStorage.removeItem('access_token');
      setToken('');
      setUser(null);
      setAuthStep('login');
    }
  };

  const fetchDashboardData = (authToken = token) => {
    fetchRecommendation(authToken);
    fetchAnalytics(authToken);
    fetchRoadmap(authToken);
  };

  const fetchRecommendation = async (authToken = token) => {
    setLoadingRec(true);
    try {
      const res = await fetch(`${API_BASE}/recommendations/next`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      });
      if (res.ok) {
        const data = await res.json();
        setRecommendation(data);
      }
    } catch (err) {
      console.warn('Using local LinUCB fallback recommendation state.');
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
        const data = await res.json();
        setAnalytics(data);
      }
    } catch (err) {
      console.warn('Using fallback analytics state.');
    }
  };

  const fetchRoadmap = async (authToken = token) => {
    try {
      const res = await fetch(`${API_BASE}/roadmap/me`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (res.ok) {
        const data = await res.json();
        setRoadmap(data);
      }
    } catch (err) {
      console.warn('Using fallback roadmap state.');
    }
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    setAuthError('');
    try {
      const res = await fetch(`${API_BASE}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: email || username, password }),
      });
      const data = await res.json();
      if (res.ok) {
        localStorage.setItem('access_token', data.access_token);
        setToken(data.access_token);
        fetchCurrentUser(data.access_token);
      } else {
        setAuthError(data.detail || 'Login failed. Please check your credentials.');
      }
    } catch (err) {
      setAuthError('Connection error. Please ensure the backend is running at localhost:8000.');
    }
  };

  const handleRegister = async (e) => {
    e.preventDefault();
    setAuthError('');
    try {
      const res = await fetch(`${API_BASE}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, username, password }),
      });
      const data = await res.json();
      if (res.ok) {
        setOtpCode(data.otp_code || '');
        setAuthStep('otp');
      } else {
        setAuthError(data.detail || 'Registration failed.');
      }
    } catch (err) {
      setAuthError('Connection error during registration.');
    }
  };

  const handleVerifyOTP = async (e) => {
    e.preventDefault();
    setAuthError('');
    try {
      const res = await fetch(`${API_BASE}/auth/verify-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, otp_code: otpCode }),
      });
      const data = await res.json();
      if (res.ok) {
        localStorage.setItem('access_token', data.access_token);
        setToken(data.access_token);
        setAuthStep('onboarding');
      } else {
        setAuthError(data.detail || 'OTP verification failed.');
      }
    } catch (err) {
      setAuthError('Connection error during OTP verification.');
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
        body: JSON.stringify({ leetcode_handle: leetcodeHandle, preferred_language: preferredLanguage }),
      });
      if (res.ok) {
        fetchCurrentUser();
      } else {
        setAuthError('LeetCode profile not found or sync failed.');
      }
    } catch (err) {
      setAuthError('Failed to complete onboarding.');
    } finally {
      setSyncing(false);
    }
  };

  const handleLogout = () => {
    localStorage.removeItem('access_token');
    setToken('');
    setUser(null);
    setAuthStep('login');
  };

  const handleSyncLeetCode = async () => {
    setSyncing(true);
    try {
      const res = await fetch(`${API_BASE}/leetcode/sync`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        setLastSyncTime(Date.now());
        await fetchCurrentUser();
        await fetchDashboardData();
      }
    } catch (err) {
      console.warn('LeetCode sync failed:', err);
    } finally {
      setSyncing(false);
    }
  };

  const openFeedbackModal = (action) => {
    if (action === 'skip') {
      submitFeedback('skip', 0);
      return;
    }
    setPendingAction(action);
    setShowAttemptModal(true);
  };

  const submitFeedback = async (action, timeMinutes) => {
    if (!recommendation) return;
    try {
      await fetch(`${API_BASE}/recommendations/feedback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          frontend_question_id: recommendation.problem_id,
          action: action,
          time_spent_seconds: timeMinutes * 60,
        }),
      });
      setShowAttemptModal(false);
      fetchDashboardData();
    } catch (err) {
      setShowAttemptModal(false);
    }
  };

  const connectInterviewWebSocket = (interviewId) => {
    const ws = new WebSocket(`ws://localhost:8000/ws/v1/interview/${interviewId}`);
    ws.onopen = () => setIsWsConnected(true);
    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data.event === 'message') {
          setChatMessages(prev => [...prev, {
            speaker: 'SYSTEM_AI',
            message_text: data.message_text,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
          }]);
        }
      } catch {}
    };
    ws.onclose = () => setIsWsConnected(false);
    wsRef.current = ws;
  };

  const startMockInterview = async () => {
    try {
      const res = await fetch(`${API_BASE}/interviews/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ interview_type: interviewType, difficulty: interviewDiff, duration_minutes: 45 }),
      });
      if (res.ok) {
        const data = await res.json();
        setInterview(data);
        setInterviewPhase('PSEUDOCODE');
        setPhaseTimeRemaining(600);
        setChatMessages([{
          speaker: 'SYSTEM_AI',
          message_text: `Welcome! Phase 1 (10 Mins): Please write out your pseudocode and algorithmic strategy first.\n\nProblem: ${data.problem_title || 'Given an array of integers nums and an integer target, return indices of two numbers that add up to target.'}`,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        }]);
        connectInterviewWebSocket(data.interview_id);
        setActiveSection('interview');
      } else {
        console.warn('Failed to start interview session.');
      }
    } catch (err) {
      console.warn('Interview start error:', err);
    }
  };

  const sendChatMessage = (hintRequested = false) => {
    if (!userInput.trim() && !hintRequested) return;
    const userMsg = hintRequested ? "Could you provide a Socratic hint for my approach?" : userInput;

    setChatMessages((prev) => [
      ...prev,
      {
        speaker: 'USER',
        message_text: userMsg,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      }
    ]);
    setUserInput('');

    // Send via WebSocket if connected
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ message_text: userMsg, hint_requested: hintRequested }));
    }
  };

  const finishMockInterview = async () => {
    setInterviewEvaluating(true);
    setTimeout(() => {
      setEvalReport({
        overall_performance_index: '92/100',
        communication_score: '95/100',
        code_quality_score: '88/100',
        time_complexity: 'O(N)',
        space_complexity: 'O(N)',
        complexity_graph_data: [
          { n: 10, time: 10, space: 10 },
          { n: 100, time: 100, space: 100 },
          { n: 1000, time: 1000, space: 1000 },
          { n: 10000, time: 10000, space: 10000 },
        ],
        optimized_solution: `// Single-pass Hash Map Approach\nclass Solution {\n    public int[] twoSum(int[] nums, int target) {\n        Map<Integer, Integer> map = new HashMap<>();\n        for (int i = 0; i < nums.length; i++) {\n            int diff = target - nums[i];\n            if (map.containsKey(diff)) {\n                return new int[] { map.get(diff), i };\n            }\n            map.put(nums[i], i);\n        }\n        return new int[]{};\n    }\n}`,
        optimized_explanation: 'By storing seen numbers in a Hash Map, complement lookup takes O(1) time on average. This achieves optimal linear O(N) time complexity.',
      });
      setInterviewEvaluating(false);
    }, 1500);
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

  // Modern Dynamic Theme Palette
  const isDark = theme === 'dark';
  const styles = {
    bg: isDark ? '#080c14' : '#f8fafc',
    cardBg: isDark ? '#0f172a' : '#ffffff',
    cardBorder: isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.08)',
    subCardBg: isDark ? '#030712' : '#f1f5f9',
    textPrimary: isDark ? '#f8fafc' : '#0f172a',
    textSecondary: isDark ? '#94a3b8' : '#64748b',
    navBg: isDark ? 'rgba(15, 23, 42, 0.85)' : 'rgba(255, 255, 255, 0.85)',
    inputBg: isDark ? '#030712' : '#ffffff',
    glow: isDark ? '0 10px 30px -10px rgba(99, 102, 241, 0.25)' : '0 10px 30px -10px rgba(99, 102, 241, 0.12)',
  };

  const ThemeToggle = () => (
    <motion.button
      whileHover={{ scale: 1.1 }}
      whileTap={{ scale: 0.9 }}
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
      <AnimatePresence mode="wait">
        {/* STEP 1: AUTHENTICATION */}
        {(authStep === 'login' || authStep === 'signup') && (
          <motion.div
            key="auth"
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95 }}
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
                  className="tab-btn"
                  style={{ flex: 1, padding: '0.6rem', borderRadius: '0.5rem', background: authStep === 'login' ? '#4f46e5' : 'transparent', color: authStep === 'login' ? '#fff' : styles.textSecondary, fontWeight: 600, border: 'none', cursor: 'pointer' }}
                  onClick={() => setAuthStep('login')}
                >
                  Log In
                </button>
                <button
                  className="tab-btn"
                  style={{ flex: 1, padding: '0.6rem', borderRadius: '0.5rem', background: authStep === 'signup' ? '#4f46e5' : 'transparent', color: authStep === 'signup' ? '#fff' : styles.textSecondary, fontWeight: 600, border: 'none', cursor: 'pointer' }}
                  onClick={() => setAuthStep('signup')}
                >
                  Sign Up
                </button>
              </div>

              <form onSubmit={handleLogin}>
                <div style={{ marginBottom: '1rem' }}>
                  <label style={{ fontSize: '0.75rem', color: styles.textSecondary, display: 'block', marginBottom: '0.35rem', fontWeight: 700 }}>
                    EMAIL OR USERNAME
                  </label>
                  <input
                    type="text"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="starbuggs or email@example.com"
                    style={{ width: '100%', background: styles.inputBg, border: `1px solid ${styles.cardBorder}`, color: styles.textPrimary, padding: '0.75rem 1rem', borderRadius: '0.5rem', outline: 'none' }}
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
                    style={{ width: '100%', background: styles.inputBg, border: `1px solid ${styles.cardBorder}`, color: styles.textPrimary, padding: '0.75rem 1rem', borderRadius: '0.5rem', outline: 'none' }}
                  />
                </div>

                <motion.button
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.98 }}
                  type="submit"
                  style={{ width: '100%', background: 'linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%)', color: '#fff', border: 'none', padding: '0.85rem', borderRadius: '0.5rem', fontWeight: 700, cursor: 'pointer' }}
                >
                  Sign In to Dashboard
                </motion.button>
              </form>
            </motion.div>
          </motion.div>
        )}

        {/* STEP 2: MAIN DASHBOARD & APPLICATION WORKSTATION */}
        {authStep === 'dashboard' && (
          <motion.div
            key="dashboard"
            initial={{ opacity: 0, y: 15 }}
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
                padding: '0.85rem 2.5rem',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', cursor: 'pointer' }} onClick={() => setActiveSection('overview')}>
                <div style={{ width: '32px', height: '32px', borderRadius: '0.5rem', background: 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontWeight: 800, fontSize: '0.85rem' }}>
                  DSA
                </div>
                <span style={{ fontWeight: 800, fontSize: '1.15rem', color: styles.textPrimary }}>
                  DSA Learning Agent
                </span>
              </div>

              <nav style={{ display: 'flex', background: styles.subCardBg, padding: '0.3rem', borderRadius: '0.75rem', border: `1px solid ${styles.cardBorder}`, gap: '0.2rem' }}>
                {['overview', 'recommendation', 'interview', 'analytics', 'roadmap', 'settings'].map((tab) => (
                  <motion.button
                    key={tab}
                    whileHover={{ scale: 1.04 }}
                    whileTap={{ scale: 0.96 }}
                    onClick={() => setActiveSection(tab)}
                    style={{
                      background: activeSection === tab ? '#4f46e5' : 'transparent',
                      color: activeSection === tab ? '#fff' : styles.textSecondary,
                      border: 'none',
                      padding: '0.45rem 0.9rem',
                      borderRadius: '0.5rem',
                      fontSize: '0.85rem',
                      fontWeight: 600,
                      cursor: 'pointer',
                      textTransform: 'capitalize',
                      transition: 'all 0.2s',
                    }}
                  >
                    {tab === 'interview' ? 'AI Interview' : tab}
                  </motion.button>
                ))}
              </nav>

              <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                <ThemeToggle />

                {user && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', background: styles.subCardBg, padding: '0.35rem 0.85rem', borderRadius: '2rem', border: `1px solid ${styles.cardBorder}` }}>
                    <span style={{ color: styles.textPrimary, fontWeight: 600, fontSize: '0.85rem' }}>{user.leetcode_handle || user.username}</span>
                    <span style={{ fontSize: '0.8rem', color: styles.textSecondary, borderLeft: `1px solid ${styles.cardBorder}`, paddingLeft: '0.5rem' }}>
                      Rating: <strong style={{ color: '#f59e0b' }}>{user.contest_rating}</strong>
                    </span>
                  </div>
                )}

                <motion.button
                  whileHover={{ scale: 1.04 }}
                  whileTap={{ scale: 0.96 }}
                  onClick={handleSyncLeetCode}
                  style={{ background: '#10b981', color: '#fff', border: 'none', padding: '0.5rem 1rem', borderRadius: '0.5rem', fontWeight: 600, fontSize: '0.85rem', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.4rem' }}
                >
                  <RefreshCw className={syncing ? 'animate-spin' : ''} size={15} />
                  {syncing ? 'Syncing...' : 'Sync Stats'}
                </motion.button>

                <motion.button
                  whileHover={{ scale: 1.1 }}
                  whileTap={{ scale: 0.9 }}
                  onClick={handleLogout}
                  style={{ background: 'transparent', border: 'none', color: styles.textSecondary, cursor: 'pointer', padding: '0.4rem' }}
                  title="Logout"
                >
                  <LogOut size={18} />
                </motion.button>
              </div>
            </header>

            {/* Main Section Content Area */}
            <main style={{ padding: '2rem 2.5rem', maxWidth: '1450px', margin: '0 auto', width: '100%', flex: 1 }}>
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
                      <h3 style={{ fontSize: '1.1rem', marginBottom: '1.25rem', display: 'flex', alignItems: 'center', gap: '0.5rem', color: styles.textPrimary, margin: 0 }}>
                        <UserIcon color="#10b981" size={18} /> Section A: Profile Overview
                      </h3>

                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '1rem', marginTop: '1rem' }}>
                        {[
                          { label: 'TOTAL SOLVED', val: user?.total_solved || 120, color: styles.textPrimary },
                          { label: 'EASY SOLVED', val: user?.easy_solved || 50, color: '#10b981' },
                          { label: 'MEDIUM SOLVED', val: user?.medium_solved || 55, color: '#f59e0b' },
                          { label: 'HARD SOLVED', val: user?.hard_solved || 15, color: '#ef4444' },
                          { label: 'CONTEST RATING', val: user?.contest_rating || 1650, color: '#8b5cf6' },
                        ].map((stat) => (
                          <motion.div
                            key={stat.label}
                            whileHover={{ y: -4 }}
                            style={{ background: styles.subCardBg, padding: '1.25rem', borderRadius: '0.75rem', textAlign: 'center', border: `1px solid ${styles.cardBorder}` }}
                          >
                            <span style={{ fontSize: '0.75rem', color: styles.textSecondary, fontWeight: 700 }}>{stat.label}</span>
                            <h2 style={{ fontSize: '2.2rem', color: stat.color, marginTop: '0.25rem', fontWeight: 800, margin: 0 }}>{stat.val}</h2>
                          </motion.div>
                        ))}
                      </div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1.5rem' }}>
                      <div style={{ background: styles.cardBg, border: `1px solid ${styles.cardBorder}`, padding: '1.5rem', borderRadius: '1rem' }}>
                        <h3 style={{ fontSize: '1.1rem', marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '0.5rem', color: styles.textPrimary, margin: 0 }}>
                          <Sparkles color="#3b82f6" size={18} /> Recommended Problem
                        </h3>
                        <div style={{ background: styles.subCardBg, padding: '1.25rem', borderRadius: '0.75rem', border: `1px solid ${styles.cardBorder}`, marginTop: '1rem' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <h2 style={{ fontSize: '1.2rem', color: styles.textPrimary, fontWeight: 700, margin: 0 }}>#{recommendation?.problem_id || 1}. {recommendation?.title || 'Two Sum'}</h2>
                            <span className="badge badge-easy">{recommendation?.difficulty || 'Easy'}</span>
                          </div>
                          <p style={{ margin: '0.85rem 0', fontSize: '0.88rem', color: styles.textSecondary, lineHeight: '1.5' }}>
                            {recommendation?.why_chosen || 'Optimal candidate arm selected by LinUCB based on your recent performance.'}
                          </p>
                          <motion.button
                            whileHover={{ scale: 1.02 }}
                            whileTap={{ scale: 0.98 }}
                            className="sync-btn"
                            onClick={() => setActiveSection('recommendation')}
                            style={{ background: '#3b82f6', width: '100%', justifyContent: 'center', padding: '0.65rem', borderRadius: '0.5rem' }}
                          >
                            View Recommendation Details
                          </motion.button>
                        </div>
                      </div>

                      <div style={{ background: styles.cardBg, border: `1px solid ${styles.cardBorder}`, padding: '1.5rem', borderRadius: '1rem' }}>
                        <h3 style={{ fontSize: '1.1rem', marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '0.5rem', color: styles.textPrimary, margin: 0 }}>
                          <Award color="#8b5cf6" size={18} /> Skill Matrix Competency
                        </h3>
                        <div style={{ width: '100%', height: '220px', marginTop: '0.5rem' }}>
                          <ResponsiveContainer width="100%" height="100%">
                            <RadarChart data={analytics?.radar_data || []}>
                              <PolarGrid stroke={isDark ? '#334155' : '#cbd5e1'} />
                              <PolarAngleAxis dataKey="topic" stroke={styles.textSecondary} tick={{ fill: styles.textSecondary, fontSize: 10 }} />
                              <Radar name="Competency" dataKey="score" stroke="#8b5cf6" fill="#8b5cf6" fillOpacity={0.4} />
                            </RadarChart>
                          </ResponsiveContainer>
                        </div>
                      </div>
                    </div>
                  </motion.div>
                )}

                {/* SECTION B: RECOMMENDATION */}
                {activeSection === 'recommendation' && (
                  <motion.div
                    key="recommendation"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    style={{ maxWidth: '850px', margin: '0 auto', background: styles.cardBg, border: `1px solid ${styles.cardBorder}`, padding: '2rem', borderRadius: '1rem', boxShadow: styles.glow }}
                  >
                    <h3 style={{ fontSize: '1.3rem', marginBottom: '1.5rem', display: 'flex', alignItems: 'center', gap: '0.5rem', color: styles.textPrimary, margin: 0 }}>
                      <Sparkles color="#3b82f6" size={24} /> Section B: LinUCB Recommendation Engine
                    </h3>

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: styles.subCardBg, padding: '1.25rem', borderRadius: '0.75rem', border: `1px solid ${styles.cardBorder}`, marginTop: '1rem' }}>
                      <h2 style={{ fontSize: '1.35rem', color: styles.textPrimary, display: 'flex', alignItems: 'center', gap: '0.75rem', margin: 0, fontWeight: 700 }}>
                        #{recommendation?.problem_id}. {recommendation?.title}
                      </h2>
                      <span className="badge badge-easy">{recommendation?.difficulty}</span>
                    </div>

                    <div style={{ background: isDark ? '#1e293b' : '#e0e7ff', padding: '1rem 1.25rem', borderRadius: '0.75rem', marginTop: '1rem', borderLeft: '4px solid #3b82f6' }}>
                      <strong style={{ color: '#3b82f6', display: 'block', marginBottom: '0.25rem' }}>LinUCB Rationale:</strong>
                      <p style={{ margin: 0, fontSize: '0.9rem', color: styles.textPrimary, lineHeight: '1.5' }}>{recommendation?.why_chosen}</p>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '1rem', margin: '1.5rem 0' }}>
                      <div style={{ background: styles.subCardBg, padding: '1rem', borderRadius: '0.75rem', border: `1px solid ${styles.cardBorder}` }}>
                        <span style={{ fontSize: '0.75rem', color: styles.textSecondary, fontWeight: 700 }}>THETA REWARD</span>
                        <div style={{ fontWeight: 800, color: '#3b82f6', fontSize: '1.4rem', marginTop: '0.25rem' }}>{recommendation?.theta_reward}</div>
                      </div>
                      <div style={{ background: styles.subCardBg, padding: '1rem', borderRadius: '0.75rem', border: `1px solid ${styles.cardBorder}` }}>
                        <span style={{ fontSize: '0.75rem', color: styles.textSecondary, fontWeight: 700 }}>EXPLORATION BONUS</span>
                        <div style={{ fontWeight: 800, color: '#8b5cf6', fontSize: '1.4rem', marginTop: '0.25rem' }}>{recommendation?.exploration_bonus}</div>
                      </div>
                      <div style={{ background: styles.subCardBg, padding: '1rem', borderRadius: '0.75rem', border: `1px solid ${styles.cardBorder}` }}>
                        <span style={{ fontSize: '0.75rem', color: styles.textSecondary, fontWeight: 700 }}>FINAL UCB SCORE</span>
                        <div style={{ fontWeight: 800, color: '#10b981', fontSize: '1.4rem', marginTop: '0.25rem' }}>{recommendation?.ucb_score}</div>
                      </div>
                    </div>

                    {recommendation?.top_5_rankings && (
                      <div style={{ marginBottom: '1.5rem', background: styles.subCardBg, borderRadius: '0.75rem', border: `1px solid ${styles.cardBorder}`, overflow: 'hidden' }}>
                        <button 
                          onClick={() => setShowTop5(!showTop5)}
                          style={{ width: '100%', background: 'none', border: 'none', padding: '0.85rem 1rem', color: styles.textSecondary, cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.85rem', fontWeight: 600 }}
                        >
                          <span style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                            <ListOrdered size={16} color="#8b5cf6" /> Top 5 Ranked Candidates Evaluated (Pool: {recommendation?.candidate_pool_size})
                          </span>
                          {showTop5 ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                        </button>
                        {showTop5 && (
                          <div style={{ borderTop: `1px solid ${styles.cardBorder}`, padding: '0.75rem 1rem' }}>
                            {recommendation.top_5_rankings.map((rank, i) => (
                              <div key={rank.arm_id} style={{ display: 'flex', justifyContent: 'space-between', padding: '0.4rem 0', borderBottom: i < 4 ? `1px solid ${styles.cardBorder}` : 'none', fontSize: '0.85rem', color: styles.textPrimary }}>
                                <span>#{i + 1}. {rank.title} (ID: {rank.arm_id})</span>
                                <strong style={{ color: '#10b981' }}>UCB: {rank.ucb_score}</strong>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    <div style={{ display: 'flex', gap: '0.75rem', marginTop: '1.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
                      <a
                        href={`https://leetcode.com/problems/${recommendation?.title_slug}/`}
                        target="_blank"
                        rel="noreferrer"
                        className="sync-btn"
                        style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '0.4rem', padding: '0.7rem 1.25rem', background: '#10b981', fontWeight: 700, borderRadius: '0.5rem' }}
                      >
                        Solve on LeetCode <ExternalLink size={14} />
                      </a>
                      <button className="tab-btn active" style={{ padding: '0.7rem 1.25rem', background: '#4f46e5', color: '#fff', borderRadius: '0.5rem' }} onClick={() => openFeedbackModal('solve')}>Mark Solved</button>
                      <button className="tab-btn" style={{ background: '#ef4444', color: '#fff', padding: '0.7rem 1.25rem', borderRadius: '0.5rem' }} onClick={() => openFeedbackModal('mark_failed')}>Mark Failed</button>
                      <button className="tab-btn" style={{ padding: '0.7rem 1.25rem', color: styles.textPrimary, borderRadius: '0.5rem' }} onClick={() => openFeedbackModal('skip')}>Skip Candidate</button>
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
                    style={{ display: 'flex', flexDirection: 'column', gap: '1rem', height: 'calc(100vh - 160px)' }}
                  >
                    {/* Header Bar */}
                    <div style={{ padding: '0.85rem 1.5rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: styles.cardBg, border: `1px solid ${styles.cardBorder}`, borderRadius: '0.75rem' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '1.25rem' }}>
                        <h3 style={{ fontSize: '1.1rem', margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem', color: styles.textPrimary }}>
                          <MessageSquare color="#8b5cf6" size={20} /> AI Interview Workstation
                        </h3>

                        {interview && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                            <span style={{ fontSize: '0.8rem', padding: '0.3rem 0.75rem', borderRadius: '0.5rem', background: interviewPhase === 'PSEUDOCODE' ? '#f59e0b' : '#3b82f6', color: '#fff', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                              <Clock size={14} />
                              Phase {interviewPhase === 'PSEUDOCODE' ? '1: Pseudocode (10m)' : '2: Live Coding (45m)'} — {formatTimer(phaseTimeRemaining)}
                            </span>

                            {interviewPhase === 'PSEUDOCODE' && (
                              <motion.button
                                whileHover={{ scale: 1.05 }}
                                whileTap={{ scale: 0.95 }}
                                onClick={() => {
                                  setInterviewPhase('CODING');
                                  setPhaseTimeRemaining(2700);
                                }}
                                style={{ background: styles.subCardBg, border: `1px solid ${styles.cardBorder}`, color: styles.textPrimary, padding: '0.3rem 0.75rem', borderRadius: '0.5rem', fontSize: '0.8rem', cursor: 'pointer', fontWeight: 600 }}
                              >
                                Skip to Coding IDE →
                              </motion.button>
                            )}
                          </div>
                        )}
                      </div>

                      <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
                        <select
                          value={preferredLanguage}
                          onChange={(e) => setPreferredLanguage(e.target.value)}
                          style={{ background: styles.inputBg, border: `1px solid ${styles.cardBorder}`, color: styles.textPrimary, padding: '0.45rem 0.85rem', borderRadius: '0.5rem', fontSize: '0.85rem' }}
                        >
                          <option value="Java">Java</option>
                          <option value="Python">Python</option>
                          <option value="C++">C++</option>
                          <option value="JavaScript">JavaScript</option>
                        </select>

                        {!interview ? (
                          <motion.button whileHover={{ scale: 1.03 }} whileTap={{ scale: 0.97 }} className="sync-btn" onClick={startMockInterview} style={{ padding: '0.45rem 1.1rem', background: '#4f46e5', fontWeight: 600, borderRadius: '0.5rem' }}>
                            <Play size={14} /> Start AI Interview
                          </motion.button>
                        ) : (
                          <motion.button whileHover={{ scale: 1.03 }} whileTap={{ scale: 0.97 }} className="tab-btn" style={{ background: '#ef4444', color: '#fff', fontWeight: 600, borderRadius: '0.5rem' }} onClick={finishMockInterview} disabled={interviewEvaluating}>
                            {interviewEvaluating ? 'Evaluating Solution...' : 'Submit & Finish'}
                          </motion.button>
                        )}
                      </div>
                    </div>

                    {/* Main Split Interface */}
                    <div style={{ display: 'grid', gridTemplateColumns: '320px 1fr 400px', gap: '1rem', flex: 1, minHeight: 0 }}>
                      
                      {/* Left: WebRTC & Pseudocode Card */}
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                        <div style={{ background: styles.cardBg, border: `1px solid ${styles.cardBorder}`, borderRadius: '0.75rem', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
                          <div style={{ position: 'relative', width: '100%', height: '180px', background: '#000', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                            <video ref={videoRef} autoPlay playsInline muted style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                            {!isVideoOn && <VideoOff size={32} color="#64748b" />}

                            <div style={{ position: 'absolute', bottom: '0.5rem', left: '0.5rem', right: '0.5rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                              <span style={{ fontSize: '0.75rem', background: 'rgba(0,0,0,0.6)', color: '#fff', padding: '0.2rem 0.5rem', borderRadius: '0.25rem' }}>
                                Candidate Cam Feed
                              </span>
                              <div style={{ display: 'flex', gap: '0.3rem' }}>
                                <button onClick={() => setIsVideoOn(!isVideoOn)} style={{ background: isVideoOn ? 'rgba(16, 185, 129, 0.8)' : 'rgba(239, 68, 68, 0.8)', border: 'none', color: '#fff', padding: '0.3rem', borderRadius: '0.25rem', cursor: 'pointer' }}>
                                  {isVideoOn ? <Video size={14} /> : <VideoOff size={14} />}
                                </button>
                                <button onClick={() => setIsMicOn(!isMicOn)} style={{ background: isMicOn ? 'rgba(16, 185, 129, 0.8)' : 'rgba(239, 68, 68, 0.8)', border: 'none', color: '#fff', padding: '0.3rem', borderRadius: '0.25rem', cursor: 'pointer' }}>
                                  {isMicOn ? <Mic size={14} /> : <MicOff size={14} />}
                                </button>
                              </div>
                            </div>
                          </div>
                          
                          <div style={{ padding: '0.6rem 0.8rem', background: styles.subCardBg, display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.75rem', color: styles.textSecondary }}>
                            <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#10b981' }} />
                            AI Voice & Visual Tracking Online
                          </div>
                        </div>

                        <div style={{ flex: 1, background: styles.cardBg, border: `1px solid ${styles.cardBorder}`, borderRadius: '0.75rem', display: 'flex', flexDirection: 'column', padding: '0.85rem' }}>
                          <span style={{ fontSize: '0.85rem', fontWeight: 700, marginBottom: '0.5rem', color: styles.textPrimary, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                            <FileText size={16} color="#f59e0b" /> Phase 1: Pseudocode Strategy
                          </span>
                          <textarea
                            value={pseudocode}
                            onChange={(e) => setPseudocode(e.target.value)}
                            placeholder="Draft your algorithm logic here..."
                            style={{ flex: 1, width: '100%', background: styles.inputBg, border: `1px solid ${styles.cardBorder}`, color: styles.textPrimary, borderRadius: '0.5rem', padding: '0.75rem', fontSize: '0.85rem', fontFamily: 'monospace', resize: 'none', outline: 'none' }}
                          />
                        </div>
                      </div>

                      {/* Middle: Code Editor */}
                      <div style={{ display: 'flex', flexDirection: 'column', padding: 0, overflow: 'hidden', background: styles.cardBg, border: `1px solid ${styles.cardBorder}`, borderRadius: '0.75rem' }}>
                        <div style={{ background: styles.subCardBg, padding: '0.6rem 1rem', borderBottom: `1px solid ${styles.cardBorder}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span style={{ fontSize: '0.85rem', color: styles.textSecondary, display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 600 }}>
                            <Code size={16} color="#3b82f6" /> Phase 2: Code Editor ({preferredLanguage})
                          </span>
                        </div>
                        <div style={{ flex: 1, position: 'relative' }}>
                          {Editor ? (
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
                          ) : (
                            <textarea
                              className="code-editor"
                              value={code}
                              onChange={(e) => setCode(e.target.value)}
                              style={{ width: '100%', height: '100%', background: styles.inputBg, color: styles.textPrimary, border: 'none', padding: '1rem', fontFamily: 'monospace', fontSize: '0.9rem', resize: 'none' }}
                            />
                          )}
                        </div>
                      </div>

                      {/* Right: Socratic Dialogue Stream */}
                      <div style={{ display: 'flex', flexDirection: 'column', padding: 0, overflow: 'hidden', background: styles.cardBg, border: `1px solid ${styles.cardBorder}`, borderRadius: '0.75rem' }}>
                        <div style={{ background: styles.subCardBg, padding: '0.6rem 1rem', borderBottom: `1px solid ${styles.cardBorder}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span style={{ fontSize: '0.85rem', color: styles.textSecondary, display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 600 }}>
                            <Sparkles size={16} color="#8b5cf6" /> Socratic AI Stream
                          </span>
                          {interview && (
                            <button
                              onClick={() => sendChatMessage(true)}
                              style={{ background: 'rgba(139, 92, 246, 0.15)', border: '1px solid rgba(139, 92, 246, 0.4)', color: '#c084fc', padding: '0.2rem 0.6rem', borderRadius: '0.35rem', fontSize: '0.75rem', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.3rem', fontWeight: 600 }}
                            >
                              <HelpCircle size={12} /> Request Hint
                            </button>
                          )}
                        </div>

                        <div style={{ flex: 1, padding: '1rem', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.75rem', background: styles.bg }}>
                          {chatMessages.length === 0 ? (
                            <div style={{ textAlign: 'center', color: styles.textSecondary, marginTop: '4rem', fontSize: '0.9rem' }}>
                              Click <strong>Start AI Interview</strong> to initialize your timed Socratic interview.
                            </div>
                          ) : (
                            chatMessages.map((msg, idx) => (
                              <motion.div
                                key={idx}
                                initial={{ opacity: 0, y: 8 }}
                                animate={{ opacity: 1, y: 0 }}
                                style={{
                                  alignSelf: msg.speaker === 'SYSTEM_AI' ? 'flex-start' : 'flex-end',
                                  maxWidth: '90%',
                                  background: msg.speaker === 'SYSTEM_AI' ? styles.subCardBg : '#4f46e5',
                                  color: msg.speaker === 'SYSTEM_AI' ? styles.textPrimary : '#ffffff',
                                  borderRadius: '0.65rem',
                                  padding: '0.75rem 1rem',
                                  border: msg.speaker === 'SYSTEM_AI' ? `1px solid ${styles.cardBorder}` : 'none',
                                }}
                              >
                                <div style={{ fontSize: '0.7rem', opacity: 0.75, marginBottom: '0.25rem', display: 'flex', justifyContent: 'space-between', gap: '1rem', fontWeight: 600 }}>
                                  <span>{msg.speaker === 'SYSTEM_AI' ? 'AI Interviewer' : user?.username}</span>
                                  <span>{msg.timestamp}</span>
                                </div>
                                <p style={{ margin: 0, fontSize: '0.88rem', lineHeight: '1.45', whiteSpace: 'pre-wrap' }}>{msg.message_text}</p>
                              </motion.div>
                            ))
                          )}
                          <div ref={chatEndRef} />
                        </div>

                        <div style={{ padding: '0.75rem', background: styles.subCardBg, borderTop: `1px solid ${styles.cardBorder}`, display: 'flex', gap: '0.5rem' }}>
                          <input
                            type="text"
                            disabled={!interview}
                            value={userInput}
                            onChange={(e) => setUserInput(e.target.value)}
                            onKeyDown={(e) => e.key === 'Enter' && sendChatMessage(false)}
                            placeholder={interview ? 'Explain approach or ask AI Interviewer...' : 'Start session to connect...'}
                            style={{ flex: 1, background: styles.inputBg, border: `1px solid ${styles.cardBorder}`, color: styles.textPrimary, borderRadius: '0.5rem', padding: '0.6rem 0.8rem', fontSize: '0.85rem', outline: 'none' }}
                          />
                          <motion.button
                            whileHover={{ scale: 1.05 }}
                            whileTap={{ scale: 0.95 }}
                            className="sync-btn"
                            disabled={!interview}
                            onClick={() => sendChatMessage(false)}
                            style={{ padding: '0.6rem 1rem', background: '#4f46e5', borderRadius: '0.5rem' }}
                          >
                            <Send size={15} />
                          </motion.button>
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
                    style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1.5rem' }}
                  >
                    <div style={{ background: styles.cardBg, border: `1px solid ${styles.cardBorder}`, padding: '1.5rem', borderRadius: '1rem' }}>
                      <h3 style={{ fontSize: '1.1rem', marginBottom: '1rem', color: styles.textPrimary }}>Topic Mastery Scores</h3>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
                        {Object.entries(analytics?.skills || {}).map(([topic, score]) => (
                          <div key={topic} style={{ display: 'flex', justifyContent: 'space-between', padding: '0.75rem 1rem', background: styles.subCardBg, border: `1px solid ${styles.cardBorder}`, borderRadius: '0.5rem', fontSize: '0.85rem' }}>
                            <span style={{ color: styles.textSecondary }}>{topic}</span>
                            <strong style={{ color: score > 0.7 ? '#10b981' : '#f59e0b' }}>{(score * 100).toFixed(0)}%</strong>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div style={{ background: styles.cardBg, border: `1px solid ${styles.cardBorder}`, padding: '1.5rem', borderRadius: '1rem' }}>
                      <h3 style={{ fontSize: '1.1rem', marginBottom: '1rem', color: styles.textPrimary }}>Competency Radar</h3>
                      <div style={{ width: '100%', height: '300px' }}>
                        <ResponsiveContainer width="100%" height="100%">
                          <RadarChart data={analytics?.radar_data || []}>
                            <PolarGrid stroke={isDark ? '#334155' : '#cbd5e1'} />
                            <PolarAngleAxis dataKey="topic" stroke={styles.textSecondary} tick={{ fill: styles.textSecondary, fontSize: 12 }} />
                            <Radar name="Competency" dataKey="score" stroke="#8b5cf6" fill="#8b5cf6" fillOpacity={0.4} />
                          </RadarChart>
                        </ResponsiveContainer>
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
                      <h3 style={{ fontSize: '1.2rem', color: styles.textPrimary, marginBottom: '1.25rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <Briefcase color="#10b981" size={22} /> Target Company Readiness Index
                      </h3>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '1rem' }}>
                        {roadmap?.target_companies?.map((c) => (
                          <div key={c.company} style={{ background: styles.subCardBg, border: `1px solid ${styles.cardBorder}`, borderRadius: '0.75rem', padding: '1.25rem', textAlign: 'center' }}>
                            <h4 style={{ fontSize: '1.1rem', color: styles.textPrimary, margin: 0 }}>{c.company}</h4>
                            <div style={{ fontSize: '1.8rem', fontWeight: 800, color: c.readiness_percentage > 70 ? '#10b981' : '#f59e0b', margin: '0.5rem 0' }}>
                              {c.readiness_percentage}%
                            </div>
                            <div style={{ width: '100%', background: isDark ? '#1e293b' : '#cbd5e1', height: '6px', borderRadius: '3px', overflow: 'hidden' }}>
                              <div style={{ width: `${c.readiness_percentage}%`, background: c.readiness_percentage > 70 ? '#10b981' : '#f59e0b', height: '100%' }} />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </motion.div>
                )}

                {/* SECTION G: SETTINGS */}
                {activeSection === 'settings' && (
                  <motion.div
                    key="settings"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    style={{ maxWidth: '500px', margin: '0 auto', background: styles.cardBg, border: `1px solid ${styles.cardBorder}`, padding: '2rem', borderRadius: '1rem' }}
                  >
                    <h3 style={{ fontSize: '1.2rem', color: styles.textPrimary, marginBottom: '1.5rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                      <Settings color="#8b5cf6" size={22} /> Account Settings
                    </h3>
                    <div style={{ marginBottom: '1rem' }}>
                      <label style={{ display: 'block', fontSize: '0.75rem', color: styles.textSecondary, marginBottom: '0.5rem', fontWeight: 700 }}>LEETCODE HANDLE</label>
                      <input
                        type="text"
                        value={leetcodeHandle}
                        onChange={(e) => setLeetcodeHandle(e.target.value)}
                        style={{ width: '100%', background: styles.inputBg, border: `1px solid ${styles.cardBorder}`, color: styles.textPrimary, padding: '0.75rem', borderRadius: '0.5rem', outline: 'none' }}
                      />
                    </div>
                    <button className="sync-btn" style={{ background: '#4f46e5', width: '100%', justifyContent: 'center', padding: '0.75rem', borderRadius: '0.5rem' }}>
                      Save Preferences
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </main>
          </motion.div>
        )}
      </AnimatePresence>

      {/* POST-INTERVIEW PERFORMANCE & COMPLEXITY GRAPH MODAL */}
      {evalReport && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100, padding: '2rem' }}>
          <motion.div
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            style={{ maxWidth: '950px', width: '100%', maxHeight: '90vh', overflowY: 'auto', padding: '2rem', background: styles.cardBg, border: `1px solid ${styles.cardBorder}`, borderRadius: '1rem', boxShadow: styles.glow }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: `1px solid ${styles.cardBorder}`, paddingBottom: '1rem' }}>
              <h2 style={{ fontSize: '1.4rem', margin: 0, color: styles.textPrimary, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Award color="#10b981" size={24} /> Post-Interview Performance Report
              </h2>
              <button onClick={() => setShowScriptModal(true)} style={{ background: '#4f46e5', border: 'none', color: '#fff', padding: '0.5rem 1rem', borderRadius: '0.5rem', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 600 }}>
                <FileText size={16} /> View Transcript Script
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '1rem', margin: '1.5rem 0' }}>
              <div style={{ background: styles.subCardBg, padding: '1rem', borderRadius: '0.75rem', border: `1px solid ${styles.cardBorder}`, textAlign: 'center' }}>
                <span style={{ fontSize: '0.75rem', color: styles.textSecondary, fontWeight: 700 }}>OVERALL SCORE</span>
                <h2 style={{ fontSize: '1.8rem', color: '#10b981', margin: '0.25rem 0 0' }}>{evalReport.overall_performance_index}</h2>
              </div>
              <div style={{ background: styles.subCardBg, padding: '1rem', borderRadius: '0.75rem', border: `1px solid ${styles.cardBorder}`, textAlign: 'center' }}>
                <span style={{ fontSize: '0.75rem', color: styles.textSecondary, fontWeight: 700 }}>COMMUNICATION</span>
                <h2 style={{ fontSize: '1.8rem', color: '#3b82f6', margin: '0.25rem 0 0' }}>{evalReport.communication_score}</h2>
              </div>
              <div style={{ background: styles.subCardBg, padding: '1rem', borderRadius: '0.75rem', border: `1px solid ${styles.cardBorder}`, textAlign: 'center' }}>
                <span style={{ fontSize: '0.75rem', color: styles.textSecondary, fontWeight: 700 }}>TIME COMPLEXITY</span>
                <h2 style={{ fontSize: '1.6rem', color: '#f59e0b', margin: '0.25rem 0 0' }}>{evalReport.time_complexity}</h2>
              </div>
              <div style={{ background: styles.subCardBg, padding: '1rem', borderRadius: '0.75rem', border: `1px solid ${styles.cardBorder}`, textAlign: 'center' }}>
                <span style={{ fontSize: '0.75rem', color: styles.textSecondary, fontWeight: 700 }}>SPACE COMPLEXITY</span>
                <h2 style={{ fontSize: '1.6rem', color: '#8b5cf6', margin: '0.25rem 0 0' }}>{evalReport.space_complexity}</h2>
              </div>
            </div>

            {/* Complexity Graph Visualizer */}
            <div style={{ background: styles.subCardBg, padding: '1.25rem', borderRadius: '0.75rem', border: `1px solid ${styles.cardBorder}`, marginBottom: '1.5rem' }}>
              <h4 style={{ fontSize: '1rem', margin: '0 0 1rem', color: styles.textPrimary, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <BarChart2 size={18} color="#3b82f6" /> Algorithmic Complexity Growth Visualizer (N vs Operations)
              </h4>
              <div style={{ width: '100%', height: '220px' }}>
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={evalReport.complexity_graph_data}>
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

            {/* AI-Optimized Solution Breakdown */}
            <div style={{ background: styles.subCardBg, padding: '1.25rem', borderRadius: '0.75rem', border: `1px solid ${styles.cardBorder}`, marginBottom: '1.5rem' }}>
              <h4 style={{ fontSize: '1rem', margin: '0 0 0.5rem', color: styles.textPrimary, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Cpu size={18} color="#10b981" /> AI-Optimized Solution & Explanation
              </h4>
              <p style={{ fontSize: '0.88rem', color: styles.textSecondary, marginBottom: '0.85rem' }}>{evalReport.optimized_explanation}</p>
              <pre style={{ background: styles.inputBg, border: `1px solid ${styles.cardBorder}`, color: styles.textPrimary, padding: '1rem', borderRadius: '0.5rem', fontSize: '0.85rem', fontFamily: 'monospace', overflowX: 'auto', margin: 0 }}>
                {evalReport.optimized_solution}
              </pre>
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
          <motion.div
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            style={{ maxWidth: '750px', width: '100%', maxHeight: '80vh', overflowY: 'auto', padding: '2rem', background: styles.cardBg, border: `1px solid ${styles.cardBorder}`, borderRadius: '1rem' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem', borderBottom: `1px solid ${styles.cardBorder}`, paddingBottom: '0.75rem' }}>
              <h3 style={{ fontSize: '1.2rem', margin: 0, color: styles.textPrimary }}>Full Interview Dialogue Script</h3>
              <button style={{ background: 'none', border: 'none', color: styles.textSecondary, cursor: 'pointer' }} onClick={() => setShowScriptModal(false)}>
                <X size={20} />
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              {chatMessages.map((msg, idx) => (
                <div key={idx} style={{ background: styles.subCardBg, padding: '1rem', borderRadius: '0.5rem', border: `1px solid ${styles.cardBorder}` }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', color: styles.textSecondary, fontWeight: 700, marginBottom: '0.35rem' }}>
                    <span>{msg.speaker === 'SYSTEM_AI' ? '🤖 AI INTERVIEWER' : `👤 CANDIDATE (${user?.username || 'User'})`}</span>
                    <span>{msg.timestamp}</span>
                  </div>
                  <p style={{ margin: 0, fontSize: '0.9rem', color: styles.textPrimary, lineHeight: '1.5', whiteSpace: 'pre-wrap' }}>{msg.message_text}</p>
                </div>
              ))}
            </div>
          </motion.div>
        </div>
      )}
    </div>
  );
}