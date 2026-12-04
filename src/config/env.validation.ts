// class-transformer reads the property types from it to convert PORT and MAIL_PORT.
import 'reflect-metadata';
import { plainToInstance, Transform } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  Max,
  Min,
  ValidateIf,
  validateSync,
} from 'class-validator';

const isProduction = (env: EnvironmentVariables) =>
  env.NODE_ENV === 'production';

/**
 * Every environment variable the app reads, checked once at startup by
 * ConfigModule (see AppModule). The app refuses to start when one is missing or
 * invalid, instead of failing on the first request that needs it. Add new
 * variables here.
 */
export class EnvironmentVariables {
  @IsOptional()
  @IsIn(['development', 'production', 'test'])
  NODE_ENV?: 'development' | 'production' | 'test';

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(65535)
  PORT?: number;

  @IsString()
  @Matches(/^postgres(ql)?:\/\/\S+$/, {
    message: 'DATABASE_URL must be a postgresql:// connection URL',
  })
  DATABASE_URL: string;

  // At least 32 characters in production (checked in validateEnv): tokens
  // signed with a short secret can be forged by brute force.
  @IsString()
  @IsNotEmpty()
  JWT_SECRET: string;

  // A number and a unit, as jsonwebtoken reads it. A bare number would be read
  // as milliseconds, so "3600" would make tokens expire after 3.6 seconds.
  @IsString()
  @Matches(/^\d+(ms|s|m|h|d|w|y)$/, {
    message:
      'JWT_EXPIRES_IN must be a number with a unit: ms, s, m, h, d, w or y (e.g. 1h, 1d)',
  })
  JWT_EXPIRES_IN: string;

  @IsString()
  @IsNotEmpty()
  UPLOADS_FOLDER: string;

  // Mail is optional outside production, where MailService logs emails instead.
  @ValidateIf((env) => isProduction(env) || env.MAIL_HOST !== undefined)
  @IsString()
  @IsNotEmpty()
  MAIL_HOST?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(65535)
  MAIL_PORT?: number;

  @IsOptional()
  @IsString()
  MAIL_USER?: string;

  @IsOptional()
  @IsString()
  MAIL_PASS?: string;

  @ValidateIf((env) => isProduction(env) || env.MAIL_FROM !== undefined)
  @IsString()
  @IsNotEmpty()
  MAIL_FROM?: string;

  // Required in production, and https there (checked in validateEnv), because
  // the link carries the reset token.
  @ValidateIf(
    (env) => isProduction(env) || env.PASSWORD_RESET_URL !== undefined,
  )
  @IsUrl({
    require_protocol: true,
    require_tld: false,
    protocols: ['http', 'https'],
  })
  PASSWORD_RESET_URL?: string;

  // Origins allowed to call the API from another origin, comma-separated
  // (e.g. "http://localhost:5173"). Unset means none: the client is served
  // from the same origin and needs no CORS.
  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string'
      ? value
          .split(',')
          .map((origin) => origin.trim())
          .filter(Boolean)
      : value,
  )
  @IsUrl(
    {
      require_protocol: true,
      require_tld: false,
      protocols: ['http', 'https'],
    },
    {
      each: true,
      message:
        'CORS_ORIGINS must be a comma-separated list of origins such as http://localhost:5173',
    },
  )
  CORS_ORIGINS?: string[];
}

/**
 * Checks the environment for ConfigModule's `validate` option. Throws one
 * error listing every problem; the messages name the variables but never
 * include their values, which may be secrets.
 */
export function validateEnv(
  config: Record<string, unknown>,
): EnvironmentVariables {
  const env = plainToInstance(EnvironmentVariables, config, {
    enableImplicitConversion: true,
  });
  const problems = validateSync(env).flatMap((error) =>
    error.value === undefined
      ? [`${error.property} is required`]
      : Object.values(error.constraints ?? {}),
  );
  // Rules that apply only in production. @ValidateIf can't express them: it
  // turns off every rule on the property, not just one.
  if (isProduction(env)) {
    if (env.JWT_SECRET && env.JWT_SECRET.length < 32) {
      problems.push(
        'JWT_SECRET must be at least 32 characters in production (use `openssl rand -base64 48`)',
      );
    }
    if (env.PASSWORD_RESET_URL?.startsWith('http://')) {
      problems.push('PASSWORD_RESET_URL must use https in production');
    }
  }
  if (problems.length) {
    throw new Error(
      `Invalid environment configuration:\n- ${problems.join('\n- ')}`,
    );
  }
  return env;
}
