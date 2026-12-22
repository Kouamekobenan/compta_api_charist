import { Injectable } from '@nestjs/common';
import type {
  CertificationFacturePort,
  FneCertificationRequest,
  FneCertificationResult,
} from '../../application/ports/fne-certification.port.js';

/**
 * Simulateur local du port « CertificationFacture » (FNE/RNE DGI ivoirienne).
 * Ne prétend pas reproduire l'API officielle DGI (qui sera branchée en Phase 8
 * dès réception de la documentation et des identifiants officiels).
 */
@Injectable()
export class FneSimulatorAdapter implements CertificationFacturePort {
  async certify(
    request: FneCertificationRequest,
  ): Promise<FneCertificationResult> {
    // Convention de simulation pour tester les cas d'erreur en recette :
    // - totalXof === 0 -> rejet métier simulé
    if (request.totalXof <= 0) {
      return {
        outcome: 'rejected',
        httpStatus: 422,
        errorMessage: 'SIMULATOR_FNE: Montant total nul non certifiable.',
        rawResponse: {
          simulated: true,
          status: 'REJECTED',
          reason: 'ZERO_AMOUNT',
        },
      };
    }

    const shortId = request.invoiceId.slice(0, 8).toUpperCase();
    const fneReference = `SIM-FNE-CI-${new Date().getUTCFullYear()}-${shortId}`;
    const fneQrPayload = `FNE_SIM|REF=${fneReference}|NUM=${request.invoiceNumber}|TOTAL=${request.totalXof}|CURRENCY=XOF`;

    return {
      outcome: 'certified',
      httpStatus: 200,
      fneReference,
      fneQrPayload,
      rawResponse: {
        simulated: true,
        status: 'CERTIFIED',
        fneReference,
        fneQrPayload,
        certifiedAt: new Date().toISOString(),
      },
    };
  }
}
