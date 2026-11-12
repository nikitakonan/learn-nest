import { registerDecorator, ValidationOptions } from 'class-validator';

/** Requires the decorated property to equal another property, e.g. a password confirmation. */
export function Match(property: string, validationOptions?: ValidationOptions) {
  return (object: object, propertyName: string) =>
    registerDecorator({
      name: 'match',
      target: object.constructor,
      propertyName,
      constraints: [property],
      options: {
        message: `${propertyName} must match ${property}`,
        ...validationOptions,
      },
      validator: {
        validate: (value, args) =>
          value === (args.object as Record<string, unknown>)[property],
      },
    });
}
