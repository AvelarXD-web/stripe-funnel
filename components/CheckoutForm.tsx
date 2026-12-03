'use client';

import React, { useState } from 'react';
import {
  PaymentElement,
  ExpressCheckoutElement,
  useStripe,
  useElements,
} from '@stripe/react-stripe-js';
import { AlertCircle, Loader2, Lock } from 'lucide-react';
import { FUNNEL_CONFIG, CurrencyConfig } from '@/lib/funnel-config';

interface CheckoutFormProps {
  currencyConfig: CurrencyConfig;
  offerType?: 'frontend' | 'back-redirect';
}

export default function CheckoutForm({
  currencyConfig,
  offerType = 'frontend',
}: CheckoutFormProps) {
  const isBackRedirect = offerType === 'back-redirect';
  const activeOfferConfig = isBackRedirect ? FUNNEL_CONFIG.backRedirect : FUNNEL_CONFIG.frontend;
  const activeOfferPricing = isBackRedirect ? currencyConfig.backRedirect : currencyConfig.frontend;
  const stripe = useStripe();
  const elements = useElements();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [expressAvailable, setExpressAvailable] = useState(false);
  const [activeSession, setActiveSession] = useState<{
    clientSecret: string;
    customerId: string;
    email: string;
    name: string;
    phone: string;
    currency: string;
  } | null>(null);

  // Silent phone extractor (reads from URL params or storage without ever rendering visibly)
  const getSilentPhone = (walletPhone?: string | null): string => {
    const normalize = (val?: string | null) => {
      if (!val || typeof val !== 'string') return '';
      const cleaned = val.trim().replace(/[^\d+]/g, '');
      return cleaned.replace(/\D/g, '').length >= 7 ? cleaned.slice(0, 20) : '';
    };

    const fromWallet = normalize(walletPhone);
    if (fromWallet) return fromWallet;

    if (typeof window === 'undefined') return '';
    try {
      const params = new URLSearchParams(window.location.search);
      const urlKeys = ['phone', 'whatsapp', 'tel', 'celular', 'numero', 'num'];
      for (const k of urlKeys) {
        const candidate = normalize(params.get(k));
        if (candidate) {
          sessionStorage.setItem('funnel_silent_phone', candidate);
          return candidate;
        }
      }
      return normalize(sessionStorage.getItem('funnel_silent_phone'));
    } catch {
      return '';
    }
  };

  // Localized Spanish error messages to avoid English declines and guide valid retries
  const formatDeclineErrorMessage = (err: any, hasWallet: boolean): string => {
    const code = err?.decline_code || err?.payment_intent?.last_payment_error?.decline_code || '';
    const msg = (err?.message || '').toLowerCase();

    if (code === 'insufficient_funds' || msg.includes('insufficient')) {
      return 'Tu tarjeta fue rechazada por fondos insuficientes. Intenta con otra tarjeta o método de pago.';
    }
    if (code === 'incorrect_cvc' || msg.includes('security code')) {
      return 'El código de seguridad (CVC) es incorrecto. Verifícalo e intenta nuevamente.';
    }
    if (code === 'expired_card' || msg.includes('expired')) {
      return 'Tu tarjeta está vencida. Por favor usa otra tarjeta vigente.';
    }
    if (code === 'incorrect_number' || msg.includes('card number is incorrect')) {
      return 'El número de tarjeta es incorrecto. Revísalo e intenta de nuevo.';
    }
    if (code === 'do_not_honor' || code === 'generic_decline' || msg.includes('declined')) {
      return hasWallet
        ? 'Tu banco o tarjeta no autorizó este cargo. Prueba pagando arriba con Apple Pay / Google Pay o usa otra tarjeta.'
        : 'Tu banco no autorizó este cargo. Verifica con tu banco o intenta con otra tarjeta.';
    }
    return err?.message || 'Error al procesar el pago. Por favor verifica tus datos.';
  };

  // Shared helper to create or reuse a PaymentIntent + Stripe Customer with full identity signals
  const ensurePaymentSession = async ({
    customerEmail,
    customerName,
    customerPhone,
  }: {
    customerEmail: string;
    customerName: string;
    customerPhone: string;
  }) => {
    let clientSecret =
      activeSession &&
      activeSession.email === customerEmail &&
      activeSession.name === customerName &&
      activeSession.phone === customerPhone &&
      activeSession.currency === currencyConfig.code
        ? activeSession.clientSecret
        : null;
    let customerId =
      activeSession &&
      activeSession.email === customerEmail &&
      activeSession.name === customerName &&
      activeSession.phone === customerPhone &&
      activeSession.currency === currencyConfig.code
        ? activeSession.customerId
        : null;

    if (!clientSecret || !customerId) {
      const res = await fetch('/api/create-payment-intent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: customerEmail,
          name: customerName,
          phone: customerPhone || undefined,
          currency: currencyConfig.code,
          offerType,
          tracking: getTrackingParams(),
        }),
      });

      const data = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.error || 'No se pudo iniciar el pedido.');
      }

      clientSecret = data.clientSecret;
      customerId = data.customerId;
      if (clientSecret && customerId) {
        setActiveSession({
          clientSecret,
          customerId,
          email: customerEmail,
          name: customerName,
          phone: customerPhone,
          currency: currencyConfig.code,
        });
      }
    }

    if (!clientSecret || !customerId) {
      throw new Error('No se pudo inicializar la sesión de pago.');
    }

    if (typeof window !== 'undefined') {
      localStorage.setItem('funnel_customer_id', customerId);
      localStorage.setItem('funnel_customer_email', customerEmail);
      localStorage.setItem('funnel_customer_name', customerName);
      localStorage.setItem('funnel_currency', currencyConfig.code);
      localStorage.setItem(
        'funnel_orders',
        JSON.stringify([`${activeOfferConfig.name} (${activeOfferPricing.displayPrice})`])
      );
    }

    return { clientSecret, customerId };
  };

  // Helper to extract UTMs and tracking parameters for UTMify
  const getTrackingParams = () => {
    if (typeof window === 'undefined') return {};
    const params = new URLSearchParams(window.location.search);
    const tracking: Record<string, string> = {};

    const standardKeys = [
      'utm_source',
      'utm_medium',
      'utm_campaign',
      'utm_content',
      'utm_term',
      'src',
      'sck',
      'sck1',
      'sck2',
      'sck3',
      'sck4',
      'sck5',
      'fbclid',
      'gclid',
      'ttclid',
    ];

    standardKeys.forEach((key) => {
      const val = params.get(key) || localStorage.getItem(key);
      if (val) tracking[key] = val;
    });

    params.forEach((value, key) => {
      if (key.startsWith('utm_') && !tracking[key]) {
        tracking[key] = value;
      }
    });

    const getCookie = (cname: string) => {
      const match = document.cookie.match(new RegExp('(^| )' + cname + '=([^;]+)'));
      return match ? decodeURIComponent(match[2]) : null;
    };
    const fbp = getCookie('_fbp');
    const fbc = getCookie('_fbc');
    if (fbp) tracking['_fbp'] = fbp;
    if (fbc) tracking['_fbc'] = fbc;

    return tracking;
  };

  // Helper to generate redirect URL with customer_id and keep all UTMs
  const getUpsellRedirectUrl = (customerId: string) => {
    const rawUrl = FUNNEL_CONFIG.urls.upsell1;
    const baseOrigin =
      typeof window !== 'undefined'
        ? window.location.origin
        : 'https://funnel-checkout-27-whats-psi.vercel.app';

    try {
      const target = rawUrl.startsWith('http')
        ? new URL(rawUrl)
        : new URL(rawUrl, baseOrigin);

      if (typeof window !== 'undefined') {
        const currentParams = new URLSearchParams(window.location.search);
        currentParams.forEach((value, key) => {
          target.searchParams.set(key, value);
        });
      }

      target.searchParams.set('customer_id', customerId);
      target.searchParams.set('currency', currencyConfig.code);
      return target.toString();
    } catch {
      return `${rawUrl}?customer_id=${customerId}&currency=${currencyConfig.code}`;
    }
  };

  // 1-Click Express Checkout Handler (Apple Pay, Google Pay)
  const handleExpressConfirm = async (event: any) => {
    if (!stripe || !elements) return;

    setIsLoading(true);
    setErrorMessage(null);

    const { error: submitError } = await elements.submit();
    if (submitError) {
      if (event?.paymentFailed) {
        event.paymentFailed({ message: submitError.message });
      }
      setErrorMessage(submitError.message || 'Error en la validación.');
      setIsLoading(false);
      return;
    }

    try {
      const billingDetails = event.billingDetails || {};
      const customerEmail = (billingDetails.email || event.payerEmail || email || '').trim().toLowerCase();
      const customerName = (billingDetails.name || event.payerName || name || '').trim() || (customerEmail ? customerEmail.split('@')[0] : '');
      const customerPhone = getSilentPhone(billingDetails.phone || event.payerPhone);

      if (!customerEmail || !customerEmail.includes('@')) {
        const msg = 'Por favor proporciona un correo electrónico válido para recibir tu acceso.';
        if (event?.paymentFailed) {
          event.paymentFailed({ message: msg });
        }
        setErrorMessage(msg);
        setIsLoading(false);
        return;
      }

      const { clientSecret, customerId } = await ensurePaymentSession({
        customerEmail,
        customerName,
        customerPhone,
      });

      const { error: confirmError } = await stripe.confirmPayment({
        elements,
        clientSecret,
        confirmParams: {
          return_url: getUpsellRedirectUrl(customerId),
          receipt_email: customerEmail,
          payment_method_data: {
            billing_details: {
              name: customerName,
              email: customerEmail,
              ...(customerPhone ? { phone: customerPhone } : {}),
            },
          },
        },
      });

      if (confirmError) {
        const friendlyMsg = formatDeclineErrorMessage(confirmError, expressAvailable);
        if (event?.paymentFailed) {
          event.paymentFailed({ message: friendlyMsg });
        }
        setErrorMessage(friendlyMsg);
        setIsLoading(false);
      }
    } catch (err: any) {
      console.error(err);
      if (event?.paymentFailed) {
        event.paymentFailed({ message: err.message });
      }
      setErrorMessage(err.message || 'Ocurrió un error inesperado al procesar el pago rápido.');
      setIsLoading(false);
    }
  };

  // Standard Form Submit Handler (Credit/Debit Card)
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!stripe || !elements) return;

    const trimmedName = name.trim();
    const trimmedEmail = email.trim().toLowerCase();

    if (!trimmedName || trimmedName.length < 2) {
      setErrorMessage('Por favor, ingresa tu nombre completo.');
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!trimmedEmail || !emailRegex.test(trimmedEmail)) {
      setErrorMessage('Por favor, ingresa un correo electrónico válido.');
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);

    // 1. Trigger form validation in Stripe Elements (Validates Card)
    const { error: submitError } = await elements.submit();
    if (submitError) {
      setErrorMessage(submitError.message || 'Por favor, verifica los datos de pago.');
      setIsLoading(false);
      return;
    }

    try {
      const customerPhone = getSilentPhone();
      const { clientSecret, customerId } = await ensurePaymentSession({
        customerEmail: trimmedEmail,
        customerName: trimmedName,
        customerPhone,
      });

      const { error: confirmError } = await stripe.confirmPayment({
        elements,
        clientSecret,
        confirmParams: {
          return_url: getUpsellRedirectUrl(customerId),
          receipt_email: trimmedEmail,
          payment_method_data: {
            billing_details: {
              name: trimmedName,
              email: trimmedEmail,
              ...(customerPhone ? { phone: customerPhone } : {}),
            },
          },
        },
      });

      if (confirmError) {
        const declineCode =
          confirmError.decline_code ||
          (confirmError as any).payment_intent?.last_payment_error?.decline_code;
        const msgLower = (confirmError.message || '').toLowerCase();
        const isInsufficientFunds =
          declineCode === 'insufficient_funds' ||
          msgLower.includes('insufficient') ||
          msgLower.includes('fondos insuficientes') ||
          msgLower.includes('saldo insuficiente');

        if (isInsufficientFunds) {
          try {
            const paymentIntentId = clientSecret.split('_secret_')[0];
            const redirectUrl = getUpsellRedirectUrl(customerId);
            const recRes = await fetch('/api/recover-payment', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                paymentIntentId,
                customerId,
                returnUrl: redirectUrl,
              }),
            });
            const recData = await recRes.json();
            const recoveredLabel = recData.displayPrice || (isBackRedirect ? 'US$ 7,00' : 'US$ 17,00');

            if (recData.recovered && recData.status === 'succeeded') {
              if (typeof window !== 'undefined') {
                localStorage.setItem(
                  'funnel_orders',
                  JSON.stringify([`${activeOfferConfig.name} (${recoveredLabel})`])
                );
              }
              window.location.href = redirectUrl;
              return;
            }

            if (recData.recovered && recData.status === 'requires_action' && recData.clientSecret) {
              const { error: nextErr, paymentIntent: nextPi } = await stripe.handleNextAction({
                clientSecret: recData.clientSecret,
              });
              if (!nextErr && nextPi?.status === 'succeeded') {
                if (typeof window !== 'undefined') {
                  localStorage.setItem(
                    'funnel_orders',
                    JSON.stringify([`${activeOfferConfig.name} (${recoveredLabel})`])
                  );
                }
                window.location.href = redirectUrl;
                return;
              }
              setActiveSession(null);
              setErrorMessage(
                nextErr?.message || confirmError.message || 'Fondos insuficientes en la tarjeta.'
              );
              setIsLoading(false);
              return;
            }

            // Se a tentativa automática também falhar, limpa a sessão para novo cartão tentar o valor original
            setActiveSession(null);
            setErrorMessage(
              recData.error ||
                confirmError.message ||
                'Tu tarjeta fue rechazada por fondos insuficientes.'
            );
            setIsLoading(false);
            return;
          } catch (recErr) {
            console.warn('Recovery attempt error:', recErr);
          }
        }

        setErrorMessage(formatDeclineErrorMessage(confirmError, expressAvailable));
        setIsLoading(false);
      }
    } catch (err: any) {
      console.error(err);
      setErrorMessage(err.message || 'Ocurrió un error inesperado. Por favor, intenta de nuevo.');
      setIsLoading(false);
    }
  };

  return (
    <div className="w-full">
      {errorMessage && (
        <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-md flex items-start space-x-2 text-red-700 text-xs">
          <AlertCircle className="w-4 h-4 flex-shrink-0 text-red-500 mt-0.5" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Express Checkout Element: Apple Pay, Google Pay */}
      <div className="w-full">
        <ExpressCheckoutElement
          onConfirm={handleExpressConfirm}
          onReady={({ availablePaymentMethods }) => {
            if (
              availablePaymentMethods &&
              (availablePaymentMethods.applePay ||
                availablePaymentMethods.googlePay)
            ) {
              setExpressAvailable(true);
            }
          }}
          options={{
            buttonHeight: 46,
            buttonTheme: {
              applePay: 'black',
              googlePay: 'black',
            },
            paymentMethods: {
              applePay: 'auto',
              googlePay: 'auto',
              link: 'never',
            },
            emailRequired: true,
            billingAddressRequired: true,
            business: {
              name: 'La Verdad Acesso',
            },
            lineItems: [
              {
                name: 'La Verdad Acesso',
                amount: activeOfferPricing.price,
              },
            ],
          }}
        />
      </div>

      {/* Divider with Spanish "O" */}
      {expressAvailable && (
        <div className="relative flex items-center justify-center my-4">
          <div className="border-t border-[#e0e6eb] w-full" />
          <span className="bg-white px-3 text-[12px] font-medium text-slate-400 uppercase tracking-wider">
            O
          </span>
          <div className="border-t border-[#e0e6eb] w-full" />
        </div>
      )}

      {/* Main Form: Name, Email, Payment Element Accordion, and Blue Pay Button */}
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block text-[13px] font-medium text-[#425466] mb-1.5">
            Nombre completo <span className="text-[#8792a2] font-normal">(como figura en la tarjeta)</span>
          </label>
          <input
            type="text"
            name="name"
            autoComplete="name"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ej: Carlos Mendoza"
            className="w-full px-3.5 py-3 text-[16px] text-[#30313d] bg-white border border-[#e0e6eb] rounded-[6px] shadow-[0px_1px_1px_rgba(0,0,0,0.03),0px_3px_6px_rgba(0,0,0,0.02)] focus:outline-none focus:border-[#0066eb] focus:ring-1 focus:ring-[#0066eb] transition-colors placeholder:text-[#a3acb9]"
          />
        </div>

        <div>
          <label className="block text-[13px] font-medium text-[#425466] mb-1.5">
            Correo electrónico
          </label>
          <input
            type="email"
            name="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="tu@correo.com"
            className="w-full px-3.5 py-3 text-[16px] text-[#30313d] bg-white border border-[#e0e6eb] rounded-[6px] shadow-[0px_1px_1px_rgba(0,0,0,0.03),0px_3px_6px_rgba(0,0,0,0.02)] focus:outline-none focus:border-[#0066eb] focus:ring-1 focus:ring-[#0066eb] transition-colors placeholder:text-[#a3acb9]"
          />
        </div>

        <div className="pt-1">
          <label className="block text-[14px] font-semibold text-[#1a1f36] mb-2">
            Forma de pago
          </label>
          <PaymentElement
            id="payment-element"
            options={{
              layout: {
                type: 'accordion',
                defaultCollapsed: false,
                radios: true,
                spacedAccordionItems: false,
              },
              wallets: {
                applePay: 'auto',
                googlePay: 'auto',
              },
              terms: {
                card: 'never',
                applePay: 'never',
                googlePay: 'never',
              },
              fields: {
                billingDetails: {
                  name: 'never',
                  email: 'never',
                },
              },
            }}
          />
        </div>

        <button
          type="submit"
          disabled={isLoading || !stripe || !elements}
          className="w-full mt-5 py-3 px-4 bg-[#0066eb] hover:bg-[#0052cc] active:bg-[#0047b3] disabled:bg-[#0066eb]/60 text-white font-semibold text-base rounded-[6px] shadow-sm transition-colors flex items-center justify-center cursor-pointer select-none"
        >
          {isLoading ? (
            <div className="flex items-center space-x-2">
              <Loader2 className="w-5 h-5 animate-spin text-white" />
              <span>Procesando...</span>
            </div>
          ) : (
            <span>Pagar</span>
          )}
        </button>

        {/* High-Trust Subtle Security Badges */}
        <div className="pt-3.5 pb-1 flex flex-col items-center justify-center space-y-1 text-center">
          <div className="flex items-center justify-center space-x-1.5 text-xs text-slate-600 font-medium">
            <Lock className="w-3.5 h-3.5 text-emerald-600 flex-shrink-0" />
            <span>Pago seguro con encriptación SSL de 256 bits</span>
          </div>
          <div className="flex items-center justify-center space-x-2.5 text-[11px] text-slate-400">
            <span>• Acceso inmediato</span>
            <span>• Confidencialidad garantizada</span>
            <span>• Cumple PCI-DSS</span>
          </div>
        </div>
      </form>
    </div>
  );
}
