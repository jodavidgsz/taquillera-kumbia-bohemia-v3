import type { Metadata } from 'next';
import Link from 'next/link';
import './globals.css';

export const metadata: Metadata = {
  title: 'KUMBIA BOHEMIA VOL. 3 · POETAS RENACIDXS',
  description:
    'Fiesta de cumbia + velada de poesía · 5 de diciembre, Clorofila Taller (Bello, Antioquia). Preventa 10K sin comisiones.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@400;700;900&family=Space+Mono:wght@400;700&family=UnifrakturMaguntia&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>
        <nav className="navbar">
          <Link href="/" className="navbar-logo">
            POETAS <span>RENACIDXS</span>
          </Link>
          <div className="nav-links">
            <Link href="/" className="nav-link">
              Cartelera
            </Link>
            <Link href="/e/5-diciembre" className="nav-link nav-link--gold">
              Kumbia Bohemia
            </Link>
            <a
              href="https://poetasrenacidos.com/"
              target="_blank"
              rel="noreferrer"
              className="nav-link"
            >
              Web Oficial
            </a>
          </div>
        </nav>
        <main className="page-shell">{children}</main>
        <footer className="site-footer">
          <div className="site-footer__inner">
            <span className="label">POETAS RENACIDXS · VALLE DE ABURRÁ · 0% COMISIÓN</span>
            <div className="site-footer__staff">
              <Link href="/puerta" className="label">
                [ PUERTA ]
              </Link>
              <Link href="/admin" className="label" style={{ color: 'var(--red)' }}>
                [ ADMIN ]
              </Link>
            </div>
          </div>
        </footer>
      </body>
    </html>
  );
}
