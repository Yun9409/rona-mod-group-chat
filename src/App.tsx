import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Check,
  CheckCircle2,
  Loader2,
  MessageSquare,
  Plus,
  RefreshCw,
  Send,
  Settings2,
  Sparkles,
  Square,
  Trash2,
  User,
  UserCheck,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  RonaGroupChatCharacterSummary,
  RonaGroupChatMessageRecord,
  RonaGroupChatSessionRecord,
  RonaGroupChatStateSnapshot,
  RonaGroupWorldviewRecord,
  RonaWorkshopLorebookEntry,
} from './rona-sdk';

type ActiveTab = 'chat' | 'worldviews' | 'room';

interface ToastState {
  message: string;
  isError: boolean;
}

const TURN_MODE_LABELS: Record<'auto' | 'round_robin' | 'manual', string> = {
  auto: '자동 화자 선택',
  round_robin: '순서대로 발언',
  manual: '직접 화자 지명',
};

export const App: React.FC = () => {
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const [tab, setTab] = useState<ActiveTab>('chat');
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<ToastState | null>(null);

  const [sessions, setSessions] = useState<RonaGroupChatSessionRecord[]>([]);
  const [worldviews, setWorldviews] = useState<RonaGroupWorldviewRecord[]>([]);
  const [characters, setCharacters] = useState<RonaGroupChatCharacterSummary[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string>('');
  const [selectedWorldviewId, setSelectedWorldviewId] = useState<string>('');
  const [llmLabel, setLlmLabel] = useState<string>('');

  const [composerText, setComposerText] = useState('');
  const [autoSpeak, setAutoSpeak] = useState(false);
  const [runningTurn, setRunningTurn] = useState(false);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [savingRoom, setSavingRoom] = useState(false);
  const [savingWv, setSavingWv] = useState(false);

  const showToast = useCallback((message: string, isError = false) => {
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    setToast({ message, isError });
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = null;
      setToast(null);
    }, isError ? 8000 : 4500);
  }, []);

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeSessionId) || sessions[0] || null,
    [sessions, activeSessionId]
  );

  const activeWorldview = useMemo(
    () => worldviews.find((w) => w.id === selectedWorldviewId) || worldviews[0] || null,
    [worldviews, selectedWorldviewId]
  );

  const charMap = useMemo(() => {
    const map = new Map<string, RonaGroupChatCharacterSummary>();
    for (const c of characters) map.set(c.id, c);
    return map;
  }, [characters]);

  const applySnapshot = useCallback((snap: RonaGroupChatStateSnapshot | null) => {
    if (!snap) return;
    const nextSessions = Array.isArray(snap.sessions) ? snap.sessions : [];
    const nextWvs = Array.isArray(snap.worldviews) ? snap.worldviews : [];
    const nextChars = Array.isArray(snap.characters) ? snap.characters : [];
    setSessions(nextSessions);
    setWorldviews(nextWvs);
    setCharacters(nextChars);
    if (typeof snap.autoPlayVoice === 'boolean') setAutoSpeak(snap.autoPlayVoice);
    if (snap.activeLlmSummary?.label) setLlmLabel(snap.activeLlmSummary.label);
    setActiveSessionId((prev) =>
      prev && nextSessions.some((s) => s.id === prev) ? prev : nextSessions[0]?.id || ''
    );
    setSelectedWorldviewId((prev) =>
      prev && nextWvs.some((w) => w.id === prev) ? prev : nextWvs[0]?.id || ''
    );
  }, []);

  const refreshState = useCallback(async (quiet = false) => {
    if (!window.rona?.groupChat) {
      setLoading(false);
      return;
    }
    if (!quiet) setLoading(true);
    try {
      const snap = await window.rona.groupChat.getState();
      applySnapshot(snap);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '그룹 대화 상태를 불러오지 못했습니다.', true);
    } finally {
      if (!quiet) setLoading(false);
    }
  }, [applySnapshot, showToast]);

  useEffect(() => {
    void (async () => {
      try {
        const info = await window.rona?.info?.get?.();
        if (info?.theme) {
          document.documentElement.classList.toggle('dark', info.theme === 'dark');
        }
        const lp = info?.launchPayload as { tab?: string; sessionId?: string } | undefined;
        if (lp?.tab === 'worldviews') setTab('worldviews');
        else if (lp?.tab === 'room') setTab('room');
        if (lp?.sessionId) setActiveSessionId(lp.sessionId);
      } catch {
        /* standalone */
      }
    })();
    const unsub = window.rona?.ui?.onThemeChange?.((theme) => {
      document.documentElement.classList.toggle('dark', theme === 'dark');
    });
    void refreshState();
    return () => {
      unsub?.();
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, [refreshState]);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeSession?.messages?.length]);

  const handleCreateSession = async () => {
    if (!window.rona?.groupChat) return;
    const initialMembers = characters.slice(0, 2).map((c) => c.id);
    const created: RonaGroupChatSessionRecord = {
      id: `group-${Date.now()}`,
      name: `그룹 대화방 ${sessions.length + 1}`,
      memberCharIds: initialMembers,
      worldviewId: worldviews[0]?.id,
      customScenario: '',
      authorNote: '',
      turnMode: 'auto',
      autoChainReplies: 2,
      messages: [],
      ltmLastSummarizedCount: 0,
      updatedAt: new Date().toISOString(),
    };
    try {
      const res = await window.rona.groupChat.saveSession(created);
      const saved = res.session || created;
      setSessions((prev) => [saved, ...prev.filter((s) => s.id !== saved.id)]);
      setActiveSessionId(saved.id);
      setTab('room');
      showToast(`"${saved.name}" 방을 만들었습니다. 참여 캐릭터를 확인해 주세요.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '새 그룹 대화방을 만들지 못했습니다.', true);
    }
  };

  const handleSaveSessionPatch = async (patch: Partial<RonaGroupChatSessionRecord>, silent = false) => {
    if (!activeSession || !window.rona?.groupChat) return;
    const next: RonaGroupChatSessionRecord = {
      ...activeSession,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    setSessions((prev) => prev.map((s) => (s.id === next.id ? next : s)));
    setSavingRoom(true);
    try {
      const res = await window.rona.groupChat.saveSession(next);
      if (res.session) {
        setSessions((prev) => prev.map((s) => (s.id === res.session.id ? res.session : s)));
      }
      if (!silent) showToast('대화방 설정을 저장했습니다.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '대화방 저장에 실패했습니다.', true);
    } finally {
      setSavingRoom(false);
    }
  };

  const handleDeleteSession = async (id: string) => {
    if (!window.rona?.groupChat) return;
    try {
      await window.rona.groupChat.deleteSession(id);
      setSessions((prev) => {
        const next = prev.filter((s) => s.id !== id);
        if (activeSessionId === id) setActiveSessionId(next[0]?.id || '');
        return next;
      });
      showToast('그룹 대화방을 삭제했습니다.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '대화방 삭제에 실패했습니다.', true);
    }
  };

  const handleRunTurn = async (opts?: { userMessage?: string; targetSpeakerCharId?: string; continueChain?: boolean }) => {
    if (!activeSession || !window.rona?.groupChat || runningTurn) return;
    if (activeSession.memberCharIds.length === 0) {
      showToast('방 설정에서 참여 캐릭터를 먼저 1명 이상 추가해 주세요.', true);
      setTab('room');
      return;
    }
    const msg = opts?.userMessage?.trim();
    if (msg) setComposerText('');
    setRunningTurn(true);
    try {
      const res = await window.rona.groupChat.runTurn({
        sessionId: activeSession.id,
        userMessage: msg || undefined,
        targetSpeakerCharId: opts?.targetSpeakerCharId,
        continueChain: opts?.continueChain,
        maxReplies: opts?.targetSpeakerCharId ? 1 : activeSession.autoChainReplies || 1,
        speakReplies: autoSpeak,
      });
      if (!res.ok) {
        throw new Error(res.error || '그룹 대화 응답 생성에 실패했습니다.');
      }
      if (res.session) {
        setSessions((prev) => prev.map((s) => (s.id === res.session!.id ? res.session! : s)));
      } else {
        await refreshState(true);
      }
      if (autoSpeak && res.appendedMessages && res.appendedMessages.length > 0) {
        const lastAi = [...res.appendedMessages].reverse().find((m) => m.role === 'assistant');
        if (lastAi) {
          void handleSpeakMessage(lastAi);
        }
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '대화 생성 중 오류가 발생했습니다.', true);
    } finally {
      setRunningTurn(false);
    }
  };

  const handleStopTurn = async () => {
    if (!window.rona?.groupChat) return;
    try {
      await window.rona.groupChat.stopTurn();
      setRunningTurn(false);
      showToast('응답 생성을 중지했습니다.');
    } catch {
      setRunningTurn(false);
    }
  };

  const handleSpeakMessage = async (msg: RonaGroupChatMessageRecord) => {
    if (!window.rona?.groupChat) return;
    if (speakingMessageId === msg.id) {
      await window.rona.groupChat.speakMessage({ messageId: msg.id, text: '', stop: true }).catch(() => {});
      setSpeakingMessageId(null);
      return;
    }
    setSpeakingMessageId(msg.id);
    try {
      const res = await window.rona.groupChat.speakMessage({
        messageId: msg.id,
        text: msg.content,
        speakerCharId: msg.speakerCharId,
      });
      if (!res.ok && res.error) {
        showToast(res.error, true);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '음성 낭독에 실패했습니다.', true);
    } finally {
      setSpeakingMessageId(null);
    }
  };

  const handleDeleteMessage = async (msgId: string) => {
    if (!activeSession) return;
    const nextMessages = activeSession.messages.filter((m) => m.id !== msgId);
    await handleSaveSessionPatch({ messages: nextMessages }, true);
  };

  const handleCreateWorldview = async () => {
    if (!window.rona?.groupChat) return;
    const fresh: RonaGroupWorldviewRecord = {
      id: `wv-${Date.now()}`,
      name: `새 세계관 ${worldviews.length + 1}`,
      description: '',
      scenario: '',
      lorebook: [],
      updatedAt: new Date().toISOString(),
    };
    try {
      const res = await window.rona.groupChat.saveWorldview(fresh);
      const saved = res.worldview || fresh;
      setWorldviews((prev) => [saved, ...prev.filter((w) => w.id !== saved.id)]);
      setSelectedWorldviewId(saved.id);
      showToast(`"${saved.name}" 세계관을 만들었습니다.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '세계관 생성에 실패했습니다.', true);
    }
  };

  const handleUpdateWorldviewLocal = (patch: Partial<RonaGroupWorldviewRecord>) => {
    if (!activeWorldview) return;
    const next = { ...activeWorldview, ...patch, updatedAt: new Date().toISOString() };
    setWorldviews((prev) => prev.map((w) => (w.id === next.id ? next : w)));
  };

  const handleSaveWorldview = async () => {
    if (!activeWorldview || !window.rona?.groupChat) return;
    setSavingWv(true);
    try {
      const res = await window.rona.groupChat.saveWorldview(activeWorldview);
      if (res.worldview) {
        setWorldviews((prev) => prev.map((w) => (w.id === res.worldview.id ? res.worldview : w)));
      }
      showToast(`"${activeWorldview.name}" 세계관을 저장했습니다.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '세계관 저장에 실패했습니다.', true);
    } finally {
      setSavingWv(false);
    }
  };

  const handleDeleteWorldview = async (id: string) => {
    if (!window.rona?.groupChat) return;
    try {
      await window.rona.groupChat.deleteWorldview(id);
      setWorldviews((prev) => {
        const next = prev.filter((w) => w.id !== id);
        if (selectedWorldviewId === id) setSelectedWorldviewId(next[0]?.id || '');
        return next;
      });
      showToast('세계관을 삭제했습니다.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '세계관 삭제에 실패했습니다.', true);
    }
  };

  const handleAddLoreEntry = () => {
    if (!activeWorldview) return;
    const entry: RonaWorkshopLorebookEntry = {
      id: `lore-${Date.now()}`,
      name: `로어 항목 ${(activeWorldview.lorebook?.length || 0) + 1}`,
      keys: [],
      content: '',
      enabled: true,
      alwaysActive: false,
      insertionOrder: 100,
    };
    handleUpdateWorldviewLocal({ lorebook: [...(activeWorldview.lorebook || []), entry] });
  };

  const toggleMember = (charId: string) => {
    if (!activeSession) return;
    const exists = activeSession.memberCharIds.includes(charId);
    const nextIds = exists
      ? activeSession.memberCharIds.filter((id) => id !== charId)
      : [...activeSession.memberCharIds, charId];
    void handleSaveSessionPatch({ memberCharIds: nextIds }, true);
  };

  const memberCharacters = useMemo(() => {
    if (!activeSession) return [];
    return activeSession.memberCharIds
      .map((id) => charMap.get(id))
      .filter((c): c is RonaGroupChatCharacterSummary => Boolean(c));
  }, [activeSession, charMap]);

  return (
    <div className="h-full flex flex-col overflow-hidden bg-[var(--kora-bg)] text-[var(--kora-text)]">
      {/* Top Bar */}
      <header className="shrink-0 px-3.5 sm:px-6 pt-3 pb-2.5 border-b border-[var(--kora-border)] bg-[var(--kora-header)] backdrop-blur-md space-y-2.5">
        <div className="max-w-4xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="w-10 h-10 rounded-[12px] flex items-center justify-center shrink-0"
              style={{
                backgroundColor: 'color-mix(in srgb, #EC4899 14%, transparent)',
                border: '1px solid color-mix(in srgb, #EC4899 28%, transparent)',
                color: '#EC4899',
              }}
            >
              <Users className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-bold truncate">그룹 대화</h1>
              <p className="text-[11px] text-[var(--kora-text-muted)] truncate">
                {llmLabel ? `현재 엔진 · ${llmLabel}` : '다중 캐릭터 대화 · 세계관 · 화자별 낭독'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setAutoSpeak((v) => !v)}
              className={`min-h-[44px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 ${
                autoSpeak
                  ? 'bg-pink-500/15 text-pink-600 dark:text-pink-300 border border-pink-500/40'
                  : 'kora-btn-glass'
              }`}
            >
              {autoSpeak ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
              <span className="hidden sm:inline">{autoSpeak ? '자동 낭독 켜짐' : '자동 낭독 꺼짐'}</span>
            </button>
            <button
              type="button"
              onClick={() => void refreshState()}
              disabled={loading}
              className="kora-btn-glass min-h-[44px] min-w-[44px] px-3 rounded-xl text-xs font-semibold inline-flex items-center justify-center"
              title="새로고침"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        <div className="max-w-4xl mx-auto grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-[var(--kora-surface-2)] border border-[var(--kora-border)]">
          <button
            type="button"
            onClick={() => setTab('chat')}
            className={`min-h-[44px] rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition ${
              tab === 'chat' ? 'kora-btn-primary' : 'text-[var(--kora-text-secondary)]'
            }`}
          >
            <MessageSquare className="w-4 h-4 shrink-0" />
            <span className="truncate">대화방</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('room')}
            className={`min-h-[44px] rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition ${
              tab === 'room' ? 'kora-btn-primary' : 'text-[var(--kora-text-secondary)]'
            }`}
          >
            <Settings2 className="w-4 h-4 shrink-0" />
            <span className="truncate">참여자 · 순서</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('worldviews')}
            className={`min-h-[44px] rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition ${
              tab === 'worldviews' ? 'kora-btn-primary' : 'text-[var(--kora-text-secondary)]'
            }`}
          >
            <BookOpen className="w-4 h-4 shrink-0" />
            <span className="truncate">세계관 · 로어</span>
          </button>
        </div>
      </header>

      {/* Main Content */}
      {tab === 'chat' && (
        <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
          {/* Session Picker + Direct Speaker Strip */}
          <div className="shrink-0 px-3.5 sm:px-6 py-2.5 border-b border-[var(--kora-border)] bg-[var(--kora-surface-1)]">
            <div className="max-w-4xl mx-auto space-y-2">
              <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
                <button
                  type="button"
                  onClick={() => void handleCreateSession()}
                  className="kora-btn-primary min-h-[44px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  <span>새 그룹방</span>
                </button>
                {sessions.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setActiveSessionId(s.id)}
                    className={`min-h-[44px] px-3.5 rounded-xl border text-xs font-semibold shrink-0 max-w-[180px] truncate transition ${
                      activeSession?.id === s.id
                        ? 'border-pink-500 bg-pink-500/12 text-pink-600 dark:text-pink-200'
                        : 'kora-btn-glass text-[var(--kora-text-secondary)]'
                    }`}
                  >
                    {s.name}
                  </button>
                ))}
              </div>

              {activeSession && memberCharacters.length > 0 && (
                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                  <span className="text-[11px] font-semibold text-[var(--kora-text-muted)] shrink-0 mr-1">
                    지명 발언:
                  </span>
                  {memberCharacters.map((ch) => (
                    <button
                      key={ch.id}
                      type="button"
                      disabled={runningTurn}
                      onClick={() => void handleRunTurn({ targetSpeakerCharId: ch.id })}
                      className="kora-btn-glass min-h-[38px] px-2.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 disabled:opacity-50"
                      title={`${ch.name} 즉시 발언`}
                    >
                      {ch.avatar ? (
                        <img src={ch.avatar} alt={ch.name} className="w-5 h-5 rounded-full object-cover shrink-0" />
                      ) : (
                        <User className="w-3.5 h-3.5 shrink-0 opacity-75" />
                      )}
                      <span className="max-w-[96px] truncate">{ch.name}</span>
                    </button>
                  ))}
                  <span className="text-[11px] px-2 py-1 rounded-lg bg-[var(--kora-surface-2)] text-[var(--kora-text-muted)] shrink-0 ml-auto">
                    {TURN_MODE_LABELS[activeSession.turnMode]} · 연쇄 {activeSession.autoChainReplies}회
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto overflow-x-hidden px-3.5 sm:px-6 py-4">
            <div className="max-w-4xl mx-auto space-y-3">
              {!activeSession ? (
                <div className="kora-surface rounded-2xl p-8 text-center space-y-3">
                  <Users className="w-8 h-8 mx-auto text-pink-500 opacity-80" />
                  <p className="text-sm font-semibold">아직 생성된 그룹 대화방이 없습니다.</p>
                  <p className="text-xs text-[var(--kora-text-muted)]">
                    새 그룹방을 만들고 여러 캐릭터와 함께 대화를 시작해 보세요.
                  </p>
                  <button
                    type="button"
                    onClick={() => void handleCreateSession()}
                    className="kora-btn-primary min-h-[44px] px-5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Plus className="w-4 h-4" />
                    <span>첫 그룹방 만들기</span>
                  </button>
                </div>
              ) : activeSession.messages.length === 0 ? (
                <div className="kora-surface rounded-2xl p-8 text-center space-y-2">
                  <p className="text-sm font-semibold">{activeSession.name}</p>
                  <p className="text-xs text-[var(--kora-text-muted)]">
                    참여 캐릭터 {memberCharacters.length}명 · 아래 입력창에 대사를 보내거나 위에서 캐릭터를 눌러 바로 발언하게 하세요.
                  </p>
                </div>
              ) : (
                activeSession.messages.map((msg) => {
                  const isUser = msg.role === 'user';
                  const speaker = msg.speakerCharId ? charMap.get(msg.speakerCharId) : undefined;
                  const isSpeaking = speakingMessageId === msg.id;

                  return (
                    <div
                      key={msg.id}
                      className={`flex gap-2.5 ${isUser ? 'justify-end' : 'justify-start'}`}
                    >
                      {!isUser && (
                        <div className="w-9 h-9 rounded-full overflow-hidden shrink-0 border border-[var(--kora-border)] bg-[var(--kora-surface-2)] flex items-center justify-center mt-0.5">
                          {speaker?.avatar ? (
                            <img src={speaker.avatar} alt={msg.speakerName} className="w-full h-full object-cover" />
                          ) : (
                            <User className="w-4 h-4 text-[var(--kora-text-muted)]" />
                          )}
                        </div>
                      )}

                      <div
                        className={`max-w-[85%] sm:max-w-[78%] rounded-2xl px-3.5 py-2.5 space-y-1.5 border ${
                          isUser
                            ? 'bg-sky-500/14 border-sky-500/30 text-[var(--kora-text)]'
                            : 'kora-surface text-[var(--kora-text)]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold truncate">
                            {msg.speakerName || (isUser ? '나' : '캐릭터')}
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            {!isUser && (
                              <button
                                type="button"
                                onClick={() => void handleSpeakMessage(msg)}
                                className={`min-h-[32px] px-2 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 ${
                                  isSpeaking
                                    ? 'bg-rose-500/15 text-rose-500'
                                    : 'hover:bg-[var(--kora-surface-2)] text-[var(--kora-text-secondary)]'
                                }`}
                                title="화자 음성으로 낭독"
                              >
                                {isSpeaking ? <Square className="w-3 h-3 fill-current" /> : <Volume2 className="w-3.5 h-3.5" />}
                                <span>{isSpeaking ? '정지' : '낭독'}</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => void handleDeleteMessage(msg.id)}
                              className="min-h-[32px] min-w-[32px] rounded-lg inline-flex items-center justify-center text-[var(--kora-text-muted)] hover:text-rose-500"
                              title="메시지 삭제"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        <div className="text-xs sm:text-sm leading-relaxed whitespace-pre-wrap break-words">
                          {msg.content}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
              {runningTurn && (
                <div className="flex items-center gap-2 text-xs text-pink-500 font-semibold px-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>캐릭터가 대사를 작성하는 중입니다...</span>
                </div>
              )}
              <div ref={scrollEndRef} />
            </div>
          </div>

          {/* Composer */}
          {activeSession && (
            <div className="shrink-0 px-3.5 sm:px-6 py-3 border-t border-[var(--kora-border)] bg-[var(--kora-surface-1)]">
              <div className="max-w-4xl mx-auto flex flex-wrap sm:flex-nowrap items-end gap-2">
                <textarea
                  rows={2}
                  value={composerText}
                  onChange={(e) => setComposerText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      if (composerText.trim()) void handleRunTurn({ userMessage: composerText });
                    }
                  }}
                  placeholder="그룹 대화방에 보낼 대사나 상황을 입력하세요"
                  className="kora-input flex-1 min-w-[200px] px-3.5 py-2.5 rounded-2xl text-xs sm:text-sm resize-none"
                />
                <div className="flex items-center gap-1.5 shrink-0 w-full sm:w-auto justify-end">
                  {runningTurn ? (
                    <button
                      type="button"
                      onClick={() => void handleStopTurn()}
                      className="min-h-[44px] px-4 rounded-xl text-xs font-semibold bg-rose-500/15 text-rose-600 dark:text-rose-300 border border-rose-500/35 inline-flex items-center gap-1.5"
                    >
                      <Square className="w-3.5 h-3.5 fill-current" />
                      <span>중지</span>
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleRunTurn({ continueChain: true })}
                        className="kora-btn-glass min-h-[44px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <Sparkles className="w-4 h-4 text-pink-500" />
                        <span>이어 말하기</span>
                      </button>
                      <button
                        type="button"
                        disabled={!composerText.trim()}
                        onClick={() => void handleRunTurn({ userMessage: composerText })}
                        className="kora-btn-primary min-h-[44px] px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-45"
                      >
                        <Send className="w-4 h-4" />
                        <span>전송</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'room' && (
        <div className="flex-1 overflow-y-auto overflow-x-hidden px-3.5 sm:px-6 py-4 pb-24">
          <div className="max-w-3xl mx-auto space-y-4">
            {!activeSession ? (
              <div className="kora-surface rounded-2xl p-6 text-center text-xs text-[var(--kora-text-muted)]">
                편집할 그룹 대화방이 없습니다. 먼저 새 그룹방을 만들어 주세요.
              </div>
            ) : (
              <>
                <section className="kora-surface rounded-2xl p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-bold">대화방 기본 설정</h2>
                    <button
                      type="button"
                      onClick={() => void handleDeleteSession(activeSession.id)}
                      className="kora-btn-glass min-h-[40px] px-3 rounded-xl text-xs font-semibold text-rose-500 inline-flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>방 삭제</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="space-y-1 block">
                      <span className="text-xs font-semibold text-[var(--kora-text-secondary)]">대화방 이름</span>
                      <input
                        type="text"
                        value={activeSession.name}
                        onChange={(e) =>
                          setSessions((prev) =>
                            prev.map((s) => (s.id === activeSession.id ? { ...s, name: e.target.value } : s))
                          )
                        }
                        className="kora-input w-full min-h-[44px] px-3 rounded-xl text-xs"
                      />
                    </label>

                    <label className="space-y-1 block">
                      <span className="text-xs font-semibold text-[var(--kora-text-secondary)]">연결 세계관</span>
                      <select
                        value={activeSession.worldviewId || ''}
                        onChange={(e) =>
                          void handleSaveSessionPatch({ worldviewId: e.target.value || undefined }, true)
                        }
                        className="kora-input w-full min-h-[44px] px-3 rounded-xl text-xs"
                      >
                        <option value="">연결 안 함</option>
                        {worldviews.map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.name}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="space-y-1 block">
                      <span className="text-xs font-semibold text-[var(--kora-text-secondary)]">발언 순서 방식</span>
                      <select
                        value={activeSession.turnMode}
                        onChange={(e) =>
                          void handleSaveSessionPatch(
                            { turnMode: e.target.value as 'auto' | 'round_robin' | 'manual' },
                            true
                          )
                        }
                        className="kora-input w-full min-h-[44px] px-3 rounded-xl text-xs"
                      >
                        <option value="auto">자동 화자 선택</option>
                        <option value="round_robin">순서대로 발언</option>
                        <option value="manual">직접 화자 지명</option>
                      </select>
                    </label>

                    <label className="space-y-1 block">
                      <span className="text-xs font-semibold text-[var(--kora-text-secondary)]">
                        연쇄 응답 수 · {activeSession.autoChainReplies}회
                      </span>
                      <input
                        type="range"
                        min={1}
                        max={4}
                        step={1}
                        value={activeSession.autoChainReplies}
                        onChange={(e) =>
                          void handleSaveSessionPatch({ autoChainReplies: Number(e.target.value) }, true)
                        }
                        className="w-full h-11 accent-pink-500"
                      />
                    </label>
                  </div>

                  <label className="space-y-1 block">
                    <span className="text-xs font-semibold text-[var(--kora-text-secondary)]">대화방 시나리오</span>
                    <textarea
                      rows={3}
                      value={activeSession.customScenario}
                      onChange={(e) =>
                        setSessions((prev) =>
                          prev.map((s) => (s.id === activeSession.id ? { ...s, customScenario: e.target.value } : s))
                        )
                      }
                      placeholder="배경 장소, 분위기, 사건 전개 조건을 자유롭게 적어 주세요"
                      className="kora-input w-full px-3 py-2.5 rounded-xl text-xs"
                    />
                  </label>

                  <label className="space-y-1 block">
                    <span className="text-xs font-semibold text-[var(--kora-text-secondary)]">작가의 노트</span>
                    <textarea
                      rows={2}
                      value={activeSession.authorNote}
                      onChange={(e) =>
                        setSessions((prev) =>
                          prev.map((s) => (s.id === activeSession.id ? { ...s, authorNote: e.target.value } : s))
                        )
                      }
                      placeholder="응답 톤이나 연출 지침을 입력하세요"
                      className="kora-input w-full px-3 py-2.5 rounded-xl text-xs"
                    />
                  </label>

                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={savingRoom}
                      onClick={() => void handleSaveSessionPatch({})}
                      className="kora-btn-primary min-h-[44px] px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      {savingRoom ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                      <span>설정 저장</span>
                    </button>
                  </div>
                </section>

                <section className="kora-surface rounded-2xl p-4 space-y-3">
                  <div>
                    <h2 className="text-sm font-bold">참여 캐릭터 선택 · {activeSession.memberCharIds.length}명</h2>
                    <p className="text-xs text-[var(--kora-text-muted)]">
                      카드를 눌러 그룹 대화방 참여 여부를 켜거나 끌 수 있습니다.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {characters.map((ch) => {
                      const joined = activeSession.memberCharIds.includes(ch.id);
                      return (
                        <button
                          key={ch.id}
                          type="button"
                          onClick={() => toggleMember(ch.id)}
                          className={`min-h-[56px] p-3 rounded-2xl border flex items-center justify-between gap-2.5 text-left transition ${
                            joined ? 'border-pink-500/60 bg-pink-500/10' : 'kora-glass-tile'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            {ch.avatar ? (
                              <img src={ch.avatar} alt={ch.name} className="w-9 h-9 rounded-full object-cover shrink-0" />
                            ) : (
                              <div className="w-9 h-9 rounded-full bg-[var(--kora-surface-3)] flex items-center justify-center shrink-0">
                                <User className="w-4 h-4 opacity-70" />
                              </div>
                            )}
                            <div className="min-w-0">
                              <div className="text-xs font-bold truncate">{ch.name}</div>
                              {ch.subtitle && (
                                <div className="text-[11px] text-[var(--kora-text-muted)] truncate">{ch.subtitle}</div>
                              )}
                            </div>
                          </div>
                          {joined && <UserCheck className="w-4 h-4 text-pink-500 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </section>
              </>
            )}
          </div>
        </div>
      )}

      {tab === 'worldviews' && (
        <div className="flex-1 overflow-y-auto overflow-x-hidden px-3.5 sm:px-6 py-4 pb-24">
          <div className="max-w-3xl mx-auto space-y-4">
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => void handleCreateWorldview()}
                className="kora-btn-primary min-h-[44px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>새 세계관</span>
              </button>
              {worldviews.map((wv) => (
                <button
                  key={wv.id}
                  type="button"
                  onClick={() => setSelectedWorldviewId(wv.id)}
                  className={`min-h-[44px] px-3.5 rounded-xl border text-xs font-semibold shrink-0 max-w-[180px] truncate ${
                    activeWorldview?.id === wv.id
                      ? 'border-pink-500 bg-pink-500/12 text-pink-600 dark:text-pink-200'
                      : 'kora-btn-glass text-[var(--kora-text-secondary)]'
                  }`}
                >
                  {wv.name}
                </button>
              ))}
            </div>

            {!activeWorldview ? (
              <div className="kora-surface rounded-2xl p-6 text-center text-xs text-[var(--kora-text-muted)]">
                아직 만든 세계관이 없습니다. 위에서 새 세계관을 추가해 보세요.
              </div>
            ) : (
              <section className="kora-surface rounded-2xl p-4 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-bold">세계관 편집</h2>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleDeleteWorldview(activeWorldview.id)}
                      className="kora-btn-glass min-h-[44px] px-3 rounded-xl text-xs font-semibold text-rose-500 inline-flex items-center gap-1"
                    >
                      <Trash2 className="w-4 h-4" />
                      <span>삭제</span>
                    </button>
                    <button
                      type="button"
                      disabled={savingWv}
                      onClick={() => void handleSaveWorldview()}
                      className="kora-btn-primary min-h-[44px] px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      {savingWv ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                      <span>저장</span>
                    </button>
                  </div>
                </div>

                <label className="space-y-1 block">
                  <span className="text-xs font-semibold text-[var(--kora-text-secondary)]">세계관 이름</span>
                  <input
                    type="text"
                    value={activeWorldview.name}
                    onChange={(e) => handleUpdateWorldviewLocal({ name: e.target.value })}
                    className="kora-input w-full min-h-[44px] px-3 rounded-xl text-xs"
                  />
                </label>

                <label className="space-y-1 block">
                  <span className="text-xs font-semibold text-[var(--kora-text-secondary)]">세계관 설정 설명</span>
                  <textarea
                    rows={3}
                    value={activeWorldview.description}
                    onChange={(e) => handleUpdateWorldviewLocal({ description: e.target.value })}
                    className="kora-input w-full px-3 py-2.5 rounded-xl text-xs"
                  />
                </label>

                <label className="space-y-1 block">
                  <span className="text-xs font-semibold text-[var(--kora-text-secondary)]">공용 시나리오</span>
                  <textarea
                    rows={3}
                    value={activeWorldview.scenario}
                    onChange={(e) => handleUpdateWorldviewLocal({ scenario: e.target.value })}
                    className="kora-input w-full px-3 py-2.5 rounded-xl text-xs"
                  />
                </label>

                <div className="pt-2 border-t border-[var(--kora-border)] space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold">세계관 로어북 · {(activeWorldview.lorebook || []).length}개</span>
                    <button
                      type="button"
                      onClick={handleAddLoreEntry}
                      className="kora-btn-glass min-h-[40px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>로어 항목 추가</span>
                    </button>
                  </div>

                  {(activeWorldview.lorebook || []).map((entry, idx) => (
                    <div key={entry.id} className="kora-glass-tile rounded-2xl p-3 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          value={entry.name || ''}
                          onChange={(e) => {
                            const next = [...(activeWorldview.lorebook || [])];
                            next[idx] = { ...entry, name: e.target.value };
                            handleUpdateWorldviewLocal({ lorebook: next });
                          }}
                          placeholder="항목 이름"
                          className="kora-input flex-1 min-w-[140px] min-h-[40px] px-3 rounded-xl text-xs"
                        />
                        <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
                          <input
                            type="checkbox"
                            checked={entry.alwaysActive === true}
                            onChange={(e) => {
                              const next = [...(activeWorldview.lorebook || [])];
                              next[idx] = { ...entry, alwaysActive: e.target.checked };
                              handleUpdateWorldviewLocal({ lorebook: next });
                            }}
                            className="w-4 h-4 accent-pink-500"
                          />
                          <span>항상 활성화</span>
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            const next = (activeWorldview.lorebook || []).filter((it) => it.id !== entry.id);
                            handleUpdateWorldviewLocal({ lorebook: next });
                          }}
                          className="kora-btn-glass min-h-[40px] min-w-[40px] rounded-xl inline-flex items-center justify-center text-rose-500"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                      <input
                        type="text"
                        value={(entry.keys || []).join(', ')}
                        onChange={(e) => {
                          const keys = e.target.value
                            .split(',')
                            .map((s) => s.trim())
                            .filter(Boolean);
                          const next = [...(activeWorldview.lorebook || [])];
                          next[idx] = { ...entry, keys };
                          handleUpdateWorldviewLocal({ lorebook: next });
                        }}
                        placeholder="발동 키워드를 쉼표로 구분해 입력하세요"
                        className="kora-input w-full min-h-[40px] px-3 rounded-xl text-xs"
                      />
                      <textarea
                        rows={2}
                        value={entry.content}
                        onChange={(e) => {
                          const next = [...(activeWorldview.lorebook || [])];
                          next[idx] = { ...entry, content: e.target.value };
                          handleUpdateWorldviewLocal({ lorebook: next });
                        }}
                        placeholder="로어 본문 내용"
                        className="kora-input w-full px-3 py-2 rounded-xl text-xs"
                      />
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        </div>
      )}

      {toast && (
        <div
          role="status"
          className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 w-[min(94vw,34rem)]"
        >
          <div
            className={`rounded-2xl border px-4 py-3 shadow-2xl flex items-center justify-between gap-3 text-xs font-medium ${
              toast.isError
                ? 'border-rose-400/70 bg-rose-600 text-white'
                : 'border-sky-400/50 bg-slate-900/95 text-white'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0 flex-1">
              {toast.isError ? <AlertCircle className="w-4 h-4 shrink-0" /> : <CheckCircle2 className="w-4 h-4 text-sky-300 shrink-0" />}
              <span className="break-words">{toast.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="min-h-[34px] px-2.5 rounded-xl bg-white/15 text-white text-xs font-semibold shrink-0"
            >
              닫기
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
