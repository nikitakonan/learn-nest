export class LoginUserDto {
  id: string;
  name: string;
  email: string;
  /** IDs of the stores the user has hearted. */
  hearts: string[];
}

export class LoginResponseDto {
  /** JWT to send as `Authorization: Bearer <access_token>`. */
  access_token: string;
  /** How long the token is valid, from JWT_EXPIRES_IN, e.g. "1d". */
  expiresIn: string;
  /** When the token was issued (ISO 8601). */
  issued: string;
  user: LoginUserDto;
}
