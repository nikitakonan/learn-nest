import {
  IsEmail,
  IsNotEmpty,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { MaxBytes } from '../../common/validators/max-bytes.decorator';
import { Match } from '../../common/validators/match.decorator';

export class RegisterUserDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name: string;

  @IsEmail()
  @MaxLength(254)
  email: string;

  /** 8 characters to 72 bytes: bcrypt ignores anything longer. */
  @IsString()
  @MinLength(8)
  @MaxBytes(72)
  password: string;

  @Match('password', { message: 'Passwords do not match' })
  passwordConfirm: string;
}
