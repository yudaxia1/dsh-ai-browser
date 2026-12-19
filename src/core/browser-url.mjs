import { WorkbenchError } from './errors.mjs';

// Validate explicit HTTP addresses. This is not DNS or network isolation.
export function approvedUrl(value, allowLocalhost = false) {
  let url;
  try { url = new URL(value); } catch { return false; }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return false;
  if (allowLocalhost) return true;
  const host = url.hostname.replace(/^\[|\]$|\.$/g, '').toLowerCase();
  return !(
    host === 'localhost' || host.endsWith('.localhost') || host === '::' || host === '::1'
    || /^(?:0|10|127|169\.254|192\.168|172\.(?:1[6-9]|2\d|3[01]))\./.test(host)
    || /^(?:f[cd][a-f\d]{2}|fe[89ab][a-f\d]|::ffff):/.test(host)
  );
}

/** Only an explicit navigation and observation check, not an egress firewall. */
export function validateBrowserUrl(value, { allowLocalhost = false } = {}) {
  if (!approvedUrl(value, true)) throw new WorkbenchError('INVALID_URL', 'Only HTTP(S) URLs without embedded credentials are supported.');
  if (!approvedUrl(value, allowLocalhost)) throw new WorkbenchError('LOCAL_ADDRESS_DISABLED', 'Local and private addresses are disabled.');
  return new URL(value).href;
}
