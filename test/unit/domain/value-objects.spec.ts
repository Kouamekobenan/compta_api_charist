import { describe, expect, it } from 'vitest';
import { MoneyXof } from '../../../src/domain/common/money-xof.js';
import { PhoneNumber } from '../../../src/domain/value-objects/phone-number.js';
import { PinCode } from '../../../src/domain/value-objects/pin-code.js';
import { SmtCode } from '../../../src/domain/value-objects/smt-code.js';

describe('Domain Value Objects (XOF, SMT, Téléphone)', () => {
  it('accepte des montants XOF entiers et refuse les décimales', () => {
    expect(MoneyXof.positive(343_000).amount).toBe(343_000);
    expect(MoneyXof.nonNegative(0).amount).toBe(0);
    expect(() => MoneyXof.of(100.5)).toThrow();
    expect(() => MoneyXof.positive(0)).toThrow();
    expect(() => MoneyXof.nonNegative(-1)).toThrow();
  });

  it('accepte tous les codes SMT y compris 7C et 7D', () => {
    expect(SmtCode.create('7C').value).toBe('7C');
    expect(SmtCode.create('7d').value).toBe('7D');
    expect(SmtCode.create('70').value).toBe('70');
    expect(SmtCode.create('16R').value).toBe('16R');
    expect(() => SmtCode.create('!')).toThrow();
  });

  it('normalise un numéro E.164 ivoirien', () => {
    expect(PhoneNumber.create('+225 07 01 02 03 04').value).toBe(
      '+2250701020304',
    );
    expect(() => PhoneNumber.create('0701020304')).toThrow();
  });

  it('valide un code PIN à 5 chiffres et rejette les PIN faibles à l’inscription', () => {
    expect(PinCode.create('12345').value).toBe('12345');
    expect(PinCode.createStrong('04829').value).toBe('04829');
    expect(() => PinCode.create('1234')).toThrow();
    expect(() => PinCode.create('123456')).toThrow();
    expect(() => PinCode.create('12a45')).toThrow();
    // PIN faibles rejetés par createStrong
    expect(() => PinCode.createStrong('12345')).toThrow(/faible/i);
    expect(() => PinCode.createStrong('54321')).toThrow(/faible/i);
    expect(() => PinCode.createStrong('00000')).toThrow(/faible/i);
    expect(() => PinCode.createStrong('11112')).toThrow(/faible/i);
    expect(() => PinCode.createStrong('12121')).toThrow(/faible/i);
  });
});
