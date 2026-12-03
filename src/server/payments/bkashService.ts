export interface BkashGrantTokenResult {
  idToken: string;
  refreshToken: string;
  expiresAt: number;
  mode: 'live' | 'sandbox-api' | 'sandbox-simulator';
}

export interface BkashCreatePaymentInput {
  orderId: string;
  amount: number;
  payerReference: string;
  callbackURL: string;
  origin: string;
}

export interface BkashCreatePaymentResult {
  paymentID: string;
  bkashURL: string;
  merchantInvoiceNumber: string;
  mode: 'live' | 'sandbox-api' | 'sandbox-simulator';
}

export interface BkashExecutePaymentResult {
  paymentID: string;
  trxID: string;
  transactionStatus: string;
  amount: number;
  currency: string;
  merchantInvoiceNumber: string;
  rawPayload: Record<string, unknown>;
}

interface TokenCache {
  idToken: string;
  refreshToken: string;
  expiresAt: number;
}

let tokenCache: TokenCache | null = null;

export function getBkashConfig() {
  const baseUrl = (
    process.env.BKASH_BASE_URL || 'https://tokenized.sandbox.bka.sh/v1.2.0-beta'
  ).replace(/\/+$/, '');
  const appKey = process.env.BKASH_APP_KEY?.trim() || '';
  const appSecret = process.env.BKASH_APP_SECRET?.trim() || '';
  const username = process.env.BKASH_USERNAME?.trim() || '';
  const password = process.env.BKASH_PASSWORD?.trim() || '';

  const isConfigured = Boolean(appKey && appSecret && username && password);
  const mode: 'live' | 'sandbox-api' | 'sandbox-simulator' = !isConfigured
    ? 'sandbox-simulator'
    : baseUrl.includes('sandbox')
      ? 'sandbox-api'
      : 'live';

  return {
    baseUrl,
    appKey,
    appSecret,
    username,
    password,
    isConfigured,
    mode,
  };
}

export async function grantBkashToken(
  forceRefresh = false
): Promise<BkashGrantTokenResult> {
  const cfg = getBkashConfig();

  if (!cfg.isConfigured) {
    return {
      idToken: 'sim_bkash_token',
      refreshToken: 'sim_bkash_refresh',
      expiresAt: Date.now() + 3600 * 1000,
      mode: 'sandbox-simulator',
    };
  }

  const now = Date.now();
  // Return cached token if still valid with 60s safety margin
  if (!forceRefresh && tokenCache && tokenCache.expiresAt - 60_000 > now) {
    return {
      idToken: tokenCache.idToken,
      refreshToken: tokenCache.refreshToken,
      expiresAt: tokenCache.expiresAt,
      mode: cfg.mode,
    };
  }

  // Try refresh token first if available
  if (!forceRefresh && tokenCache?.refreshToken) {
    try {
      const refreshRes = await fetch(`${cfg.baseUrl}/tokenized/checkout/token/refresh`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          username: cfg.username,
          password: cfg.password,
        },
        body: JSON.stringify({
          app_key: cfg.appKey,
          app_secret: cfg.appSecret,
          refresh_token: tokenCache.refreshToken,
        }),
      });

      const refreshData = (await refreshRes.json()) as Record<string, any>;
      if (refreshRes.ok && refreshData.id_token) {
        const expiresInSec = Number(refreshData.expires_in) || 3600;
        tokenCache = {
          idToken: String(refreshData.id_token),
          refreshToken: String(refreshData.refresh_token || tokenCache.refreshToken),
          expiresAt: Date.now() + expiresInSec * 1000,
        };
        return {
          ...tokenCache,
          mode: cfg.mode,
        };
      }
    } catch {
      // Fall through to fresh token grant
    }
  }

  const res = await fetch(`${cfg.baseUrl}/tokenized/checkout/token/grant`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      username: cfg.username,
      password: cfg.password,
    },
    body: JSON.stringify({
      app_key: cfg.appKey,
      app_secret: cfg.appSecret,
    }),
  });

  const data = (await res.json()) as Record<string, any>;
  if (!res.ok || !data.id_token) {
    throw new Error(
      data.statusMessage || data.msg || 'Failed to obtain bKash grant token'
    );
  }

  const expiresInSec = Number(data.expires_in) || 3600;
  tokenCache = {
    idToken: String(data.id_token),
    refreshToken: String(data.refresh_token || ''),
    expiresAt: Date.now() + expiresInSec * 1000,
  };

  return {
    ...tokenCache,
    mode: cfg.mode,
  };
}

