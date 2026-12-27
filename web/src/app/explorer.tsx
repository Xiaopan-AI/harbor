'use client';
import { useEffect, useRef, useState } from 'react';
import { deleteForeverAction, listFolderAction, listTrashAction, restoreAction, type FolderListing } from './actions';
import { DeleteBucket, EmptyTrash } from './forms';
import type { BucketUsage } from '@/db/schema';
import { formatBytes } from '@/lib/quota';

// A deletion folder of the trash is named by when it was made: 20261225T120000123Z-abcd.
const deletedAt = (name: string) => {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})/.exec(name);
  return m ? `Deleted ${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]} UTC` : name;
};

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

/**
 * A row of the Overview's bucket table. Clicking the name opens the bucket under it, one folder at a
 * time. With `trash`, the row is the account's trash instead: its top folders are deletions, and
 * every entry can be restored or deleted for good.
 */
export function BucketRow({ bucket, trash = false }: { bucket: BucketUsage; trash?: boolean }) {
  const [path, setPath] = useState<string[] | null>(null); // null: closed
  const [listing, setListing] = useState<FolderListing | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null); // the entry whose "Delete forever" was clicked once
  const [note, setNote] = useState<{ error?: string; text?: string } | null>(null);
  const latest = useRef(0); // only the last click's answer is shown
  const here = useRef<HTMLSpanElement>(null);
  const moved = useRef(false);
  useEffect(() => { if (moved.current && !busy) { moved.current = false; here.current?.focus(); } }, [busy]);

  const open = async (next: string[], label: string, fromInside = true) => {
    const mine = ++latest.current;
    setBusy(label);
    const result = await (trash ? listTrashAction(next.join('/')) : listFolderAction(bucket.name, next.join('/')))
      .catch(() => ({ error: 'This folder could not be opened. Try again in a minute.' }));
    if (mine !== latest.current) return;
    moved.current = fromInside; // the clicked button is gone; keep keyboard focus at the current folder
    setPath(next); setListing(result); setAll(false); setBusy(null); setConfirming(null);
  };
  const act = async (name: string, dir: boolean, restore: boolean) => {
    const at = [...(path ?? []), name].join('/');
    setBusy(restore ? `Restoring ${name}` : `Deleting ${name}`); setConfirming(null);
    const result = await (restore ? restoreAction(at, dir) : deleteForeverAction(at, dir)).catch(() => ({ error: 'That did not work. Try again in a minute.', left: undefined }));
    setNote(result.error ? { error: result.error }
      : { text: restore ? (result.left ? `${plural(result.left, 'file')} kept in the trash: a file with the same name exists again.` : `${name} restored.`) : `${name} deleted for good.` });
    await open(path ?? [], bucket.name);
  };
  const label = (name: string, depth: number) => (trash && depth === 0 ? deletedAt(name) : name);
  const close = () => { latest.current++; setPath(null); setListing(null); setBusy(null); };
  const opened = path !== null || busy !== null;
  const crumbs = [bucket.name, ...(path ?? [])]; // raw folder names; shown through label()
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
        <td className="num">{trash ? <span className="small muted">kept 30 days</span> : bucket.objects.toLocaleString('en')}</td>
        <td className="num">{formatBytes(bucket.bytes)}</td>
        <td className="num">{trash ? <EmptyTrash /> : <DeleteBucket name={bucket.name} />}</td>
      </tr>
      {opened && (
        <tr className="explorer">
          <td colSpan={4}>
            <div className="row between" style={{ gap: '0 16px', minHeight: 48 }}>
              <nav aria-label={`Folder path in ${bucket.name}`} className="crumbs mono">
                {crumbs.map((name, i) => { const shown = i ? label(name, i - 1) : name; return i < crumbs.length - 1 ? (
                  <span key={i} className="row" style={{ gap: 8 }}>
                    <button type="button" className="explore" onClick={() => open(crumbs.slice(1, i + 1), shown)}>{shown}</button>
                    <span aria-hidden="true" className="muted">/</span>
                  </span>
                ) : <span key={i} ref={here} tabIndex={-1} aria-current="location" style={{ fontWeight: 500 }}>{shown}</span>; })}
              </nav>
              <span role="status" className="small muted">{busy ? `Opening ${busy}…` : summary}</span>
            </div>
            {listing && 'error' in listing && <p className="error" role="alert">{listing.error}</p>}
            {note?.error && <p className="error" role="alert">{note.error}</p>}
            {note?.text && <p className="small muted" role="status">{note.text}</p>}
            {entries && !entries.length && <p className="panel muted">This folder is empty.</p>}
            {shown && shown.length > 0 && (
              <div className="table-wrap">
                <table className={trash ? 'trash' : undefined}>
                  <thead><tr><th scope="col">Name</th><th scope="col" className="num">Size</th><th scope="col" className="num wide">Modified (UTC)</th>
                    {trash && <th scope="col"><span className="small" style={{ visibility: 'hidden' }}>Actions</span></th>}</tr></thead>
                  <tbody>
                    {shown.map((e) => (
                      <tr key={e.name}>
                        <th scope="row" className="mono" style={{ fontWeight: 400, paddingBlock: 0 }}>
                          {e.dir ? (
                            <button type="button" className="explore" onClick={() => open([...(path ?? []), e.name], label(e.name, path?.length ?? 0))}><Folder />{label(e.name, path?.length ?? 0)}</button>
                          ) : (
                            <span className="entry"><File /><span>{e.name}<span className="when small muted">{utc(e.modified)} UTC</span></span></span>
                          )}
                        </th>
                        <td className="num">{formatBytes(e.size)}</td>
                        <td className="num muted wide">{utc(e.modified)}</td>
                        {trash && (
                          <td className="num" style={{ whiteSpace: 'nowrap' }}>
                            <button type="button" className="linkish" disabled={!!busy} onClick={() => act(e.name, e.dir, true)}
                              aria-label={`Restore ${label(e.name, path?.length ?? 0)}`}>Restore</button>{' · '}
                            <button type="button" className="linkish" disabled={!!busy}
                              onClick={() => (confirming === e.name ? act(e.name, e.dir, false) : setConfirming(e.name))}
                              aria-label={`${confirming === e.name ? 'Confirm: delete' : 'Delete'} ${label(e.name, path?.length ?? 0)} forever`}>
                              {confirming === e.name ? 'Confirm delete' : 'Delete forever'}
                            </button>
                          </td>
                        )}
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
