import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBody,
  ApiOkResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { RATE_LIMITS } from '../common/rate-limits';
import {
  ApiBadRequest,
  ApiConflict,
  ApiServerError,
  ApiTooManyRequests,
} from '../common/decorators/api-errors.decorator';
import { ErrorResponseDto } from '../common/dto/error-response.dto';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { RegisterUserDto } from './dto/register-user.dto';
import type { Request } from 'express';
import { RequestUser } from './entities/request-user';
import { LocalAuthGuard } from './local-auth.guard';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { LoginResponseDto } from './dto/login-response.dto';

@ApiTags('auth')
@ApiServerError()
@ApiTooManyRequests()
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Throttle({ default: RATE_LIMITS.login })
  @UseGuards(LocalAuthGuard)
  @ApiBody({ type: LoginDto })
  @ApiUnauthorizedResponse({
    description: 'Wrong email or password',
    type: ErrorResponseDto,
  })
  @ApiOkResponse({ type: LoginResponseDto })
  @Post('login')
  @HttpCode(HttpStatus.OK)
  login(@Req() req: Request): Promise<LoginResponseDto> {
    return this.authService.login(req.user as RequestUser);
  }

  @Throttle({ default: RATE_LIMITS.forgot })
  @Post('forgot')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({
    description:
      'Always the same response, whether or not the email is registered',
  })
  @ApiBadRequest('email is not a valid email')
  async forgot(@Body() { email }: ForgotPasswordDto) {
    await this.authService.forgotPassword(email);
    return {
      message:
        'If that email is registered, a password reset link has been sent to it',
    };
  }

  @Throttle({ default: RATE_LIMITS.reset })
  @Get('reset/:token')
  @ApiOkResponse({ description: 'The reset token is valid' })
  @ApiBadRequest('Password reset link is invalid or has expired')
  async checkResetToken(@Param('token') token: string) {
    await this.authService.checkResetToken(token);
    return { message: 'Password reset link is valid' };
  }

  @Throttle({ default: RATE_LIMITS.reset })
  @Post('reset/:token')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({
    description: 'Password changed; logs the user in like /auth/login',
    type: LoginResponseDto,
  })
  @ApiBadRequest(
    'Reset link is invalid or has expired, the password is too short, or the passwords do not match',
  )
  resetPassword(
    @Param('token') token: string,
    @Body() { password }: ResetPasswordDto,
  ) {
    return this.authService.resetPassword(token, password);
  }

  @Throttle({ default: RATE_LIMITS.register })
  @Post('register')
  @ApiBadRequest('Validation failed, or the passwords do not match')
  @ApiConflict('That email is already registered')
  async register(@Body() user: RegisterUserDto) {
    await this.authService.register(user);
  }
}
