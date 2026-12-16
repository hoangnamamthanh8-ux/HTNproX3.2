#!/usr/bin/env node
/**
 * HTNproX X32 Offline KeyGen CLI (Dành cho chủ phần mềm / kỹ thuật viên cấp key)
 * Cách dùng:
 *   node scripts/keygen-offline.mjs HTNPRO-2026-A1B2
 *   node scripts/keygen-offline.mjs DEV-A1B2-C3D4
 */

function normalizeSerialInput(raw) {
  const clean = (raw || '').trim().toUpperCase().replace(/\s+/g, '');
  const m = clean.match(/^DEV-([A-Z0-9]{4})-[A-Z0-9]{4}$/);
  if (m) return `HTNPRO-2026-${m[1]}`;
  if (/^[A-Z0-9]{4}$/.test(clean)) return `HTNPRO-2026-${clean}`;
  return clean;
}

function computeExpectedCodeForSerial(serial) {
  const clean = normalizeSerialInput(serial) || 'HTNPRO-2026-0387';
  let h1 = 2166136261;
  let h2 = 2654435769;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 16777619);
    h2 = Math.imul(h2 ^ (ch + i * 13), 2246822519);
  }
  return `HTN12-2026-${(Math.abs(h1) % 9000) + 1000}-${(Math.abs(h2) % 9000) + 1000}`;
}

const input = process.argv[2];
if (!input) {
  console.error('Cach dung: node scripts/keygen-offline.mjs <SERIAL_THIET_BI>');
  console.error('Vi du:   node scripts/keygen-offline.mjs HTNPRO-2026-0387');
  process.exit(1);
}

const serial = normalizeSerialInput(input);
const key = computeExpectedCodeForSerial(serial);
console.log('==============================================');
console.log(' HTNproX X32 Offline License Key Generator');
console.log('----------------------------------------------');
console.log(` Serial         : ${serial}`);
console.log(` Activation Key : ${key}`);
console.log('==============================================');
