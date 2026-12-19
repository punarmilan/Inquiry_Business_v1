const ExcelJS = require('exceljs');
const JSZip = require('jszip');
const { SaxesParser } = require('saxes');

const SPREADSHEET_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const SPREADSHEET_PART = /^xl\/(?:workbook|styles|sharedStrings|comments\d+|worksheets\/[^/]+|tables\/[^/]+)\.xml$/;
const MAX_ZIP_ENTRIES = 512;
const MAX_UNCOMPRESSED_BYTES = 100 * 1024 * 1024;
const escapeText = (value) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r/g, '&#13;');
const escapeAttribute = (value) => escapeText(value).replace(/"/g, '&quot;').replace(/\n/g, '&#10;').replace(/\t/g, '&#9;');

// ExcelJS expects unprefixed SpreadsheetML elements, although prefixed names
// are equally valid XLSX. Resolve namespaces so cell text and r:id attributes
// are preserved, including text which happens to look like an XML tag.
const normaliseSpreadsheetXml = (xml) => {
  const parser = new SaxesParser({ xmlns: true });
  const output = [];
  const defaultNamespaces = [];
  let changed = false;
  parser.on('opentag', (node) => {
    let attributes = Object.values(node.attributes);
    let defaultNamespace = attributes.find((attribute) => attribute.name === 'xmlns')?.value ?? defaultNamespaces.at(-1) ?? '';
    const spreadsheetElement = node.uri === SPREADSHEET_NS;
    if (spreadsheetElement) {
      if (node.prefix) changed = true;
      if (defaultNamespace !== SPREADSHEET_NS) {
        attributes = attributes.filter((attribute) => attribute.name !== 'xmlns');
        attributes.push({ name: 'xmlns', value: SPREADSHEET_NS });
        defaultNamespace = SPREADSHEET_NS;
      }
    }
    defaultNamespaces.push(defaultNamespace);
    const name = spreadsheetElement ? node.local : node.name;
    output.push(`<${name}${attributes.map((attribute) => ` ${attribute.name}="${escapeAttribute(attribute.value)}"`).join('')}${node.isSelfClosing ? '/>' : '>'}`);
  });
  parser.on('closetag', (node) => {
    if (!node.isSelfClosing) output.push(`</${node.uri === SPREADSHEET_NS ? node.local : node.name}>`);
    defaultNamespaces.pop();
  });
  parser.on('text', (value) => output.push(escapeText(value)));
  parser.on('cdata', (value) => output.push(escapeText(value)));
  parser.write(xml).close();
  return changed ? output.join('') : null;
};

const loadExcelWorkbook = async (buffer) => {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
    throw new Error('Invalid XLSX archive signature');
  }
  const zip = await JSZip.loadAsync(buffer);
  const entries = Object.values(zip.files);
  if (entries.length > MAX_ZIP_ENTRIES) {
    throw new Error('XLSX archive contains too many entries');
  }
  let totalUncompressed = 0;
  let changed = false;
  for (const entry of entries) {
    if (
      !entry.name ||
      entry.name.startsWith('/') ||
      entry.name.includes('\\') ||
      entry.name.split('/').includes('..') ||
      /\0/.test(entry.name)
    ) {
      throw new Error('Unsafe XLSX entry path');
    }
    const declaredSize = entry._data?.uncompressedSize;
    if (typeof declaredSize === 'number' && declaredSize > 0) {
      totalUncompressed += declaredSize;
      if (totalUncompressed > MAX_UNCOMPRESSED_BYTES) {
        throw new Error('XLSX archive exceeds decompressed size limit');
      }
    }
    if (entry.dir || !SPREADSHEET_PART.test(entry.name)) continue;
    const xml = await entry.async('string');
    if (Buffer.byteLength(xml, 'utf8') > MAX_UNCOMPRESSED_BYTES) {
      throw new Error('XLSX worksheet exceeds size limit');
    }
    if (!/<[A-Za-z_][\w.-]*:/.test(xml)) continue;
    const normalised = normaliseSpreadsheetXml(xml);
    if (normalised === null) continue;
    zip.file(entry.name, normalised);
    changed = true;
  }
  const compatibleBuffer = changed ? await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }) : buffer;
  // Imports use cell values in memory (xlsx.load -> JSZip, never unzipper filesystem extraction).
  return new ExcelJS.Workbook().xlsx.load(compatibleBuffer, { ignoreNodes: ['tableParts'] });
};

module.exports = loadExcelWorkbook;
