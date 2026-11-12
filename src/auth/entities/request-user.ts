import { User } from '../../user/entities/user.entity';

export type RequestUser = Pick<User, 'id' | 'email' | 'name'>;
