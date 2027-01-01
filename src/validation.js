import path from 'node:path';

const MAX_BRIEF_LENGTH = 12_000;
const MAX_NAME_LENGTH = 120;
const MAX_FILE_BYTES = 2_000_000;
const MAX_TOTAL_BYTES = 12_000_000;
const ALLOWED_EXTENSIONS = new Set(['.html', '.htm', '.css', '.js', '.mjs', '.json', '.svg', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.woff', '.woff2', '.txt', '.xml', '.ico']);
const FORBIDDEN_BASENAMES = new Set(['package.json', 'package-lock.json', '.npmrc', 'credentials.json', 'secrets.json', 'id_rsa', 'id_ed25519']);

export function validateRunRequest(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new TypeError('Request body must be an object');
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  const brief = typeof input.brief === 'string' ? input.brief.trim() : '';
  if (!name) throw new TypeError('name is required');
  if (name.length > MAX_NAME_LENGTH) throw new TypeError(`name exceeds maximum length of ${MAX_NAME_LENGTH}`);
  if (!brief) throw new TypeError('brief is required');
  if (brief.length > MAX_BRIEF_LENGTH) throw new TypeError(`brief exceeds maximum length of ${MAX_BRIEF_LENGTH}`);
  const target = input.target ?? 'preview';
  if (target !== 'preview') throw new TypeError('target must be preview; production release is a separate approval step');
  const metadata = input.metadata ?? {};
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) throw new TypeError('metadata must be an object');
  return { name, brief, target: 'preview', metadata };
}

export function validateGeneratedFiles(input) {
  if (!Array.isArray(input) || input.length === 0) throw new TypeError('files must be a non-empty array');
  if (input.length > 500) throw new TypeError('too many generated files');
  const seen = new Set();
  let totalBytes = 0;
  const result = [];

  for (const item of input) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new TypeError('each file must be an object');
    if (typeof item.path !== 'string' || typeof item.content !== 'string') throw new TypeError('each file requires string path and content');
    const filePath = item.path;
    if (!filePath || filePath.includes('\\') || filePath.includes('\0') || filePath.startsWith('/')) throw new TypeError(`forbidden file path: ${filePath}`);
    const normalized = path.posix.normalize(filePath);
    const segments = filePath.split('/');
    if (normalized !== filePath || segments.some((part) => !part || part === '.' || part === '..' || part.startsWith('.'))) {
      throw new TypeError(`forbidden file path: ${filePath}`);
    }
    const basename = segments.at(-1).toLowerCase();
    const extension = path.posix.extname(basename).toLowerCase();
    if (FORBIDDEN_BASENAMES.has(basename) || basename.startsWith('.env') || /\.(pem|key|crt|cer|p12|pfx|keystore)$/i.test(basename)) {
      throw new TypeError(`forbidden file: ${filePath}`);
    }
    if (!ALLOWED_EXTENSIONS.has(extension)) throw new TypeError(`file extension is not allowlisted: ${filePath}`);
    if (seen.has(filePath)) throw new TypeError(`duplicate generated file: ${filePath}`);
    seen.add(filePath);
    const bytes = Buffer.byteLength(item.content, 'utf8');
    if (bytes > MAX_FILE_BYTES) throw new TypeError(`file size exceeds maximum: ${filePath}`);
    totalBytes += bytes;
    if (totalBytes > MAX_TOTAL_BYTES) throw new TypeError('total generated file size exceeds maximum');
    result.push({ path: filePath, content: item.content, bytes });
  }
  return result;
}
