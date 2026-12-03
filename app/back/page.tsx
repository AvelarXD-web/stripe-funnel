import CheckoutWrapper from '@/components/CheckoutWrapper';

export const metadata = {
  title: 'Pago Seguro | US$ 19,00',
  description: 'Descuento exclusivo - Pago rápido y seguro protegido por Stripe.',
};

export default function BackRedirectCheckoutPage() {
  return (
    <main className="flex-1">
      <CheckoutWrapper offerType="back-redirect" />
    </main>
  );
}
