import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Edit3,
  Eye,
  EyeOff,
  HelpCircle,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { apiUrl, extractApiError } from '../../lib/apiConfig';
import { DSButton, DSInput, DSSkeletonCard, DSTextarea } from '../design-system';
import { FormCard } from './ui';

export interface HospitalFaqItem {
  id: string;
  hospital_id: string;
  question: string;
  answer: string;
  sort_order: number;
  is_published: boolean;
  created_at?: string;
  updated_at?: string;
}

interface HospitalFaqsManagerProps {
  hospitalId: string | number;
  token: string;
  onFaqsChange?: (faqs: HospitalFaqItem[]) => void;
}

const MIN_FAQ_LEN = 5;
const MAX_QUESTION_LEN = 255;
const MAX_ANSWER_LEN = 2000;

export const HospitalFaqsManager: React.FC<HospitalFaqsManagerProps> = ({
  hospitalId,
  token,
  onFaqsChange,
}) => {
  const [faqs, setFaqs] = useState<HospitalFaqItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Create form state
  const [isAdding, setIsAdding] = useState(false);
  const [newQuestion, setNewQuestion] = useState('');
  const [newAnswer, setNewAnswer] = useState('');
  const [newPublished, setNewPublished] = useState(true);
  const [isCreating, setIsCreating] = useState(false);

  // Edit form state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editQuestion, setEditQuestion] = useState('');
  const [editAnswer, setEditAnswer] = useState('');
  const [editPublished, setEditPublished] = useState(true);
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  // Action busy state
  const [busyId, setBusyId] = useState<string | null>(null);
  const [isReordering, setIsReordering] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const authHeaders = useCallback(
    () => ({
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    }),
    [token]
  );

  const flashSuccess = (msg: string) => {
    setSuccessMsg(msg);
    setErrorMsg('');
    window.setTimeout(() => {
      setSuccessMsg((prev) => (prev === msg ? '' : prev));
    }, 3500);
  };

  const fetchFaqs = useCallback(async () => {
    if (!hospitalId || !token) return;
    setIsLoading(true);
    setErrorMsg('');
    try {
      const res = await fetch(
        apiUrl(`/api/hospitals/${encodeURIComponent(String(hospitalId))}/faqs`),
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (!res.ok) {
        const err = await extractApiError(res, 'Failed to load FAQs.');
        setErrorMsg(err.message);
        setFaqs([]);
        return;
      }
      const data = await res.json();
      const rows = Array.isArray(data.faqs) ? data.faqs : [];
      setFaqs(rows);
      onFaqsChange?.(rows);
    } catch {
      setErrorMsg('Unable to load FAQs. Please check your connection and try again.');
    } finally {
      setIsLoading(false);
    }
  }, [hospitalId, token, onFaqsChange]);

  useEffect(() => {
    fetchFaqs();
  }, [fetchFaqs]);

  const validateFaq = (question: string, answer: string): string | null => {
    const q = question.trim();
    const a = answer.trim();
    if (q.length < MIN_FAQ_LEN) return `Question must be at least ${MIN_FAQ_LEN} characters.`;
    if (q.length > MAX_QUESTION_LEN) return `Question must be at most ${MAX_QUESTION_LEN} characters.`;
    if (a.length < MIN_FAQ_LEN) return `Answer must be at least ${MIN_FAQ_LEN} characters.`;
    if (a.length > MAX_ANSWER_LEN) return `Answer must be at most ${MAX_ANSWER_LEN} characters.`;
    return null;
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const validationError = validateFaq(newQuestion, newAnswer);
    if (validationError) {
      setErrorMsg(validationError);
      return;
    }
    setIsCreating(true);
    setErrorMsg('');
    try {
      const res = await fetch(
        apiUrl(`/api/hospitals/${encodeURIComponent(String(hospitalId))}/faqs`),
        {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify({
            question: newQuestion.trim(),
            answer: newAnswer.trim(),
            is_published: newPublished,
          }),
        }
      );
      if (!res.ok) {
        const err = await extractApiError(res, 'Failed to create FAQ.');
        setErrorMsg(err.message);
        return;
      }
      const data = await res.json();
      const created: HospitalFaqItem | undefined = data.faq;
      if (created) {
        const next = [...faqs, created];
        setFaqs(next);
        onFaqsChange?.(next);
      } else {
        await fetchFaqs();
      }
      setNewQuestion('');
      setNewAnswer('');
      setNewPublished(true);
      setIsAdding(false);
      flashSuccess('FAQ added. Changes are live on the public page.');
    } catch {
      setErrorMsg('Unable to create FAQ. Please try again.');
    } finally {
      setIsCreating(false);
    }
  };

  const startEdit = (item: HospitalFaqItem) => {
    setEditingId(item.id);
    setEditQuestion(item.question);
    setEditAnswer(item.answer);
    setEditPublished(Boolean(item.is_published));
    setConfirmDeleteId(null);
    setErrorMsg('');
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditQuestion('');
    setEditAnswer('');
    setEditPublished(true);
  };

  const handleSaveEdit = async (faqId: string) => {
    const validationError = validateFaq(editQuestion, editAnswer);
    if (validationError) {
      setErrorMsg(validationError);
      return;
    }
    setIsSavingEdit(true);
    setErrorMsg('');
    try {
      const res = await fetch(
        apiUrl(
          `/api/hospitals/${encodeURIComponent(String(hospitalId))}/faqs/${encodeURIComponent(faqId)}`
        ),
        {
          method: 'PUT',
          headers: authHeaders(),
          body: JSON.stringify({
            question: editQuestion.trim(),
            answer: editAnswer.trim(),
            is_published: editPublished,
          }),
        }
      );
      if (!res.ok) {
        const err = await extractApiError(res, 'Failed to update FAQ.');
        setErrorMsg(err.message);
        return;
      }
      const data = await res.json();
      const updated: HospitalFaqItem | undefined = data.faq;
      const next = faqs.map((f) =>
        f.id === faqId
          ? updated || {
              ...f,
              question: editQuestion.trim(),
              answer: editAnswer.trim(),
              is_published: editPublished,
            }
          : f
      );
      setFaqs(next);
      onFaqsChange?.(next);
      cancelEdit();
      flashSuccess('FAQ updated.');
    } catch {
      setErrorMsg('Unable to update FAQ. Please try again.');
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleTogglePublished = async (item: HospitalFaqItem) => {
    setBusyId(item.id);
    setErrorMsg('');
    try {
      const res = await fetch(
        apiUrl(
          `/api/hospitals/${encodeURIComponent(String(hospitalId))}/faqs/${encodeURIComponent(item.id)}`
        ),
        {
          method: 'PUT',
          headers: authHeaders(),
          body: JSON.stringify({ is_published: !item.is_published }),
        }
      );
      if (!res.ok) {
        const err = await extractApiError(res, 'Failed to update FAQ status.');
        setErrorMsg(err.message);
        return;
      }
      const data = await res.json();
      const updated: HospitalFaqItem | undefined = data.faq;
      const next = faqs.map((f) =>
        f.id === item.id ? updated || { ...f, is_published: !item.is_published } : f
      );
      setFaqs(next);
      onFaqsChange?.(next);
      flashSuccess(!item.is_published ? 'FAQ published.' : 'FAQ moved to draft.');
    } catch {
      setErrorMsg('Unable to update FAQ status. Please try again.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (faqId: string) => {
    setBusyId(faqId);
    setErrorMsg('');
    try {
      const res = await fetch(
        apiUrl(
          `/api/hospitals/${encodeURIComponent(String(hospitalId))}/faqs/${encodeURIComponent(faqId)}`
        ),
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      if (!res.ok) {
        const err = await extractApiError(res, 'Failed to delete FAQ.');
        setErrorMsg(err.message);
        return;
      }
      const next = faqs.filter((f) => f.id !== faqId);
      setFaqs(next);
      onFaqsChange?.(next);
      setConfirmDeleteId(null);
      if (editingId === faqId) cancelEdit();
      flashSuccess('FAQ deleted.');
    } catch {
      setErrorMsg('Unable to delete FAQ. Please try again.');
    } finally {
      setBusyId(null);
    }
  };

  const handleMove = async (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= faqs.length) return;
    const reordered = [...faqs];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(target, 0, moved);
    setFaqs(reordered);
    setIsReordering(true);
    setErrorMsg('');
    try {
      const res = await fetch(
        apiUrl(`/api/hospitals/${encodeURIComponent(String(hospitalId))}/faqs/reorder`),
        {
          method: 'PUT',
          headers: authHeaders(),
          body: JSON.stringify({ faq_ids: reordered.map((f) => f.id) }),
        }
      );
      if (!res.ok) {
        const err = await extractApiError(res, 'Failed to reorder FAQs.');
        setErrorMsg(err.message);
        await fetchFaqs();
        return;
      }
      const data = await res.json();
      const rows = Array.isArray(data.faqs) ? data.faqs : reordered;
      setFaqs(rows);
      onFaqsChange?.(rows);
      flashSuccess('FAQ order updated.');
    } catch {
      setErrorMsg('Unable to reorder FAQs. Please try again.');
      await fetchFaqs();
    } finally {
      setIsReordering(false);
    }
  };

  const publishedCount = faqs.filter((f) => f.is_published).length;

  return (
    <FormCard
      id="hospital-faqs-section"
      title="Patient Information & FAQs"
      subtitle="Manage the questions shown on your public landing page. Only published FAQs appear publicly; if none are published, the section stays hidden."
      headerRight={
        !isAdding ? (
          <DSButton
            type="button"
            variant="secondary"
            size="sm"
            icon={<Plus className="w-4 h-4" />}
            onClick={() => {
              setIsAdding(true);
              setEditingId(null);
              setErrorMsg('');
            }}
          >
            Add FAQ
          </DSButton>
        ) : undefined
      }
    >
      <div className="space-y-4">
        {/* Status summary */}
        {!isLoading && faqs.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-surface-muted border border-ink-divider font-medium text-ink">
              {publishedCount} published
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-surface-muted border border-ink-divider font-medium">
              {faqs.length - publishedCount} draft
            </span>
          </div>
        )}

        {/* Feedback Banners */}
        {errorMsg && (
          <div
            role="alert"
            className="flex items-start gap-2.5 p-3 rounded-xl bg-status-dangerBg border border-status-dangerBorder text-sm text-status-dangerInk"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span className="flex-1">{errorMsg}</span>
            <button
              type="button"
              onClick={() => setErrorMsg('')}
              className="shrink-0 opacity-70 hover:opacity-100"
              aria-label="Dismiss error"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
        {successMsg && (
          <div
            role="status"
            className="flex items-center gap-2.5 p-3 rounded-xl bg-status-successBg border border-status-successBorder text-sm text-status-successInk"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{successMsg}</span>
          </div>
        )}

        {/* Create New FAQ Form */}
        {isAdding && (
          <form
            onSubmit={handleCreate}
            className="p-4 rounded-xl bg-surface-muted border border-ink-divider space-y-3.5"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-semibold text-ink">New FAQ</p>
              <button
                type="button"
                onClick={() => {
                  setIsAdding(false);
                  setErrorMsg('');
                }}
                className="text-xs font-medium text-ink-muted hover:text-ink inline-flex items-center gap-1"
              >
                <X className="w-3.5 h-3.5" />
                Cancel
              </button>
            </div>

            <DSInput
              id="faq-new-question"
              label="Question"
              required
              maxLength={MAX_QUESTION_LEN}
              value={newQuestion}
              onChange={(e) => setNewQuestion(e.target.value)}
              placeholder="e.g. Do I need an appointment before visiting?"
            />

            <div>
              <DSTextarea
                id="faq-new-answer"
                label="Answer"
                required
                rows={3}
                maxLength={MAX_ANSWER_LEN}
                value={newAnswer}
                onChange={(e) => setNewAnswer(e.target.value)}
                placeholder="Write a clear, helpful answer for patients."
              />
              <p className="text-xs text-ink-muted text-right mt-1">
                {newAnswer.length}/{MAX_ANSWER_LEN}
              </p>
            </div>

            <label className="flex items-center gap-2.5 text-sm text-ink cursor-pointer select-none">
              <input
                type="checkbox"
                checked={newPublished}
                onChange={(e) => setNewPublished(e.target.checked)}
                className="w-4 h-4 rounded border-ink-divider accent-navy"
              />
              <span>Publish immediately on public landing page</span>
            </label>

            <div className="flex items-center justify-end gap-2 pt-1">
              <DSButton
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  setIsAdding(false);
                  setErrorMsg('');
                }}
              >
                Cancel
              </DSButton>
              <DSButton
                type="submit"
                variant="primary"
                size="sm"
                isLoading={isCreating}
              >
                {isCreating ? 'Saving...' : 'Save FAQ'}
              </DSButton>
            </div>
          </form>
        )}

        {/* List / Loading / Empty states */}
        {isLoading ? (
          <DSSkeletonCard lines={3} />
        ) : faqs.length === 0 ? (
          <div className="py-8 px-4 rounded-xl border border-dashed border-ink-divider text-center space-y-2">
            <div className="w-10 h-10 rounded-xl bg-surface-muted border border-ink-divider flex items-center justify-center mx-auto text-ink-muted">
              <HelpCircle className="w-5 h-5" aria-hidden="true" />
            </div>
            <p className="text-sm font-semibold text-ink">No FAQs added yet</p>
            <p className="text-sm text-ink-muted max-w-md mx-auto">
              Add hospital-specific questions and answers here. The FAQ section on your public website stays hidden until you publish at least one FAQ.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {faqs.map((item, idx) => {
              const isEditing = editingId === item.id;
              const isBusy = busyId === item.id || isReordering;

              return (
                <div
                  key={item.id}
                  className="p-4 rounded-xl border border-ink-divider bg-white space-y-3"
                >
                  {isEditing ? (
                    <div className="space-y-3">
                      <DSInput
                        id={`faq-edit-q-${item.id}`}
                        label="Question"
                        required
                        maxLength={MAX_QUESTION_LEN}
                        value={editQuestion}
                        onChange={(e) => setEditQuestion(e.target.value)}
                      />
                      <div>
                        <DSTextarea
                          id={`faq-edit-a-${item.id}`}
                          label="Answer"
                          required
                          rows={3}
                          maxLength={MAX_ANSWER_LEN}
                          value={editAnswer}
                          onChange={(e) => setEditAnswer(e.target.value)}
                        />
                        <p className="text-xs text-ink-muted text-right mt-1">
                          {editAnswer.length}/{MAX_ANSWER_LEN}
                        </p>
                      </div>
                      <label className="flex items-center gap-2.5 text-sm text-ink cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={editPublished}
                          onChange={(e) => setEditPublished(e.target.checked)}
                          className="w-4 h-4 rounded border-ink-divider accent-navy"
                        />
                        <span>Published (visible on public landing page)</span>
                      </label>
                      <div className="flex items-center justify-end gap-2">
                        <DSButton
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={cancelEdit}
                        >
                          Cancel
                        </DSButton>
                        <DSButton
                          type="button"
                          variant="primary"
                          size="sm"
                          isLoading={isSavingEdit}
                          onClick={() => handleSaveEdit(item.id)}
                        >
                          {isSavingEdit ? 'Saving...' : 'Save Changes'}
                        </DSButton>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-semibold text-ink-muted">
                              #{idx + 1}
                            </span>
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold border ${
                                item.is_published
                                  ? 'bg-status-successBg text-status-successInk border-status-successBorder'
                                  : 'bg-surface-muted text-ink-muted border-ink-divider'
                              }`}
                            >
                              {item.is_published ? 'Published' : 'Draft'}
                            </span>
                          </div>
                          <p className="text-sm font-semibold text-ink leading-snug break-words">
                            {item.question}
                          </p>
                          <p className="text-sm text-ink-muted leading-relaxed whitespace-pre-line break-words">
                            {item.answer}
                          </p>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={idx === 0 || isBusy}
                            onClick={() => handleMove(idx, -1)}
                            title="Move up"
                            aria-label={`Move FAQ ${idx + 1} up`}
                            className="p-1.5 rounded-lg border border-ink-divider text-ink-muted hover:text-ink hover:bg-surface-muted disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <ArrowUp className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === faqs.length - 1 || isBusy}
                            onClick={() => handleMove(idx, 1)}
                            title="Move down"
                            aria-label={`Move FAQ ${idx + 1} down`}
                            className="p-1.5 rounded-lg border border-ink-divider text-ink-muted hover:text-ink hover:bg-surface-muted disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <ArrowDown className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-ink-divider">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => startEdit(item)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-ink-divider text-xs font-medium text-ink hover:bg-surface-muted disabled:opacity-50"
                          >
                            <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleTogglePublished(item)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-ink-divider text-xs font-medium text-ink hover:bg-surface-muted disabled:opacity-50"
                          >
                            {item.is_published ? (
                              <>
                                <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                                Move to Draft
                              </>
                            ) : (
                              <>
                                <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                                Publish
                              </>
                            )}
                          </button>
                        </div>

                        {confirmDeleteId === item.id ? (
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-status-dangerInk font-medium">
                              Delete this FAQ?
                            </span>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleDelete(item.id)}
                              className="px-2.5 py-1.5 rounded-lg bg-status-dangerInk text-white text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                            >
                              {busyId === item.id ? 'Deleting...' : 'Confirm'}
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2.5 py-1.5 rounded-lg border border-ink-divider text-xs font-medium text-ink hover:bg-surface-muted"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setConfirmDeleteId(item.id)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-status-dangerBorder text-xs font-medium text-status-dangerInk hover:bg-status-dangerBg disabled:opacity-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            Delete
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </FormCard>
  );
};
