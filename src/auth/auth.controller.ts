import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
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
import { ForgotPasswordDto } from './dto/forgot-password.dto';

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

  @Post('register')
  @ApiBadRequest('Validation failed')
  async register(@Body() user: RegisterUserDto) {
    await this.authService.register(user);
  }
}
