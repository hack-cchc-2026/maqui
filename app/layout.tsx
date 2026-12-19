import type { Metadata } from 'next'
import '@fontsource-variable/inter'
import '@fontsource-variable/manrope'
import './globals.css'

export const metadata: Metadata = {
  title: 'RDI Facil · Maqui',
  description:
    'Investiga observaciones en obra y prepara requerimientos de información con respaldo documental.',
}
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es-CL">
      <body>{children}</body>
    </html>
  )
}
