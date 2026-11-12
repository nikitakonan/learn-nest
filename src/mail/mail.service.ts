import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport, Transporter } from 'nodemailer';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/**
 * Sends email over SMTP (MAIL_HOST, MAIL_PORT, MAIL_USER, MAIL_PASS). Without
 * MAIL_HOST it logs each message instead, so flows that send mail can be tried
 * locally without an SMTP account. In production it logs only the subject.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transport?: Transporter;
  private readonly from: string;
  private readonly isProduction: boolean;

  constructor(config: ConfigService) {
    this.isProduction = config.get('NODE_ENV') === 'production';
    this.from = config.get('MAIL_FROM', 'Learn Nest <noreply@example.com>');
    const host = config.get<string>('MAIL_HOST');
    if (host) {
      this.transport = createTransport({
        host,
        port: Number(config.get('MAIL_PORT', 587)),
        auth: {
          user: config.get<string>('MAIL_USER'),
          pass: config.get<string>('MAIL_PASS'),
        },
      });
    }
  }

  async send(message: MailMessage): Promise<void> {
    if (!this.transport) {
      if (this.isProduction) {
        // Never log the body in production: it can contain secrets such as reset links.
        this.logger.error(
          `MAIL_HOST is not set, so the email "${message.subject}" was not sent`,
        );
        return;
      }
      this.logger.log(
        `MAIL_HOST is not set, so this email was not sent.\n` +
          `To: ${message.to}\nSubject: ${message.subject}\n\n${message.text}`,
      );
      return;
    }
    await this.transport.sendMail({ from: this.from, ...message });
  }
}
