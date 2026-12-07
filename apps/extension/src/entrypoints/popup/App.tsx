import { useState } from 'react';

const MAX_BYTES = 2 * 1024 * 1024 * 1024;
const TYPES = ['video/mp4', 'video/quicktime', 'video/webm', 'video/x-matroska'];

export default function App() {
  const [file, setFile] = useState<File | null>(null);
  const [consent, setConsent] = useState(false);
  const [aiConsent, setAiConsent] = useState(false);
  const [message, setMessage] = useState('Choose a video to prepare a private analysis draft.');
  const valid = !!file && TYPES.includes(file.type) && file.size <= MAX_BYTES;

  function chooseVideo(event: React.ChangeEvent<HTMLInputElement>) {
    const selected = event.target.files?.[0] ?? null;
    setFile(selected);
    setConsent(false);
    setAiConsent(false);
    setMessage(selected ? 'Review the file details and explicitly authorize analysis.' : 'No video selected.');
  }

  async function saveDraft() {
    if (!file || !valid || !consent) return;
    await chrome.storage.local.set({
      hookdUploadDraft: {
        fileName: file.name,
        mimeType: file.type,
        fileSizeBytes: file.size,
        consentAt: new Date().toISOString(),
        consentToAiAnalysis: aiConsent,
        state: 'LOCAL_DRAFT_ONLY',
      },
    });
    setMessage('Draft details saved locally. The video has not been uploaded or analyzed yet.');
  }

  return (
    <main style={{ width: 340, padding: 18, color: '#e8efff', background: '#0b1220', fontFamily: 'Arial, sans-serif' }}>
      <p style={{ color: '#64a8ff', fontWeight: 700, letterSpacing: 2, margin: 0 }}>HOOKD</p>
      <h1 style={{ fontSize: 22, margin: '8px 0' }}>Upload Intelligence</h1>
      <p style={{ color: '#a8b6cc', fontSize: 13, lineHeight: 1.5 }}>Prepare a creator-authorized review before publishing.</p>
      <label style={{ display: 'block', padding: 14, border: '1px solid #34445f', borderRadius: 10, cursor: 'pointer' }}>
        <strong>Select video</strong>
        <input type="file" accept="video/mp4,video/quicktime,video/webm,video/x-matroska" onChange={chooseVideo} style={{ display: 'block', marginTop: 10, width: '100%' }} />
      </label>
      {file && <section style={{ marginTop: 12, fontSize: 12, color: '#c6d3e8' }}>
        <p><strong>{file.name}</strong></p>
        <p>{file.type || 'Unknown format'} · {(file.size / 1024 / 1024).toFixed(1)} MB</p>
      </section>}
      {file && <label style={{ display: 'flex', gap: 8, marginTop: 14, fontSize: 12, lineHeight: 1.45 }}>
        <input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)} />
        I authorize Hookd to analyze this selected video and its supplied metadata.
      </label>}
      {file && <label style={{ display: 'flex', gap: 8, marginTop: 10, fontSize: 12, lineHeight: 1.45 }}>
        <input type="checkbox" checked={aiConsent} onChange={event => setAiConsent(event.target.checked)} />
        I also opt in to AI-powered interpretation of this video’s transcript and sampled frames. This is optional and may incur AI processing costs for Hookd.
      </label>}
      <button disabled={!valid || !consent} onClick={saveDraft} style={{ width: '100%', marginTop: 16, padding: 11, border: 0, borderRadius: 8, background: valid && consent ? '#2878e8' : '#34445f', color: 'white', fontWeight: 700, cursor: valid && consent ? 'pointer' : 'not-allowed' }}>
        Prepare analysis draft
      </button>
      {!valid && file && <p style={{ color: '#ffbd76', fontSize: 12 }}>Use MP4, MOV, WebM or MKV up to 2 GB.</p>}
      <p role="status" style={{ color: '#a8b6cc', fontSize: 12, lineHeight: 1.5, marginTop: 14 }}>{message}</p>
      <p style={{ color: '#7f91aa', fontSize: 11, lineHeight: 1.4 }}>Privacy: draft metadata stays local in this scaffold. AI analysis requires a separate opt-in; the video is not uploaded here, and nothing is read from YouTube Studio or published.</p>
    </main>
  );
}