export async function createBkashPayment(
  input: BkashCreatePaymentInput
): Promise<BkashCreatePaymentResult> {
  const cfg = getBkashConfig();
  const merchantInvoiceNumber = `INV-${input.orderId.slice(-10).toUpperCase()}`;

  if (!cfg.isConfigured) {
    const paymentID = `TR0011SIM${Date.now()}`;
    const simUrl = `${input.origin}/api/payments/bkash/sandbox-checkout?paymentID=${encodeURIComponent(
      paymentID
    )}&orderId=${encodeURIComponent(input.orderId)}`;
    return {
      paymentID,
      bkashURL: simUrl,
      merchantInvoiceNumber,
      mode: 'sandbox-simulator',
    };
  }

  const token = await grantBkashToken();
  const res = await fetch(`${cfg.baseUrl}/tokenized/checkout/create`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Authorization: token.idToken,
      'X-App-Key': cfg.appKey,
    },
    body: JSON.stringify({
      mode: '0011',
      payerReference: input.payerReference,
      callbackURL: input.callbackURL,
      amount: input.amount.toFixed(2),
      currency: 'BDT',
      intent: 'sale',
      merchantInvoiceNumber,
    }),
  });

  const data = (await res.json()) as Record<string, any>;
  if (!res.ok || data.statusCode !== '0000' || !data.bkashURL || !data.paymentID) {
    throw new Error(data.statusMessage || 'bKash create payment failed');
  }

  return {
    paymentID: String(data.paymentID),
    bkashURL: String(data.bkashURL),
    merchantInvoiceNumber: String(data.merchantInvoiceNumber || merchantInvoiceNumber),
    mode: cfg.mode,
  };
}

export async function executeBkashPayment(
  paymentID: string,
  expectedAmount?: number
): Promise<BkashExecutePaymentResult> {
  const cfg = getBkashConfig();

  if (!cfg.isConfigured) {
    return {
      paymentID,
      trxID: `BKSIM${Date.now().toString().slice(-8)}`,
      transactionStatus: 'Completed',
      amount: expectedAmount ?? 0,
      currency: 'BDT',
      merchantInvoiceNumber: 'SIMULATED',
      rawPayload: {
        simulated: true,
        paymentID,
        transactionStatus: 'Completed',
      },
    };
  }

  const token = await grantBkashToken();
  let data: Record<string, any>;

  try {
    const res = await fetch(`${cfg.baseUrl}/tokenized/checkout/execute`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: token.idToken,
        'X-App-Key': cfg.appKey,
      },
      body: JSON.stringify({ paymentID }),
      signal: AbortSignal.timeout(30_000),
    });
    data = (await res.json()) as Record<string, any>;
  } catch {
    // Per bKash spec: if execute times out, query payment status
    const queryRes = await fetch(`${cfg.baseUrl}/tokenized/checkout/payment/status`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: token.idToken,
        'X-App-Key': cfg.appKey,
      },
      body: JSON.stringify({ paymentID }),
    });
    data = (await queryRes.json()) as Record<string, any>;
  }

  if (data.statusCode !== '0000' || data.transactionStatus !== 'Completed') {
    throw new Error(
      data.statusMessage || `bKash execution status: ${data.transactionStatus || 'Unknown'}`
    );
  }

  return {
    paymentID: String(data.paymentID || paymentID),
    trxID: String(data.trxID),
    transactionStatus: String(data.transactionStatus),
    amount: Number(data.amount),
    currency: String(data.currency || 'BDT'),
    merchantInvoiceNumber: String(data.merchantInvoiceNumber || ''),
    rawPayload: data,
  };
}
