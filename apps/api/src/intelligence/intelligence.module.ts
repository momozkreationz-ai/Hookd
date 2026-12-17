import { Module } from '@nestjs/common';
import { BillingModule } from '../billing/billing.module';
import { AuthModule } from '../auth/auth.module';
import { CreatorDiscoveryService } from './creator-discovery.service';
import { CreatorExperimentService } from './creator-experiment.service';
import { CreatorMarketIntelligenceService } from './creator-market-intelligence.service';
import { IntelligenceController } from './intelligence.controller';
import { IntelligenceService } from './intelligence.service';

@Module({
  imports: [BillingModule, AuthModule],
  controllers: [IntelligenceController],
  providers: [IntelligenceService, CreatorDiscoveryService, CreatorMarketIntelligenceService, CreatorExperimentService],
})
export class IntelligenceModule {}
