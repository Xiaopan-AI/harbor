import { ImageResponse } from 'next/og';

// Default social preview for every page. Rendered once at build time; it needs no settings.
export const alt = 'harbr.one: S3-compatible backup storage, encrypted at rest';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default function Image() {
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: 80, background: '#F5F5F1', color: '#10161C', fontFamily: 'sans-serif' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 20, fontSize: 40, fontWeight: 600 }}>
          <svg width="56" height="56" viewBox="0 0 22 22" fill="none" stroke="#F5B301" strokeWidth="2"><path d="M3 4v14h16V4" /><path d="M8 11h6" /></svg>
          harbr.one
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
          <div style={{ fontSize: 76, fontWeight: 600, letterSpacing: -2, lineHeight: 1.05 }}>A quiet place for your backups.</div>
          <div style={{ fontSize: 34, color: '#4A5359' }}>Simple backup storage for Coolify, Dokploy and more. Set it up once and forget it.</div>
        </div>
        <div style={{ display: 'flex', height: 14, width: 240, background: '#F5B301', borderRadius: 7 }} />
      </div>
    ),
    size,
  );
}
