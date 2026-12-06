import fs from 'node:fs';
import path from 'node:path';
import dns from 'node:dns/promises';
import net from 'node:net';
import nodemailer from 'nodemailer';
import { getDataDir, notifyDataFileChanged, registerDataCacheReset } from '../storage/dataDir.ts';

export type SmsProviderType = 'WEBHOOK' | 'BULKSMSBD' | 'GREENWEB' | 'TWILIO' | 'TEXTBEE';

export interface OtpSenderConfig {
  senderEmail: string;
  senderName: string;
  senderPhone: string;
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  smtpPass: string;
  smsProvider: SmsProviderType;
  smsWebhookUrl: string;
  smsApiKey: string;
  smsSenderId: string;
  smsAccountSid: string;
  updatedAt: string;
}

export interface PublicOtpSenderSummary {
  senderEmail: string;
  senderName: string;
  senderPhone: string;
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  hasSmtpPass: boolean;
  smtpConfigured: boolean;
  smtpSource: 'ENV' | 'ADMIN_PANEL' | 'NONE';
  smsProvider: SmsProviderType;
  smsWebhookUrl: string;
  smsSenderId: string;
  smsAccountSid: string;
  hasSmsApiKey: boolean;
  smsConfigured: boolean;
  smsSource: 'ENV' | 'ADMIN_PANEL' | 'NONE';
  updatedAt: string;
}

const DATA_DIR = getDataDir();
const OTP_SENDER_FILE = path.join(DATA_DIR, 'otp-sender-config.json');

let cachedConfig: OtpSenderConfig | null = null;
let cachedMailer: ReturnType<typeof nodemailer.createTransport> | null = null;
let cachedMailerSig = '';

registerDataCacheReset(() => {
  cachedConfig = null;
  cachedMailer = null;
  cachedMailerSig = '';
});

function defaultSenderEmail(): string {
  return (
    process.env.OTP_SENDER_EMAIL?.trim() ||
    process.env.SMTP_USER?.trim() ||
    process.env.ADMIN_EMAIL?.trim() ||
    ''
  ).toLowerCase();
}

function defaultSenderPhone(): string {
  return (
    process.env.SMS_SENDER_NUMBER?.trim() ||
    process.env.ADMIN_PHONE?.trim() ||
    ''
  );
}

export function loadOtpSenderConfig(): OtpSenderConfig {
  if (cachedConfig) return cachedConfig;

  const fallback: OtpSenderConfig = {
    senderEmail: defaultSenderEmail(),
    senderName: 'Unknown Of Physics',
    senderPhone: defaultSenderPhone(),
    smtpHost: '',
    smtpPort: 587,
    smtpUser: '',
    smtpPass: '',
    smsProvider: 'WEBHOOK',
    smsWebhookUrl: '',
    smsApiKey: '',
    smsSenderId: '',
    smsAccountSid: '',
    updatedAt: new Date().toISOString(),
  };

  try {
    if (fs.existsSync(OTP_SENDER_FILE)) {
      const parsed = JSON.parse(
        fs.readFileSync(OTP_SENDER_FILE, 'utf8')
      ) as Partial<OtpSenderConfig>;
      const validProvider: SmsProviderType =
        parsed.smsProvider === 'BULKSMSBD' ||
        parsed.smsProvider === 'GREENWEB' ||
        parsed.smsProvider === 'TWILIO' ||
        parsed.smsProvider === 'TEXTBEE'
          ? parsed.smsProvider
          : 'WEBHOOK';

      cachedConfig = {
        senderEmail: String(parsed.senderEmail || fallback.senderEmail).trim().toLowerCase(),
        senderName: String(parsed.senderName || fallback.senderName).trim() || 'Unknown Of Physics',
        senderPhone: String(parsed.senderPhone || fallback.senderPhone).trim(),
        smtpHost: String(parsed.smtpHost || '').trim(),
        smtpPort: Number(parsed.smtpPort) > 0 ? Number(parsed.smtpPort) : 587,
        smtpUser: String(parsed.smtpUser || '').trim(),
        smtpPass: String(parsed.smtpPass || '').trim(),
        smsProvider: validProvider,
        smsWebhookUrl: String(parsed.smsWebhookUrl || '').trim(),
        smsApiKey: String(parsed.smsApiKey || '').trim(),
        smsSenderId: String(parsed.smsSenderId || '').trim(),
        smsAccountSid: String(parsed.smsAccountSid || '').trim(),
        updatedAt: parsed.updatedAt || fallback.updatedAt,
      };
      return cachedConfig;
    }
  } catch {
    // ignore corrupt config
  }

  cachedConfig = fallback;
  return cachedConfig;
}

