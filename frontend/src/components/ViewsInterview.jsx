import React, { useState, useRef, useEffect } from 'react';
import { motion } from 'framer-motion';
import Editor from '@monaco-editor/react';
import {
  Play,
  Send,
  Sparkles,
  Code,
  MessageSquare,
  ExternalLink,
  Clock,
  FileText,
  Video,
  VideoOff,
  Mic,
  MicOff,
  HelpCircle,
  Terminal,
  Volume2,
  VolumeX,
  CheckCircle,
  AlertCircle,
} from 'lucide-react';
import { getDiffStyle, getThemeTokens } from '../theme';

export function InterviewStudioView({
  theme,
  user,
  interview,
  interviewRole,
  onChangeRole,
  interviewType,
  onChangeType,
  interviewDiff,
  onChangeDiff,
  interviewDuration,
  onChangeDuration,
  preferredLanguage,
  onChangeLanguage,
  phaseTimeRemaining,
  formatTimer,
  startingInterview,
  interviewEvaluating,
  onStartInterview,
  onFinishInterview,
  activeProblem,
  code,
  onChangeCode,
  pseudocode,
  onChangePseudocode,
  getMonacoLang,
  runningInterviewCode,
  onRunCode,
  runOutput,
  onClearRunOutput,
  isVideoOn,
  onToggleVideo,
  isMicOn,
  onToggleMic,
  videoRef,
  isWsConnected,
  chatMessages,
  userInput,
  onChangeUserInput,
  selectedHintLevel,
  onChangeHintLevel,
  onSendChat,
  chatEndRef,
}) {
  const tokens = getThemeTokens(theme);
  const [leftTab, setLeftTab] = useState('description');
  const [consoleTab, setConsoleTab] = useState('cases');
  const [customInput, setCustomInput] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [interimVoice, setInterimVoice] = useState('');
  const [aiVoiceEnabled, setAiVoiceEnabled] = useState(false);
  const recognitionRef = useRef(null);
  const lastSpokenIdxRef = useRef(-1);

  const sampleCases = activeProblem?.sample_test_cases || [];
  const speechSupported = typeof window !== 'undefined' && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);

  useEffect(() => {
    if (runOutput) {
      setConsoleTab('output');
    }
  }, [runOutput]);

  useEffect(() => {
    if (!aiVoiceEnabled || typeof window === 'undefined' || !window.speechSynthesis) return;
    if (chatMessages.length === 0) return;
    const lastIdx = chatMessages.length - 1;
    if (lastIdx <= lastSpokenIdxRef.current) return;
    const last = chatMessages[lastIdx];
    if (last?.speaker === 'SYSTEM_AI' && last.message_text) {
      lastSpokenIdxRef.current = lastIdx;
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(last.message_text);
      utter.rate = 1.04;
      window.speechSynthesis.speak(utter);
    }
  }, [chatMessages, aiVoiceEnabled]);

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
      }
      if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const toggleVoiceToText = () => {
    if (!speechSupported) return;
    if (isListening) {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      setIsListening(false);
      setInterimVoice('');
      return;
    }

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    const rec = new SpeechRecognition();
    rec.lang = 'en-US';
    rec.continuous = true;
    rec.interimResults = true;

    rec.onresult = (event) => {
      let finalChunk = '';
      let interimChunk = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const txt = event.results[i][0].transcript;
        if (event.results[i].isFinal) {
          finalChunk += txt + ' ';
        } else {
          interimChunk += txt;
        }
      }
      setInterimVoice(interimChunk);
      if (finalChunk.trim()) {
        onChangeUserInput((prev) => `${prev ? prev.trim() + ' ' : ''}${finalChunk.trim()}`);
      }
    };

    rec.onerror = () => {
      setIsListening(false);
      setInterimVoice('');
    };
    rec.onend = () => {
      setIsListening(false);
      setInterimVoice('');
    };

    recognitionRef.current = rec;
    rec.start();
    setIsListening(true);
  };

  return (
    <motion.div
      key="interview"
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -10 }}
      style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem', height: 'calc(100vh - 125px)', minHeight: '640px' }}
    >
      {/* Top IDE Bar */}
      <div className="saas-card" style={{ padding: '0.75rem 1.15rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <div style={{ width: '30px', height: '30px', borderRadius: '0.5rem', background: 'rgba(139, 92, 246, 0.16)', border: '1px solid rgba(139, 92, 246, 0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#8b5cf6' }}>
              <MessageSquare size={16} />
            </div>
            <span style={{ fontWeight: 700, fontSize: '0.98rem', color: tokens.textPrimary }}>AI Coding Interview IDE</span>
          </div>

          {interview && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexWrap: 'wrap' }}>
              <span className="font-mono" style={{ fontSize: '0.78rem', padding: '0.28rem 0.65rem', borderRadius: '0.5rem', background: 'rgba(59, 130, 246, 0.16)', border: '1px solid rgba(59, 130, 246, 0.4)', color: '#3b82f6', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                <Clock size={13} /> {formatTimer(phaseTimeRemaining)}
              </span>
              {activeProblem && (
                <span style={{ fontSize: '0.8rem', padding: '0.28rem 0.7rem', borderRadius: '0.5rem', background: 'var(--bg-subcard)', border: '1px solid var(--border-subtle)', fontWeight: 600, color: tokens.textPrimary }}>
                  #{activeProblem.frontend_question_id}. {activeProblem.title}
                </span>
              )}
              {activeProblem && (
                <span style={{ fontSize: '0.72rem', fontWeight: 700, padding: '0.22rem 0.6rem', borderRadius: '999px', background: getDiffStyle(activeProblem.difficulty).bg, color: getDiffStyle(activeProblem.difficulty).text }}>
                  {activeProblem.difficulty}
                </span>
              )}
            </div>
          )}
        </div>

        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
          {!interview && (
            <>
              <select value={interviewRole} onChange={(e) => onChangeRole(e.target.value)} className="saas-input" style={{ padding: '0.4rem 0.65rem', fontSize: '0.8rem' }}>
                <option value="Software Engineer">Software Engineer</option>
                <option value="Backend Engineer">Backend Engineer</option>
                <option value="Full-Stack Engineer">Full-Stack Engineer</option>
                <option value="ML Engineer">ML Engineer</option>
              </select>
              <select value={interviewType} onChange={(e) => onChangeType(e.target.value)} className="saas-input" style={{ padding: '0.4rem 0.65rem', fontSize: '0.8rem' }}>
                <option value="DSA">DSA</option>
                <option value="Algorithms">Algorithms</option>
              </select>
              <select value={interviewDiff} onChange={(e) => onChangeDiff(e.target.value)} className="saas-input" style={{ padding: '0.4rem 0.65rem', fontSize: '0.8rem' }}>
                <option value="Easy">Easy</option>
                <option value="Medium">Medium</option>
                <option value="Hard">Hard</option>
              </select>
              <select value={interviewDuration} onChange={(e) => onChangeDuration(Number(e.target.value))} className="saas-input" style={{ padding: '0.4rem 0.65rem', fontSize: '0.8rem' }}>
                <option value={30}>30 min</option>
                <option value={45}>45 min</option>
                <option value={60}>60 min</option>
              </select>
            </>
          )}

          <select value={preferredLanguage} onChange={(e) => onChangeLanguage(e.target.value)} className="saas-input font-mono" style={{ padding: '0.4rem 0.7rem', fontSize: '0.8rem' }}>
            <option value="Java">Java</option>
            <option value="Python">Python</option>
            <option value="C++">C++</option>
            <option value="JavaScript">JavaScript</option>
          </select>

          {!interview ? (
            <button onClick={onStartInterview} disabled={startingInterview} className="saas-btn-primary" style={{ padding: '0.45rem 1rem', fontSize: '0.82rem', display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
              <Play size={14} /> {startingInterview ? 'Starting...' : 'Start Interview'}
            </button>
          ) : (
            <button
              onClick={onFinishInterview}
              disabled={interviewEvaluating}
              style={{ background: '#ef4444', color: '#fff', border: 'none', padding: '0.45rem 1rem', fontWeight: 700, borderRadius: '0.55rem', cursor: 'pointer', fontSize: '0.82rem' }}
            >
              {interviewEvaluating ? 'Evaluating...' : 'Submit & Finish'}
            </button>
          )}
        </div>
      </div>

      {/* 3-Pane LeetCode / CoderPad IDE */}
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(280px, 340px) minmax(420px, 1fr) minmax(320px, 380px)', gap: '0.9rem', flex: 1, minHeight: 0 }}>
        {/* LEFT PANE: Problem Description & Notes */}
        <div className="saas-card" style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden', minHeight: 0 }}>
          <div style={{ display: 'flex', borderBottom: '1px solid var(--border-subtle)', background: 'var(--bg-subcard)', padding: '0.45rem 0.65rem', gap: '0.4rem' }}>
            <button
              onClick={() => setLeftTab('description')}
              style={{ flex: 1, padding: '0.4rem', borderRadius: '0.45rem', border: 'none', cursor: 'pointer', fontSize: '0.78rem', fontWeight: 700, background: leftTab === 'description' ? 'var(--accent-primary)' : 'transparent', color: leftTab === 'description' ? '#fff' : tokens.textSecondary }}
            >
              Problem Description
            </button>
            <button
              onClick={() => setLeftTab('notes')}
              style={{ flex: 1, padding: '0.4rem', borderRadius: '0.45rem', border: 'none', cursor: 'pointer', fontSize: '0.78rem', fontWeight: 700, background: leftTab === 'notes' ? 'var(--accent-primary)' : 'transparent', color: leftTab === 'notes' ? '#fff' : tokens.textSecondary, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '0.3rem' }}
            >
              <FileText size={13} /> Scratchpad
            </button>
          </div>

          {leftTab === 'description' ? (
            <div style={{ flex: 1, overflowY: 'auto', padding: '1rem', fontSize: '0.83rem', color: tokens.textSecondary, lineHeight: 1.6 }}>
              {activeProblem ? (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem', marginBottom: '0.6rem' }}>
                    <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 800, color: tokens.textPrimary }}>
                      #{activeProblem.frontend_question_id}. {activeProblem.title}
                    </h3>
                    <a href={`https://leetcode.com/problems/${activeProblem.title_slug}/`} target="_blank" rel="noreferrer" style={{ color: tokens.accent, flexShrink: 0 }} title="Open on LeetCode">
                      <ExternalLink size={14} />
                    </a>
                  </div>

                  <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', marginBottom: '0.85rem' }}>
                    {(activeProblem.topics || []).map((t) => (
                      <span key={t} style={{ fontSize: '0.7rem', padding: '0.15rem 0.5rem', borderRadius: '0.35rem', background: 'rgba(99, 102, 241, 0.14)', color: tokens.accent, fontWeight: 600 }}>
                        {t}
                      </span>
                    ))}
                  </div>

                  {activeProblem.description_text ? (
                    <div style={{ whiteSpace: 'pre-wrap', color: tokens.textPrimary, fontSize: '0.82rem' }}>
                      {activeProblem.description_text}
                    </div>
                  ) : (
                    <p style={{ margin: 0 }}>
                      Topics: {(activeProblem.topics || []).join(', ')}. Use the LeetCode link above if offline description cache is unavailable.
                    </p>
                  )}
                </>
              ) : (
                <div style={{ textAlign: 'center', marginTop: '3rem', color: tokens.textMuted }}>
                  <Code size={32} style={{ marginBottom: '0.5rem', opacity: 0.6 }} />
                  <div style={{ fontWeight: 700, color: tokens.textPrimary, marginBottom: '0.3rem' }}>Ready for your Mock Interview</div>
                  <div style={{ fontSize: '0.8rem' }}>Configure Role, Difficulty &amp; Duration above, then click Start Interview to load a real problem statement and test cases.</div>
                </div>
              )}
            </div>
          ) : (
            <div style={{ flex: 1, padding: '0.85rem', display: 'flex', flexDirection: 'column' }}>
              <textarea
                value={pseudocode}
                onChange={(e) => onChangePseudocode(e.target.value)}
                placeholder="Private notes, complexity math, or edge-case checklist..."
                className="saas-input font-mono"
                style={{ flex: 1, width: '100%', padding: '0.75rem', fontSize: '0.82rem', resize: 'none' }}
              />
            </div>
          )}
        </div>

        {/* MIDDLE PANE: Monaco Code Editor + Bottom Testcase/Console */}
        <div className="saas-card" style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden', minHeight: 0 }}>
          <div style={{ background: 'var(--bg-subcard)', padding: '0.55rem 0.9rem', borderBottom: '1px solid var(--border-subtle)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="font-mono" style={{ fontSize: '0.8rem', color: tokens.textPrimary, display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 700 }}>
              <Code size={15} color="#3b82f6" /> Solution.{preferredLanguage === 'Python' ? 'py' : preferredLanguage === 'Java' ? 'java' : preferredLanguage === 'C++' ? 'cpp' : 'js'}
            </span>
            {interview && (
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <button
                  onClick={() => onRunCode(consoleTab === 'custom' ? customInput : null)}
                  disabled={runningInterviewCode}
                  style={{ background: '#10b981', color: '#fff', border: 'none', padding: '0.35rem 0.85rem', borderRadius: '0.45rem', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
                >
                  <Play size={12} /> {runningInterviewCode ? 'Running...' : 'Run Code'}
                </button>
              </div>
            )}
          </div>

          <div style={{ flex: 1, position: 'relative', minHeight: '220px' }}>
            <Editor
              height="100%"
              theme={tokens.isDark ? 'vs-dark' : 'light'}
              language={getMonacoLang(preferredLanguage)}
              value={code}
              onChange={(val) => onChangeCode(val || '')}
              options={{
                fontSize: 13.5,
                minimap: { enabled: false },
                scrollBeyondLastLine: false,
                automaticLayout: true,
                tabSize: 4,
                padding: { top: 10 },
              }}
            />
          </div>

          {/* Bottom LeetCode-style Console Drawer */}
          <div style={{ height: '195px', borderTop: '1px solid var(--border-subtle)', display: 'flex', flexDirection: 'column', background: tokens.isDark ? '#090c12' : '#f8fafc' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.35rem 0.75rem', borderBottom: '1px solid var(--border-subtle)', background: 'var(--bg-subcard)' }}>
              <div style={{ display: 'flex', gap: '0.35rem' }}>
                {[
                  { id: 'cases', label: `Testcases (${sampleCases.length})` },
                  { id: 'custom', label: 'Custom Input' },
                  { id: 'output', label: 'Console Output' },
                ].map((t) => (
                  <button
                    key={t.id}
                    onClick={() => setConsoleTab(t.id)}
                    style={{
                      padding: '0.25rem 0.6rem',
                      borderRadius: '0.35rem',
                      border: 'none',
                      cursor: 'pointer',
                      fontSize: '0.74rem',
                      fontWeight: 700,
                      background: consoleTab === t.id ? 'var(--accent-primary)' : 'transparent',
                      color: consoleTab === t.id ? '#fff' : tokens.textSecondary,
                    }}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              {runOutput && (
                <button onClick={onClearRunOutput} style={{ background: 'none', border: 'none', color: tokens.textMuted, fontSize: '0.72rem', cursor: 'pointer' }}>
                  Clear
                </button>
              )}
            </div>

            <div className="font-mono" style={{ flex: 1, overflowY: 'auto', padding: '0.65rem 0.85rem', fontSize: '0.76rem' }}>
              {consoleTab === 'cases' && (
                sampleCases.length === 0 ? (
                  <div style={{ color: tokens.textMuted }}>Start an interview to load sample test cases, or switch to Custom Input.</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                    {sampleCases.map((tc, i) => (
                      <div key={i} className="saas-subcard" style={{ padding: '0.45rem 0.65rem' }}>
                        <div style={{ fontSize: '0.7rem', color: tokens.textMuted, fontWeight: 700 }}>Case {i + 1}</div>
                        <pre style={{ margin: '0.15rem 0 0', whiteSpace: 'pre-wrap', color: tokens.textPrimary }}>{tc.raw_input}</pre>
                      </div>
                    ))}
                  </div>
                )
              )}

              {consoleTab === 'custom' && (
                <textarea
                  value={customInput}
                  onChange={(e) => setCustomInput(e.target.value)}
                  placeholder="Enter custom test input lines (e.g. [2,7,11,15]\n9)..."
                  className="saas-input font-mono"
                  style={{ width: '100%', height: '100%', padding: '0.5rem', fontSize: '0.76rem', resize: 'none' }}
                />
              )}

              {consoleTab === 'output' && (
                !runOutput ? (
                  <div style={{ color: tokens.textMuted }}>Click &quot;Run Code&quot; to execute your {preferredLanguage} solution.</div>
                ) : (
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginBottom: '0.4rem', fontWeight: 700, color: runOutput.executed && !runOutput.stderr ? '#10b981' : '#f59e0b' }}>
                      {runOutput.executed && !runOutput.stderr ? <CheckCircle size={13} /> : <AlertCircle size={13} />}
                      <span>{runOutput.executed ? `${runOutput.language} Executed (${runOutput.runtime_ms ?? 0} ms)` : `${runOutput.language || ''} Execution Notice`}</span>
                    </div>
                    {runOutput.stderr && <pre style={{ margin: '0 0 0.4rem', color: '#ef4444', whiteSpace: 'pre-wrap' }}>{runOutput.stderr}</pre>}
                    {(runOutput.results || []).map((tc) => (
                      <div key={tc.case} style={{ marginBottom: '0.35rem', borderLeft: `3px solid ${tc.error ? '#ef4444' : '#10b981'}`, paddingLeft: '0.55rem' }}>
                        <div style={{ color: tokens.textSecondary }}>Case {tc.case} Input: {tc.input}</div>
                        <div style={{ color: tc.error ? '#ef4444' : '#10b981' }}>{tc.error ? tc.error : `Output: ${tc.output}`}</div>
                      </div>
                    ))}
                    {runOutput.stdout && <pre style={{ margin: 0, whiteSpace: 'pre-wrap', color: tokens.textPrimary }}>{runOutput.stdout}</pre>}
                  </div>
                )
              )}
            </div>
          </div>
        </div>

        {/* RIGHT PANE: Video/Voice + Code-Aware AI Interviewer */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', minHeight: 0 }}>
          {/* Compact Camera / Audio Bar */}
          <div className="saas-card" style={{ overflow: 'hidden' }}>
            <div style={{ position: 'relative', width: '100%', height: '126px', background: '#06080d', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <video ref={videoRef} autoPlay playsInline muted style={{ width: '100%', height: '100%', objectFit: 'cover', display: isVideoOn ? 'block' : 'none' }} />
              {!isVideoOn && <VideoOff size={24} color="#64748b" />}
              <div style={{ position: 'absolute', bottom: '0.45rem', left: '0.5rem', right: '0.5rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '0.7rem', background: 'rgba(0,0,0,0.7)', color: '#fff', padding: '0.18rem 0.45rem', borderRadius: '0.3rem', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                  <span style={{ width: 7, height: 7, borderRadius: '50%', background: isWsConnected ? '#10b981' : '#64748b' }} />
                  {isWsConnected ? 'Live AI Stream' : 'Standby'}
                </span>
                <div style={{ display: 'flex', gap: '0.3rem' }}>
                  <button onClick={onToggleVideo} title="Toggle Camera" style={{ background: isVideoOn ? '#10b981' : 'rgba(100,116,139,0.85)', border: 'none', color: '#fff', padding: '0.3rem', borderRadius: '0.3rem', cursor: 'pointer' }}>
                    {isVideoOn ? <Video size={13} /> : <VideoOff size={13} />}
                  </button>
                  <button onClick={onToggleMic} title="Toggle Mic" style={{ background: isMicOn ? '#10b981' : 'rgba(100,116,139,0.85)', border: 'none', color: '#fff', padding: '0.3rem', borderRadius: '0.3rem', cursor: 'pointer' }}>
                    {isMicOn ? <Mic size={13} /> : <MicOff size={13} />}
                  </button>
                  <button onClick={() => setAiVoiceEnabled(!aiVoiceEnabled)} title="Toggle AI Voice Readout" style={{ background: aiVoiceEnabled ? '#6366f1' : 'rgba(100,116,139,0.85)', border: 'none', color: '#fff', padding: '0.3rem', borderRadius: '0.3rem', cursor: 'pointer' }}>
                    {aiVoiceEnabled ? <Volume2 size={13} /> : <VolumeX size={13} />}
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Socratic AI Interviewer Stream + Voice-to-Text */}
          <div className="saas-card" style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', minHeight: 0 }}>
            <div style={{ background: 'var(--bg-subcard)', padding: '0.5rem 0.8rem', borderBottom: '1px solid var(--border-subtle)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem' }}>
              <span style={{ fontSize: '0.8rem', color: tokens.textPrimary, display: 'flex', alignItems: 'center', gap: '0.35rem', fontWeight: 700 }}>
                <Sparkles size={14} color="#8b5cf6" /> AI Interviewer
              </span>
              {interview && (
                <div style={{ display: 'flex', gap: '0.3rem', alignItems: 'center' }}>
                  <select value={selectedHintLevel} onChange={(e) => onChangeHintLevel(e.target.value)} className="saas-input" style={{ fontSize: '0.72rem', padding: '0.2rem 0.35rem' }}>
                    <option value="CLARIFICATION">Clarify</option>
                    <option value="SMALL_NUDGE">Nudge</option>
                    <option value="APPROACH_OUTLINE">Outline</option>
                  </select>
                  <button
                    onClick={() => onSendChat(selectedHintLevel)}
                    style={{ background: 'rgba(139, 92, 246, 0.16)', border: '1px solid rgba(139, 92, 246, 0.4)', color: '#a78bfa', padding: '0.22rem 0.5rem', borderRadius: '0.35rem', fontSize: '0.72rem', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.25rem', fontWeight: 600 }}
                  >
                    <HelpCircle size={12} /> Hint
                  </button>
                </div>
              )}
            </div>

            <div style={{ flex: 1, padding: '0.85rem', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
              {chatMessages.length === 0 ? (
                <div style={{ textAlign: 'center', color: tokens.textMuted, marginTop: '3rem', fontSize: '0.82rem' }}>
                  Click <strong>Start Interview</strong> to launch your live coding &amp; voice session.
                </div>
              ) : (
                chatMessages.map((msg, idx) => (
                  <div
                    key={idx}
                    style={{
                      alignSelf: msg.speaker === 'SYSTEM_AI' ? 'flex-start' : 'flex-end',
                      maxWidth: '92%',
                      background: msg.speaker === 'SYSTEM_AI' ? 'var(--bg-subcard)' : 'linear-gradient(135deg, #4f46e5, #7c3aed)',
                      color: msg.speaker === 'SYSTEM_AI' ? tokens.textPrimary : '#ffffff',
                      borderRadius: '0.65rem',
                      padding: '0.65rem 0.85rem',
                      border: msg.speaker === 'SYSTEM_AI' ? '1px solid var(--border-subtle)' : 'none',
                    }}
                  >
                    <div style={{ fontSize: '0.66rem', opacity: 0.75, marginBottom: '0.2rem', display: 'flex', justifyContent: 'space-between', gap: '0.75rem', fontWeight: 700 }}>
                      <span>{msg.speaker === 'SYSTEM_AI' ? 'AI Interviewer' : user?.username || 'You'}</span>
                      <span>{msg.timestamp}</span>
                    </div>
                    <p style={{ margin: 0, fontSize: '0.82rem', lineHeight: 1.48, whiteSpace: 'pre-wrap' }}>{msg.message_text}</p>
                  </div>
                ))
              )}
              <div ref={chatEndRef} />
            </div>

            {isListening && (
              <div style={{ padding: '0.35rem 0.75rem', background: 'rgba(239, 68, 68, 0.12)', borderTop: '1px solid rgba(239, 68, 68, 0.3)', fontSize: '0.74rem', color: '#ef4444', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                <Mic size={12} /> Listening... {interimVoice || 'Speak your explanation'}
              </div>
            )}

            <div style={{ padding: '0.6rem', background: 'var(--bg-subcard)', borderTop: '1px solid var(--border-subtle)', display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
              {speechSupported && (
                <button
                  type="button"
                  disabled={!interview}
                  onClick={toggleVoiceToText}
                  title={isListening ? 'Stop Voice-to-Text' : 'Speak (Voice-to-Text)'}
                  style={{
                    padding: '0.52rem',
                    borderRadius: '0.5rem',
                    border: 'none',
                    cursor: interview ? 'pointer' : 'not-allowed',
                    background: isListening ? '#ef4444' : 'rgba(99, 102, 241, 0.15)',
                    color: isListening ? '#fff' : tokens.accent,
                  }}
                >
                  {isListening ? <MicOff size={15} /> : <Mic size={15} />}
                </button>
              )}
              <input
                type="text"
                disabled={!interview}
                value={userInput}
                onChange={(e) => onChangeUserInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && onSendChat(null)}
                placeholder={interview ? 'Explain approach, complexity, or ask to review code...' : 'Start session to chat...'}
                className="saas-input"
                style={{ flex: 1, padding: '0.5rem 0.7rem', fontSize: '0.8rem' }}
              />
              <button
                disabled={!interview}
                onClick={() => onSendChat(null)}
                className="saas-btn-primary"
                style={{ padding: '0.52rem 0.78rem' }}
              >
                <Send size={14} />
              </button>
            </div>
          </div>
        </div>
      </div>
    </motion.div>
  );
}
