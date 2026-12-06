import { Prisma } from '@prisma/client';

const STOP_WORDS = new Set((
  'about above after again against all also am an and any are as at be because been before being ' +
  'below between both but by can could did do does doing down during each few for from further ' +
  'had has have having he her here hers herself him himself his how i if in into is it its itself ' +
  'just me more most my myself no nor not now of off on once only or other our ours ourselves out ' +
  'over own same she should so some such than that the their theirs them themselves then there ' +
  'these they this those through to too under until up very was we were what when where which while ' +
  'who whom why will with would you your yours yourself yourselves'
).split(/\\s+/));

const CTA_PATTERNS = [
  /\\bsubscribe\\b/i, /\\bfollow (?:me|us)\\b/i, /\\blike (?:this|the) video\\b/i,
  /\\bleave (?:a )?comment\\b/i, /\\bcomment below\\b/i, /\\bshare (?:this|the) video\\b/i,
  /\\bclick (?:the )?link\\b/i, /\\bcheck (?:the )?description\\b/i,
  /\\bsign up\\b/i, /\\bbook (?:a|your)\\b/i, /\\bdownload\\b/i,
  /\\bvisit (?:our|the|my)\\b/i,
];

export interface TranscriptSignal {
  title: string;
  explanation: string;
  recommendation: string;
  evidence: Prisma.InputJsonObject;
  priority: number;
}

function excerptAround(text: string, index: number, radius = 100): string {
  return text.slice(Math.max(0, index - radius), Math.min(text.length, index + radius)).trim();
}

/**
 * Produces transparent, transcript-only heuristics. These are evidence prompts,
 * not AI judgements of quality, audience response, or publishing performance.
 */
export function deriveTranscriptSignals(transcript: string): TranscriptSignal[] {
  const normalized = transcript.replace(/\\s+/g, ' ').trim();
  if (!normalized) return [];

  const signals: TranscriptSignal[] = [];
  const words = normalized.split(' ').filter(Boolean);
  const opening = words.slice(0, 40).join(' ');

  signals.push({
    title: 'Opening spoken segment',
    explanation: 'This is the first portion of the detected spoken transcript. It is surfaced as reviewable evidence, not scored as a proven hook.',
    recommendation: 'Check whether the opening quickly communicates the subject, gives viewers a reason to continue, and matches the intended audience.',
    evidence: { excerpt: opening, wordCount: Math.min(words.length, 40), source: 'transcript_start' },
    priority: 3,
  });

  const cta = CTA_PATTERNS.map(pattern => {
    const match = pattern.exec(normalized);
    return match ? { phrase: match[0], index: match.index } : null;
  }).filter((item): item is { phrase: string; index: number } => item !== null)
    .sort((a, b) => a.index - b.index)[0];

  if (cta) {
    signals.push({
      title: 'Possible spoken call to action',
      explanation: `The transcript contains the phrase “${cta.phrase}”, which may be a call to action.`,
      recommendation: 'Check that the request is clear, relevant to the video and appropriate for the viewer’s stage of interest.',
      evidence: { phrase: cta.phrase, excerpt: excerptAround(normalized, cta.index), characterOffset: cta.index },
      priority: 4,
    });
  } else {
    signals.push({
      title: 'No explicit spoken call to action detected',
      explanation: 'The transcript did not match Hookd’s small set of common spoken call-to-action phrases. Visual or indirect calls to action are not assessed.',
      recommendation: 'If an action is important, consider making it explicit in the spoken content or verify that it is clearly presented on screen.',
      evidence: { patternsChecked: CTA_PATTERNS.length, source: 'transcript_only' },
      priority: 4,
    });
  }

  const frequencies = new Map<string, number>();
  for (const token of normalized.toLocaleLowerCase().match(/[\\p{L}\\p{N}]{4,}/gu) ?? []) {
    if (!STOP_WORDS.has(token) && !/^\\d+$/.test(token)) frequencies.set(token, (frequencies.get(token) ?? 0) + 1);
  }
  const recurringTerms = [...frequencies.entries()]
    .filter(([, count]) => count >= 2)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 8);

  if (recurringTerms.length) {
    signals.push({
      title: 'Recurring spoken terms',
      explanation: 'These words occur repeatedly in the transcript and may help identify its subject vocabulary. Frequency alone does not establish the video’s topic or search intent.',
      recommendation: 'Confirm that these terms reflect the intended topic and are used naturally in the title, description and supporting metadata where appropriate.',
      evidence: { terms: recurringTerms.map(([term, count]) => ({ term, count })), method: 'case-insensitive token frequency' },
      priority: 5,
    });
  }

  return signals;
}
