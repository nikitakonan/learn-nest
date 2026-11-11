import { ApiProperty } from '@nestjs/swagger';

/** Shape of the error body returned by Nest's built-in HTTP exceptions. */
export class ErrorResponseDto {
  /** HTTP status code */
  statusCode: number;

  @ApiProperty({
    description: 'Error message, or a list of messages for validation errors',
    oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }],
  })
  message: string | string[];

  /** Short name of the HTTP error, e.g. "Bad Request" (omitted on 401 from auth guards) */
  error?: string;
}
