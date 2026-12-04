import type { User } from '../../generated/prisma/client';

export type RequestUser = Pick<User, 'id' | 'email' | 'name' | 'tokenVersion'>;
