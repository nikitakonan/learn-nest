import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { Match } from './match.decorator';

class PasswordForm {
  password: string;

  @Match('password')
  passwordConfirm: string;
}

class CustomMessageForm {
  password: string;

  @Match('password', { message: 'Passwords do not match' })
  passwordConfirm: string;
}

const errorsFor = (cls: new () => object, plain: object) =>
  validate(plainToInstance(cls, plain));

describe('Match', () => {
  it('passes when both properties are equal', async () => {
    await expect(
      errorsFor(PasswordForm, {
        password: 'secret123',
        passwordConfirm: 'secret123',
      }),
    ).resolves.toEqual([]);
  });

  it('fails with a default message when they differ', async () => {
    const [error] = await errorsFor(PasswordForm, {
      password: 'secret123',
      passwordConfirm: 'secret124',
    });

    expect(error.property).toBe('passwordConfirm');
    expect(error.constraints).toEqual({
      match: 'passwordConfirm must match password',
    });
  });

  it('fails when the confirmation is missing', async () => {
    const errors = await errorsFor(PasswordForm, { password: 'secret123' });

    expect(errors).toHaveLength(1);
  });

  it('compares strictly, so a number does not match its string', async () => {
    const errors = await errorsFor(PasswordForm, {
      password: '12345678',
      passwordConfirm: 12345678,
    });

    expect(errors).toHaveLength(1);
  });

  it('uses a custom message when one is given', async () => {
    const [error] = await errorsFor(CustomMessageForm, {
      password: 'a',
      passwordConfirm: 'b',
    });

    expect(error.constraints).toEqual({ match: 'Passwords do not match' });
  });
});
