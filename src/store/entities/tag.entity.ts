import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity()
export class Tag {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /**
   * Compared case-insensitively (`citext`), so `wifi` finds `Wifi` and can't be
   * created next to it. Keeps the spelling it was created with.
   */
  @Column({ type: 'citext', unique: true })
  name: string;
}
