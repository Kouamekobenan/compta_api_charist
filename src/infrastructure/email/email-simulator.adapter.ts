import { Injectable, Logger } from '@nestjs/common';
import type {
  EmailSenderPort,
  SendEmailRequest,
} from '../../application/ports/payment-and-email.ports.js';

@Injectable()
export class EmailSimulatorAdapter implements EmailSenderPort {
  private readonly logger = new Logger(EmailSimulatorAdapter.name);

  async send(request: SendEmailRequest): Promise<{ messageId: string }> {
    const messageId = `sim-mail-${Date.now()}`;
    this.logger.log(
      `[EMAIL SIMULATOR] to=${request.to} subject="${request.subject}" id=${messageId}`,
    );
    return { messageId };
  }
}
