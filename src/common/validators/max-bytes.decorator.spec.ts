import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { MaxBytes } from './max-bytes.decorator';

class Form {
  @MaxBytes(4)
  value: string;
}

const messages = async (value: unknown) =>
  (await validate(plainToInstance(Form, { value }))).flatMap((error) =>
    Object.values(error.constraints),
  );

describe('MaxBytes', () => {
  it.each(['', 'abcd', 'éé', '😀'])('accepts %j', async (value) => {
    await expect(messages(value)).resolves.toEqual([]);
  });

  it.each(['abcde', 'ééa', '😀a'])(
    'rejects %j, which is over 4 bytes',
    async (value) => {
      await expect(messages(value)).resolves.toEqual([
        'value must be at most 4 bytes (characters outside ASCII take 2 to 4)',
      ]);
    },
  );

  it('rejects a value that is not a string', async () => {
    await expect(messages(1234)).resolves.toHaveLength(1);
  });
});
