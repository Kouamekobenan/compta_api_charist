import { DomainError } from '../common/domain-error.js';

const E164_REGEX = /^\+[1-9]\d{7,14}$/;

/**
 * Numéro de téléphone au format E.164 (ex. +2250700000000).
 * Optionnel tant que le fournisseur SMS n'est pas configuré.
 */
export class PhoneNumber {
  private constructor(public readonly value: string) {}

  static create(raw: string): PhoneNumber {
    const normalized = raw.replace(/[\s\-().]/g, '');
    if (!E164_REGEX.test(normalized)) {
      throw new DomainError(
        'VALIDATION_ERROR',
        'Le numéro de téléphone doit être au format international E.164 (ex. +2250701020304).',
      );
    }
    return new PhoneNumber(normalized);
  }
}
