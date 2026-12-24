import React, { useRef, useState } from 'react';
import { Upload, Trash2, Image as ImageIcon, Loader2, AlertCircle } from 'lucide-react';
import { apiUrl } from '../../lib/apiConfig';

interface ImageFileUploadProps {
  label: string;
  value: string;
  onChange: (uploadedUrl: string) => void;
  authToken?: string;
  helperText?: string;
  placeholderTitle?: string;
  aspect?: 'square' | 'avatar';
}

const ACCEPTED_TYPES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp']);
const MAX_BYTES = 2 * 1024 * 1024; // 2 MB

function resolveAuthToken(explicitToken?: string): string {
  if (explicitToken) return explicitToken;
  if (typeof window === 'undefined') return '';
  const keys = ['canto_developer_session', 'canto_hospital_admin_session', 'canto_doctor_session'];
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

export const ImageFileUpload: React.FC<ImageFileUploadProps> = ({
  label,
  value,
  onChange,
  authToken,
  helperText = 'Upload a PNG, JPG, or WebP file (max 2 MB).',
  placeholderTitle = 'Upload PNG, JPG, or WebP',
  aspect = 'square',
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hasCustomImage = Boolean(value && value.trim().length > 0);

  const handleFile = async (file: File | null | undefined) => {
    if (!file) return;
    setError(null);

    const lowerName = file.name.toLowerCase();
    const validExt =
      lowerName.endsWith('.png') ||
      lowerName.endsWith('.jpg') ||
      lowerName.endsWith('.jpeg') ||
      lowerName.endsWith('.webp');
    const validMime = ACCEPTED_TYPES.has(file.type.toLowerCase());
    if (!validExt && !validMime) {
      setError('Please select a PNG, JPG, or WebP image file.');
      return;
    }

    if (file.size > MAX_BYTES) {
      setError('Image is larger than 2 MB. Please choose a smaller PNG, JPG, or WebP file.');
      return;
    }

    const token = resolveAuthToken(authToken);
    if (!token) {
      setError('Please sign in again before uploading an image.');
      return;
    }

    setIsUploading(true);
    try {
      const dataUrl = await readFileAsDataUrl(file);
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

      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.url) {
        throw new Error(body.detail || 'Image upload failed.');
      }

      onChange(body.url);
    } catch (err: any) {
      setError(err.message || 'Unable to upload image.');
    } finally {
      setIsUploading(false);
      if (inputRef.current) {
        inputRef.current.value = '';
      }
    }
  };

  return (
    <div className="space-y-1.5">
      <label className="block text-sm font-semibold text-ink leading-snug">
        {label}
      </label>

      <input
        ref={inputRef}
        type="file"
        accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => handleFile(e.target.files?.[0])}
      />

      {hasCustomImage ? (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-2xl bg-white border border-ink-divider">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src={apiUrl(value)}
              alt="Uploaded preview"
              className={`w-14 h-14 border border-ink-divider bg-white shrink-0 ${
                aspect === 'avatar' ? 'rounded-full object-cover' : 'rounded-xl object-contain p-1.5'
              }`}
            />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-ink leading-snug">
                Image uploaded
              </p>
              <p className="text-xs text-ink-muted tabular-nums break-all">
                {value.split('/').pop()}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={isUploading}
              onClick={() => inputRef.current?.click()}
              className="px-3 py-1.5 min-h-[36px] rounded-xl border border-ink-divider bg-white hover:bg-canvas text-xs font-semibold text-ink transition-colors inline-flex items-center gap-1.5"
            >
              {isUploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
              <span>Replace</span>
            </button>
            <button
              type="button"
              disabled={isUploading}
              onClick={() => {
                setError(null);
                onChange('');
              }}
              className="px-3 py-1.5 min-h-[36px] rounded-xl border border-ink-divider bg-white hover:bg-status-dangerBg text-ink-muted hover:text-status-dangerInk text-xs font-semibold transition-colors inline-flex items-center gap-1.5"
              title="Delete image"
              aria-label="Delete image"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete</span>
            </button>
          </div>
        </div>
      ) : (
        <div
          role="button"
          tabIndex={0}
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
          className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl border border-dashed transition-colors cursor-pointer ${
            isDragging
              ? 'border-accent bg-accent-soft/40'
              : 'border-ink-border/60 bg-white hover:border-accent-border hover:bg-canvas'
          }`}
        >
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-white border border-ink-divider text-ink-muted flex items-center justify-center shrink-0">
              {isUploading ? (
                <Loader2 className="w-4 h-4 animate-spin text-accent" />
              ) : (
                <ImageIcon className="w-4 h-4" />
              )}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-ink leading-snug">
                {isUploading ? 'Uploading image...' : placeholderTitle}
              </p>
              <p className="text-xs text-ink-muted mt-0.5 leading-snug">
                Choose a PNG, JPG, or WebP file (up to 2 MB)
              </p>
            </div>
          </div>

          <span className="px-3.5 py-2 min-h-[36px] rounded-xl bg-accent text-white text-xs font-semibold shrink-0 inline-flex items-center justify-center gap-1.5 self-start sm:self-center">
            <Upload className="w-3.5 h-3.5" />
            <span>Browse</span>
          </span>
        </div>
      )}

      {error ? (
        <p className="text-xs font-medium text-status-dangerInk flex items-center gap-1.5">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{error}</span>
        </p>
      ) : (
        <p className="text-xs text-ink-muted leading-snug">{helperText}</p>
      )}
    </div>
  );
};
