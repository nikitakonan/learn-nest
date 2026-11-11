import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  ApiAuth,
  ApiServerError,
} from '../common/decorators/api-errors.decorator';
import { UserService } from './user.service';
import { JwtAuthGuard } from 'src/auth/jwt-auth.guard';
import { Request } from 'express';
import { User } from './entities/user.entity';

@ApiTags('user')
@ApiServerError()
@Controller('user')
export class UserController {
  constructor(private readonly userService: UserService) {}

  @Get('account')
  @UseGuards(JwtAuthGuard)
  @ApiAuth()
  account(@Req() req: Request) {
    const user = req.user as User;
    return {
      id: user.id,
      name: user.name,
      email: user.email,
    };
  }
}
