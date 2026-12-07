import { Module } from '@nestjs/common';
import { AccessTokenGuard } from '../auth/access-token.guard';
import { CreatorDiscoveryService } from './creator-discovery.service';
import { IntelligenceController } from './intelligence.controller';
import { IntelligenceService } from './intelligence.service';

@Module({
  controllers: [IntelligenceController],
  providers: [IntelligenceService, CreatorDiscoveryService, AccessTokenGuard],
})
export class IntelligenceModule {}
