import { Controller, Get } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ApiServerError } from './common/decorators/api-errors.decorator';
import { AppService } from './app.service';

@ApiTags('app')
@ApiServerError()
@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get()
  getHello(): string {
    return this.appService.getHello();
  }
}
