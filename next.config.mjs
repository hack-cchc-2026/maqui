const nextConfig = {
  poweredByHeader: false,
  devIndicators: false,
  outputFileTracingIncludes: { '/api/work': ['./skills/rdi-obra/SKILL.md', './scripts/semantic.py'] },
  serverExternalPackages: [
    'pdfjs-dist',
    '@napi-rs/canvas',
    'pdf-lib',
    '@pdf-lib/fontkit',
    '@electric-sql/pglite',
    'postgres',
    '@supabase/supabase-js',
    '@openai/agents',
    'openai',
  ],
  agentRules: false,
  experimental: { cpus: 3, agentUpgrade: false },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
      },
    ]
  },
}
export default nextConfig
