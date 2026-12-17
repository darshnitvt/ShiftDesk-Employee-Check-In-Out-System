// Employee documents: which ones are asked for, and where the files are kept.
// A file is encrypted with the app's secret key before it is stored, so the storage bucket alone does not reveal it.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR, IS_SERVERLESS, encryptBuffer, decryptBuffer } from './db.js';
import { supa, useSupabase, storageBucket } from './backup.js';

/** `multiple`: more than one can be kept; otherwise a new upload replaces the old one. `expires`: ask for an expiry date. */
export const DOCUMENT_TYPES = [
  { key: 'photo_id', label: 'Photo ID', hint: "Driver's licence, state ID or passport", required: true, expires: true },
  { key: 'work_auth', label: 'Work authorization (Form I-9)', hint: 'The completed I-9 form', required: true, expires: true },
  { key: 'tax_form', label: 'Tax form (Form W-4)', hint: 'The signed W-4 form', required: true },
  { key: 'contract', label: 'Signed employment agreement', hint: 'All pages, signed', required: true },
  { key: 'certificate', label: 'Certificate or licence', hint: 'Food handler card, first aid, security licence', multiple: true, expires: true },
  { key: 'other', label: 'Other document', hint: 'Anything else your manager asked for', multiple: true },
];
/** 3 MB: in base64 this stays below the 4.5 MB request limit of a Vercel Function. */
export const MAX_DOCUMENT_BYTES = 3_000_000;
export const MAX_DOCUMENTS = 20;

/** The file's real type, from its first bytes (never from its name), or null when it is not an accepted one. */
export function sniffType(buf) {
  if (buf.length < 8) return null;
  if (buf.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  return null;
}

const PATH_RE = /^documents\/\d+\/[a-f0-9-]{36}\.bin$/;
const localPath = (p) => path.join(DATA_DIR, ...p.split('/'));
const check = (p) => { if (!PATH_RE.test(p)) throw new Error('Invalid document path'); };

/** Encrypts and stores a file. Returns the path to keep in staff_documents.file_path. */
export async function saveDocument(staffId, buf) {
  const p = `documents/${Number(staffId)}/${crypto.randomUUID()}.bin`;
  const data = encryptBuffer(buf);
  if (useSupabase()) await supa('POST', `object/${storageBucket()}/${p}`, data, { 'Content-Type': 'application/octet-stream' });
  else {
    if (IS_SERVERLESS) throw new Error('Documents need SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to be set in Vercel');
    fs.mkdirSync(path.dirname(localPath(p)), { recursive: true });
    fs.writeFileSync(localPath(p), data);
  }
  return p;
}
export async function readDocument(p) {
  check(p);
  return decryptBuffer(useSupabase() ? Buffer.from(await (await supa('GET', `object/${storageBucket()}/${p}`)).arrayBuffer()) : fs.readFileSync(localPath(p)));
}
export async function deleteDocument(p) {
  check(p);
  if (useSupabase()) await supa('DELETE', `object/${storageBucket()}`, JSON.stringify({ prefixes: [p] }), { 'Content-Type': 'application/json' });
  else fs.rmSync(localPath(p), { force: true });
}
