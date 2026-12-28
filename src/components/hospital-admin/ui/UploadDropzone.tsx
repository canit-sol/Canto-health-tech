import React, { useId, useRef, useState } from 'react';
import {
  AlertCircle,
  CloudUpload,
  Loader2,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiUrl } from '../../../lib/apiConfig';

export interface UploadDropzoneProps {
  label: string;
  title: string;
  value: string;
  onChange: (uploadedUrl: string) => void;
  authToken?: string;
  helperText?: string;
  aspect?: 'logo' | 'banner';
}

const ACCEPTED_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp']);
const MAX_BYTES = 2 * 1024 * 1024; // 2 MB

function resolveAuthToken(explicitToken?: string): string {
  if (explicitToken) return explicitToken;
  if (typeof window === 'undefined') return '';
  const keys = ['canto_hospital_admin_session', 'canto_developer_session', 'canto_doctor_session'];
  for (const key of keys) {
    const raw = sessionStorage.getItem(key) || localStorage.getItem(key);
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (parsed?.token) return parsed.token;
      } catch {
        // ignore invalid json
      }
    }
  }
  return '';
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read selected image file.'));
    reader.readAsDataURL(file);
  });
}

/**
 * Centered cloud-upload dropzone tile matching the Hospital Profile redesign:
 * - Dashed border, cloud-upload icon, centered title, "PNG, JPG or WebP (max 2 MB)"
 * - Click, drag-and-drop, and full keyboard support (Enter/Space + visible focus ring)
 * - Upload progress indicator + clear inline validation errors
 * - Post-upload thumbnail with Replace and Delete controls
 */
