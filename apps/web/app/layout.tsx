import './global.css';

export const metadata = {
  title: 'PortfolioGPT',
  description:
    'Conversational analysis of your mutual fund portfolio — numbers computed, not generated.',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="bg-zinc-950 text-zinc-100 antialiased">{children}</body>
    </html>
  );
}
