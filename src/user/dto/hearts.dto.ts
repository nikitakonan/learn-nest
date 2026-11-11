export class HeartsDto {
  /** Whether the store is hearted after this request. */
  hearted: boolean;

  /** IDs of all stores the user has hearted. */
  hearts: string[];
}
