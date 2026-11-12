import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport } from 'nodemailer';
import { MailService } from './mail.service';

vi.mock('nodemailer', () => ({ createTransport: vi.fn() }));

const message = {
  to: 'jane@example.com',
  subject: 'Password reset',
  text: 'Open https://app.example.com/reset/secret-token',
  html: '<a href="https://app.example.com/reset/secret-token">Reset</a>',
};

const makeService = (env: Record<string, string>) =>
  new MailService({
    get: (key: string, defaultValue?: unknown) => env[key] ?? defaultValue,
  } as ConfigService);

describe('MailService', () => {
  let sendMail: ReturnType<typeof vi.fn>;
  let log: ReturnType<typeof vi.spyOn>;
  let logError: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    sendMail = vi.fn().mockResolvedValue({});
    vi.mocked(createTransport).mockReset();
    vi.mocked(createTransport).mockReturnValue({ sendMail } as never);
    log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    logError = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('with MAIL_HOST', () => {
    const env = {
      MAIL_HOST: 'smtp.example.com',
      MAIL_PORT: '2525',
      MAIL_USER: 'user',
      MAIL_PASS: 'pass',
      MAIL_FROM: 'Stores <hi@example.com>',
    };

    it('creates an SMTP transport from the config', () => {
      makeService(env);

      expect(createTransport).toHaveBeenCalledWith({
        host: 'smtp.example.com',
        port: 2525,
        auth: { user: 'user', pass: 'pass' },
      });
    });

    it('defaults to port 587', () => {
      makeService({ MAIL_HOST: 'smtp.example.com' });

      expect(vi.mocked(createTransport).mock.calls[0][0]).toMatchObject({
        port: 587,
      });
    });

    it('sends the message from MAIL_FROM', async () => {
      await makeService(env).send(message);

      expect(sendMail).toHaveBeenCalledWith({
        from: 'Stores <hi@example.com>',
        ...message,
      });
      expect(log).not.toHaveBeenCalled();
    });

    it('uses a default sender without MAIL_FROM', async () => {
      await makeService({ MAIL_HOST: 'smtp.example.com' }).send(message);

      expect(sendMail.mock.calls[0][0].from).toBe(
        'Learn Nest <noreply@example.com>',
      );
    });

    it('lets send errors reach the caller', async () => {
      sendMail.mockRejectedValue(new Error('SMTP down'));

      await expect(makeService(env).send(message)).rejects.toThrow('SMTP down');
    });
  });

  describe('without MAIL_HOST', () => {
    it('logs the whole message instead of sending it in development', async () => {
      await makeService({ NODE_ENV: 'development' }).send(message);

      expect(createTransport).not.toHaveBeenCalled();
      const [logged] = log.mock.calls[0];
      expect(logged).toContain('To: jane@example.com');
      expect(logged).toContain('Subject: Password reset');
      expect(logged).toContain(message.text);
    });

    it('logs only the subject in production, never the body with its secrets', async () => {
      await makeService({ NODE_ENV: 'production' }).send(message);

      expect(log).not.toHaveBeenCalled();
      const [logged] = logError.mock.calls[0];
      expect(logged).toContain('Password reset');
      expect(logged).not.toContain('secret-token');
      expect(logged).not.toContain('jane@example.com');
    });
  });
});
