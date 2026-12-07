import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreatorIdeaBriefDto } from './dto/creator-idea-brief.dto';

const STOP = new Set(['the','and','for','with','that','this','from','your','you','are','how','what','why','when','into','about','can','will','make','using','use','its','their','they','them','our','out','all','new','best','top']);
const terms = (text: string) => [...new Set(text.toLowerCase().normalize('NFKD')
  .replace(/[^a-z0-9\s]/g, ' ').split(/\s+/)
  .filter(word => word.length > 2 && !STOP.has(word) && !/^\d+$/.test(word)))];

@Injectable()
export class CreatorDiscoveryService {
  constructor(private readonly prisma: PrismaService) {}

  private async assertWorkspace(userId: string, workspaceId: string) {
    const membership = await this.prisma.workspaceMembership.findUnique({
      where: { workspaceId_userId: { workspaceId, userId } },
      include: { workspace: { select: { status: true } } },
    });
    if (!membership || membership.workspace.status !== 'ACTIVE') throw new NotFoundException('Workspace not found');
  }

  async ideas(userId: string, workspaceId: string, brief: CreatorIdeaBriefDto) {
    await this.assertWorkspace(userId, workspaceId);
    const briefText = [brief.idea, brief.interests, brief.skills, brief.intendedAudience, brief.goals,
      ...(brief.preferredFormats ?? []), brief.constraints].filter(Boolean).join(' ');
    const keywords = terms(briefText);
    const channel = await this.prisma.youTubeChannel.findFirst({
      where: { workspaceId }, orderBy: { lastSyncedAt: 'desc' },
      include: { videos: { orderBy: { publishedAt: 'desc' }, take: 500,
        include: { snapshots: { orderBy: { capturedAt: 'desc' }, take: 1 } } } },
    });

    const evidence = new Map<string, { videos: number; views: number; examples: string[] }>();
    for (const video of channel?.videos ?? []) {
      const titleTerms = terms([video.title, ...video.tags].join(' '));
      for (const term of titleTerms) {
        const item = evidence.get(term) ?? { videos: 0, views: 0, examples: [] };
        item.videos += 1;
        item.views += Number(video.snapshots[0]?.viewCount ?? 0);
        if (item.examples.length < 2) item.examples.push(video.title);
        evidence.set(term, item);
      }
    }

    const ranked = keywords.map(keyword => {
      const match = evidence.get(keyword);
      return { keyword, evidenceVideoCount: match?.videos ?? 0,
        averageViews: match?.videos ? Math.round(match.views / match.videos) : null,
        examples: match?.examples ?? [],
        evidenceStatus: match ? 'observed_in_connected_channel' : 'no_matching_channel_evidence' };
    }).sort((a, b) => b.evidenceVideoCount - a.evidenceVideoCount || a.keyword.localeCompare(b.keyword));

    const nicheHypotheses = ranked.slice(0, 8).map((item, index) => ({
      label: item.keyword, rank: index + 1,
      rationale: item.evidenceVideoCount
        ? 'This term appears in the connected channel’s indexed video titles or tags; it is a starting point for niche validation.'
        : 'This term comes from your creator brief. No matching evidence was found in the connected channel sample.',
      evidence: item,
    }));

    return {
      brief: { idea: brief.idea, intendedAudience: brief.intendedAudience ?? null,
        goals: brief.goals ?? null, preferredFormats: brief.preferredFormats ?? [] },
      nicheHypotheses,
      suggestedContentPillars: ranked.slice(0, 5).map(item => ({
        pillar: item.keyword,
        starterIdea: `A practical beginner-friendly guide to ${item.keyword}`,
        evidenceStatus: item.evidenceStatus,
      })),
      researchCoverage: {
        connectedChannelAvailable: Boolean(channel),
        indexedVideos: channel?.videos.length ?? 0,
        method: 'lexical_brief_matching',
        semanticClassificationAvailable: false,
        externalCompetitorCoverage: false,
      },
      limitations: [
        'These are exploratory hypotheses, not an AI-validated niche classification.',
        'Matching is lexical and based on the submitted brief; semantic embeddings are not yet enabled.',
        'Connected-channel matches are internal evidence only. No external competitor or search-demand data is included.',
        'A lack of matching videos does not prove that a niche is underserved.',
      ],
    };
  }
}
