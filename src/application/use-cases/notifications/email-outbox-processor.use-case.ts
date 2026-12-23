import type { EmailTemplateKey } from '../../ports/audit-and-email.ports.js';
import type { EmailSenderPort } from '../../ports/payment-and-email.ports.js';
import type { EmailOutboxWorkerRepositoryPort } from '../../ports/subscription.repository.js';

export interface RenderedEmail {
  subject: string;
  text: string;
  html: string;
}

export function renderEmailTemplate(
  templateKey: EmailTemplateKey,
  payload: Record<string, unknown>,
): RenderedEmail {
  const str = (key: string, fallback = ''): string => {
    const v = payload[key];
    return typeof v === 'string' || typeof v === 'number'
      ? String(v)
      : fallback;
  };

  switch (templateKey) {
    case 'bienvenue': {
      const name = str('fullName', 'cher client');
      return {
        subject: 'Bienvenue sur votre espace comptable SMT',
        text: `Bonjour ${name}, votre compte est prêt.`,
        html: `<p>Bonjour <strong>${name}</strong>, votre compte comptable SMT est prêt.</p>`,
      };
    }
    case 'rappel_echeance':
      return {
        subject: 'Rappel : votre abonnement arrive à échéance',
        text: `Votre abonnement arrive à échéance le ${str('dueDate')}.`,
        html: `<p>Votre abonnement arrive à échéance le <strong>${str('dueDate')}</strong>.</p>`,
      };
    case 'paiement_recu':
      return {
        subject: 'Confirmation de paiement reçu',
        text: `Nous avons bien reçu votre paiement de ${str('amountXof')} XOF (réf. ${str('providerTransactionId')}).`,
        html: `<p>Nous avons bien reçu votre paiement de <strong>${str('amountXof')} XOF</strong> (réf. ${str('providerTransactionId')}).</p>`,
      };
    case 'abonnement_expire':
      return {
        subject: 'Abonnement expiré — accès en lecture et export uniquement',
        text: 'Votre abonnement a expiré. Vos données restent consultables et exportables.',
        html: '<p>Votre abonnement a expiré. Vos données restent consultables et exportables.</p>',
      };
    case 'suspension':
      return {
        subject: 'Suspension de votre espace entreprise',
        text: `Votre compte a été suspendu. Motif : ${str('reason')}. Vos données restent exportables.`,
        html: `<p>Votre compte a été suspendu. Motif : <strong>${str('reason')}</strong>. Vos données restent exportables.</p>`,
      };
    case 'reactivation':
      return {
        subject: 'Réactivation de votre espace entreprise',
        text: `Votre compte a été réactivé. Motif : ${str('reason')}.`,
        html: `<p>Votre compte a été réactivé. Motif : <strong>${str('reason')}</strong>.</p>`,
      };
    case 'facture':
      return {
        subject: `Votre facture ${str('invoiceNumber')}`,
        text: `Facture ${str('invoiceNumber')} d'un montant de ${str('totalXof')} XOF.`,
        html: `<p>Facture <strong>${str('invoiceNumber')}</strong> d'un montant de <strong>${str('totalXof')} XOF</strong>.</p>`,
      };
    case 'invitation_membre':
      return {
        subject: `Invitation à rejoindre ${str('organizationName', 'une entreprise')} sur SMT`,
        text: `Vous êtes invité(e) en tant que ${str('role')} sur ${str('organizationName')}. Acceptez votre invitation ici : ${str('invitationUrl')}`,
        html: `<p>Vous êtes invité(e) en tant que <strong>${str('role')}</strong> sur <strong>${str('organizationName')}</strong>.</p><p><a href="${str('invitationUrl')}">Accepter l'invitation</a> (valable 7 jours).</p>`,
      };
  }
}

export class EmailOutboxProcessorUseCase {
  constructor(
    private readonly outboxRepo: EmailOutboxWorkerRepositoryPort,
    private readonly emailSender: EmailSenderPort,
  ) {}

  async processDueBatch(
    limit = 20,
  ): Promise<{ processed: number; sent: number; failed: number }> {
    const dueEmails = await this.outboxRepo.fetchDueEmails(limit);
    let sent = 0;
    let failed = 0;

    for (const email of dueEmails) {
      const rendered = renderEmailTemplate(email.templateKey, email.payload);
      try {
        await this.emailSender.send({
          to: email.toEmail,
          subject: rendered.subject,
          text: rendered.text,
          html: rendered.html,
        });
        await this.outboxRepo.markSent(email.id);
        sent += 1;
      } catch (err) {
        const nextAttempt = email.attempts + 1;
        // Backoff exponentiel : 2^attempts minutes
        const backoffMs = Math.pow(2, nextAttempt) * 60_000;
        const nextRetryAt = new Date(Date.now() + backoffMs).toISOString();
        const message = err instanceof Error ? err.message : String(err);

        await this.outboxRepo.markFailedWithRetry(
          email.id,
          nextAttempt,
          nextRetryAt,
          message,
        );
        failed += 1;
      }
    }

    return { processed: dueEmails.length, sent, failed };
  }
}
