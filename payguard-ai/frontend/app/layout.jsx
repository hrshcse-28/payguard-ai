import './globals.css';
import { AuthProvider } from '@/components/auth-provider';

export const metadata = {
  title: 'PayGuard AI',
  description: "Don't trust the claim. Verify the payment.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
