import path from 'path';
import { extractText, getDocumentProxy } from 'unpdf';
import mammoth from 'mammoth';
import { ApiError } from '../utils/ApiError.js';

export const SUPPORTED_RESUME_TYPES = {
  'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'text/plain': 'txt',
};

export function detectType(mimetype, originalName = '') {
  if (SUPPORTED_RESUME_TYPES[mimetype]) return SUPPORTED_RESUME_TYPES[mimetype];
  const ext = path.extname(originalName).toLowerCase();
  if (ext === '.pdf') return 'pdf';
  if (ext === '.docx') return 'docx';
  if (ext === '.txt') return 'txt';
  return null;
}

/** Normalises whitespace while keeping line breaks (bullets matter for analysis). */
export function cleanText(text) {
  return String(text)
    .replace(/\r/g, '')
    .replace(/[ \t ]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Extracts plain text from an uploaded resume buffer.
 * Throws a 400 for unsupported or unreadable files (for example scanned PDFs with no text layer).
 */
export async function extractResumeText(buffer, mimetype, originalName) {
  const type = detectType(mimetype, originalName);
  if (!type) {
    throw new ApiError(400, 'Unsupported file type. Upload a PDF, DOCX or TXT resume.');
  }

  let text = '';
  try {
    if (type === 'pdf') {
      const pdf = await getDocumentProxy(new Uint8Array(buffer));
      const result = await extractText(pdf, { mergePages: true });
      text = result.text;
    } else if (type === 'docx') {
      const result = await mammoth.extractRawText({ buffer });
      text = result.value;
    } else {
      text = buffer.toString('utf8');
    }
  } catch (error) {
    throw new ApiError(400, `Could not read the file: ${error.message}`);
  }

  text = cleanText(text);
  if (text.length < 200) {
    throw new ApiError(
      400,
      'Very little text was found in this file. If it is a scanned PDF or an image, export it as a text-based PDF and try again.'
    );
  }
  return text;
}
