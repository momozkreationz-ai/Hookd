import { useCallback, useEffect, useMemo, useState } from 'react';

type Workspace = { id: string; name: string; role: string };
type Session = { accessToken: string; user: { email: string; displayName?: string | null }; workspaces: Workspace[] };
type Finding = { id: string; category: string; title: string; explanation: string; recommendation?: string | null; confidence: string; priority: number; evidence?: Record<string, unknown> | null };
type Analysis = { id: string; status: string; title: string; fileName: string; aiAnalysisStatus?: string | null; aiModel?: string | null; transcriptText?: string | null; findings?: Finding[]; visualFrames?: Array<{ timestampSeconds: number; imageUrl: string }>; publishedVideoId?: string | null; publishedVideoUrl?: string | null; outcomeSnapshots?: Array<{ capturedAt: string; views: number; likes: number | null; comments: number | null }> };
type PlatformInfo = { platform: string; displayName: string; state: string; explanation: string };
type CreatorMedia = { id: string; platform: string; title?: string | null; caption?: string | null; metrics: Record<string, { value: number | null; available: boolean }> };
const MAX_BYTES = 2 * 1024 * 1024 * 1024;
const MULTIPART_THRESHOLD_BYTES = 32 * 1024 * 1024;
const TYPES = ['video/mp4', 'video/quicktime', 'video/webm', 'video/x-matroska'];
const API_BASE = __HOOKD_API_BASE__.replace(/\/$/, '');

async function request<T>(path: string, token: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: { ...(init.body ? { 'Content-Type': 'application/json' } : {}), Authorization: `Bearer ${token}`, ...init.headers },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.message || `Hookd API request failed (${response.status})`);
  return payload as T;
}


