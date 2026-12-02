import { Exclude } from 'class-transformer';
import { Store } from '../../store/entities/store.entity';
import {
  Column,
  Entity,
  JoinTable,
  ManyToMany,
  PrimaryGeneratedColumn,
} from 'typeorm';

@Entity()
export class User {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  // Hidden from every response that serializes the entity, such as a store's
  // author. The account and login responses build their own objects.
  @Exclude()
  @Column({ unique: true })
  email: string;

  @Exclude()
  @Column()
  password: string;

  @Column()
  name: string;

  @Exclude()
  @Column({ nullable: true })
  resetPasswordToken?: string;

  @Exclude()
  @Column({ nullable: true })
  resetPasswordExpires?: Date;

  @ManyToMany(() => Store)
  @JoinTable()
  hearts: Store[];
}
