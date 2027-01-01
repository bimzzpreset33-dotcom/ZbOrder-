import './globals.css';
import { Toaster } from '../components/ui';

export const metadata = {
  title: 'ZbPay by Bimz Studio — One Payment Platform. Unlimited Possibilities.',
  description: 'ZbPay by Bimz Studio: payment gateway QRIS BuatQris, API production & sandbox, dashboard merchant, webhook HMAC, ledger dan panel admin.',
};

export default function RootLayout({ children }) {
  return (
    <html lang="id">
      <body>
        <div className="bg-orbs" aria-hidden="true">
          <div className="orb orb-a" />
          <div className="orb orb-b" />
          <div className="orb orb-c" />
        </div>
        {children}
        <Toaster />
      </body>
    </html>
  );
}
