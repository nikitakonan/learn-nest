import { registerDecorator, ValidationOptions } from 'class-validator';

/**
 * Requires a string of at most `max` bytes in UTF-8. Characters outside ASCII
 * take more than one byte, so this is stricter than a length check. bcrypt, for
 * example, ignores everything after 72 bytes.
 */
export function MaxBytes(max: number, validationOptions?: ValidationOptions) {
  return (object: object, propertyName: string) =>
    registerDecorator({
      name: 'maxBytes',
      target: object.constructor,
      propertyName,
      constraints: [max],
      options: {
        message: `${propertyName} must be at most ${max} bytes (characters outside ASCII take 2 to 4)`,
        ...validationOptions,
      },
      validator: {
        validate: (value) =>
          typeof value === 'string' && Buffer.byteLength(value, 'utf8') <= max,
      },
    });
}
