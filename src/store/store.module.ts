import { Module } from '@nestjs/common';
import { StoreService } from './store.service';
import { StoreController } from './store.controller';
import { PhotoService } from './photo.service';
import { TagController } from './tag.controller';
import { UserModule } from '../user/user.module';

@Module({
  imports: [UserModule],
  controllers: [StoreController, TagController],
  providers: [StoreService, PhotoService],
  exports: [StoreService],
})
export class StoreModule {}