export const UploadDropzone: React.FC<UploadDropzoneProps> = ({
  label,
  title,
  value,
  onChange,
  authToken,
  helperText = 'PNG, JPG or WebP (max 2 MB)',
  aspect = 'logo',
}) => {
  const inputId = useId();
  const errorId = `${inputId}-error`;
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hasImage = Boolean(value && value.trim().length > 0);

  const handleFile = async (file: File | null | undefined) => {
    if (!file) return;
    setError(null);

    const lower = file.name.toLowerCase();
    const validExt =
      lower.endsWith('.png') ||
      lower.endsWith('.jpg') ||
      lower.endsWith('.jpeg') ||
      lower.endsWith('.webp');
    const validMime = ACCEPTED_MIME_TYPES.has(file.type.toLowerCase());

    if (!validExt && !validMime) {
      setError('Unsupported file format. Please choose a PNG, JPG, or WebP image.');
      return;
    }

    if (file.size > MAX_BYTES) {
      const mb = (file.size / (1024 * 1024)).toFixed(1);
      setError(`File is ${mb} MB. Maximum allowed size is 2 MB.`);
      return;
    }

    const token = resolveAuthToken(authToken);
    if (!token) {
      setError('Please sign in again before uploading an image.');
      return;
    }

    setIsUploading(true);
    setUploadProgress(25);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      setUploadProgress(60);

      const res = await fetch(apiUrl('/api/uploads/image'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          filename: file.name,
          data: dataUrl,
        }),
      });

      setUploadProgress(90);
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.url) {
        throw new Error(body.detail || 'Image upload failed. Please try again.');
      }

      setUploadProgress(100);
      onChange(body.url);
    } catch (err: any) {
      setError(err.message || 'Unable to upload image.');
    } finally {
      setIsUploading(false);
      setUploadProgress(0);
      if (inputRef.current) {
        inputRef.current.value = '';
      }
    }
  };

  return (
    <div className="space-y-2">
      <label
        htmlFor={inputId}
        className="block text-sm font-semibold text-ink leading-snug"
      >
        {label}
      </label>

      <input
        id={inputId}
        ref={inputRef}
        type="file"
        accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
        className="sr-only"
        aria-describedby={error ? errorId : undefined}
        onChange={(e) => handleFile(e.target.files?.[0])}
      />

      {hasImage ? (
        <div className="rounded-2xl border border-ink-divider bg-white p-3.5 space-y-3">
          <div className="flex items-center gap-3.5 min-w-0">
            <div
              className={`shrink-0 overflow-hidden border border-ink-divider bg-white p-1.5 flex items-center justify-center ${
                aspect === 'banner' ? 'w-24 h-16 rounded-xl' : 'w-16 h-16 rounded-xl'
              }`}
            >
              <img
                src={apiUrl(value)}
                alt={`${label} preview`}
                className="w-full h-full object-contain"
              />
            </div>

            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-ink leading-snug">
                {label} uploaded
              </p>
              <p className="text-xs text-ink-muted tabular-nums break-all mt-0.5">
                {value.split('/').pop()}
              </p>
            </div>
          </div>

          {isUploading && (
            <div className="space-y-1" role="status" aria-live="polite">
              <div className="h-1.5 w-full rounded-full bg-canvas-subtle overflow-hidden">
                <div
                  className="h-full bg-accent transition-all duration-200"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
              <p className="text-xs text-ink-muted">Uploading replacement...</p>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              disabled={isUploading}
              onClick={() => inputRef.current?.click()}
              className="min-h-[36px] px-3 py-1.5 rounded-xl border border-ink-divider bg-white hover:bg-canvas text-xs font-semibold text-ink inline-flex items-center gap-1.5 transition-colors focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50"
            >
              {isUploading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>Replace</span>
            </button>

            <button
              type="button"
              disabled={isUploading}
              onClick={() => {
                setError(null);
                onChange('');
              }}
              className="min-h-[36px] px-3 py-1.5 rounded-xl border border-ink-divider bg-white hover:bg-status-dangerBg hover:border-status-dangerBorder text-xs font-semibold text-ink-body hover:text-status-dangerInk inline-flex items-center gap-1.5 transition-colors focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Delete</span>
            </button>
          </div>
        </div>
      ) : (
        <div
          role="button"
          tabIndex={0}
          aria-label={`${title}. ${helperText}`}
          aria-describedby={error ? errorId : undefined}
          onClick={() => !isUploading && inputRef.current?.click()}
          onKeyDown={(e) => {
            if ((e.key === 'Enter' || e.key === ' ') && !isUploading) {
              e.preventDefault();
              inputRef.current?.click();
            }
          }}
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            handleFile(e.dataTransfer.files?.[0]);
          }}
          className={`min-h-[124px] px-4 py-5 rounded-2xl border-[1.5px] border-dashed flex flex-col items-center justify-center text-center gap-1.5 cursor-pointer transition-colors focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-accent ${
            error
              ? 'border-status-dangerSolid bg-status-dangerBg/30'
              : isDragging
              ? 'border-accent bg-accent-soft/45'
              : 'border-ink-border/60 bg-white hover:border-accent hover:bg-accent-soft/20'
          }`}
        >
          {isUploading ? (
            <>
              <Loader2 className="w-7 h-7 text-accent animate-spin" aria-hidden="true" />
              <p className="text-sm font-semibold text-ink mt-1">Uploading...</p>
              <div className="w-32 h-1.5 rounded-full bg-canvas-subtle overflow-hidden mt-1">
                <div
                  className="h-full bg-accent transition-all duration-200"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
            </>
          ) : (
            <>
              <CloudUpload className="w-7 h-7 text-accent" aria-hidden="true" />
              <p className="text-sm font-semibold text-ink leading-snug mt-0.5">
                {title}
              </p>
              <p className="text-xs text-ink-muted leading-snug">
                {helperText}
              </p>
            </>
          )}
        </div>
      )}

      {error && (
        <p
          id={errorId}
          role="alert"
          className="text-xs font-medium text-status-dangerInk flex items-start gap-1.5 leading-snug"
        >
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
};
