import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport, type Transporter } from 'nodemailer';
import type {
  EmailSenderPort,
  SendEmailRequest,
} from '../../application/ports/payment-and-email.ports.js';
import type { AppEnvConfig } from '../config/env.config.js';

/**
 * Adaptateur SMTP réel (compatible Brevo, Resend SMTP, Mailgun, etc.) via Nodemailer.
 */
@Injectable()
export class SmtpEmailAdapter implements EmailSenderPort {
  private readonly logger = new Logger(SmtpEmailAdapter.name);
  private readonly transporter: Transporter;
  private readonly fromAddress: string;

  constructor(private readonly configService: ConfigService<AppEnvConfig>) {
    const host = this.configService.get('MAIL_HOST', { infer: true });
    const port = this.configService.get('MAIL_PORT', { infer: true }) ?? 587;
    const secure =
      this.configService.get('MAIL_SECURE', { infer: true }) ?? false;
    const user = this.configService.get('MAIL_USER', { infer: true });
    const pass = this.configService.get('MAIL_PASS', { infer: true });
    this.fromAddress =
      this.configService.get('MAIL_FROM', { infer: true }) ??
      'GES_COMPTA <no-reply@ges-compta.ci>';

    this.transporter = createTransport({
      host,
      port,
      secure,
      auth: user && pass ? { user, pass } : undefined,
    });
  }

  async send(request: SendEmailRequest): Promise<{ messageId: string }> {
    const info = await this.transporter.sendMail({
      from: this.fromAddress,
      to: request.to,
      subject: request.subject,
      text: request.text,
      html: request.html,
    });

    const messageId =
      typeof info.messageId === 'string'
        ? info.messageId
        : `smtp-${Date.now()}`;
    this.logger.log(
      `[SMTP] Email envoyé à ${request.to} ("${request.subject}") id=${messageId}`,
    );
    return { messageId };
  }
}
