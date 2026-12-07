import { Module } from '@nestjs/common';
import { AccessTokenGuard } from '../auth/access-token.guard';
import { CreatorDiscoveryService } from './creator-discovery.service';\nimport { CreatorMarketIntelligenceService } from './creator-market-intelligence.service';
import { IntelligenceController } from './intelligence.controller';
import { IntelligenceService } from './intelligence.service';

@Module({
  controllers: [IntelligenceController],
  providers: [IntelligenceService, CreatorDiscoveryService, CreatorMarketIntelligenceService, AccessTokenGuard],
})
export class IntelligenceModule {}
