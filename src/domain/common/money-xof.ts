import { DomainError } from './domain-error.js';

/**
 * Montant strictement entier en Francs CFA (XOF), sans décimales.
 */
export class MoneyXof {
  private constructor(public readonly amount: number) {}

  static of(value: number): MoneyXof {
    if (!Number.isSafeInteger(value)) {
      throw new DomainError(
        'VALIDATION_ERROR',
        `Le montant XOF doit être un entier sans décimales (reçu: ${String(value)}).`,
      );
    }
    return new MoneyXof(value);
  }

  static positive(value: number): MoneyXof {
    const money = MoneyXof.of(value);
    if (money.amount <= 0) {
      throw new DomainError(
        'VALIDATION_ERROR',
        'Le montant XOF doit être strictement positif.',
      );
    }
    return money;
  }

  static nonNegative(value: number): MoneyXof {
    const money = MoneyXof.of(value);
    if (money.amount < 0) {
      throw new DomainError(
        'VALIDATION_ERROR',
        'Le montant XOF ne peut pas être négatif.',
      );
    }
    return money;
  }

  add(other: MoneyXof): MoneyXof {
    return MoneyXof.of(this.amount + other.amount);
  }

  subtract(other: MoneyXof): MoneyXof {
    return MoneyXof.of(this.amount - other.amount);
  }
}
