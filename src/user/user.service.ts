import { ConflictException, Injectable } from '@nestjs/common';
import { MoreThan, Repository } from 'typeorm';
import { isUniqueViolation } from '../common/database/is-unique-violation';
import { User } from './entities/user.entity';
import { InjectRepository } from '@nestjs/typeorm';
import { Store } from '../store/entities/store.entity';
import { HeartsDto } from './dto/hearts.dto';
import { UpdateAccountDto } from './dto/update-account.dto';
import { AccountDto } from './dto/account.dto';

export const toAccountDto = (user: User): AccountDto => ({
  id: user.id,
  name: user.name,
  email: user.email,
});

@Injectable()
export class UserService {
  constructor(
    @InjectRepository(User) private userRepository: Repository<User>,
  ) {}

  async findByEmail(email: string): Promise<User | null> {
    return this.userRepository.findOneBy({ email });
  }

  async findById(id: string): Promise<User | null> {
    return this.userRepository.findOneBy({ id });
  }

  /** Saves a new user. Throws 409 if the email is already registered. */
  async create(user: User) {
    if (await this.findByEmail(user.email)) {
      throw new ConflictException('That email is already registered');
    }
    try {
      return await this.userRepository.save(user);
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
    await this.userRepository.update(userId, {
      resetPasswordToken: tokenHash,
      resetPasswordExpires: expires,
    });
  }

  /** The user with this reset token hash, if the token hasn't expired. */
  async findByResetToken(tokenHash: string): Promise<User | null> {
    return this.userRepository.findOneBy({
      resetPasswordToken: tokenHash,
      resetPasswordExpires: MoreThan(new Date()),
    });
  }

  /** Sets a new password hash and invalidates any reset token. */
  async setPassword(userId: string, passwordHash: string): Promise<void> {
    await this.userRepository.update(userId, {
      password: passwordHash,
      resetPasswordToken: null,
      resetPasswordExpires: null,
    });
  }

  async updateAccount(
    user: User,
    updateAccountDto: UpdateAccountDto,
  ): Promise<AccountDto> {
    const { name, email } = updateAccountDto;
    const changes: Partial<User> = {};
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
      await this.userRepository.update(user.id, changes);
    } catch (error) {
      // Another request took the email between the check above and this update.
      if (isUniqueViolation(error)) {
        throw new ConflictException('That email is already in use');
      }
      throw error;
    }
    return toAccountDto({ ...user, ...changes } as User);
  }

  /** The stores the user has hearted, newest store first. */
  async findHeartedStores(userId: string): Promise<Store[]> {
    const user = await this.userRepository.findOne({
      where: { id: userId },
      relations: ['hearts', 'hearts.tags', 'hearts.author'],
      order: { hearts: { created: 'DESC' } },
    });
    return user?.hearts ?? [];
  }

  /** Hearts the store, or unhearts it if the user has already hearted it. */
  async toggleHeart(userId: string, storeId: string): Promise<HeartsDto> {
    const hearts = this.userRepository
      .createQueryBuilder()
      .relation(User, 'hearts')
      .of(userId);

    const hearted = await this.userRepository
      .createQueryBuilder('user')
      .innerJoin('user.hearts', 'store', 'store.id = :storeId', { storeId })
      .where('user.id = :userId', { userId })
      .getExists();
    if (hearted) {
      await hearts.remove(storeId);
    } else {
      await hearts.add(storeId);
    }

    return { hearted: !hearted, hearts: await this.findHeartIds(userId) };
  }

  /** IDs of the stores the user has hearted. */
  async findHeartIds(userId: string): Promise<string[]> {
    const stores = await this.userRepository
      .createQueryBuilder()
      .relation(User, 'hearts')
      .of(userId)
      .loadMany<Store>();
    return stores.map((store) => store.id);
  }
}
