import { Module } from '@nestjs/common';
import { StoreService } from './store.service';
import { StoreController } from './store.controller';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Store } from './entities/store.entity';
import { Tag } from './entities/tag.entity';
import { PhotoService } from './photo.service';
import { TagController } from './tag.controller';
import { UserModule } from '../user/user.module';

@Module({
  imports: [TypeOrmModule.forFeature([Store, Tag]), UserModule],
  controllers: [StoreController, TagController],
  providers: [StoreService, PhotoService],
  exports: [StoreService],
})
export class StoreModule {}
