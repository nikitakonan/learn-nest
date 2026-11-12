import { Body, Controller, Get, Patch, Req, UseGuards } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  ApiAuth,
  ApiBadRequest,
  ApiConflict,
  ApiServerError,
} from '../common/decorators/api-errors.decorator';
import { toAccountDto, UserService } from './user.service';
import { AccountDto } from './dto/account.dto';
import { UpdateAccountDto } from './dto/update-account.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import type { Request } from 'express';
import { User } from './entities/user.entity';
import { Store } from '../store/entities/store.entity';

@ApiTags('user')
@ApiServerError()
@Controller('user')
export class UserController {
  constructor(private readonly userService: UserService) {}

  @Get('account')
  @UseGuards(JwtAuthGuard)
  @ApiAuth()
  @ApiOkResponse({ type: AccountDto })
  account(@Req() req: Request): AccountDto {
    return toAccountDto(req.user as User);
  }

  @Patch('account')
  @UseGuards(JwtAuthGuard)
  @ApiAuth()
  @ApiOkResponse({ description: 'The updated account', type: AccountDto })
  @ApiBadRequest('Validation failed')
  @ApiConflict('That email is already in use')
  updateAccount(
    @Req() req: Request,
    @Body() updateAccountDto: UpdateAccountDto,
  ): Promise<AccountDto> {
    return this.userService.updateAccount(req.user as User, updateAccountDto);
  }

  @Get('hearts')
  @UseGuards(JwtAuthGuard)
  @ApiAuth()
  @ApiOkResponse({
    description: 'The stores the current user has hearted',
    type: [Store],
  })
  hearts(@Req() req: Request) {
    return this.userService.findHeartedStores((req.user as User).id);
  }
}