async function transferMultipart(file: File, analysisId: string, workspaceId: string, token: string, setMessage: (message: string) => void): Promise<void> {
  const base = `/upload-intelligence/workspaces/${workspaceId}/analyses/${analysisId}`;
  const session = await request<{ partSizeBytes: number; totalParts: number }>(`${base}/multipart`, token, { method: 'POST' });
  let completed = 0;
  for (let offset = 1; offset <= session.totalParts; offset += 8) {
    const partNumbers = Array.from({ length: Math.min(8, session.totalParts - offset + 1) }, (_, index) => offset + index);
    const plan = await request<{ completed?: boolean; uploadedParts: Array<{ partNumber: number }>; parts: Array<{ partNumber: number; uploadUrl: string }> }>(
      `${base}/multipart/parts`, token, { method: 'POST', body: JSON.stringify({ partNumbers }) });
    if (plan.completed) return;
    completed += plan.uploadedParts.length;
    let cursor = 0;
    const workers = Array.from({ length: Math.min(3, plan.parts.length) }, async () => {
      while (cursor < plan.parts.length) {
        const part = plan.parts[cursor++];
        const start = (part.partNumber - 1) * session.partSizeBytes;
        const end = Math.min(file.size, start + session.partSizeBytes);
        const response = await fetch(part.uploadUrl, { method: 'PUT', body: file.slice(start, end) });
        if (!response.ok) throw new Error(`Video part ${part.partNumber} failed (${response.status}). Retry to continue from completed parts.`);
        completed += 1;
        setMessage(`Uploading video securely: ${completed}/${session.totalParts} parts completed…`);
      }
    });
    await Promise.all(workers);
  }
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [workspaceId, setWorkspaceId] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [tags, setTags] = useState('');
  const [consent, setConsent] = useState(false);
  const [aiConsent, setAiConsent] = useState(false);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [history, setHistory] = useState<Analysis[]>([]);
  const [platforms, setPlatforms] = useState<PlatformInfo[]>([]);
  const [creatorMedia, setCreatorMedia] = useState<CreatorMedia[]>([]);
  const [creatorIdea, setCreatorIdea] = useState('');
  const [creatorInterests, setCreatorInterests] = useState('');
  const [creatorSkills, setCreatorSkills] = useState('');
  const [creatorAudience, setCreatorAudience] = useState('');
  const [creatorGoals, setCreatorGoals] = useState('');
  const [creatorStrategy, setCreatorStrategy] = useState<any>(null);\n  const [creatorAdvanced, setCreatorAdvanced] = useState<any>(null);
  const [mfaChallengeToken, setMfaChallengeToken] = useState('');
  const [mfaSetupToken, setMfaSetupToken] = useState('');
  const [mfaSecret, setMfaSecret] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [mfaRecoveryCode, setMfaRecoveryCode] = useState('');
  const [draftId, setDraftId] = useState('');
  const [publishedVideoId, setPublishedVideoId] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('Sign in to Hookd, select a workspace and choose a video for private analysis.');
  const valid = !!file && TYPES.includes(file.type) && file.size > 0 && file.size <= MAX_BYTES;
  const selectedWorkspace = useMemo(() => session?.workspaces.find(w => w.id === workspaceId), [session, workspaceId]);

  useEffect(() => {
    void chrome.storage.session.get(['hookdSession', 'hookdWorkspaceId']).then(saved => {
      const restored = saved.hookdSession as Session | undefined;
      if (restored?.accessToken) {
        setSession(restored);
        const id = String(saved.hookdWorkspaceId || restored.workspaces[0]?.id || '');
        setWorkspaceId(id);
        setMessage('Session restored for this browser session.');
      }
    });
  }, []);

  useEffect(() => {
    if (!session?.accessToken || !workspaceId) { setPlatforms([]); setCreatorMedia([]); return; }
    let active = true;
    void Promise.all([
      request<PlatformInfo[]>(`/platforms/workspaces/${workspaceId}`, session.accessToken),
      request<{ items: CreatorMedia[] }>(`/platforms/workspaces/${workspaceId}/media?limit=8`, session.accessToken),
    ]).then(([platformResult, mediaResult]) => {
      if (!active) return;
      setPlatforms(platformResult);
      setCreatorMedia(mediaResult.items || []);
    }).catch(error => {
      if (active) setMessage(error instanceof Error ? error.message : 'Could not load connected platform data.');
    });
    return () => { active = false; };
  }, [session?.accessToken, workspaceId]);

  const refreshAnalysis = useCallback(async (id: string, token = session?.accessToken, workspace = workspaceId) => {
    if (!token || !workspace) return;
    const result = await request<Analysis>(`/upload-intelligence/workspaces/${workspace}/analyses/${id}`, token);
    setAnalysis(result);
    return result;
  }, [session?.accessToken, workspaceId]);

  useEffect(() => {
    if (!session?.accessToken || !workspaceId) { setHistory([]); return; }
    let active = true;
    void request<{ items: Analysis[] }>(`/upload-intelligence/workspaces/${workspaceId}/analyses`, session.accessToken)
      .then(result => { if (active) setHistory(result.items || []); })
      .catch(error => { if (active) setMessage(error instanceof Error ? error.message : 'Could not load analysis history.'); });
    return () => { active = false; };
  }, [session?.accessToken, workspaceId]);

  useEffect(() => {
    if (!analysis || !session?.accessToken || ['COMPLETED', 'FAILED', 'CANCELLED'].includes(analysis.status)) return;
    const timer = window.setInterval(() => {
      void refreshAnalysis(analysis.id).catch(error => setMessage(error instanceof Error ? error.message : 'Could not refresh analysis.'));
    }, 4000);
    return () => window.clearInterval(timer);
  }, [analysis?.id, analysis?.status, refreshAnalysis, session?.accessToken]);

  async function finishSession(payload: any) {
    const next: Session = { accessToken: payload.accessToken, user: payload.user, workspaces: payload.workspaces || [] };
    if (!next.accessToken || !next.workspaces.length) throw new Error('The API did not return an authenticated workspace session.');
    setSession(next);
    setWorkspaceId(next.workspaces[0].id);
    await chrome.storage.session.set({ hookdSession: next, hookdWorkspaceId: next.workspaces[0].id });
    setPassword('');
    setMfaChallengeToken(''); setMfaSetupToken(''); setMfaSecret(''); setMfaCode(''); setMfaRecoveryCode('');
    setMessage(`Signed in as ${next.user.email}. Choose the workspace for this analysis.`);
  }

  async function signIn(event: React.FormEvent) {
    event.preventDefault();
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
    await chrome.storage.session.clear();
    setSession(null); setWorkspaceId(''); setAnalysis(null); setFile(null); setPlatforms([]); setCreatorMedia([]);
    setCreatorIdea(''); setCreatorInterests(''); setCreatorSkills(''); setCreatorAudience(''); setCreatorGoals(''); setCreatorStrategy(null); setCreatorAdvanced(null);
    setConsent(false); setAiConsent(false);
    setMessage('Signed out. Your extension session token was cleared.');
  }

  async function runCreatorDiscovery() {
    if (!session || !workspaceId || creatorIdea.trim().length < 8 || busy) return;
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
      setCreatorStrategy(result.creatorStrategy ?? null);\n      setCreatorAdvanced(result.advancedIntelligence ?? null);
      setMessage('Creator strategy generated from your brief and any available workspace evidence.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Creator research could not be completed.');
    } finally { setBusy(false); }
  }

  async function startAnalysis() {
    if (!session || !selectedWorkspace || !file || !valid || !consent || busy) return;
    setBusy(true); setAnalysis(null);
    try {
      setMessage('Creating a consented analysis record…');
      const draft = await request<{ id: string }>('/upload-intelligence/workspaces/' + workspaceId + '/analyses', session.accessToken, {
        method: 'POST', body: JSON.stringify({
          title: (title.trim() || file.name).slice(0, 200), description: description.trim(), tags: tags.split(',').map(t => t.trim()).filter(Boolean).slice(0, 30),
          fileName: file.name, mimeType: file.type, fileSizeBytes: file.size, consentToAnalysis: true, consentToAiAnalysis: aiConsent,
        }),
      });
      setDraftId(draft.id);
      if (file.size > MULTIPART_THRESHOLD_BYTES) {
        setMessage('Preparing resumable multipart upload to private storage…');
        await transferMultipart(file, draft.id, workspaceId, session.accessToken, setMessage);
      } else {
        setMessage('Requesting a short-lived private upload URL…');
        const authorization = await request<{ uploadUrl: string; headers: Record<string, string> }>(
          `/upload-intelligence/workspaces/${workspaceId}/analyses/${draft.id}/upload-url`, session.accessToken, { method: 'POST' });
        setMessage('Uploading video directly to private storage…');
        const upload = await fetch(authorization.uploadUrl, { method: 'PUT', headers: authorization.headers, body: file });
        if (!upload.ok) throw new Error(`Private storage upload failed (${upload.status}). Your draft is saved; retry without creating another analysis.`);
      }
      setMessage('Verifying the uploaded object and queuing analysis…');
      const queued = await request<Analysis>(`/upload-intelligence/workspaces/${workspaceId}/analyses/${draft.id}/complete-upload`, session.accessToken, { method: 'POST' });
      setAnalysis({ ...queued, id: draft.id, title: title.trim() || file.name, fileName: file.name });
      setDraftId('');
      setMessage('Upload verified. Hookd is processing the video; this panel will refresh automatically.');
      await refreshAnalysis(draft.id);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Upload or analysis setup failed.');
    } finally { setBusy(false); }
  }


  async function retryUpload() {
    if (!session || !file || !draftId || busy) return;
    setBusy(true);
    try {
      if (file.size > MULTIPART_THRESHOLD_BYTES) {
        setMessage('Checking saved multipart parts and resuming the interrupted transfer…');
        await transferMultipart(file, draftId, workspaceId, session.accessToken, setMessage);
      } else {
        setMessage('Renewing the short-lived upload authorization for your saved draft…');
        const authorization = await request<{ uploadUrl: string; headers: Record<string, string> }>(
          `/upload-intelligence/workspaces/${workspaceId}/analyses/${draftId}/upload-url`, session.accessToken, { method: 'POST' });
        setMessage('Retrying transfer to private storage…');
        const upload = await fetch(authorization.uploadUrl, { method: 'PUT', headers: authorization.headers, body: file });
        if (!upload.ok) throw new Error(`Private storage upload failed (${upload.status}). You can retry again.`);
      }
      const queued = await request<Analysis>(`/upload-intelligence/workspaces/${workspaceId}/analyses/${draftId}/complete-upload`, session.accessToken, { method: 'POST' });
      setAnalysis({ ...queued, id: draftId, title: title.trim() || file.name, fileName: file.name });
      setDraftId('');
      setMessage('Upload verified. Hookd is processing your saved analysis.');
      await refreshAnalysis(draftId);
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Upload retry failed.'); }
    finally { setBusy(false); }
  }

  async function sendFindingFeedback(findingId: string, action: 'ACCEPTED' | 'REJECTED') {
    if (!session || !analysis) return;
    try {
      await request(`/upload-intelligence/workspaces/${workspaceId}/analyses/${analysis.id}/findings/${findingId}/feedback`, session.accessToken, {
        method: 'POST', body: JSON.stringify({ action }),
      });
      setMessage(action === 'ACCEPTED' ? 'Recommendation marked as useful.' : 'Recommendation marked as not useful.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Could not save feedback.'); }
  }

  async function captureOutcome() {
    if (!session || !analysis || !publishedVideoId.trim()) return;
    setBusy(true);
    try {
      await request(`/upload-intelligence/workspaces/${workspaceId}/analyses/${analysis.id}/outcome`, session.accessToken, {
        method: 'POST', body: JSON.stringify({ publishedVideoId: publishedVideoId.trim() }),
      });
      await refreshAnalysis(analysis.id);
      setPublishedVideoId('');
      setMessage('Latest public YouTube performance snapshot saved.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Could not capture published outcome.'); }
    finally { setBusy(false); }
  }

  async function cancelAnalysis() {
    if (!analysis || !session) return;
    setBusy(true);
    try {
      await request(`/upload-intelligence/workspaces/${workspaceId}/analyses/${analysis.id}/cancel`, session.accessToken, { method: 'POST' });
      await refreshAnalysis(analysis.id);
      setMessage('Cancellation requested.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Cancellation failed.'); }
    finally { setBusy(false); }
  }

  const buttonStyle = { width: '100%', marginTop: 12, padding: 11, border: 0, borderRadius: 8, background: '#2878e8', color: 'white', fontWeight: 700, cursor: 'pointer' as const };
  const inputStyle = { boxSizing: 'border-box' as const, width: '100%', padding: 9, marginTop: 6, borderRadius: 6, border: '1px solid #34445f', background: '#111d30', color: '#e8efff' };
  return (
    <main style={{ width: 370, maxHeight: 620, overflowY: 'auto', padding: 16, boxSizing: 'border-box', color: '#e8efff', background: '#0b1220', fontFamily: 'Arial, sans-serif' }}>
      <p style={{ color: '#64a8ff', fontWeight: 700, letterSpacing: 2, margin: 0 }}>HOOKD</p>
      <h1 style={{ fontSize: 21, margin: '7px 0' }}>Upload Intelligence</h1>
      <p style={{ color: '#a8b6cc', fontSize: 12, lineHeight: 1.5 }}>Creator-authorized video analysis. Nothing is published or changed in YouTube Studio.</p>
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
          <select value={workspaceId} onChange={e => { setWorkspaceId(e.target.value); void chrome.storage.session.set({ hookdWorkspaceId: e.target.value }); setAnalysis(null); setDraftId(''); setCreatorStrategy(null); }} style={inputStyle}>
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
          {!creatorMedia.length && <p style={{ color: '#7f91aa', fontSize: 10 }}>No synced media yet. Connect and sync accounts in the Hookd dashboard.</p>}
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
        <section style={{ marginTop: 12, padding: 10, border: '1px solid #34445f', borderRadius: 8 }}>
          <strong style={{ fontSize: 12 }}>Recent analyses</strong>
          {history.slice(0, 8).map(item => <button key={item.id} onClick={() => { setAnalysis(null); setDraftId(''); void refreshAnalysis(item.id); }} style={{ display: 'block', width: '100%', textAlign: 'left', marginTop: 7, padding: 7, background: '#111d30', border: 0, borderRadius: 5, color: '#dce8fa', cursor: 'pointer', fontSize: 11 }}>{item.title} · {item.status}</button>)}
          {!history.length && <p style={{ color: '#7f91aa', fontSize: 10 }}>Your recent analyses will appear here.</p>}
        </section>
        <label style={{ display: 'block', marginTop: 12, padding: 12, border: '1px solid #34445f', borderRadius: 9, fontSize: 12 }}>
          <strong>Select video</strong>
          <input type="file" accept="video/mp4,video/quicktime,video/webm,video/x-matroska" onChange={e => { setFile(e.target.files?.[0] || null); setConsent(false); setAiConsent(false); setAnalysis(null); setDraftId(''); }} style={{ display: 'block', marginTop: 9, width: '100%' }} />
        </label>
        {file && <>
          <p style={{ fontSize: 11, color: '#c6d3e8' }}>{file.name} · {(file.size / 1024 / 1024).toFixed(1)} MB · {file.type || 'unknown type'}</p>
          <label style={{ display: 'block', marginTop: 8, fontSize: 12 }}>Video title<input value={title} onChange={e => setTitle(e.target.value)} placeholder={file.name} maxLength={200} style={inputStyle} /></label>
          <label style={{ display: 'block', marginTop: 8, fontSize: 12 }}>Description<textarea value={description} onChange={e => setDescription(e.target.value)} maxLength={5000} rows={3} style={inputStyle} /></label>
          <label style={{ display: 'block', marginTop: 8, fontSize: 12 }}>Tags (comma separated)<input value={tags} onChange={e => setTags(e.target.value)} placeholder="tutorial, creator tips" style={inputStyle} /></label>
          <label style={{ display: 'flex', gap: 8, marginTop: 12, fontSize: 11, lineHeight: 1.45 }}>
            <input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} /> I authorize Hookd to upload this selected video to private storage and perform technical/media inspection.
          </label>
          <label style={{ display: 'flex', gap: 8, marginTop: 9, fontSize: 11, lineHeight: 1.45 }}>
            <input type="checkbox" checked={aiConsent} onChange={e => setAiConsent(e.target.checked)} /> I separately opt in to AI interpretation of the transcript and sampled frames. Optional; provider processing may incur costs.
          </label>
          <button disabled={!valid || !consent || busy || !selectedWorkspace} onClick={() => void startAnalysis()} style={{ ...buttonStyle, opacity: valid && consent && !busy ? 1 : 0.45 }}>{busy ? 'Working…' : 'Upload and analyze video'}</button>
          {!valid && <p style={{ color: '#ffbd76', fontSize: 11 }}>Use MP4, MOV, WebM or MKV up to 2 GB.</p>}
          {draftId && <button onClick={() => void retryUpload()} disabled={busy || !file} style={{ ...buttonStyle, background: '#31577f' }}>Retry saved upload</button>}
        </>}
        {analysis && <section style={{ marginTop: 14, borderTop: '1px solid #34445f', paddingTop: 12 }}>
          <strong style={{ fontSize: 13 }}>{analysis.title || 'Video analysis'}</strong>
          <p style={{ color: '#8dbdff', fontSize: 12 }}>Status: {analysis.status} · AI: {analysis.aiAnalysisStatus || 'NOT_REQUESTED'}</p>
          {!['COMPLETED', 'FAILED', 'CANCELLED'].includes(analysis.status) && <button onClick={() => void cancelAnalysis()} disabled={busy} style={{ ...buttonStyle, background: '#34445f' }}>Cancel analysis</button>}
          {analysis.findings?.map(f => <article key={f.id} style={{ marginTop: 10, padding: 10, borderRadius: 8, background: '#111d30' }}>
            <p style={{ margin: 0, color: '#8dbdff', fontSize: 10 }}>{f.category} · {f.confidence} confidence</p>
            <strong style={{ fontSize: 12 }}>{f.title}</strong>
            <p style={{ color: '#c6d3e8', fontSize: 11, lineHeight: 1.45 }}>{f.explanation}</p>
            {f.recommendation && <p style={{ color: '#a8d4ff', fontSize: 11, lineHeight: 1.45 }}>Recommendation: {f.recommendation}</p>}
            <div style={{ display: 'flex', gap: 7, marginTop: 7 }}><button onClick={() => void sendFindingFeedback(f.id, 'ACCEPTED')} style={{ flex: 1, padding: 6, background: '#173b36', color: '#9ce5ca', border: 0, borderRadius: 5, fontSize: 10 }}>Useful</button><button onClick={() => void sendFindingFeedback(f.id, 'REJECTED')} style={{ flex: 1, padding: 6, background: '#422b35', color: '#ffc2cb', border: 0, borderRadius: 5, fontSize: 10 }}>Not useful</button></div>
            {f.evidence && <details style={{ fontSize: 10, color: '#91a4bf' }}><summary>Evidence</summary><pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{JSON.stringify(f.evidence, null, 2)}</pre></details>}
          </article>)}
          {analysis.status === 'COMPLETED' && <div style={{ marginTop: 12, padding: 10, background: '#111d30', borderRadius: 8 }}>
            <strong style={{ fontSize: 12 }}>Published video performance</strong>
            <p style={{ color: '#91a4bf', fontSize: 10 }}>Connect this analysis to a video on a YouTube channel linked to this workspace. Hookd captures public view, like and comment counts.</p>
            <input value={publishedVideoId} onChange={e => setPublishedVideoId(e.target.value)} placeholder="YouTube video ID (11 characters)" maxLength={11} style={inputStyle} />
            <button disabled={busy || publishedVideoId.trim().length !== 11} onClick={() => void captureOutcome()} style={buttonStyle}>Capture performance snapshot</button>
            {analysis.publishedVideoUrl && <p style={{ fontSize: 10, color: '#8dbdff' }}>Linked: {analysis.publishedVideoUrl}</p>}
            {analysis.outcomeSnapshots?.map((snapshot, index) => <p key={index} style={{ fontSize: 10, color: '#c6d3e8' }}>{new Date(snapshot.capturedAt).toLocaleString()} · {snapshot.views.toLocaleString()} views · {snapshot.likes ?? '—'} likes · {snapshot.comments ?? '—'} comments</p>)}
          </div>}
          {analysis.transcriptText && <details style={{ marginTop: 10, fontSize: 11 }}><summary>Transcript</summary><p style={{ whiteSpace: 'pre-wrap', color: '#c6d3e8' }}>{analysis.transcriptText}</p></details>}
          {!!analysis.visualFrames?.length && <div style={{ marginTop: 10 }}><strong style={{ fontSize: 11 }}>Sampled frames</strong><div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>{analysis.visualFrames.map(frame => <figure key={frame.timestampSeconds} style={{ margin: 0 }}><img src={frame.imageUrl} alt={`Frame at ${frame.timestampSeconds}s`} style={{ width: '100%', borderRadius: 5 }} /><figcaption style={{ fontSize: 10, color: '#a8b6cc' }}>{frame.timestampSeconds}s</figcaption></figure>)}</div></div>}
        </section>}
      </>}
      <p role="status" style={{ color: '#a8b6cc', fontSize: 11, lineHeight: 1.5, marginTop: 14 }}>{message}</p>
      <p style={{ color: '#71839c', fontSize: 10, lineHeight: 1.4 }}>AI analysis runs only when separately enabled by the platform and explicitly authorized here. Uploads go directly to private object storage using a short-lived signed URL. The extension does not read Studio page contents or publish on your behalf.</p>
    </main>
  );
}
