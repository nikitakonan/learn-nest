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

  @Column({ unique: true })
  email: string;

  @Exclude()
  @Column({ unique: true })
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
