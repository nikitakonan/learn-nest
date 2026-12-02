import { IsString, MinLength } from 'class-validator';
import { MaxBytes } from '../../common/validators/max-bytes.decorator';
import { Match } from '../../common/validators/match.decorator';

export class ResetPasswordDto {
  /** 8 characters to 72 bytes: bcrypt ignores anything longer. */
  @IsString()
  @MinLength(8)
  @MaxBytes(72)
  password: string;

  @Match('password', { message: 'Passwords do not match' })
  passwordConfirm: string;
}
