import { validateEnv } from './env.validation';

/** The minimum a development environment needs. */
const development = {
  DATABASE_URL: 'postgresql://postgres:secret@localhost:5432/learn_nest',
  JWT_SECRET: 'dev',
  JWT_EXPIRES_IN: '1d',
  UPLOADS_FOLDER: 'public/uploads',
};

const productionSecret = 'x'.repeat(32);

/** The minimum a production environment needs. */
const production = {
  ...development,
  NODE_ENV: 'production',
  JWT_SECRET: productionSecret,
  MAIL_HOST: 'smtp.example.com',
  MAIL_FROM: 'Learn Nest <noreply@example.com>',
  PASSWORD_RESET_URL: 'https://example.com/reset-password',
};

/** The error message validateEnv throws, or undefined if it passes. */
const problemsWith = (env: Record<string, unknown>) => {
  try {
    validateEnv(env);
    return undefined;
  } catch (error) {
    return (error as Error).message;
  }
};

describe('validateEnv', () => {
  it('accepts a minimal development environment', () => {
    expect(problemsWith(development)).toBeUndefined();
  });

  it('accepts a minimal production environment', () => {
    expect(problemsWith(production)).toBeUndefined();
  });

  it('ignores variables it does not know, such as PATH', () => {
    expect(problemsWith({ ...development, PATH: '/usr/bin' })).toBeUndefined();
  });

  it('converts the ports to numbers', () => {
    const env = validateEnv({ ...development, PORT: '8080', MAIL_PORT: '25' });

    expect(env.PORT).toBe(8080);
    expect(env.MAIL_PORT).toBe(25);
  });

  it.each(['DATABASE_URL', 'JWT_SECRET', 'JWT_EXPIRES_IN', 'UPLOADS_FOLDER'])(
    'requires %s everywhere',
    (name) => {
      const env = { ...development };
      delete env[name];

      expect(problemsWith(env)).toContain(`${name} is required`);
    },
  );

  it.each(['MAIL_HOST', 'MAIL_FROM', 'PASSWORD_RESET_URL'])(
    'requires %s in production only',
    (name) => {
      const env = { ...production };
      delete env[name];

      expect(problemsWith(env)).toContain(`${name} is required`);
      expect(problemsWith({ ...env, NODE_ENV: 'development' })).toBeUndefined();
    },
  );

  it('lists every problem at once', () => {
    const message = problemsWith({ NODE_ENV: 'production' });

    for (const name of [
      'DATABASE_URL',
      'JWT_SECRET',
      'JWT_EXPIRES_IN',
      'UPLOADS_FOLDER',
      'MAIL_HOST',
      'MAIL_FROM',
      'PASSWORD_RESET_URL',
    ]) {
      expect(message).toContain(name);
    }
  });

  it('never includes the values, which may be secrets', () => {
    const message = problemsWith({
      ...production,
      JWT_SECRET: 'short-secret-value',
      DATABASE_URL: 'mysql://user:db-password@host/db',
    });

    expect(message).toContain('JWT_SECRET');
    expect(message).toContain('DATABASE_URL');
    expect(message).not.toContain('short-secret-value');
    expect(message).not.toContain('db-password');
  });

  describe('JWT_SECRET', () => {
    it('must be at least 32 characters in production', () => {
      expect(
        problemsWith({ ...production, JWT_SECRET: 'x'.repeat(31) }),
      ).toContain('JWT_SECRET must be at least 32 characters');
    });

    it('may be short in development and tests', () => {
      expect(
        problemsWith({ ...development, NODE_ENV: 'test' }),
      ).toBeUndefined();
    });

    it('may not be empty', () => {
      expect(problemsWith({ ...development, JWT_SECRET: '' })).toContain(
        'JWT_SECRET',
      );
    });
  });

  describe('JWT_EXPIRES_IN', () => {
    it.each(['30m', '1h', '1d', '7d', '3600s'])('accepts %j', (value) => {
      expect(
        problemsWith({ ...development, JWT_EXPIRES_IN: value }),
      ).toBeUndefined();
    });

    // jsonwebtoken reads a bare number string as milliseconds.
    it.each(['3600', '1 day', '1.5h', 'forever', ''])('rejects %j', (value) => {
      expect(problemsWith({ ...development, JWT_EXPIRES_IN: value })).toContain(
        'JWT_EXPIRES_IN',
      );
    });
  });

  describe('DATABASE_URL', () => {
    it.each([
      'postgres://localhost/db',
      'postgresql://u:p@db:5432/x?sslmode=require',
    ])('accepts %j', (value) => {
      expect(
        problemsWith({ ...development, DATABASE_URL: value }),
      ).toBeUndefined();
    });

    it.each(['localhost:5432', 'mysql://localhost/db', ''])(
      'rejects %j',
      (value) => {
        expect(problemsWith({ ...development, DATABASE_URL: value })).toContain(
          'DATABASE_URL must be a postgresql:// connection URL',
        );
      },
    );
  });

  describe('PASSWORD_RESET_URL', () => {
    it('must use https in production', () => {
      expect(
        problemsWith({
          ...production,
          PASSWORD_RESET_URL: 'http://example.com/reset-password',
        }),
      ).toContain('PASSWORD_RESET_URL must use https in production');
    });

    it('may use http on localhost in development', () => {
      expect(
        problemsWith({
          ...development,
          PASSWORD_RESET_URL: 'http://localhost:3000/api/auth/reset',
        }),
      ).toBeUndefined();
    });

    it('must be a URL when it is set', () => {
      expect(
        problemsWith({ ...development, PASSWORD_RESET_URL: 'reset-password' }),
      ).toContain('PASSWORD_RESET_URL');
    });
  });

  describe('CORS_ORIGINS', () => {
    it('is optional', () => {
      expect(validateEnv(development).CORS_ORIGINS).toBeUndefined();
    });

    it('is read as a comma-separated list of origins', () => {
      const env = validateEnv({
        ...development,
        CORS_ORIGINS: 'http://localhost:5173, https://staging.example.com',
      });

      expect(env.CORS_ORIGINS).toEqual([
        'http://localhost:5173',
        'https://staging.example.com',
      ]);
    });

    it.each(['*', 'localhost:5173', 'http://localhost:5173,ftp://x.com'])(
      'rejects %j',
      (value) => {
        expect(problemsWith({ ...development, CORS_ORIGINS: value })).toContain(
          'CORS_ORIGINS must be a comma-separated list of origins',
        );
      },
    );
  });

  it.each([
    ['NODE_ENV', 'staging'],
    ['PORT', '0'],
    ['PORT', 'abc'],
    ['MAIL_PORT', '70000'],
  ])('rejects %s=%j', (name, value) => {
    expect(problemsWith({ ...development, [name]: value })).toContain(name);
  });
});
