import { IsString, MinLength } from 'class-validator';
import { Match } from '../../common/validators/match.decorator';

export class ResetPasswordDto {
  @IsString()
  @MinLength(8)
  password: string;

  @Match('password', { message: 'Passwords do not match' })
  passwordConfirm: string;
}
