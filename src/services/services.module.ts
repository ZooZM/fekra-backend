import { Module } from '@nestjs/common';
import { ServicesService } from './services.service';
import { ServicesController } from './services.controller';
import { SERVICES_REPOSITORY } from './repositories/IServicesRepository.repository';
import { ServicesRepository } from './repositories/services.repository.impl';
import { OffersModule } from '@app/offers/offers.module';
import { ClientsModule } from '@app/clients/clients.module';

@Module({
  // the offer of a service must belong to the same client; ClientsModule clears the client's
  // cached data after a change
  imports: [OffersModule, ClientsModule],
  controllers: [ServicesController],
  providers: [
    ServicesService,
    { provide: SERVICES_REPOSITORY, useClass: ServicesRepository },
  ],
  exports: [ServicesService],
})
export class ServicesModule {}
