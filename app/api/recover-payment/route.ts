import { NextResponse } from 'next/server';
import Stripe from 'stripe';
import { stripe } from '@/lib/stripe';

// Mapping: initial order amount in cents -> automatic recovery target on insufficient_funds
const RECOVERY_MAP: Record<number, { amount: number; displayPrice: string }> = {
  2700: { amount: 1700, displayPrice: 'US$ 17,00' }, // Front $27 -> $17
  1900: { amount: 700, displayPrice: 'US$ 7,00' },   // Back $19 -> $7
};

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { paymentIntentId, customerId, returnUrl } = body;

    if (!paymentIntentId || !customerId) {
      return NextResponse.json(
        { recovered: false, error: 'Missing paymentIntentId or customerId' },
        { status: 400 }
      );
    }

    // 1. Retrieve PaymentIntent with failed payment method details
    const pi = await stripe.paymentIntents.retrieve(paymentIntentId, {
      expand: ['last_payment_error.payment_method'],
    });

    const piCustomerId =
      typeof pi.customer === 'string' ? pi.customer : pi.customer?.id;

    if (piCustomerId !== customerId) {
      return NextResponse.json(
        { recovered: false, error: 'Customer mismatch' },
        { status: 403 }
      );
    }

    // Safety guard: only downgrade once from eligible initial amount ($27 or $19)
    const recoveryTarget = RECOVERY_MAP[pi.amount];
    if (!recoveryTarget) {
      return NextResponse.json(
        { recovered: false, error: 'PaymentIntent not eligible for auto-recovery' },
        { status: 400 }
      );
    }

    const declineCode = pi.last_payment_error?.decline_code;
    if (declineCode !== 'insufficient_funds') {
      return NextResponse.json(
        {
          recovered: false,
          error: pi.last_payment_error?.message || 'Decline reason is not insufficient_funds',
          declineCode: declineCode || null,
        },
        { status: 200 }
      );
    }

    const rawPm = pi.last_payment_error?.payment_method as Stripe.PaymentMethod | string | null | undefined;
    const pmId = typeof rawPm === 'string' ? rawPm : rawPm?.id;
    const walletType =
      typeof rawPm === 'object' && rawPm ? rawPm.card?.wallet?.type : null;

    // Wallet tokens (Apple Pay / Google Pay) are cryptographically bound to the initial biometric prompt
    if (!pmId || walletType) {
      return NextResponse.json(
        {
          recovered: false,
          isWallet: Boolean(walletType),
          error: pi.last_payment_error?.message || 'Fondos insuficientes en la tarjeta.',
          declineCode: 'insufficient_funds',
        },
        { status: 200 }
      );
    }

    // 2. Update same PaymentIntent from $27 -> $17 (or $19 -> $7)
    await stripe.paymentIntents.update(pi.id, {
      amount: recoveryTarget.amount,
      metadata: {
        ...(pi.metadata || {}),
        recovered_from_amount: String(pi.amount),
        recovery_reason: 'insufficient_funds',
        display_price: recoveryTarget.displayPrice,
      },
    });

    // 3. Ensure PaymentMethod is attached if not already, then re-confirm at lower amount
    try {
      if (typeof rawPm === 'object' && rawPm && !rawPm.customer) {
        await stripe.paymentMethods.attach(pmId, { customer: customerId });
      }
    } catch {
      // Already attached or cannot attach separately; confirming on same PI still works
    }

    const confirmed = await stripe.paymentIntents.confirm(pi.id, {
      payment_method: pmId,
      return_url:
        typeof returnUrl === 'string' && returnUrl.startsWith('http')
          ? returnUrl
          : 'https://premioapp.top/lat/2/up1/',
    });

    if (confirmed.status === 'succeeded') {
      console.log(`✅ [Auto-Recovery ${recoveryTarget.displayPrice}] PaymentIntent ${pi.id} approved!`);
      return NextResponse.json({
        recovered: true,
        status: 'succeeded',
        paymentIntentId: confirmed.id,
        amount: confirmed.amount,
        displayPrice: recoveryTarget.displayPrice,
      });
    }

    if (confirmed.status === 'requires_action' && confirmed.client_secret) {
      console.log(`🔐 [Auto-Recovery ${recoveryTarget.displayPrice}] PaymentIntent ${pi.id} requires 3DS action.`);
      return NextResponse.json({
        recovered: true,
        status: 'requires_action',
        clientSecret: confirmed.client_secret,
        paymentIntentId: confirmed.id,
        displayPrice: recoveryTarget.displayPrice,
      });
    }

    return NextResponse.json({
      recovered: false,
      status: confirmed.status,
      error: 'Tu tarjeta no tiene fondos suficientes para completar el pago.',
      declineCode: 'insufficient_funds',
    });
  } catch (err: any) {
    console.warn('❌ [Auto-Recovery] Failed:', err.message);
    return NextResponse.json(
      {
        recovered: false,
        error: err.message || 'Tu tarjeta fue rechazada por fondos insuficientes.',
        declineCode: err.decline_code || err.code || null,
      },
      { status: 200 }
    );
  }
}
