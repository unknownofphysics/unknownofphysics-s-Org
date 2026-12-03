export interface SslCommerzInitInput {
  orderId: string;
  tranId: string;
  amount: number;
  courseTitle: string;
  courseCategory: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  origin: string;
}

export interface SslCommerzInitResult {
  GatewayPageURL: string;
  sessionkey: string;
  mode: 'live' | 'sandbox-api' | 'sandbox-simulator';
}

export interface SslCommerzValidationResult {
  valid: boolean;
  status: string;
  tranId: string;
  valId: string;
  bankTranId: string;
  amount: number;
  currency: string;
  rawPayload: Record<string, unknown>;
}

export function getSslCommerzConfig() {
  const storeId = process.env.SSLCZ_STORE_ID?.trim() || '';
  const storePasswd = process.env.SSLCZ_STORE_PASSWORD?.trim() || '';
  const isSandbox = (process.env.SSLCZ_IS_SANDBOX || 'true').toLowerCase() !== 'false';
  const baseUrl = isSandbox
    ? 'https://sandbox.sslcommerz.com'
    : 'https://securepay.sslcommerz.com';

  const isConfigured = Boolean(storeId && storePasswd);
  const mode: 'live' | 'sandbox-api' | 'sandbox-simulator' = !isConfigured
    ? 'sandbox-simulator'
    : isSandbox
      ? 'sandbox-api'
      : 'live';

  return {
    storeId,
    storePasswd,
    isSandbox,
    baseUrl,
    isConfigured,
    mode,
  };
}

export async function initSslCommerzSession(
  input: SslCommerzInitInput
): Promise<SslCommerzInitResult> {
  const cfg = getSslCommerzConfig();

  if (!cfg.isConfigured) {
    const simUrl = `${input.origin}/api/payments/sslcommerz/sandbox-checkout?tranId=${encodeURIComponent(
      input.tranId
    )}&orderId=${encodeURIComponent(input.orderId)}`;
    return {
      GatewayPageURL: simUrl,
      sessionkey: `sim_ssl_${Date.now()}`,
      mode: 'sandbox-simulator',
    };
  }

  const form = new URLSearchParams({
    store_id: cfg.storeId,
    store_passwd: cfg.storePasswd,
    total_amount: input.amount.toFixed(2),
    currency: 'BDT',
    tran_id: input.tranId,
    success_url: `${input.origin}/api/payments/sslcommerz/success`,
    fail_url: `${input.origin}/api/payments/sslcommerz/fail`,
    cancel_url: `${input.origin}/api/payments/sslcommerz/cancel`,
    ipn_url: `${input.origin}/api/payments/sslcommerz/ipn`,
    shipping_method: 'NO',
    product_name: input.courseTitle.slice(0, 200),
    product_category: input.courseCategory || 'Education',
    product_profile: 'non-physical-goods',
    cus_name: input.customerName || 'Student',
    cus_email: input.customerEmail || 'student@uop.edu',
    cus_add1: 'Dhaka',
    cus_city: 'Dhaka',
    cus_postcode: '1200',
    cus_country: 'Bangladesh',
    cus_phone: input.customerPhone || '01700000000',
    value_a: input.orderId,
  });

  const res = await fetch(`${cfg.baseUrl}/gwprocess/v4/api.php`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: form.toString(),
  });

  const data = (await res.json()) as Record<string, any>;
  if (!res.ok || data.status !== 'SUCCESS' || !data.GatewayPageURL) {
    throw new Error(data.failedreason || 'SSLCommerz session initialization failed');
  }

  return {
    GatewayPageURL: String(data.GatewayPageURL),
    sessionkey: String(data.sessionkey || ''),
    mode: cfg.mode,
  };
}

export async function validateSslCommerzPayment(
  valId: string,
  simulatedTranId?: string,
  simulatedAmount?: number
): Promise<SslCommerzValidationResult> {
  const cfg = getSslCommerzConfig();

  if (!cfg.isConfigured) {
    return {
      valid: true,
      status: 'VALID',
      tranId: simulatedTranId || '',
      valId: valId || `VALSIM${Date.now()}`,
      bankTranId: `SSLSIM${Date.now().toString().slice(-8)}`,
      amount: simulatedAmount ?? 0,
      currency: 'BDT',
      rawPayload: {
        simulated: true,
        status: 'VALID',
        val_id: valId,
      },
    };
  }

  const url = new URL(`${cfg.baseUrl}/validator/api/validationserverAPI.php`);
  url.searchParams.set('val_id', valId);
  url.searchParams.set('store_id', cfg.storeId);
  url.searchParams.set('store_passwd', cfg.storePasswd);
  url.searchParams.set('format', 'json');

  const res = await fetch(url.toString(), { method: 'GET' });
  const data = (await res.json()) as Record<string, any>;

  const status = String(data.status || '').toUpperCase();
  const valid = status === 'VALID' || status === 'VALIDATED';

  return {
    valid,
    status,
    tranId: String(data.tran_id || ''),
    valId: String(data.val_id || valId),
    bankTranId: String(data.bank_tran_id || data.val_id || valId),
    amount: Number(data.amount || 0),
    currency: String(data.currency || 'BDT'),
    rawPayload: data,
  };
}
