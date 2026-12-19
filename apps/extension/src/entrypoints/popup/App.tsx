import { useEffect, useRef, useState } from 'react';

type Workspace = { id: string; name: string; role: string };
type Session = { accessToken: string; user: { email: string; displayName?: string | null }; workspaces: Workspace[] };
type PlatformInfo = { platform: string; displayName: string; state: string; explanation: string };
type CreatorMedia = { id: string; platform: string; title?: string | null; caption?: string | null; metrics: Record<string, { value: number | null; available: boolean }> };
const API_BASE = __HOOKD_API_BASE__.replace(/\/$/, '');

async function request<T>(path: string, token: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: { ...(init.body ? { 'Content-Type': 'application/json' } : {}), Authorization: `Bearer ${token}`, ...init.headers },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload.message || `Hookd API request failed (${response.status})`);
    Object.assign(error, { status: response.status });
    throw error;
  }
  return payload as T;
}


export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [workspaceId, setWorkspaceId] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [platforms, setPlatforms] = useState<PlatformInfo[]>([]);
  const [creatorMedia, setCreatorMedia] = useState<CreatorMedia[]>([]);
  const [creatorIdea, setCreatorIdea] = useState('');
  const [creatorInterests, setCreatorInterests] = useState('');
  const [creatorSkills, setCreatorSkills] = useState('');
  const [creatorAudience, setCreatorAudience] = useState('');
  const [creatorGoals, setCreatorGoals] = useState('');
  const [creatorStrategy, setCreatorStrategy] = useState<any>(null);
  const [creatorAdvanced, setCreatorAdvanced] = useState<any>(null);
  const [publicQuery, setPublicQuery] = useState('');
  const [publicResearch, setPublicResearch] = useState<any>(null);
  const [mfaChallengeToken, setMfaChallengeToken] = useState('');
  const [mfaSetupToken, setMfaSetupToken] = useState('');
  const [mfaSecret, setMfaSecret] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [mfaRecoveryCode, setMfaRecoveryCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('Sign in to Hookd to access YouTube creator intelligence, niche discovery and channel insights. Video uploads are not part of this release.');
  const activeRequestScope = useRef('');
  const sessionLifecycle = useRef(0);
  const storageMutationQueue = useRef<Promise<void>>(Promise.resolve());
  activeRequestScope.current = `${session?.accessToken || ''}:${workspaceId}`;

  function mutateSessionStorage(mutation: () => Promise<void>) {
    const operation = storageMutationQueue.current.then(mutation, mutation);
    storageMutationQueue.current = operation.catch(() => undefined);
    return operation;
  }

  async function handleProtectedRequestError(error: unknown, requestScope: string) {
    if (activeRequestScope.current !== requestScope) return;
    if ((error as { status?: number })?.status === 401) {
      sessionLifecycle.current += 1;
      activeRequestScope.current = '';
      try { await mutateSessionStorage(() => chrome.storage.session.clear()); } catch { /* Keep local sign-out effective if storage is unavailable. */ }
      setSession(null);
      setWorkspaceId('');
      setPlatforms([]);
      setCreatorMedia([]);
      setCreatorStrategy(null);
      setCreatorAdvanced(null);
      setPublicResearch(null);
      setBusy(false);
      setMessage('Your Hookd session has expired. Sign in again to continue.');
      return;
    }
    setMessage(error instanceof Error ? error.message : 'Hookd could not complete the request.');
  }

  useEffect(() => {
    let active = true;
    const restoreGeneration = sessionLifecycle.current;
    void chrome.storage.session.get(['hookdSession', 'hookdWorkspaceId']).then(saved => {
      if (!active || sessionLifecycle.current !== restoreGeneration) return;
      const restored = saved.hookdSession as Session | undefined;
      const firstWorkspace = restored?.workspaces[0];
      if (restored?.accessToken && firstWorkspace) {
        setSession(restored);
        const savedWorkspaceId = String(saved.hookdWorkspaceId || '');
        const id = restored.workspaces.some(workspace => workspace.id === savedWorkspaceId)
          ? savedWorkspaceId
          : firstWorkspace.id;
        setWorkspaceId(id);
        setMessage('Session restored for this browser session.');
      }
    }).catch(() => {
      if (active && sessionLifecycle.current === restoreGeneration) {
        setMessage('Could not restore the saved browser session. Sign in to continue.');
      }
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!session?.accessToken || !workspaceId) { setPlatforms([]); setCreatorMedia([]); return; }
    let active = true;
    const requestScope = `${session.accessToken}:${workspaceId}`;
    void Promise.all([
      request<PlatformInfo[]>(`/platforms/workspaces/${workspaceId}`, session.accessToken),
      request<{ items: CreatorMedia[] }>(`/platforms/workspaces/${workspaceId}/media?limit=8`, session.accessToken),
    ]).then(([platformResult, mediaResult]) => {
      if (!active) return;
      setPlatforms(platformResult);
      setCreatorMedia(mediaResult.items || []);
    }).catch(error => {
      if (active) void handleProtectedRequestError(error, requestScope);
    });
    return () => { active = false; };
  }, [session?.accessToken, workspaceId]);

  async function finishSession(payload: any) {
    const next: Session = { accessToken: payload.accessToken, user: payload.user, workspaces: payload.workspaces || [] };
    const firstWorkspace = next.workspaces[0];
    if (!next.accessToken || !firstWorkspace) throw new Error('The API did not return an authenticated workspace session.');
    setSession(next);
    setWorkspaceId(firstWorkspace.id);
    let persistenceWarning = false;
    try {
      await mutateSessionStorage(() => chrome.storage.session.set({ hookdSession: next, hookdWorkspaceId: firstWorkspace.id }));
    } catch {
      persistenceWarning = true;
    }
    setPassword('');
    setMfaChallengeToken(''); setMfaSetupToken(''); setMfaSecret(''); setMfaCode(''); setMfaRecoveryCode('');
    setMessage(persistenceWarning
      ? 'Signed in, but this browser could not save the session. You may need to sign in again after closing the popup.'
      : `Signed in as ${next.user.email}. Choose the workspace for this analysis.`);
  }

  async function signIn(event: React.FormEvent) {
    event.preventDefault();
    sessionLifecycle.current += 1;
    setBusy(true);
    try {
      const payload = await request<any>('/auth/login', '', {
        method: 'POST', body: JSON.stringify({ email, password }),
      });
      if (payload.mfaRequired) {
        setMfaChallengeToken(payload.mfaChallengeToken || '');
        setMessage('Enter your authenticator code to continue.');
        return;
      }
      if (payload.mfaSetupRequired) {
        setMfaSetupToken(payload.mfaSetupToken || '');
        const setup = await request<any>('/auth/mfa/setup-required', '', {
          method: 'POST', body: JSON.stringify({ setupToken: payload.mfaSetupToken }),
        });
        setMfaSecret(setup.secret || '');
        setMessage('Set up an authenticator app, then verify the code.');
        return;
      }
      await finishSession(payload);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Sign in failed.');
    } finally { setBusy(false); }
  }

  async function verifyMfa(event: React.FormEvent) {
    event.preventDefault();
    sessionLifecycle.current += 1;
    setBusy(true);
    try {
      const payload = mfaChallengeToken
        ? await request<any>('/auth/mfa/verify', '', { method: 'POST', body: JSON.stringify({
            challengeToken: mfaChallengeToken, ...(mfaCode ? { code: mfaCode } : { recoveryCode: mfaRecoveryCode }),
          }) })
        : await request<any>('/auth/mfa/confirm-required', '', { method: 'POST', body: JSON.stringify({ setupToken: mfaSetupToken, code: mfaCode }) });
      await finishSession(payload);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'MFA verification failed.');
    } finally { setBusy(false); }
  }

  async function signOut() {
    sessionLifecycle.current += 1;
    activeRequestScope.current = '';
    try { await mutateSessionStorage(() => chrome.storage.session.clear()); } catch { /* Local sign-out must still complete. */ }
    setSession(null); setWorkspaceId(''); setPlatforms([]); setCreatorMedia([]); setBusy(false);
    setCreatorIdea(''); setCreatorInterests(''); setCreatorSkills(''); setCreatorAudience(''); setCreatorGoals(''); setCreatorStrategy(null); setCreatorAdvanced(null); setPublicResearch(null);
    setMessage('Signed out. Your extension session token was cleared.');
  }

  async function runCreatorDiscovery() {
    if (!session || !workspaceId || creatorIdea.trim().length < 8 || busy) return;
    const requestScope = `${session.accessToken}:${workspaceId}`;
    setBusy(true);
    setCreatorStrategy(null);
    try {
      const result = await request<any>(`/intelligence/workspaces/${workspaceId}/discovery/ideas`, session.accessToken, {
        method: 'POST',
        body: JSON.stringify({
          idea: creatorIdea.trim(),
          interests: creatorInterests.trim() || creatorIdea.trim(),
          skills: creatorSkills.trim(),
          intendedAudience: creatorAudience.trim(),
          goals: creatorGoals.trim() || 'Build a sustainable creator channel',
        }),
      });
      if (activeRequestScope.current !== requestScope) return;
      setCreatorStrategy(result.creatorStrategy ?? null);
      setCreatorAdvanced(result.advancedIntelligence ?? null);
      setMessage('Creator strategy generated from your brief and any available workspace evidence.');
    } catch (error) {
      await handleProtectedRequestError(error, requestScope);
    } finally {
      if (activeRequestScope.current === requestScope) setBusy(false);
    }
  }

  async function searchPublicOpportunities() {
    if (!session || !workspaceId || busy) return;
    const requestScope = `${session.accessToken}:${workspaceId}`;
    setBusy(true); setPublicResearch(null);
    try {
      const query = publicQuery.trim().slice(0, 120);
      const result = await request<any>(`/intelligence/workspaces/${workspaceId}/discovery/public-opportunities${query ? `?query=${encodeURIComponent(query)}` : ''}`, session.accessToken);
      if (activeRequestScope.current !== requestScope) return;
      setPublicResearch(result);
      setMessage(result.status === 'NO_CACHED_PUBLIC_RESEARCH' ? 'No cached public research is available yet. Start competitor research in the Hookd dashboard.' : result.status === 'NO_MATCHING_PUBLIC_TOPICS' ? 'No cached public topics matched that search.' : 'Loaded cached public YouTube opportunities.');
    } catch (error) {
      await handleProtectedRequestError(error, requestScope);
    } finally {
      if (activeRequestScope.current === requestScope) setBusy(false);
    }
  }

  const buttonStyle = { width: '100%', marginTop: 12, padding: 11, border: 0, borderRadius: 8, background: '#2878e8', color: 'white', fontWeight: 700, cursor: 'pointer' as const };
  const inputStyle = { boxSizing: 'border-box' as const, width: '100%', padding: 9, marginTop: 6, borderRadius: 6, border: '1px solid #34445f', background: '#111d30', color: '#e8efff' };
  return (
    <main style={{ width: 370, maxHeight: 620, overflowY: 'auto', padding: 16, boxSizing: 'border-box', color: '#e8efff', background: '#0b1220', fontFamily: 'Arial, sans-serif' }}>
      <p style={{ color: '#64a8ff', fontWeight: 700, letterSpacing: 2, margin: 0 }}>HOOKD</p>
      <h1 style={{ fontSize: 21, margin: '7px 0' }} >Hookd Intelligence</h1>
      <p style={{ color: '#a8b6cc', fontSize: 12, lineHeight: 1.5 }}>Your YouTube-first creator intelligence companion. Explore channel insights and discover content opportunities without uploading or storing video files.</p>
      {!session ? (mfaChallengeToken || mfaSetupToken ? <form onSubmit={verifyMfa}>
        <strong style={{ fontSize: 13 }}>{mfaSetupToken ? 'Secure your account with MFA' : 'Verify your identity'}</strong>
        {mfaSecret && <p style={{ color: '#a8b6cc', fontSize: 11 }}>Add this setup key to your authenticator app: <b>{mfaSecret}</b></p>}
        <label style={{ display: 'block', marginTop: 12, fontSize: 12 }}>Authenticator code<input required={!mfaRecoveryCode} inputMode="numeric" autoComplete="one-time-code" value={mfaCode} onChange={e => setMfaCode(e.target.value)} maxLength={6} style={inputStyle} /></label>
        {mfaChallengeToken && <label style={{ display: 'block', marginTop: 10, fontSize: 12 }}>Or use a recovery code<input value={mfaRecoveryCode} onChange={e => setMfaRecoveryCode(e.target.value)} style={inputStyle} /></label>}
        <button disabled={busy || (mfaChallengeToken ? !mfaCode && !mfaRecoveryCode : mfaCode.length !== 6)} style={buttonStyle}>{busy ? 'Verifying…' : 'Verify and continue'}</button>
      </form> : <form onSubmit={signIn}>
        <label style={{ display: 'block', marginTop: 12, fontSize: 12 }}>Hookd email<input required type="email" autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} style={inputStyle} /></label>
        <label style={{ display: 'block', marginTop: 10, fontSize: 12 }}>Password<input required type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} style={inputStyle} /></label>
        <button disabled={busy} style={buttonStyle}>{busy ? 'Signing in…' : 'Sign in to Hookd'}</button>
        <p style={{ color: '#7f91aa', fontSize: 11 }}>API: {API_BASE}. Configure HOOKD_API_ORIGIN when building the extension. Access token is held in browser session storage and cleared on sign-out or browser-session end.</p>
      </form>) : <>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 10 }}>
          <span style={{ fontSize: 11, color: '#a8b6cc' }}>{session.user.email}</span>
          <button onClick={() => void signOut()} style={{ background: 'transparent', color: '#8dbdff', border: 0, cursor: 'pointer' }}>Sign out</button>
        </div>
        <label style={{ display: 'block', marginTop: 8, fontSize: 12 }}>Workspace
          <select value={workspaceId} onChange={e => { activeRequestScope.current = `${session.accessToken}:${e.target.value}`; setWorkspaceId(e.target.value); setBusy(false); void mutateSessionStorage(() => chrome.storage.session.set({ hookdWorkspaceId: e.target.value })).catch(() => setMessage('Workspace changed, but the selection could not be saved to this browser session.')); setCreatorStrategy(null); setCreatorAdvanced(null); setPublicResearch(null); }} style={inputStyle}>
            {session.workspaces.map(w => <option key={w.id} value={w.id}>{w.name} · {w.role}</option>)}
          </select>
        </label>
        <section style={{ marginTop: 12, padding: 10, border: '1px solid #34445f', borderRadius: 8 }}>
          <strong style={{ fontSize: 12 }}>Connected platforms</strong>
          {platforms.map(platform => <p key={platform.platform} style={{ margin: '7px 0', fontSize: 11, color: '#c6d3e8' }}>{platform.displayName}: <b style={{ color: '#8dbdff' }}>{platform.state.replaceAll('_', ' ')}</b></p>)}
          <strong style={{ display: 'block', marginTop: 10, fontSize: 12 }}>Recent creator media</strong>
          {creatorMedia.slice(0, 4).map(item => <div key={item.id} style={{ marginTop: 7, paddingTop: 7, borderTop: '1px solid #26354c' }}>
            <b style={{ display: 'block', fontSize: 11 }}>{item.title || item.caption || 'Untitled media'}</b>
            <small style={{ color: '#8dbdff' }}>{item.platform}</small>
            <p style={{ margin: '4px 0 0', color: '#a8b6cc', fontSize: 10 }}>
              {['VIEWS', 'LIKES', 'COMMENTS'].map(key => key.toLowerCase() + ': ' + (item.metrics[key]?.available ? String(item.metrics[key].value) : 'Unavailable')).join(' · ')}
            </p>
          </div>)}
          {!creatorMedia.length && <p style={{ color: '#7f91aa', fontSize: 10 }}>No synced YouTube media yet. Connect and sync your channel in the Hookd dashboard.</p>}
        </section>
        <section style={{ marginTop: 12, padding: 10, border: '1px solid #34445f', borderRadius: 8 }}>
          <strong style={{ fontSize: 12 }}>Creator strategy</strong>
          <p style={{ color: '#a8b6cc', fontSize: 10, lineHeight: 1.45 }}>Explore a niche and build a starter content plan. A connected channel is optional; without one, results are clearly labelled as profile hypotheses.</p>
          <textarea value={creatorIdea} onChange={e => setCreatorIdea(e.target.value)} maxLength={1200} rows={3} placeholder="Describe your interests, skills, content idea or intended audience…" style={inputStyle} />
          <input value={creatorInterests} onChange={e => setCreatorInterests(e.target.value)} maxLength={800} placeholder="Interests" style={inputStyle} />
          <input value={creatorSkills} onChange={e => setCreatorSkills(e.target.value)} maxLength={800} placeholder="Skills or experience" style={inputStyle} />
          <input value={creatorAudience} onChange={e => setCreatorAudience(e.target.value)} maxLength={800} placeholder="Intended audience" style={inputStyle} />
          <input value={creatorGoals} onChange={e => setCreatorGoals(e.target.value)} maxLength={500} placeholder="Creator goals" style={inputStyle} />
          <button disabled={busy || creatorIdea.trim().length < 8} onClick={() => void runCreatorDiscovery()} style={buttonStyle}>Build creator strategy</button>
          {creatorStrategy && <>
            <p style={{ color: '#8dbdff', fontSize: 11 }}>Stage: {creatorStrategy.stage?.replaceAll('_', ' ') || 'CREATOR'}</p>
            <p style={{ color: '#c6d3e8', fontSize: 11 }}>{creatorStrategy.positioningHypothesis?.statement || 'Strategy positioning is being refined.'}</p>
            {(creatorStrategy.contentPillars || []).slice(0, 4).map((pillar: any) => <div key={pillar.name} style={{ borderTop: '1px solid #26354c', paddingTop: 7, marginTop: 7 }}>
              <b style={{ fontSize: 11 }}>{pillar.name}</b>
              <p style={{ color: '#91a4bf', fontSize: 10, margin: '4px 0' }}>Evidence: {pillar.evidence?.status || 'HYPOTHESIS'} · {pillar.evidence?.matchingVideos ?? 0} matching videos</p>
            </div>)}
            {creatorAdvanced && <>
              <p style={{ color: '#8dbdff', fontSize: 11, marginTop: 10 }}>Advanced intelligence · {creatorAdvanced.status?.replaceAll('_', ' ')}</p>
              {(creatorAdvanced.comparableCreators || []).slice(0, 3).map((item: any) => <div key={item.channelId} style={{ borderTop: '1px solid #26354c', paddingTop: 6, marginTop: 6 }}>
                <b style={{ fontSize: 11 }}>{item.title} · {item.relevanceScore}/100</b>
                <p style={{ color: '#91a4bf', fontSize: 10 }}>{item.reason}</p>
              </div>)}
              {(creatorAdvanced.recommendedExperiments || []).slice(0, 2).map((item: any) => <p key={item.topic} style={{ color: '#c6d3e8', fontSize: 10 }}><b>{item.topic}:</b> {item.experiment}</p>)}
              {(creatorAdvanced.evidenceGaps || []).slice(0, 2).map((gap: string) => <p key={gap} style={{ color: '#91a4bf', fontSize: 10 }}>Evidence gap: {gap}</p>)}
            </>}
            <p style={{ color: '#91a4bf', fontSize: 10 }}>Four-week starter plan · {creatorStrategy.fourWeekStarterPlan?.suggestedCadence?.postsPerWeek ?? 2} suggested posts/week. This is an experiment, not a performance forecast.</p>
          </>}
        </section>
        <section style={{ marginTop: 12, padding: 12, border: '1px solid #34445f', borderRadius: 9 }}>
          <section style={{ marginTop: 12, padding: 10, border: '1px solid #34445f', borderRadius: 8 }}>
          <strong style={{ fontSize: 12 }}>Public opportunity explorer</strong>
          <p style={{ color: '#a8b6cc', fontSize: 10, lineHeight: 1.45 }}>Explore public YouTube topics without connecting a channel. This reads existing workspace-cached research only; it does not trigger new YouTube requests.</p>
          <input value={publicQuery} onChange={e => setPublicQuery(e.target.value.slice(0, 120))} maxLength={120} placeholder="Filter by topic or niche (optional)" style={inputStyle} />
          <button disabled={busy} onClick={() => void searchPublicOpportunities()} style={buttonStyle}>{busy ? 'Researching…' : 'Explore public opportunities'}</button>
          {publicResearch && <>
            <p style={{ color: '#8dbdff', fontSize: 10 }}>Status: {String(publicResearch.status || 'UNKNOWN').replaceAll('_', ' ')} · {publicResearch.count ?? 0} topics · {publicResearch.researchCoverage?.sampledPublicVideos ?? 0} sampled videos</p>
            {(publicResearch.opportunities || []).slice(0, 5).map((item: any) => <div key={item.topic} style={{ borderTop: '1px solid #26354c', paddingTop: 8, marginTop: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><b style={{ fontSize: 11 }}>{item.topic}</b><b style={{ color: '#8dbdff', fontSize: 10 }}>{item.researchPriority}/100 priority</b></div>
              <p style={{ color: '#91a4bf', fontSize: 10, margin: '4px 0' }}>Evidence coverage: {item.evidenceCoveragePercent}% · {item.marketActivity?.recentVideos ?? 0} recent videos · {item.marketActivity?.distinctChannels ?? 0} sampled channels</p>
              {(item.publicCreators || []).slice(0, 2).map((creator: any) => <p key={creator.channelId} style={{ color: '#c6d3e8', fontSize: 10, margin: '3px 0' }}>Creator: {creator.title} {typeof creator.channelId === 'string' && /^UC[A-Za-z0-9_-]{20,}$/.test(creator.channelId) ? <a href={`https://www.youtube.com/channel/${encodeURIComponent(creator.channelId)}`} target="_blank" rel="noopener noreferrer" style={{ color: '#8dbdff' }}>Open channel</a> : null}</p>)}
              {(item.publicVideoExamples || []).slice(0, 2).map((video: any) => <p key={video.videoId} style={{ color: '#91a4bf', fontSize: 10, margin: '3px 0' }}>Example: {video.title} · {video.channelTitle} {typeof video.videoId === 'string' && /^[A-Za-z0-9_-]{6,20}$/.test(video.videoId) ? <a href={`https://www.youtube.com/watch?v=${encodeURIComponent(video.videoId)}`} target="_blank" rel="noopener noreferrer" style={{ color: '#8dbdff' }}>Open video</a> : null}</p>)}
            </div>)}
            <p style={{ color: '#91a4bf', fontSize: 10, lineHeight: 1.4 }}>{publicResearch.nextStep}</p>
            <p style={{ color: '#71839c', fontSize: 9, lineHeight: 1.4 }}>Priority is a research heuristic, not search volume, audience demand, a growth forecast or proof of an underserved niche.</p>
          </>}
        </section>
        <strong style={{ fontSize: 12 }}>YouTube-first intelligence</strong>
          <p style={{ color: '#a8b6cc', fontSize: 11, lineHeight: 1.5 }}>Hookd analyzes authorized YouTube channel data and public video information. It does not accept, upload, download or host video files. TikTok and Instagram support will follow after the YouTube release.</p>
        </section>
      <p role="status" style={{ color: '#a8b6cc', fontSize: 11, lineHeight: 1.5, marginTop: 14 }}>{message}</p>
      <p style={{ color: '#71839c', fontSize: 10, lineHeight: 1.4 }}>The extension is a companion to Hookd's YouTube-first intelligence dashboard. It does not upload or store videos, scrape private Studio pages, or publish content.</p>
      </>}
    </main>
  );
}
