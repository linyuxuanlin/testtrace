import { MAX_BYTES } from './stdf.mjs';

// One maximum STDF payload plus its header. The same limit applies to
// decoded UTF-16 code units for a text or CSV request.
const MAX_EVIDENCE = 65539;
const offset = { type: 'integer', minimum: 0, maximum: MAX_BYTES - 1 };
const length = { type: 'integer', minimum: 1, maximum: MAX_EVIDENCE };
const line = { type: 'integer', minimum: 1, maximum: MAX_BYTES };
const string = { type: 'string' };

// Keep accepting source objects from full reports. Only the three required
// properties of each variant are ever copied into context or used to seek.
const variants = [
  {
    type: 'object',
    required: ['kind', 'offset', 'length'],
    properties: { kind: { type: 'string', const: 'byte' }, offset, length, index: offset, record: string },
    additionalProperties: false,
  },
  {
    type: 'object',
    required: ['kind', 'charOffset', 'charLength'],
    properties: {
      kind: { type: 'string', const: 'line' }, charOffset: offset, charLength: length,
      index: offset, record: string, line, endLine: line, raw: string,
      type: string, decoded: { enum: [true, false, 'partial'] }, testId: string,
    },
    additionalProperties: false,
  },
];
export const sourceSchema = {
  type: 'object',
  description: 'Copy the source JSON from context. Zero-based bytes or UTF-16 code units in UTF-8 decoded text. Supply the authorized file separately as input.',
  oneOf: variants,
};

export function sourceRange(source) {
  const variant = variants.find(v => v.properties.kind.const === source?.kind);
  if (!variant || Array.isArray(source)) throw Error('Unknown source reference');
  const invalid = () => Error('Invalid ' + source.kind + ' source');
  for (const key of variant.required) if (!Object.hasOwn(source, key)) throw invalid();
  for (const [key, value] of Object.entries(source)) {
    if (!Object.hasOwn(variant.properties, key)) throw invalid();
    const rule = variant.properties[key];
    if (rule === length && typeof value === 'number' && value > MAX_EVIDENCE) throw Error('Evidence slice exceeds limit of ' + MAX_EVIDENCE);
    if (rule.type === 'integer' && (!Number.isSafeInteger(value) || value < rule.minimum || value > rule.maximum))
      throw invalid();
    if (rule.type === 'string' && typeof value !== 'string') throw invalid();
    if (rule.enum && !rule.enum.includes(value)) throw invalid();
  }
  if (source.endLine < source.line) throw invalid();
  return Object.fromEntries(variant.required.map(key => [key, source[key]]));
}

// Never infer boundaries from a displayed location, an excerpt or the next
// record. A truncated STDF record has a separately measured available span.
export function citation(source, diagnostic) {
  const unavailable = reason => ' [not directly readable: ' + reason + ']';
  if (!source) return unavailable('no source');
  const byte = source.kind === 'byte';
  const size = byte ? source.length : source.charLength;
  let note = '';
  if (diagnostic?.code === 'truncated_record') {
    if (!byte || !Number.isSafeInteger(size) || !Number.isSafeInteger(diagnostic.available) ||
        diagnostic.available < 1 || diagnostic.available >= size) return unavailable('unknown available bytes');
    note = ' [partial: ' + diagnostic.available + ' of ' + size + ' bytes]';
    source = { ...source, length: diagnostic.available };
  }
  if (!size) return unavailable('no indexed span');
  if (size > MAX_EVIDENCE) return unavailable(size + ' exceeds limit ' + MAX_EVIDENCE);
  try {
    return note + ' source=' + JSON.stringify(sourceRange(source));
  } catch {
    return unavailable('invalid range');
  }
}

export function originalEvidence(input, reference) {
  const source = sourceRange(reference);
  if (source.kind === 'byte') {
    const bytes = typeof input === 'string' ? new TextEncoder().encode(input) :
      input instanceof Uint8Array ? input : new Uint8Array(input);
    const end = source.offset + source.length;
    if (end > bytes.length) throw Error('Byte range exceeds input');
    return Array.from(bytes.subarray(source.offset, end), x => x.toString(16).padStart(2, '0')).join(' ');
  }
  const text = typeof input === 'string' ? input : new TextDecoder('utf-8', { fatal: true }).decode(input);
  const end = source.charOffset + source.charLength;
  if (end > text.length) throw Error('Line range exceeds input');
  const slice = text.slice(source.charOffset, end);
  if (!slice.isWellFormed()) throw Error('Invalid UTF-16 range');
  return slice;
}
