import { ConflictException, Injectable } from '@nestjs/common';
import type { Prisma, User } from '../generated/prisma/client';
import { isUniqueViolation } from '../common/database/is-unique-violation';
import { PrismaService } from '../prisma/prisma.service';
import { StoreDto } from '../store/dto/store.dto';
import { storeInclude, toStoreDto } from '../store/store.mapper';
import { AccountDto } from './dto/account.dto';
import { HeartsDto } from './dto/hearts.dto';
import { UpdateAccountDto } from './dto/update-account.dto';

export const toAccountDto = (user: User): AccountDto => ({
  id: user.id,
  name: user.name,
  email: user.email,
});

/**
 * Emails are stored and looked up in lowercase, so the same address typed in
 * another case finds the same account and can't register a second one. Every
 * email that reaches the user table goes through here.
 */
export const normalizeEmail = (email: string): string => email.toLowerCase();

@Injectable()
export class UserService {
  constructor(private readonly prisma: PrismaService) {}

  async findByEmail(email: string): Promise<User | null> {
    return this.prisma.user.findUnique({
      where: { email: normalizeEmail(email) },
    });
  }

  async findById(id: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { id } });
  }

  /** Saves a new user. Throws 409 if the email is already registered. */
  async create(input: Prisma.UserCreateInput): Promise<User> {
    const user = { ...input, email: normalizeEmail(input.email) };
    if (await this.findByEmail(user.email)) {
      throw new ConflictException('That email is already registered');
    }
    try {
      return await this.prisma.user.create({ data: user });
    } catch (error) {
      // Another request registered the same email after the check above.
      if (isUniqueViolation(error)) {
        throw new ConflictException('That email is already registered');
      }
      throw error;
    }
  }

  /** Stores the hash of a password reset token and when it expires. */
  async setPasswordResetToken(
    userId: string,
    tokenHash: string,
    expires: Date,
  ): Promise<void> {
    await this.prisma.user.update({
      where: { id: userId },
      data: { resetPasswordToken: tokenHash, resetPasswordExpires: expires },
    });
  }

  /** The user with this reset token hash, if the token hasn't expired. */
  async findByResetToken(tokenHash: string): Promise<User | null> {
    return this.prisma.user.findFirst({
      where: {
        resetPasswordToken: tokenHash,
        resetPasswordExpires: { gt: new Date() },
      },
    });
  }

  /**
   * Sets a new password hash, invalidates any reset token, and raises the
   * token version, which revokes every access token issued before. Returns
   * the updated user, for a new token with the new version.
   */
  async setPassword(userId: string, passwordHash: string): Promise<User> {
    return this.prisma.user.update({
      where: { id: userId },
      data: {
        password: passwordHash,
        resetPasswordToken: null,
        resetPasswordExpires: null,
        tokenVersion: { increment: 1 },
      },
    });
  }

  async updateAccount(
    user: User,
    updateAccountDto: UpdateAccountDto,
  ): Promise<AccountDto> {
    const { name } = updateAccountDto;
    const email =
      updateAccountDto.email === undefined
        ? undefined
        : normalizeEmail(updateAccountDto.email);
    const changes: Prisma.UserUpdateInput = {};
    if (name !== undefined) {
      changes.name = name;
    }
    if (email !== undefined && email !== user.email) {
      const existing = await this.findByEmail(email);
      if (existing) {
        throw new ConflictException('That email is already in use');
      }
      changes.email = email;
    }
    if (!Object.keys(changes).length) {
      return toAccountDto(user);
    }

    try {
      const updated = await this.prisma.user.update({
        where: { id: user.id },
        data: changes,
      });
      return toAccountDto(updated);
    } catch (error) {
      // Another request took the email between the check above and this update.
      if (isUniqueViolation(error)) {
        throw new ConflictException('That email is already in use');
      }
      throw error;
    }
  }

  /** The stores the user has hearted, newest store first. */
  async findHeartedStores(userId: string): Promise<StoreDto[]> {
    const stores = await this.prisma.store.findMany({
      where: { heartedBy: { some: { id: userId } } },
      orderBy: { created: 'desc' },
      include: storeInclude,
    });
    return stores.map(toStoreDto);
  }

  /** Hearts the store, or unhearts it if the user has already hearted it. */
  async toggleHeart(userId: string, storeId: string): Promise<HeartsDto> {
    const hearted =
      (await this.prisma.store.count({
        where: { id: storeId, heartedBy: { some: { id: userId } } },
      })) > 0;
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        hearts: hearted
          ? { disconnect: { id: storeId } }
          : { connect: { id: storeId } },
      },
    });

    return { hearted: !hearted, hearts: await this.findHeartIds(userId) };
  }

  /** IDs of the stores the user has hearted. */
  async findHeartIds(userId: string): Promise<string[]> {
    const stores = await this.prisma.store.findMany({
      where: { heartedBy: { some: { id: userId } } },
      select: { id: true },
    });
    return stores.map((store) => store.id);
  }
}
