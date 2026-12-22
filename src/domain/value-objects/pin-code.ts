import { DomainError } from '../common/domain-error.js';

const PIN_5_DIGITS_REGEX = /^\d{5}$/;

const WEAK_SEQUENCES = new Set([
  '01234',
  '12345',
  '23456',
  '34567',
  '45678',
  '56789',
  '98765',
  '87654',
  '76543',
  '65432',
  '54321',
  '43210',
  '13579',
  '24680',
  '02468',
  '12321',
  '12340',
  '00123',
]);

/**
 * Code PIN strictement composé de 5 chiffres (ex. "04829").
 */
export class PinCode {
  private constructor(public readonly value: string) {}

  /**
   * Validation de format uniquement (5 chiffres) — utilisée à la connexion.
   */
  static create(raw: string): PinCode {
    const trimmed = raw.trim();
    if (!PIN_5_DIGITS_REGEX.test(trimmed)) {
      throw new DomainError(
        'VALIDATION_ERROR',
        'Le code PIN doit contenir exactement 5 chiffres.',
      );
    }
    return new PinCode(trimmed);
  }

  /**
   * Validation renforcée — utilisée à l'inscription et au changement de PIN.
   * Refuse les suites (12345, 54321...), répétitions (00000, 11112, 12121...)
   * et tout PIN contenant moins de 3 chiffres distincts.
   */
  static createStrong(raw: string): PinCode {
    const pin = PinCode.create(raw);
    const v = pin.value;

    if (WEAK_SEQUENCES.has(v)) {
      throw new DomainError(
        'VALIDATION_ERROR',
        'Code PIN trop faible : évitez les suites évidentes (ex: 12345, 54321).',
      );
    }

    const distinctDigits = new Set(v.split('')).size;
    if (distinctDigits < 3) {
      throw new DomainError(
        'VALIDATION_ERROR',
        'Code PIN trop faible : utilisez au moins 3 chiffres différents (évitez 00000, 11112, 12121).',
      );
    }

    return pin;
  }
}

