import { DomainError } from '../common/domain-error.js';

/**
 * Tous les codes du plan SMT sont autorisés, y compris les codes alphanumériques 7C, 7D, 10R, 16R.
 */
const SMT_CODE_REGEX = /^[A-Z0-9]{2,8}$/;

export class SmtCode {
  private constructor(public readonly value: string) {}

  static create(raw: string): SmtCode {
    const normalized = raw.trim().toUpperCase();
    if (!SMT_CODE_REGEX.test(normalized)) {
      throw new DomainError(
        'VALIDATION_ERROR',
        `Code SMT invalide: "${raw}". Utilisez 2 à 8 caractères alphanumériques (ex: 70, 7C, 7D, 60).`,
      );
    }
    return new SmtCode(normalized);
  }
}
