"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { request } from "@/lib/api";

type Finding = {
  id: string; category: string; title: string; explanation: string;
  recommendation?: string | null; confidence: string; priority: number;
  evidence?: { transcriptQuote?: string; timestampsSeconds?: number[]; visualObservation?: string } | null;
};
type Analysis = {
  id: string; status: string; title: string; fileName: string; fileSizeBytes?: string; createdAt?: string;
  aiAnalysisStatus?: string | null; aiModel?: string | null; transcriptText?: string | null;
  findings?: Finding[]; visualFrames?: Array<{ timestampSeconds: number; imageUrl: string }>;
  publishedVideoId?: string | null; publishedVideoUrl?: string | null;
  outcomeSnapshots?: Array<{ capturedAt: string; views: number; likes: number | null; comments: number | null }>;
  failureCode?: string | null;
};
type Props = { token: string; workspaceId: string; canManage: boolean };
const MAX_BYTES = 2 * 1024 * 1024 * 1024;
const MULTIPART_THRESHOLD = 32 * 1024 * 1024;
const TYPES = ["video/mp4", "video/quicktime", "video/webm", "video/x-matroska"];
const terminal = (status: string) => ["COMPLETED", "FAILED", "CANCELLED"].includes(status);

export default function UploadIntelligence({ token, workspaceId, canManage }: Props) {
  const [history, setHistory] = useState<Analysis[]>([]);
  const [selected, setSelected] = useState<Analysis | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [tags, setTags] = useState("");
  const [consent, setConsent] = useState(false);
  const [aiConsent, setAiConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [draftId, setDraftId] = useState("");
  const [publishedVideoId, setPublishedVideoId] = useState("");
  const valid = !!file && TYPES.includes(file.type) && file.size > 0 && file.size <= MAX_BYTES;
  const base = useMemo(() => `/upload-intelligence/workspaces/${workspaceId}/analyses`, [workspaceId]);

  const refreshHistory = useCallback(async () => {
    if (!workspaceId) return;
    const result = await request<{ items: Analysis[] }>(base, token);
    setHistory(result.items || []);
  }, [base, token, workspaceId]);

  const refreshAnalysis = useCallback(async (id: string) => {
    const result = await request<Analysis>(`${base}/${id}`, token);
    setSelected(result);
    return result;
  }, [base, token]);

  useEffect(() => { void refreshHistory().catch(e => setMessage((e as Error).message)); }, [refreshHistory]);
  useEffect(() => {
    if (!selected || terminal(selected.status)) return;
    const timer = window.setInterval(() => {
      void refreshAnalysis(selected.id).then(refreshHistory).catch(e => setMessage((e as Error).message));
    }, 4000);
    return () => window.clearInterval(timer);
  }, [selected?.id, selected?.status, refreshAnalysis, refreshHistory]);

  async function transferMultipart(video: File, id: string) {
    const path = `${base}/${id}`;
    const session = await request<{ partSizeBytes: number; totalParts: number }>(`${path}/multipart`, token, { method: "POST" });
    let completed = 0;
    for (let offset = 1; offset <= session.totalParts; offset += 8) {
      const partNumbers = Array.from({ length: Math.min(8, session.totalParts - offset + 1) }, (_, index) => offset + index);
      const plan = await request<{ completed?: boolean; uploadedParts: Array<{ partNumber: number }>; parts: Array<{ partNumber: number; uploadUrl: string }> }>(
        `${path}/multipart/parts`, token, { method: "POST", body: JSON.stringify({ partNumbers }) });
      if (plan.completed) return;
      completed += plan.uploadedParts.length;
      let cursor = 0;
      await Promise.all(Array.from({ length: Math.min(3, plan.parts.length) }, async () => {
        while (cursor < plan.parts.length) {
          const part = plan.parts[cursor++];
          const start = (part.partNumber - 1) * session.partSizeBytes;
          const end = Math.min(video.size, start + session.partSizeBytes);
          const response = await fetch(part.uploadUrl, { method: "PUT", body: video.slice(start, end) });
          if (!response.ok) throw new Error(`Video part ${part.partNumber} failed (${response.status}). Retry to resume completed parts.`);
          completed += 1;
          setMessage(`Secure upload: ${completed}/${session.totalParts} parts transferred.`);
        }
      }));
    }
  }

  async function start() {
    if (!file || !valid || !consent || !canManage || busy) return;
    setBusy(true); setMessage("Creating your consented analysis record…"); setSelected(null);
    try {
      const draft = await request<{ id: string }>(base, token, { method: "POST", body: JSON.stringify({
        title: (title.trim() || file.name).slice(0, 200), description: description.trim(),
        tags: tags.split(",").map(x => x.trim()).filter(Boolean).slice(0, 30),
        fileName: file.name, mimeType: file.type, fileSizeBytes: file.size,
        consentToAnalysis: true, consentToAiAnalysis: aiConsent,
      }) });
      setDraftId(draft.id);
      if (file.size > MULTIPART_THRESHOLD) {
        setMessage("Preparing resumable private upload…");
        await transferMultipart(file, draft.id);
      } else {
        setMessage("Requesting short-lived private upload authorization…");
        const auth = await request<{ uploadUrl: string; headers: Record<string, string> }>(`${base}/${draft.id}/upload-url`, token, { method: "POST" });
        const uploaded = await fetch(auth.uploadUrl, { method: "PUT", headers: auth.headers, body: file });
        if (!uploaded.ok) throw new Error(`Private upload failed (${uploaded.status}). Your draft is saved; retry to continue.`);
      }
      setMessage("Verifying the uploaded video and queuing analysis…");
      await request(`${base}/${draft.id}/complete-upload`, token, { method: "POST" });
      setDraftId("");
      setMessage("Upload verified. Analysis is processing; results will refresh automatically.");
      setFile(null); setConsent(false); setAiConsent(false);
      await refreshAnalysis(draft.id); await refreshHistory();
    } catch (e) {
      setMessage((e as Error).message || "Upload could not be completed.");
    } finally { setBusy(false); }
  }

  async function retry() {
    if (!file || !draftId || !valid || busy) return;
    setBusy(true);
    try {
      if (file.size > MULTIPART_THRESHOLD) await transferMultipart(file, draftId);
      else {
        const auth = await request<{ uploadUrl: string; headers: Record<string, string> }>(`${base}/${draftId}/upload-url`, token, { method: "POST" });
        const uploaded = await fetch(auth.uploadUrl, { method: "PUT", headers: auth.headers, body: file });
        if (!uploaded.ok) throw new Error(`Private upload failed (${uploaded.status}).`);
      }
      await request(`${base}/${draftId}/complete-upload`, token, { method: "POST" });
      const id = draftId; setDraftId(""); setFile(null); setConsent(false); setAiConsent(false);
      await refreshAnalysis(id); await refreshHistory(); setMessage("Upload resumed and analysis queued.");
    } catch (e) { setMessage((e as Error).message); }
    finally { setBusy(false); }
  }

  async function feedback(findingId: string, action: "ACCEPTED" | "REJECTED") {
    if (!selected) return;
    setBusy(true);
    try {
      await request(`${base}/${selected.id}/findings/${findingId}/feedback`, token, { method: "POST", body: JSON.stringify({ action }) });
      setMessage(action === "ACCEPTED" ? "Recommendation marked useful." : "Recommendation marked not useful.");
    } catch (e) { setMessage((e as Error).message); }
    finally { setBusy(false); }
  }

  async function captureOutcome() {
    if (!selected || !publishedVideoId.trim()) return;
    setBusy(true);
    try {
      await request(`${base}/${selected.id}/outcome`, token, { method: "POST", body: JSON.stringify({ publishedVideoId: publishedVideoId.trim() }) });
      setPublishedVideoId(""); await refreshAnalysis(selected.id); setMessage("Public YouTube performance snapshot captured.");
    } catch (e) { setMessage((e as Error).message); }
    finally { setBusy(false); }
  }

  async function cancel() {
    if (!selected) return;
    setBusy(true);
    try { await request(`${base}/${selected.id}/cancel`, token, { method: "POST" }); await refreshAnalysis(selected.id); }
    catch (e) { setMessage((e as Error).message); }
    finally { setBusy(false); }
  }

  return <div className="upload-intelligence">
    <div className="section-intro"><h2>Analyze a video before publishing</h2><p>Upload a video you own or are authorized to share. Hookd reviews the supplied media and returns evidence-linked recommendations. It never publishes or changes your content.</p></div>
    {!canManage && <div className="alert">Editor access is required to create or manage upload analyses. You can still review workspace history.</div>}
    <div className="panel">
      <div className="panel-head"><div><h3>New video analysis</h3><p>Supported: MP4, MOV, WebM and MKV · maximum 2 GB.</p></div><span className="pill">PRIVATE UPLOAD</span></div>
      <label>Video file<input type="file" accept="video/mp4,video/quicktime,video/webm,video/x-matroska" disabled={!canManage || busy} onChange={e => { const next = e.target.files?.[0] || null; setFile(next); setTitle(next?.name.replace(/\.[^.]+$/, "") || ""); setDraftId(""); }} /></label>
      {file && <p className="tiny">{file.name} · {(file.size / 1024 / 1024).toFixed(1)} MB</p>}
      <label>Working title<input value={title} maxLength={200} onChange={e => setTitle(e.target.value)} disabled={!canManage || busy} placeholder="Video title"/></label>
      <label>Description<textarea value={description} maxLength={5000} rows={3} onChange={e => setDescription(e.target.value)} disabled={!canManage || busy} placeholder="Optional video description"/></label>
      <label>Tags<input value={tags} onChange={e => setTags(e.target.value)} disabled={!canManage || busy} placeholder="Comma-separated tags"/></label>
      <label className="consent-row"><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} disabled={!canManage || busy}/><span>I confirm I have the rights or authorization to upload this video and consent to Hookd processing it for this analysis.</span></label>
      <label className="consent-row"><input type="checkbox" checked={aiConsent} onChange={e => setAiConsent(e.target.checked)} disabled={!canManage || busy}/><span>Optional: I separately consent to AI-assisted analysis. This may incur provider costs if AI analysis is enabled for the service.</span></label>
      <div className="auth-actions"><button disabled={!valid || !consent || busy || !canManage} onClick={start}>{busy ? "Working…" : "Upload and analyze"}</button>{draftId && <button className="secondary" disabled={busy || !valid} onClick={retry}>Resume saved upload</button>}</div>
      {!valid && file && <p className="error">Choose a supported video file no larger than 2 GB.</p>}
      {message && <p className="notice" role="status">{message}</p>}
      <p className="tiny">Source videos are temporary and removed according to the workspace retention policy. AI analysis is a separate opt-in and remains disabled unless the service operator enables it.</p>
    </div>
    <div className="panel">
      <div className="panel-head"><div><h3>Analysis history</h3><p>Recent analyses in this workspace.</p></div><button className="secondary" onClick={() => void refreshHistory()}>Refresh</button></div>
      {history.length ? history.map(item => <button key={item.id} className={selected?.id === item.id ? "analysis-history-row analysis-selected" : "analysis-history-row"} onClick={() => void refreshAnalysis(item.id)}>
        <span><b>{item.title || item.fileName}</b><small>{item.fileName} · {new Date(item.createdAt || Date.now()).toLocaleString()}</small></span><span className="pill">{item.status.replaceAll("_", " ")}</span>
      </button>) : <EmptyUpload text="No upload analyses yet. Choose a video above to start."/>}
    </div>
    {selected && <div className="panel">
      <div className="panel-head"><div><h3>{selected.title || selected.fileName}</h3><p>{selected.fileName} · Analysis status: {selected.status.replaceAll("_", " ")}</p></div><span className="pill">{selected.aiAnalysisStatus ? `AI ${selected.aiAnalysisStatus}` : "VIDEO REVIEW"}</span></div>
      {!terminal(selected.status) && <div className="notice">Processing is in progress. This view refreshes automatically.</div>}
      {selected.failureCode && <div className="alert">Analysis stopped: {selected.failureCode.replaceAll("_", " ")}</div>}
      {!!selected.findings?.length ? selected.findings.map(f => <article className="finding-card" key={f.id}>
        <div className="panel-head"><b>{f.title}</b><span className="pill">{f.confidence} · {f.category.replaceAll("_", " ")}</span></div>
        <p>{f.explanation}</p>
        {f.evidence?.transcriptQuote && <blockquote>“{f.evidence.transcriptQuote}”</blockquote>}
        {f.evidence?.timestampsSeconds?.length ? <small>Relevant sampled timestamps: {f.evidence.timestampsSeconds.map(t => `${t.toFixed(1)}s`).join(", ")}</small> : null}
        {f.evidence?.visualObservation && <p className="tiny">Visual evidence: {f.evidence.visualObservation}</p>}
        {f.recommendation && <div className="recommendation"><b>Suggested improvement</b><p>{f.recommendation}</p></div>}
        <div className="feedback-actions"><button className="secondary" disabled={busy} onClick={() => void feedback(f.id, "ACCEPTED")}>Useful</button><button className="secondary" disabled={busy} onClick={() => void feedback(f.id, "REJECTED")}>Not useful</button></div>
      </article>) : terminal(selected.status) ? <EmptyUpload text="No evidence-backed findings were produced for this video."/> : null}
      {selected.visualFrames?.length ? <div className="frame-grid">{selected.visualFrames.map(frame => <figure key={frame.timestampSeconds}><img src={frame.imageUrl} alt={`Sampled frame at ${frame.timestampSeconds.toFixed(1)} seconds`}/><figcaption>{frame.timestampSeconds.toFixed(1)}s</figcaption></figure>)}</div> : null}
      {selected.transcriptText && <details><summary>View transcript</summary><p className="transcript">{selected.transcriptText}</p></details>}
      {selected.status === "COMPLETED" && <div className="outcome-panel"><h3>Track a published result</h3><p>Optional: link a public video from a YouTube channel connected to this workspace. Snapshots describe observed public metrics, not causal impact.</p><div className="inline-form"><input value={publishedVideoId} onChange={e => setPublishedVideoId(e.target.value)} placeholder="YouTube video ID"/><button disabled={busy || !publishedVideoId.trim()} onClick={captureOutcome}>Capture snapshot</button></div>{selected.publishedVideoUrl && <p><a href={selected.publishedVideoUrl} target="_blank" rel="noreferrer">Open linked video ↗</a></p>}{selected.outcomeSnapshots?.map((snapshot, i) => <div className="saved-row" key={i}><div><b>{snapshot.views.toLocaleString()} views</b><small>{new Date(snapshot.capturedAt).toLocaleString()} · {snapshot.likes ?? "—"} likes · {snapshot.comments ?? "—"} comments</small></div></div>)}</div>}
      {["DRAFT", "READY", "QUEUED"].includes(selected.status) && <button className="secondary" disabled={busy} onClick={cancel}>Cancel analysis</button>}
    </div>}
  </div>;
}

function EmptyUpload({ text }: { text: string }) { return <div className="empty">{text}</div>; }
