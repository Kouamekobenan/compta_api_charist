/**
 * Port « CertificationFacture » pour la FNE/RNE de la DGI ivoirienne.
 * Un simulateur est fourni tant que la documentation officielle et les accès DGI
 * ne sont pas obtenus. L'API réelle ne doit jamais être inventée.
 */

export interface FneCertificationRequest {
  organizationId: string;
  invoiceId: string;
  invoiceNumber: string;
  issueDate: string;
  totalXof: number;
  customerName?: string | null;
  customerTaxId?: string | null;
  lines: Array<{
    label: string;
    quantity: number;
    unitPriceXof: number;
    lineTotalXof: number;
  }>;
}

export interface FneCertificationResult {
  outcome: 'certified' | 'rejected' | 'transient_error';
  httpStatus: number;
  fneReference?: string;
  fneQrPayload?: string;
  errorMessage?: string;
  rawResponse: Record<string, unknown>;
}

export interface CertificationFacturePort {
  certify(request: FneCertificationRequest): Promise<FneCertificationResult>;
}

export const CERTIFICATION_FACTURE_PORT = Symbol('CERTIFICATION_FACTURE_PORT');