export function saveOtpSenderConfig(next: OtpSenderConfig): void {
  cachedConfig = next;
  cachedMailer = null;
  cachedMailerSig = '';
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpFile = `${OTP_SENDER_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(next, null, 2), 'utf8');
  fs.renameSync(tmpFile, OTP_SENDER_FILE);
  notifyDataFileChanged('otp-sender-config.json');
}

function getEffectiveSmtpCredentials(): {
  host: string;
  port: number;
  user: string;
  pass: string;
  fromEmail: string;
  fromName: string;
  source: 'ENV' | 'ADMIN_PANEL' | 'NONE';
} {
  const cfg = loadOtpSenderConfig();
  const envHost = process.env.SMTP_HOST?.trim() || '';
  const envUser = process.env.SMTP_USER?.trim() || '';
  const envPass = process.env.SMTP_PASS?.trim() || '';
  const envPort = Number(process.env.SMTP_PORT) || 587;

  const adminReady = Boolean(cfg.smtpHost && cfg.smtpUser && cfg.smtpPass);
  const envReady = Boolean(envHost && envUser && envPass);

  if (adminReady) {
    return {
      host: cfg.smtpHost,
      port: cfg.smtpPort || 587,
      user: cfg.smtpUser,
      pass: cfg.smtpPass,
      fromEmail: cfg.senderEmail || cfg.smtpUser,
      fromName: cfg.senderName || 'Unknown Of Physics',
      source: 'ADMIN_PANEL',
    };
  }

  if (envReady) {
    return {
      host: envHost,
      port: envPort,
      user: envUser,
      pass: envPass,
      fromEmail: cfg.senderEmail || process.env.OTP_SENDER_EMAIL?.trim() || envUser,
      fromName: cfg.senderName || 'Unknown Of Physics',
      source: 'ENV',
    };
  }

  return {
    host: cfg.smtpHost || envHost,
    port: cfg.smtpPort || envPort,
    user: cfg.smtpUser || envUser,
    pass: '',
    fromEmail: cfg.senderEmail || defaultSenderEmail(),
    fromName: cfg.senderName || 'Unknown Of Physics',
    source: 'NONE',
  };
}

function getEffectiveSmsCredentials(): {
  provider: SmsProviderType;
  webhookUrl: string;
  apiKey: string;
  senderPhone: string;
  senderId: string;
  accountSid: string;
  source: 'ENV' | 'ADMIN_PANEL' | 'NONE';
} {
  const cfg = loadOtpSenderConfig();
  const envUrl = process.env.SMS_WEBHOOK_URL?.trim() || '';
  const envKey = process.env.SMS_API_KEY?.trim() || '';
  const envSender = process.env.SMS_SENDER_ID?.trim() || process.env.SMS_SENDER_NUMBER?.trim() || '';

  const adminWebhook = cfg.smsWebhookUrl.trim();
  const adminKey = cfg.smsApiKey.trim();
  const adminConfigured =
    (cfg.smsProvider === 'WEBHOOK' && Boolean(adminWebhook)) ||
    ((cfg.smsProvider === 'BULKSMSBD' || cfg.smsProvider === 'GREENWEB' || cfg.smsProvider === 'TEXTBEE') && Boolean(adminKey)) ||
    (cfg.smsProvider === 'TWILIO' && Boolean(cfg.smsAccountSid && adminKey));

  const envConfigured = Boolean(envUrl);

  if (adminConfigured) {
    return {
      provider: cfg.smsProvider,
      webhookUrl: adminWebhook || envUrl,
      apiKey: adminKey || envKey,
      senderPhone: cfg.senderPhone || envSender || '',
      senderId: cfg.smsSenderId || cfg.senderPhone || envSender || 'UnknownPhys',
      accountSid: cfg.smsAccountSid || '',
      source: 'ADMIN_PANEL',
    };
  }

  if (envConfigured) {
    return {
      provider: 'WEBHOOK',
      webhookUrl: envUrl,
      apiKey: envKey,
      senderPhone: cfg.senderPhone || envSender || '',
      senderId: cfg.smsSenderId || envSender || cfg.senderPhone || 'UnknownPhys',
      accountSid: '',
      source: 'ENV',
    };
  }

  return {
    provider: cfg.smsProvider,
    webhookUrl: adminWebhook,
    apiKey: '',
    senderPhone: cfg.senderPhone || defaultSenderPhone(),
    senderId: cfg.smsSenderId || cfg.senderPhone || 'UnknownPhys',
    accountSid: cfg.smsAccountSid,
    source: 'NONE',
  };
}

export function isEffectiveSmtpConfigured(): boolean {
  return getEffectiveSmtpCredentials().source !== 'NONE';
}

export function isEffectiveSmsConfigured(): boolean {
  return getEffectiveSmsCredentials().source !== 'NONE';
}

export function getPublicOtpSenderSummary(): PublicOtpSenderSummary {
  const cfg = loadOtpSenderConfig();
  const effSmtp = getEffectiveSmtpCredentials();
  const effSms = getEffectiveSmsCredentials();

  return {
    senderEmail: effSmtp.fromEmail || cfg.senderEmail,
    senderName: cfg.senderName,
    senderPhone: effSms.senderPhone || cfg.senderPhone,
    smtpHost: cfg.smtpHost || process.env.SMTP_HOST?.trim() || '',
    smtpPort: cfg.smtpPort || Number(process.env.SMTP_PORT) || 587,
    smtpUser: cfg.smtpUser || process.env.SMTP_USER?.trim() || '',
    hasSmtpPass: Boolean(cfg.smtpPass || process.env.SMTP_PASS?.trim()),
    smtpConfigured: effSmtp.source !== 'NONE',
    smtpSource: effSmtp.source,
    smsProvider: cfg.smsProvider,
    smsWebhookUrl: cfg.smsWebhookUrl || process.env.SMS_WEBHOOK_URL?.trim() || '',
    smsSenderId: cfg.smsSenderId || process.env.SMS_SENDER_ID?.trim() || cfg.senderPhone,
    smsAccountSid: cfg.smsAccountSid || '',
    hasSmsApiKey: Boolean(cfg.smsApiKey || process.env.SMS_API_KEY?.trim()),
    smsConfigured: effSms.source !== 'NONE',
    smsSource: effSms.source,
    updatedAt: cfg.updatedAt,
  };
}

function isPrivateOrLoopbackIp(ip: string): boolean {
  if (!ip) return true;
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map((n) => parseInt(n, 10));
    if (parts.length !== 4 || parts.some(Number.isNaN)) return true;
    const [a, b] = parts;
    if (a === 10) return true;
    if (a === 127) return true;
    if (a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === '::1' || lower === '::') return true;
    if (lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80:')) {
      return true;
    }
    if (lower.startsWith('::ffff:')) {
      const mapped = lower.slice(7);
      return isPrivateOrLoopbackIp(mapped);
    }
    return false;
  }
  return true;
}

export async function validatePublicWebhookUrl(
  rawUrl: string
): Promise<{ ok: boolean; url: string; error?: string }> {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return { ok: true, url: '' };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, url: '', error: 'সঠিক SMS Gateway / Webhook URL লিখুন (যেমন https://... )।' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, url: '', error: 'শুধুমাত্র http অথবা https URL ব্যবহার করা যাবে।' };
  }
  const hostname = parsed.hostname.toLowerCase();
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname === 'metadata.google.internal'
  ) {
    return { ok: false, url: '', error: 'লোকাল বা ইন্টারনাল হোস্ট URL অনুমোদিত নয়।' };
  }
  if (net.isIP(hostname) && isPrivateOrLoopbackIp(hostname)) {
    return { ok: false, url: '', error: 'প্রাইভেট বা লোকাল IP ঠিকানা অনুমোদিত নয়।' };
  }
  try {
    const resolved = await dns.lookup(hostname, { all: true });
    if (resolved.some((r) => isPrivateOrLoopbackIp(r.address))) {
      return { ok: false, url: '', error: 'প্রাইভেট নেটওয়ার্ক ঠিকানা অনুমোদিত নয়।' };
    }
  } catch {
    // Allow hostname when DNS resolution is temporarily unavailable offline
  }
  return { ok: true, url: parsed.toString() };
}

function getMailer(): ReturnType<typeof nodemailer.createTransport> | null {
  const smtp = getEffectiveSmtpCredentials();
  if (smtp.source === 'NONE') return null;
  const sig = `${smtp.host}:${smtp.port}:${smtp.user}:${smtp.pass.length}`;
  if (!cachedMailer || cachedMailerSig !== sig) {
    cachedMailer = nodemailer.createTransport({
      pool: true,
      maxConnections: 5,
      maxMessages: 200,
      host: smtp.host,
      port: smtp.port,
      secure: smtp.port === 465,
      connectionTimeout: 7000,
      greetingTimeout: 7000,
      socketTimeout: 9000,
      auth: {
        user: smtp.user,
        pass: smtp.pass,
      },
    });
    cachedMailerSig = sig;
  }
  return cachedMailer;
}

export async function dispatchOtpEmail(params: {
  to: string;
  otpCode: string;
  subject: string;
  portalLabel: string;
  introText: string;
  throwOnProdSmtpFailure?: boolean;
}): Promise<{
  deliveredVia: 'SMTP' | 'PREVIEW_FALLBACK';
  fromTarget: string;
  previewCode?: string;
  errorDetail?: string;
}> {
  const smtp = getEffectiveSmtpCredentials();
  const fromTarget = smtp.fromEmail;
  const fromHeader = process.env.SMTP_FROM?.trim() || `"${smtp.fromName}" <${smtp.fromEmail}>`;
  const transporter = getMailer();
  let errorDetail: string | undefined;

  if (!transporter) {
    errorDetail = 'SMTP Host, User এবং Gmail App Password সেট করা নেই (Source: Not Configured)।';
  } else {
    try {
      await Promise.race([
        transporter.sendMail({
          from: fromHeader,
          replyTo: smtp.fromEmail,
          to: params.to,
          subject: params.subject,
          text: `${params.introText}\n\nYour 6-digit OTP code is: ${params.otpCode}\n\nValid for 5 minutes.`,
          html: `
            <div style="font-family: 'Plus Jakarta Sans', Arial, sans-serif; background:#090d16; color:#f8fafc; padding:28px; border-radius:16px; max-width:500px; margin:0 auto;">
              <p style="font-size:11px; letter-spacing:0.15em; text-transform:uppercase; color:#60a5fa; margin:0 0 8px;">${params.portalLabel}</p>
              <h2 style="margin:0 0 12px; font-size:20px; color:#ffffff;">OTP Verification Code</h2>
              <p style="color:#94a3b8; font-size:13px; line-height:1.5;">${params.introText}</p>
              <div style="margin:20px 0; padding:16px 20px; background:#0f172a; border:1px solid rgba(255,255,255,0.12); border-radius:12px; text-align:center; font-family:monospace; font-size:30px; font-weight:700; letter-spacing:8px; color:#ffffff;">
                ${params.otpCode}
              </div>
              <p style="color:#64748b; font-size:12px;">এই কোডের মেয়াদ ৫ মিনিট। অনুগ্রহ করে কোডটি কারো সাথে শেয়ার করবেন না।</p>
            </div>
          `,
        }),
        new Promise((_, reject) => setTimeout(() => reject(new Error('SMTP timeout')), 7000)),
      ]);
      return { deliveredVia: 'SMTP', fromTarget };
    } catch (err: any) {
      errorDetail = err?.message || 'SMTP connection failed';
      console.warn('[OTP SMTP Warning]', errorDetail);
      if (params.throwOnProdSmtpFailure && process.env.NODE_ENV === 'production') {
        throw new Error(
          'ইমেইল OTP পাঠানো যায়নি (SMTP সংযোগ ব্যর্থ)। অনুগ্রহ করে SMTP_HOST, SMTP_USER এবং SMTP_PASS যাচাই করুন।'
        );
      }
    }
  }

  console.info(`[OTP Email Preview] From ${fromTarget} -> ${params.to} : ${params.otpCode}`);
  return {
    deliveredVia: 'PREVIEW_FALLBACK',
    fromTarget,
    previewCode: process.env.NODE_ENV !== 'production' ? params.otpCode : undefined,
    errorDetail,
  };
}

function toBangladeshIntlPhone(phone: string): string {
  const digits = phone.replace(/[^\d]/g, '');
  if (digits.startsWith('01') && digits.length === 11) {
    return `88${digits}`;
  }
  return digits;
}

function toE164Phone(phone: string): string {
  const clean = toBangladeshIntlPhone(phone);
  return clean.startsWith('+') ? clean : `+${clean}`;
}

export async function dispatchCustomSms(params: {
  toPhone: string;
  message: string;
  portalLabel?: string;
  otpCode?: string;
  throwOnProdSmsFailure?: boolean;
}): Promise<{
  deliveredVia: 'SMS_GATEWAY' | 'PREVIEW_FALLBACK';
  fromTarget: string;
  previewCode?: string;
  errorDetail?: string;
}> {
  const sms = getEffectiveSmsCredentials();
  const fromTarget = sms.senderPhone || sms.senderId || 'UnknownPhys';
  const message = params.message;
  let errorDetail: string | undefined;

  if (sms.source === 'NONE') {
    errorDetail = 'SMS Gateway Provider, Webhook URL অথবা API Key কনফিগার করা নেই (Source: Not Configured)।';
  } else {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5500);

      let res: Response;
      if (sms.provider === 'BULKSMSBD') {
        const endpoint = sms.webhookUrl || 'https://bulksmsbd.net/api/smsapi';
        const payload = new URLSearchParams({
          api_key: sms.apiKey,
          type: 'text',
          number: toBangladeshIntlPhone(params.toPhone),
          senderid: sms.senderId,
          message,
        });
        res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: payload.toString(),
          signal: controller.signal,
        });
      } else if (sms.provider === 'GREENWEB') {
        const endpoint = sms.webhookUrl || 'https://api.greenweb.com.bd/api.php';
        const payload = new URLSearchParams({
          token: sms.apiKey,
          to: toBangladeshIntlPhone(params.toPhone),
          message,
        });
        res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: payload.toString(),
          signal: controller.signal,
        });
      } else if (sms.provider === 'TWILIO') {
        const endpoint =
          sms.webhookUrl ||
          `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(
            sms.accountSid
          )}/Messages.json`;
        const [sidPart, authToken] = sms.apiKey.includes(':')
          ? sms.apiKey.split(':', 2)
          : [sms.accountSid, sms.apiKey];
        const basic = Buffer.from(`${sidPart}:${authToken}`, 'utf8').toString('base64');
        const payload = new URLSearchParams({
          To: toE164Phone(params.toPhone),
          From: sms.senderId.startsWith('+') ? sms.senderId : toE164Phone(sms.senderPhone),
          Body: message,
        });
        res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            Authorization: `Basic ${basic}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: payload.toString(),
          signal: controller.signal,
        });
      } else if (sms.provider === 'TEXTBEE') {
        const endpoint =
          sms.webhookUrl ||
          (sms.accountSid
            ? `https://api.textbee.dev/api/v1/gateway/devices/${encodeURIComponent(
                sms.accountSid
              )}/send-sms`
            : 'https://api.textbee.dev/api/v1/gateway/send-sms');
        res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': sms.apiKey,
          },
          body: JSON.stringify({
            recipients: [toE164Phone(params.toPhone)],
            message,
            ...(sms.accountSid ? { deviceId: sms.accountSid } : {}),
          }),
          signal: controller.signal,
        });
      } else {
        const urlCheck = await validatePublicWebhookUrl(sms.webhookUrl);
        if (!urlCheck.ok) {
          throw new Error(urlCheck.error);
        }
        res = await fetch(urlCheck.url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(sms.apiKey ? { Authorization: `Bearer ${sms.apiKey}` } : {}),
          },
          body: JSON.stringify({
            to: params.toPhone,
            from: sms.senderPhone,
            senderId: sms.senderId,
            message,
            ...(params.otpCode ? { otp: params.otpCode } : {}),
          }),
          signal: controller.signal,
        });
      }

      clearTimeout(timer);
      if (res.ok) {
        return { deliveredVia: 'SMS_GATEWAY', fromTarget };
      }
      const errBody = await res.text().catch(() => '');
      throw new Error(`SMS Gateway HTTP ${res.status}: ${errBody.slice(0, 140)}`);
    } catch (err: any) {
      errorDetail = err?.message || 'SMS Gateway request failed';
      console.warn('[SMS Gateway Warning]', errorDetail);
      if (params.throwOnProdSmsFailure && process.env.NODE_ENV === 'production') {
        throw new Error(
          'SMS পাঠানো যায়নি (SMS Gateway ব্যর্থ)। অনুগ্রহ করে SMS Gateway ও API Key যাচাই করুন।'
        );
      }
    }
  }

  console.info(`[SMS Preview] From ${fromTarget} -> ${params.toPhone} : ${message}`);
  return {
    deliveredVia: 'PREVIEW_FALLBACK',
    fromTarget,
    previewCode:
      params.otpCode && process.env.NODE_ENV !== 'production' ? params.otpCode : undefined,
    errorDetail,
  };
}

export async function dispatchOtpSms(params: {
  toPhone: string;
  otpCode: string;
  portalLabel?: string;
  throwOnProdSmsFailure?: boolean;
}): Promise<{
  deliveredVia: 'SMS_GATEWAY' | 'PREVIEW_FALLBACK';
  fromTarget: string;
  previewCode?: string;
  errorDetail?: string;
}> {
  const message = `${params.portalLabel || 'Unknown Of Physics'} OTP: ${params.otpCode} (Valid 5 mins)`;
  return dispatchCustomSms({
    toPhone: params.toPhone,
    message,
    portalLabel: params.portalLabel,
    otpCode: params.otpCode,
    throwOnProdSmsFailure: params.throwOnProdSmsFailure,
  });
}
