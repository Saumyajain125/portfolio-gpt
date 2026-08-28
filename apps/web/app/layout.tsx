import './global.css';

export const metadata = {
  title: 'PortfolioGPT',
  description:
    'Conversational analysis of your mutual fund portfolio — numbers computed, not generated.',
};

export const viewport = {
  themeColor: '#0d0e11',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="font-sans">{children}</body>
    </html>
  );
}
