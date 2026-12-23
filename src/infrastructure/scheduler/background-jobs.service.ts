import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EmailOutboxProcessorUseCase } from '../../application/use-cases/notifications/email-outbox-processor.use-case.js';
import { SubscriptionUseCases } from '../../application/use-cases/subscriptions/subscription.use-cases.js';
import type { AppEnvConfig } from '../config/env.config.js';

const EMAIL_OUTBOX_INTERVAL_MS = 2 * 60 * 1000; // 2 minutes
const PAYMENT_RECONCILE_INTERVAL_MS = 6 * 60 * 60 * 1000; // 6 heures

/**
 * Ordonnanceur léger des tâches planifiées en arrière-plan :
 * - Traitement de la file email_outbox toutes les 2 minutes
 * - Réconciliation des paiements en attente toutes les 6 heures
 * Désactivé automatiquement en mode test (NODE_ENV=test) ou si SCHEDULER_ENABLED=false.
 */
@Injectable()
export class BackgroundJobsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(BackgroundJobsService.name);
  private emailTimer: NodeJS.Timeout | null = null;
  private reconcileTimer: NodeJS.Timeout | null = null;
  private isProcessingEmails = false;
  private isReconcilingPayments = false;

  constructor(
    private readonly configService: ConfigService<AppEnvConfig>,
    private readonly emailProcessor: EmailOutboxProcessorUseCase,
    private readonly subscriptionUseCases: SubscriptionUseCases,
  ) {}

  onModuleInit(): void {
    const nodeEnv = this.configService.get('NODE_ENV', { infer: true });
    const enabled =
      this.configService.get('SCHEDULER_ENABLED', { infer: true }) ?? true;

    if (nodeEnv === 'test' || !enabled) {
      this.logger.log('Scheduler désactivé (environnement test ou SCHEDULER_ENABLED=false).');
      return;
    }

    this.emailTimer = setInterval(() => {
      void this.runEmailOutboxCycle();
    }, EMAIL_OUTBOX_INTERVAL_MS);
    this.emailTimer.unref();

    this.reconcileTimer = setInterval(() => {
      void this.runPaymentReconciliationCycle();
    }, PAYMENT_RECONCILE_INTERVAL_MS);
    this.reconcileTimer.unref();

    this.logger.log(
      'Scheduler démarré : email_outbox (2 min) + réconciliation paiements (6 h).',
    );
  }

  onModuleDestroy(): void {
    if (this.emailTimer) clearInterval(this.emailTimer);
    if (this.reconcileTimer) clearInterval(this.reconcileTimer);
  }

  async runEmailOutboxCycle(): Promise<void> {
    if (this.isProcessingEmails) return;
    this.isProcessingEmails = true;
    try {
      const res = await this.emailProcessor.processDueBatch(25);
      if (res.processed > 0) {
        this.logger.log(
          `email_outbox: traités=${res.processed}, envoyés=${res.sent}, échecs=${res.failed}`,
        );
      }
    } catch (err) {
      this.logger.warn(
        `Erreur cycle email_outbox: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      this.isProcessingEmails = false;
    }
  }

  async runPaymentReconciliationCycle(): Promise<void> {
    if (this.isReconcilingPayments) return;
    this.isReconcilingPayments = true;
    try {
      const res = await this.subscriptionUseCases.reconcilePendingPayments();
      if (res.checked > 0) {
        this.logger.log(
          `Réconciliation paiements: vérifiés=${res.checked}, mis à jour=${res.updated}`,
        );
      }
    } catch (err) {
      this.logger.warn(
        `Erreur réconciliation paiements: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      this.isReconcilingPayments = false;
    }
  }
}
