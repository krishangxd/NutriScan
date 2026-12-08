'use client';

import React, { useState } from 'react';
import { CheckCircle2, Loader2, ShieldAlert, Trash2 } from 'lucide-react';
import { LegalLayout } from '@/components/LegalLayout';
import { ConfirmModal } from '@/components/ConfirmModal';
import { useNutriScan } from '@/components/NutriScanProvider';
import { postAiJson } from '@/src/lib/api-client';
import { clearPrivacyPasscode } from '@/src/lib/privacy-passcode';
import { BUSINESS_DETAILS } from '@/src/lib/utm';

interface DeletionReceipt {
  referenceId: string;
  status: string;
  scope: string;
  processedAt: string;
  estimatedCompletionWindow: string;
  supportEmail: string;
}

export default function DataDeletionPage() {
  const { firebaseUser, privateInfo, deleteAccountPermanently } = useNutriScan();

  const [email, setEmail] = useState(
    !firebaseUser?.isAnonymous && privateInfo?.email ? privateInfo.email : ''
  );
  const [scope, setScope] = useState<
    'all_account_data' | 'nutrition_profile_only' | 'pantry_and_scans_only'
  >('all_account_data');
  const [reason, setReason] = useState('');
  const [confirmedIrreversible, setConfirmedIrreversible] = useState(false);

  const [submittingRequest, setSubmittingRequest] = useState(false);
  const [requestError, setRequestError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<DeletionReceipt | null>(null);

  const [eraseModalOpen, setEraseModalOpen] = useState(false);
  const [erasingNow, setErasingNow] = useState(false);
  const [eraseSuccess, setEraseSuccess] = useState<string | null>(null);
  const [eraseError, setEraseError] = useState<string | null>(null);

  const handleImmediateErase = async () => {
    setErasingNow(true);
    setEraseError(null);
    setEraseSuccess(null);
    try {
      const uid = firebaseUser?.uid || '';
      const userEmail =
        !firebaseUser?.isAnonymous && privateInfo?.email
          ? privateInfo.email
          : '';
      const { authAccountDeleted } = await deleteAccountPermanently();
      clearPrivacyPasscode();

      const res = await postAiJson<{ receipt: DeletionReceipt }>(
        '/api/compliance/data-deletion',
        {
          uid,
          email: userEmail || undefined,
          scope: 'all_account_data',
          selfServiceCompleted: true,
        }
      );

      setEraseModalOpen(false);
      setReceipt(res.receipt);
      setEraseSuccess(
        authAccountDeleted
          ? 'Your NutriScan account, all Firestore records, and local photos have been permanently deleted.'
          : 'All NutriScan Firestore records and local photos have been permanently deleted and you have been signed out.'
      );
    } catch (err) {
      setEraseError(
        err instanceof Error
          ? err.message
          : 'Could not complete account erasure right now.'
      );
      setEraseModalOpen(false);
    } finally {
      setErasingNow(false);
    }
  };

  const handleSubmitFormRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setRequestError(null);
    setReceipt(null);

    const trimmedEmail = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setRequestError('Please enter the valid email address linked to your account.');
      return;
    }
    if (!confirmedIrreversible) {
      setRequestError(
        'Please check the confirmation box so we know you intend to request data deletion.'
      );
      return;
    }

    setSubmittingRequest(true);
    try {
      const res = await postAiJson<{ receipt: DeletionReceipt }>(
        '/api/compliance/data-deletion',
        {
          email: trimmedEmail,
          scope,
          reason: reason.trim(),
          selfServiceCompleted: false,
        }
      );
      setReceipt(res.receipt);
      setReason('');
      setConfirmedIrreversible(false);
    } catch (err) {
      setRequestError(
        err instanceof Error
          ? err.message
          : 'Could not submit your data deletion request right now.'
      );
    } finally {
      setSubmittingRequest(false);
    }
  };

  return (
    <LegalLayout
      eyebrow="Privacy Rights"
      title="Data Deletion Requests"
      subtitle="Delete all NutriScan records immediately while signed in, or submit a formal data deletion request for any account email — with zero hidden obstacles."
    >
      {firebaseUser ? (
        <section className="rounded-2xl bg-light-error-container/35 dark:bg-dark-error-container/30 border border-light-error/40 dark:border-dark-error/40 p-5 space-y-3">
          <h2 className="font-headline text-base font-bold text-light-error dark:text-dark-error">
            Instant Self-Service Account & Data Erasure
          </h2>
          <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant leading-relaxed">
            You are currently signed in. Click below to permanently delete your Firestore user
            document, private account info, pantry items, scan history, saved recipes, cooking
            sessions, Personal Nutrition &amp; medical profile, local browser photos, and
            authentication account immediately.
          </p>
          {eraseError ? (
            <p role="alert" className="text-xs text-light-error dark:text-dark-error">
              {eraseError}
            </p>
          ) : null}
          <button
            type="button"
            onClick={() => setEraseModalOpen(true)}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-light-error dark:bg-dark-error text-light-on-error dark:text-dark-on-error text-xs font-semibold inline-flex items-center gap-2 hover:opacity-95 transition cursor-pointer"
          >
            <Trash2 className="w-4 h-4" aria-hidden="true" />
            <span>Permanently Delete My Account &amp; Data Now</span>
          </button>
        </section>
      ) : null}

      {eraseSuccess ? (
        <div
          role="status"
          className="p-4 rounded-2xl bg-success/10 border border-success/35 text-xs space-y-1.5"
        >
          <div className="flex items-center gap-2 font-semibold text-success">
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Erasure Complete</span>
          </div>
          <p className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
            {eraseSuccess}
          </p>
        </div>
      ) : null}

      <section className="space-y-4">
        <div className="space-y-1">
          <h2 className="font-headline text-lg font-bold">
            Submit a Formal Data Deletion Request
          </h2>
          <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Use this form if you are signed out, requesting deletion on behalf of a minor as a
            parent/legal guardian, or need a written deletion reference receipt.
          </p>
        </div>

        <form onSubmit={handleSubmitFormRequest} className="space-y-4 max-w-lg" noValidate>
          <div className="space-y-1.5">
            <label htmlFor="del-email" className="block text-xs font-semibold">
              Account email address
            </label>
            <input
              id="del-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-sm"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="del-scope" className="block text-xs font-semibold">
              Data to delete
            </label>
            <select
              id="del-scope"
              value={scope}
              onChange={(e) =>
                setScope(
                  e.target.value as
                    | 'all_account_data'
                    | 'nutrition_profile_only'
                    | 'pantry_and_scans_only'
                )
              }
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-sm"
            >
              <option value="all_account_data">
                All account data (profile, nutrition, pantry, scans, recipes, auth account)
              </option>
              <option value="nutrition_profile_only">
                Personal Nutrition &amp; medical conditions profile only
              </option>
              <option value="pantry_and_scans_only">
                Food pantry items, scan history, and saved recipes only
              </option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="del-reason" className="block text-xs font-semibold">
              Optional note (for example, parent/guardian deletion request)
            </label>
            <textarea
              id="del-reason"
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-sm"
            />
          </div>

          <label className="flex items-start gap-2.5 p-3 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/50 dark:border-dark-outline-variant/50 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={confirmedIrreversible}
              onChange={(e) => setConfirmedIrreversible(e.target.checked)}
              className="mt-0.5 w-4 h-4 accent-light-primary dark:accent-dark-primary shrink-0"
            />
            <span>
              I understand that data deletion is permanent and consent to{' '}
              {BUSINESS_DETAILS.operatorName} processing this request for the email address
              entered above.
            </span>
          </label>

          {requestError ? (
            <div
              role="alert"
              className="p-3 rounded-xl bg-light-error-container/75 dark:bg-dark-error-container/75 text-light-on-error-container dark:text-dark-on-error-container text-xs flex items-start gap-2"
            >
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{requestError}</span>
            </div>
          ) : null}

          {receipt ? (
            <div
              role="status"
              className="p-4 rounded-2xl bg-success/10 border border-success/35 text-xs space-y-1.5"
            >
              <div className="flex items-center gap-2 font-semibold text-success">
                <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Deletion Reference: {receipt.referenceId}</span>
              </div>
              <p className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Status: <strong>{receipt.status}</strong> · Timeline:{' '}
                {receipt.estimatedCompletionWindow}. Keep this reference ID or email{' '}
                <a href={`mailto:${receipt.supportEmail}`} className="underline">
                  {receipt.supportEmail}
                </a>{' '}
                for follow-up.
              </p>
            </div>
          ) : null}

          <button
            type="submit"
            disabled={submittingRequest}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary text-sm font-semibold inline-flex items-center justify-center gap-2 hover:opacity-95 transition disabled:opacity-50 cursor-pointer"
          >
            {submittingRequest ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <Trash2 className="w-4 h-4" aria-hidden="true" />
            )}
            <span>Submit Deletion Request</span>
          </button>
        </form>
      </section>

      <ConfirmModal
        open={eraseModalOpen}
        title="Permanently delete your account and all data?"
        description="This immediately removes your food pantry, scan history, saved recipes, cooking sessions, Personal Nutrition & medical conditions profile, local photos, and account record. This action cannot be undone."
        confirmLabel="Delete Permanently"
        destructive
        loading={erasingNow}
        onConfirm={handleImmediateErase}
        onCancel={() => setEraseModalOpen(false)}
      />
    </LegalLayout>
  );
}
