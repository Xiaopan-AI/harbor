'use client';
import { useEffect, useRef, useState } from 'react';
import { listFolderAction, type FolderListing } from './actions';
import { DeleteBucket } from './forms';
import type { BucketUsage } from '@/db/schema';
import { formatBytes } from '@/lib/quota';

const SHOWN = 8; // rows before "Show N more"
const Chevron = ({ open }: { open: boolean }) => (
  <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8"
    style={{ flex: 'none', transform: open ? 'rotate(90deg)' : undefined }}><path d="M4 1.5L8.5 6L4 10.5" /></svg>
);
const Folder = () => (
  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="var(--tint)" stroke="var(--link)" strokeWidth="1.2" style={{ flex: 'none' }}><path d="M1.5 3.5h4.5l1.5 2h7v7.5h-13z" /></svg>
);
const File = () => (
  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="#fff" stroke="var(--muted)" strokeWidth="1.2" style={{ flex: 'none' }}><path d="M3.5 1.5h6l3 3v10h-9z" /><path d="M9.5 1.5v3h3" /></svg>
);
const plural = (n: number, word: string) => `${n.toLocaleString('en')} ${word}${n === 1 ? '' : 's'}`;
const utc = (iso: string) => iso.slice(0, 16).replace('T', ' ');

/** A row of the Overview's bucket table. Clicking the name opens the bucket under it, one folder at a time. */
export function BucketRow({ bucket }: { bucket: BucketUsage }) {
  const [path, setPath] = useState<string[] | null>(null); // null: closed
  const [listing, setListing] = useState<FolderListing | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const latest = useRef(0); // only the last click's answer is shown
  const here = useRef<HTMLSpanElement>(null);
  const moved = useRef(false);
  useEffect(() => { if (moved.current && !busy) { moved.current = false; here.current?.focus(); } }, [busy]);

  const open = async (next: string[], label: string, fromInside = true) => {
    const mine = ++latest.current;
    setBusy(label);
    const result = await listFolderAction(bucket.name, next.join('/')).catch(() => ({ error: 'This folder could not be opened. Try again in a minute.' }));
    if (mine !== latest.current) return;
    moved.current = fromInside; // the clicked button is gone; keep keyboard focus at the current folder
    setPath(next); setListing(result); setAll(false); setBusy(null);
  };
  const close = () => { latest.current++; setPath(null); setListing(null); setBusy(null); };
  const opened = path !== null || busy !== null;
  const crumbs = [bucket.name, ...(path ?? [])];
  const entries = listing && 'entries' in listing ? listing.entries : null;
  const shown = entries && (all ? entries : entries.slice(0, SHOWN));
  const summary = (() => {
    if (!entries || !listing || 'error' in listing) return '';
    const total = listing.total, folders = entries.filter((e) => e.dir).length, files = entries.length - folders;
    if (total > entries.length) return `First ${entries.length.toLocaleString('en')} of ${total.toLocaleString('en')} entries`;
    return [folders && plural(folders, 'folder'), files && plural(files, 'file')].filter(Boolean).join(', ') || 'Empty';
  })();

  return (
    <>
      <tr>
        <th scope="row" className="mono" style={{ fontWeight: 500, fontSize: 14, paddingBlock: 0 }}>
          <button type="button" className="explore" aria-expanded={opened} onClick={() => (opened ? close() : open([], bucket.name, false))}>
            <Chevron open={opened} />{bucket.name}
          </button>
        </th>
        <td className="num">{bucket.objects.toLocaleString('en')}</td>
        <td className="num">{formatBytes(bucket.bytes)}</td>
        <td className="num"><DeleteBucket name={bucket.name} /></td>
      </tr>
      {opened && (
        <tr className="explorer">
          <td colSpan={4}>
            <div className="row between" style={{ gap: '0 16px', minHeight: 48 }}>
              <nav aria-label={`Folder path in ${bucket.name}`} className="crumbs mono">
                {crumbs.map((label, i) => i < crumbs.length - 1 ? (
                  <span key={i} className="row" style={{ gap: 8 }}>
                    <button type="button" className="explore" onClick={() => open(crumbs.slice(1, i + 1), label)}>{label}</button>
                    <span aria-hidden="true" className="muted">/</span>
                  </span>
                ) : <span key={i} ref={here} tabIndex={-1} aria-current="location" style={{ fontWeight: 500 }}>{label}</span>)}
              </nav>
              <span role="status" className="small muted">{busy ? `Opening ${busy}…` : summary}</span>
            </div>
            {listing && 'error' in listing && <p className="error" role="alert">{listing.error}</p>}
            {entries && !entries.length && <p className="panel muted">This folder is empty.</p>}
            {shown && shown.length > 0 && (
              <div className="table-wrap">
                <table>
                  <thead><tr><th scope="col">Name</th><th scope="col" className="num">Size</th><th scope="col" className="num wide">Modified (UTC)</th></tr></thead>
                  <tbody>
                    {shown.map((e) => (
                      <tr key={e.name}>
                        <th scope="row" className="mono" style={{ fontWeight: 400, paddingBlock: 0 }}>
                          {e.dir ? (
                            <button type="button" className="explore" onClick={() => open([...(path ?? []), e.name], e.name)}><Folder />{e.name}</button>
                          ) : (
                            <span className="entry"><File /><span>{e.name}<span className="when small muted">{utc(e.modified)} UTC</span></span></span>
                          )}
                        </th>
                        <td className="num">{e.size === null ? '—' : formatBytes(e.size)}</td>
                        <td className="num muted wide">{e.dir ? '' : utc(e.modified)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {entries && entries.length > shown.length && (
                  <button type="button" className="more" onClick={() => setAll(true)}>Show {(entries.length - shown.length).toLocaleString('en')} more</button>
                )}
              </div>
            )}
          </td>
        </tr>
      )}
    </>
  );
}
