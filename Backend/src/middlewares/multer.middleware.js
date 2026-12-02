import multer from 'multer';
import { ApiError } from '../utils/ApiError.js';
import { detectType } from '../services/resumeText.js';

// Files are kept in memory only long enough to extract their text; nothing is written to disk.
export const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB
  fileFilter: (req, file, cb) => {
    if (detectType(file.mimetype, file.originalname)) return cb(null, true);
    return cb(new ApiError(400, 'Unsupported file type. Upload a PDF, DOCX or TXT resume.'), false);
  },
});
