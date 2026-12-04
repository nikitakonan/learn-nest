import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes } from 'node:crypto';
import { MailService } from '../mail/mail.service';
import { UserService } from '../user/user.service';
import * as bcrypt from 'bcrypt';
import { JwtService } from '@nestjs/jwt';
import { JwtPayload } from './entities/jwt-payload';
import { RequestUser } from './entities/request-user';
import { RegisterUserDto } from './dto/register-user.dto';
import { LoginResponseDto } from './dto/login-response.dto';
import type { User } from '../generated/prisma/client';

const RESET_TOKEN_TTL_MS = 60 * 60 * 1000;

const hashPassword = (password: string) => bcrypt.hash(password, 10);

// Created once, with the same cost as real hashes, for login timing (see validateUser).
const DUMMY_PASSWORD_HASH = hashPassword(randomBytes(16).toString('hex'));

export const hashResetToken = (token: string) =>
  createHash('sha256').update(token).digest('hex');

const escapeHtml = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (char) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        char
      ],
  );

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly userService: UserService,
    private readonly jwtService: JwtService,
    private readonly mailService: MailService,
    private readonly configService: ConfigService,
  ) {}

  async login(user: RequestUser): Promise<LoginResponseDto> {
    const payload: JwtPayload = {
      username: user.email,
      sub: user.id,
      name: user.name,
      ver: user.tokenVersion,
    };
    const [accessToken, hearts] = await Promise.all([
      this.jwtService.signAsync(payload),
      this.userService.findHeartIds(user.id),
    ]);
    const { iat } = this.jwtService.decode<{ iat: number }>(accessToken);
    return {
      access_token: accessToken,
      expiresIn: this.configService.get('JWT_EXPIRES_IN'),
      issued: new Date(iat * 1000).toISOString(),
      user: { id: user.id, name: user.name, email: user.email, hearts },
    };
  }

  async register(user: RegisterUserDto) {
    const passwordHash = await hashPassword(user.password);

    await this.userService.create({
      email: user.email,
      name: user.name,
      password: passwordHash,
    });
  }

  /**
   * Emails a password reset link valid for one hour. Does nothing for an
   * unknown email, so callers can't tell which emails are registered.
   */
  async forgotPassword(email: string): Promise<void> {
    const user = await this.userService.findByEmail(email);
    if (!user) {
      return;
    }

    // Only the hash is stored, so a leaked database can't be used to reset passwords.
    const token = randomBytes(32).toString('hex');
    const expires = new Date(Date.now() + RESET_TOKEN_TTL_MS);
    await this.userService.setPasswordResetToken(
      user.id,
      hashResetToken(token),
      expires,
    );

    const baseUrl = this.configService.get(
      'PASSWORD_RESET_URL',
      `http://localhost:${this.configService.get('PORT', 3000)}/api/auth/reset`,
    );
    const resetUrl = `${baseUrl.replace(/\/$/, '')}/${token}`;
    // Swallow send errors: failing only for registered emails would reveal them.
    await this.mailService
      .send({
        to: user.email,
        subject: 'Password reset',
        text:
          `Hi ${user.name},\n\n` +
          `To reset your password, open this link within one hour:\n${resetUrl}\n\n` +
          `If you didn't ask for a password reset, you can ignore this email.`,
        html:
          `<p>Hi ${escapeHtml(user.name)},</p>` +
          `<p>To reset your password, open this link within one hour:<br>` +
          `<a href="${escapeHtml(resetUrl)}">Reset my password</a></p>` +
          `<p>If you didn't ask for a password reset, you can ignore this email.</p>`,
      })
      .catch((error) =>
        this.logger.error('Failed to send the password reset email', error),
      );
  }

  /** Throws unless the token is a valid, unexpired password reset token. */
  async checkResetToken(token: string): Promise<User> {
    const user = await this.userService.findByResetToken(hashResetToken(token));
    if (!user) {
      throw new BadRequestException(
        'Password reset link is invalid or has expired',
      );
    }
    return user;
  }

  /**
   * Sets a new password, invalidates the reset token, logs out every session,
   * and logs the user in with a new token.
   */
  async resetPassword(token: string, password: string) {
    const user = await this.checkResetToken(token);
    const updated = await this.userService.setPassword(
      user.id,
      await hashPassword(password),
    );
    return this.login({
      id: updated.id,
      email: updated.email,
      name: updated.name,
      tokenVersion: updated.tokenVersion,
    });
  }

  async validateUser(
    email: string,
    password: string,
  ): Promise<RequestUser | null> {
    const user = await this.userService.findByEmail(email);
    // Compare against a dummy hash for unknown emails, so the response takes
    // as long as for a wrong password and doesn't reveal which emails exist.
    const passwordMatch = await this.passwordMatch(
      password,
      user?.password ?? (await DUMMY_PASSWORD_HASH),
    );
    if (user && passwordMatch) {
      return {
        id: user.id,
        name: user.name,
        email: user.email,
        tokenVersion: user.tokenVersion,
      };
    }
    return null;
  }

  async passwordMatch(password: string, hash: string): Promise<boolean> {
    return await bcrypt.compare(password, hash);
  }
}
