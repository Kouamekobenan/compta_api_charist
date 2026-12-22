import { DomainError } from './domain-error.js';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function assertValidUuid(value: string, fieldName = 'id'): string {
  if (!UUID_REGEX.test(value)) {
    throw new DomainError(
      'VALIDATION_ERROR',
      `Le champ "${fieldName}" doit être un UUID valide.`,
    );
  }
  return value.toLowerCase();
}
