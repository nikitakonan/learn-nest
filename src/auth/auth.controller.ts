import { Body, Controller, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBody, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';
import {
  ApiBadRequest,
  ApiServerError,
} from '../common/decorators/api-errors.decorator';
import { ErrorResponseDto } from '../common/dto/error-response.dto';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { RegisterUserDto } from './dto/register-user.dto';
import { Request } from 'express';
import { RequestUser } from './entities/request-user';
import { LocalAuthGuard } from './local-auth.guard';

@ApiTags('auth')
@ApiServerError()
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @UseGuards(LocalAuthGuard)
  @ApiBody({ type: LoginDto })
  @ApiUnauthorizedResponse({
    description: 'Wrong email or password',
    type: ErrorResponseDto,
  })
  @Post('login')
  login(@Req() req: Request) {
    return this.authService.login(req.user as RequestUser);
  }

  @Post('register')
  @ApiBadRequest('Validation failed')
  async register(@Body() user: RegisterUserDto) {
    await this.authService.register(user);
  }
}
