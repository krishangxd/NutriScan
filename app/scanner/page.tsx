'use client';

import React, {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  CheckCircle2,
  Loader2,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Upload,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useNutriScan } from '@/components/NutriScanProvider';
import { postAiJson } from '@/src/lib/api-client';
import { localPhotoStorage } from '@/src/lib/photo-storage';
import {
  FOOD_CATEGORIES,
  STORAGE_LOCATIONS,
  type AnalyzeFoodResponse,
  type FoodCategory,
  type FoodClassificationResult,
} from '@/src/lib/types';

async function compressFileToDataUrl(
  file: File
): Promise<{ dataUrl: string; base64: string; mimeType: 'image/jpeg' | 'image/png' | 'image/webp' }> {
  const allowed = new Set(['image/jpeg', 'image/png', 'image/webp']);
  const mime = allowed.has(file.type) ? file.type : 'image/jpeg';

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read selected image.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () =>
        reject(new Error('Unsupported or corrupted image file.'));
      img.onload = () => {
        const maxDim = 1280;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Browser image processing unavailable.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const outputMime: 'image/jpeg' | 'image/webp' =
          mime === 'image/webp' ? 'image/webp' : 'image/jpeg';
        const dataUrl = canvas.toDataURL(outputMime, 0.84);
        const base64 = dataUrl.split(',')[1] || '';
        resolve({ dataUrl, base64, mimeType: outputMime });
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

function ScannerWorkflow() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rescanItemId = searchParams.get('rescanItemId');
  const { foodItems, saveScanAssessment } = useNutriScan();

  const existingItem = useMemo(
    () =>
      rescanItemId
        ? foodItems.find((item) => item.id === rescanItemId) || null
        : null,
    [foodItems, rescanItemId]
  );

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [step, setStep] = useState<'capture' | 'identify'>('capture');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const [capturedImage, setCapturedImage] = useState<{
    dataUrl: string;
    base64: string;
    mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
    source: 'camera' | 'gallery';
  } | null>(null);

  const [classification, setClassification] =
    useState<FoodClassificationResult | null>(null);

  const [identifying, setIdentifying] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Editable identification + user context fields
  const [confirmedName, setConfirmedName] = useState(existingItem?.name || '');
  const [confirmedCategory, setConfirmedCategory] = useState<FoodCategory>(
    existingItem?.category || 'produce'
  );
  const [quantityAmount, setQuantityAmount] = useState(
    String(existingItem?.quantityAmount ?? 1)
  );
  const [quantityUnit, setQuantityUnit] = useState(
    existingItem?.quantityUnit || 'item'
  );
  const [purchaseDate, setPurchaseDate] = useState(
    existingItem?.purchaseDate || ''
  );
  const [openingDate, setOpeningDate] = useState(
    existingItem?.openingDate || ''
  );
  const [storageLocation, setStorageLocation] = useState(
    existingItem?.storageLocation || 'Fridge'
  );
  const [storageConditions, setStorageConditions] = useState(
    existingItem?.storageConditions || ''
  );

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    return () => stopCamera();
  }, [stopCamera]);

  const startCamera = async () => {
    setCameraError(null);
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 960 },
        },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      });
    } catch {
      setCameraError(
        'Camera permission was denied or no camera is available. You can upload a photo from your device instead.'
      );
    }
  };

  const runIdentification = async (
    imageBase64: string,
    mimeType: 'image/jpeg' | 'image/png' | 'image/webp',
    dataUrl: string,
    source: 'camera' | 'gallery'
  ) => {
    setError(null);
    setIdentifying(true);
    setCapturedImage({ dataUrl, base64: imageBase64, mimeType, source });

    try {
      const res = await postAiJson<{ classification: FoodClassificationResult }>(
        '/api/scanning/identify',
        { imageBase64, mimeType }
      );

      setClassification(res.classification);

      if (!existingItem) {
        setConfirmedName(res.classification.detectedName);
        setConfirmedCategory(res.classification.detectedCategory);
        setQuantityAmount(String(res.classification.suggestedQuantityAmount || 1));
        setQuantityUnit(res.classification.suggestedQuantityUnit || 'item');
        if (
          STORAGE_LOCATIONS.includes(
            res.classification.suggestedStorageLocation as (typeof STORAGE_LOCATIONS)[number]
          )
        ) {
          setStorageLocation(res.classification.suggestedStorageLocation);
        }
      }

      setStep('identify');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not identify the food photograph.'
      );
    } finally {
      setIdentifying(false);
    }
  };

  const captureFromCamera = async () => {
    if (!videoRef.current) return;
    const video = videoRef.current;
    const canvas = document.createElement('canvas');
    const maxDim = 1280;
    let width = video.videoWidth || 1024;
    let height = video.videoHeight || 768;
    if (width > maxDim || height > maxDim) {
      const ratio = Math.min(maxDim / width, maxDim / height);
      width = Math.round(width * ratio);
      height = Math.round(height * ratio);
    }
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, width, height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.84);
    const base64 = dataUrl.split(',')[1] || '';
    stopCamera();
    await runIdentification(base64, 'image/jpeg', dataUrl, 'camera');
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    setError(null);
    try {
      stopCamera();
      const prepared = await compressFileToDataUrl(file);
      await runIdentification(
        prepared.base64,
        prepared.mimeType,
        prepared.dataUrl,
        'gallery'
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to process image file.'
      );
    }
  };

  const handleRunAssessment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!capturedImage || !confirmedName.trim()) return;

    setAnalyzing(true);
    setError(null);

    try {
      const res = await postAiJson<{ analysis: AnalyzeFoodResponse }>(
        '/api/assessments/analyze',
        {
          imageBase64: capturedImage.base64,
          mimeType: capturedImage.mimeType,
          confirmedFoodName: confirmedName.trim(),
          confirmedCategory,
          classificationConfidence:
            classification?.classificationConfidence ?? 75,
          userContext: {
            ...(purchaseDate ? { purchaseDate } : {}),
            ...(openingDate ? { openingDate } : {}),
            storageLocation,
            ...(storageConditions.trim()
              ? { storageConditions: storageConditions.trim() }
              : {}),
          },
        }
      );

      // Save full image locally in IndexedDB so Firestore stays fast & private
      const photoId = await localPhotoStorage.savePhoto(capturedImage.dataUrl);

      const parsedQty = Number(quantityAmount);
      const saved = await saveScanAssessment({
        existingItem,
        name: confirmedName.trim(),
        category: confirmedCategory,
        quantityAmount:
          Number.isFinite(parsedQty) && parsedQty >= 0 ? parsedQty : 1,
        quantityUnit: quantityUnit.trim() || 'item',
        purchaseDate,
        openingDate,
        storageLocation,
        storageConditions: storageConditions.trim(),
        capturedSource: capturedImage.source,
        photoId,
        visibleCondition: res.analysis.visibleCondition,
        abnormalities: res.analysis.abnormalities,
        estimatedFreshness: res.analysis.estimatedFreshness,
        suitabilityStatus: res.analysis.suitabilityStatus,
        confidenceScore: res.analysis.confidenceScore,
        uncertaintyLevel: res.analysis.uncertaintyLevel,
        uncertaintyNote: res.analysis.uncertaintyNote,
        canDetermine: res.analysis.canDetermine,
        cannotDetermine: res.analysis.cannotDetermine,
        storageRecommendation: res.analysis.storageRecommendation,
        caloriesNote: res.analysis.caloriesNote,
        modelVersion: res.analysis.modelVersion,
      });

      router.push(
        `/analysis?itemId=${encodeURIComponent(saved.foodItem.id)}&scanId=${encodeURIComponent(saved.scan.id)}`
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not complete condition assessment.'
      );
    } finally {
      setAnalyzing(false);
    }
  };

  const resetScanner = () => {
    stopCamera();
    setStep('capture');
    setCapturedImage(null);
    setClassification(null);
    setError(null);
  };

  return (
    <AppShell>
      <div className="max-w-3xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Link
              href={existingItem ? `/my-food/${existingItem.id}` : '/'}
              className="w-10 h-10 rounded-xl border border-light-outline-variant/60 dark:border-dark-outline-variant/60 flex items-center justify-center hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition"
              aria-label="Go back"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-light-secondary dark:text-dark-secondary">
                {existingItem
                  ? `Rescanning ${existingItem.name}`
                  : 'Food Intelligence'}
              </p>
              <h1 className="font-headline text-2xl font-bold">
                {step === 'capture'
                  ? 'Capture or Upload Food'
                  : 'Confirm Food & Storage Context'}
              </h1>
            </div>
          </div>
          {step === 'identify' ? (
            <button
              type="button"
              onClick={resetScanner}
              className="min-h-[40px] px-3.5 py-2 rounded-xl border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-light-surface-container dark:hover:bg-dark-surface-container cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Retake</span>
            </button>
          ) : null}
        </div>

        {/* Stepper */}
        <div className="grid grid-cols-2 gap-3 text-xs font-medium">
          <div
            className={`p-3 rounded-xl border flex items-center gap-2 ${
              step === 'capture'
                ? 'bg-light-secondary-container/60 dark:bg-dark-secondary-container border-light-primary/30 dark:border-dark-primary/30 text-light-on-secondary-container dark:text-dark-on-secondary-container font-semibold'
                : 'bg-light-surface-container-low dark:bg-dark-surface-container-low border-light-outline-variant/40 dark:border-dark-outline-variant/40 text-light-on-surface-variant dark:text-dark-on-surface-variant'
            }`}
          >
            <span className="w-5 h-5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary flex items-center justify-center text-[11px] font-mono">
              1
            </span>
            <span>Photograph & Identify</span>
          </div>
          <div
            className={`p-3 rounded-xl border flex items-center gap-2 ${
              step === 'identify'
                ? 'bg-light-secondary-container/60 dark:bg-dark-secondary-container border-light-primary/30 dark:border-dark-primary/30 text-light-on-secondary-container dark:text-dark-on-secondary-container font-semibold'
                : 'bg-light-surface-container-low dark:bg-dark-surface-container-low border-light-outline-variant/40 dark:border-dark-outline-variant/40 text-light-on-surface-variant dark:text-dark-on-surface-variant'
            }`}
          >
            <span className="w-5 h-5 rounded-full bg-light-surface-container-highest dark:bg-dark-surface-container-highest flex items-center justify-center text-[11px] font-mono">
              2
            </span>
            <span>Storage Context & Assessment</span>
          </div>
        </div>

        {error ? (
          <div className="p-4 rounded-2xl bg-light-error-container/75 dark:bg-dark-error-container/75 text-light-on-error-container dark:text-dark-on-error-container text-sm flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        ) : null}

        {/* STEP 1: CAPTURE */}
        {step === 'capture' ? (
          <div className="rounded-3xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/50 dark:border-dark-outline-variant/50 overflow-hidden">
            <div className="relative aspect-[4/3] bg-light-surface-container dark:bg-dark-surface-container flex flex-col items-center justify-center overflow-hidden">
              {identifying && capturedImage ? (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={capturedImage.dataUrl}
                    alt="Captured food preview"
                    className="w-full h-full object-cover opacity-50"
                  />
                  <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/35 text-white p-6 text-center space-y-2">
                    <Loader2 className="w-8 h-8 animate-spin" />
                    <p className="font-headline font-semibold text-base">
                      Identifying food item...
                    </p>
                    <p className="text-xs opacity-85 max-w-xs">
                      Classifying food type and preparing storage context
                      prompts.
                    </p>
                  </div>
                </>
              ) : cameraActive ? (
                <>
                  <video
                    ref={videoRef}
                    playsInline
                    muted
                    className="w-full h-full object-cover"
                  />
                  <div className="pointer-events-none absolute inset-6 border-2 border-white/60 rounded-2xl" />
                </>
              ) : (
                <div className="p-8 text-center space-y-3 max-w-sm">
                  <div className="w-14 h-14 rounded-2xl bg-light-secondary-container/70 dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container flex items-center justify-center mx-auto">
                    <Camera className="w-7 h-7" />
                  </div>
                  <h2 className="font-headline font-semibold text-lg">
                    Take a clear, well-lit photograph
                  </h2>
                  <p className="text-xs sm:text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant leading-relaxed">
                    Place one food item in even light so NutriScan can inspect
                    outer texture, color, and any visible blemishes.
                  </p>
                </div>
              )}
            </div>

            {cameraError ? (
              <div className="mx-5 mt-4 p-3.5 rounded-xl bg-warning/10 border border-warning/30 text-xs text-warning">
                {cameraError}
              </div>
            ) : null}

            <div className="p-5 sm:p-6 flex flex-wrap items-center justify-center gap-3">
              {cameraActive ? (
                <>
                  <button
                    type="button"
                    onClick={() => void captureFromCamera()}
                    disabled={identifying}
                    className="min-h-[48px] px-6 py-3 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-semibold text-sm inline-flex items-center gap-2 cursor-pointer"
                  >
                    <Camera className="w-4 h-4" />
                    <span>Capture Photo</span>
                  </button>
                  <button
                    type="button"
                    onClick={stopCamera}
                    className="min-h-[48px] px-4 py-3 rounded-xl border border-light-outline-variant dark:border-dark-outline-variant text-sm font-medium cursor-pointer"
                  >
                    Cancel Camera
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => void startCamera()}
                    disabled={identifying}
                    className="min-h-[48px] px-5 py-3 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-semibold text-sm inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <Camera className="w-4 h-4" />
                    <span>Open Camera</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={identifying}
                    className="min-h-[48px] px-5 py-3 rounded-xl bg-light-surface-container dark:bg-dark-surface-container hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high font-semibold text-sm inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <Upload className="w-4 h-4" />
                    <span>Upload from Gallery</span>
                  </button>
                </>
              )}

              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleFileChange}
                className="hidden"
              />
            </div>
          </div>
        ) : (
          /* STEP 2: FOOD IDENTIFICATION & USER CONTEXT FORM */
          <form
            onSubmit={handleRunAssessment}
            className="rounded-3xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/50 dark:border-dark-outline-variant/50 p-6 sm:p-7 space-y-6"
          >
            {classification && !classification.isFoodDetected ? (
              <div className="p-3.5 rounded-xl bg-warning/10 border border-warning/30 text-xs text-warning flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  No clear food item was automatically detected. You can enter
                  the food name below or retake the photo in clearer lighting.
                </span>
              </div>
            ) : null}

            <div className="flex flex-col sm:flex-row gap-5 items-start">
              {capturedImage ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={capturedImage.dataUrl}
                  alt={confirmedName || 'Captured food'}
                  className="w-full sm:w-36 h-36 rounded-2xl object-cover shrink-0 border border-light-outline-variant/40 dark:border-dark-outline-variant/40"
                />
              ) : null}

              <div className="flex-1 space-y-3 w-full">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-success">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Food Identified</span>
                  </span>
                  {classification ? (
                    <span className="text-xs font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      {classification.classificationConfidence}% visual match
                    </span>
                  ) : null}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label
                      htmlFor="food-name"
                      className="text-xs font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant"
                    >
                      Food Name
                    </label>
                    <input
                      id="food-name"
                      type="text"
                      required
                      value={confirmedName}
                      onChange={(e) => setConfirmedName(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <label
                      htmlFor="food-category"
                      className="text-xs font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant"
                    >
                      Category
                    </label>
                    <select
                      id="food-category"
                      value={confirmedCategory}
                      onChange={(e) =>
                        setConfirmedCategory(e.target.value as FoodCategory)
                      }
                      className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-sm"
                    >
                      {FOOD_CATEGORIES.map((cat) => (
                        <option key={cat.value} value={cat.value}>
                          {cat.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {classification?.alternativeCandidates &&
                classification.alternativeCandidates.length > 0 &&
                !existingItem ? (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <span className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Or choose:
                    </span>
                    {classification.alternativeCandidates.map((alt) => (
                      <button
                        key={alt}
                        type="button"
                        onClick={() => setConfirmedName(alt)}
                        className="px-2.5 py-1 rounded-lg text-xs bg-light-surface-container dark:bg-dark-surface-container hover:bg-light-secondary-container dark:hover:bg-dark-secondary-container transition cursor-pointer"
                      >
                        {alt}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            </div>

            {classification?.clarifyingQuestions &&
            classification.clarifyingQuestions.length > 0 ? (
              <div className="p-4 rounded-2xl bg-light-surface-container-low dark:bg-dark-surface-container space-y-1.5">
                <p className="text-xs font-semibold text-light-primary dark:text-dark-primary">
                  Adding context improves freshness estimates
                </p>
                <ul className="list-disc pl-4 space-y-1 text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  {classification.clarifyingQuestions.map((q) => (
                    <li key={q}>{q}</li>
                  ))}
                </ul>
              </div>
            ) : null}

            {/* Quantity & User Context */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {!existingItem ? (
                <>
                  <div className="space-y-1">
                    <label
                      htmlFor="qty-amount"
                      className="text-xs font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant"
                    >
                      Quantity
                    </label>
                    <input
                      id="qty-amount"
                      type="number"
                      min={0}
                      max={10000}
                      step="any"
                      value={quantityAmount}
                      onChange={(e) => setQuantityAmount(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <label
                      htmlFor="qty-unit"
                      className="text-xs font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant"
                    >
                      Unit
                    </label>
                    <input
                      id="qty-unit"
                      type="text"
                      placeholder="items, g, bunch, pack"
                      value={quantityUnit}
                      onChange={(e) => setQuantityUnit(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-sm"
                    />
                  </div>
                </>
              ) : null}

              <div className="space-y-1">
                <label
                  htmlFor="purchase-date"
                  className="text-xs font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant"
                >
                  Purchase Date (optional)
                </label>
                <input
                  id="purchase-date"
                  type="date"
                  value={purchaseDate}
                  onChange={(e) => setPurchaseDate(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-sm"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="opening-date"
                  className="text-xs font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant"
                >
                  Opening Date (if opened)
                </label>
                <input
                  id="opening-date"
                  type="date"
                  value={openingDate}
                  onChange={(e) => setOpeningDate(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-sm"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="storage-location"
                  className="text-xs font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant"
                >
                  Storage Location
                </label>
                <select
                  id="storage-location"
                  value={storageLocation}
                  onChange={(e) => setStorageLocation(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-sm"
                >
                  {STORAGE_LOCATIONS.map((loc) => (
                    <option key={loc} value={loc}>
                      {loc}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="storage-conditions"
                  className="text-xs font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant"
                >
                  Storage Conditions (optional)
                </label>
                <input
                  id="storage-conditions"
                  type="text"
                  placeholder="e.g. Sealed glass container, refrigerated at 4°C"
                  value={storageConditions}
                  onChange={(e) => setStorageConditions(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-sm"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={analyzing || !confirmedName.trim()}
              className="w-full min-h-[48px] px-6 py-3 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-semibold text-sm inline-flex items-center justify-center gap-2 hover:opacity-95 transition disabled:opacity-50 cursor-pointer"
            >
              {analyzing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Assessing Condition & Saving to My Food...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  <span>
                    {existingItem
                      ? 'Run Assessment & Update History'
                      : 'Run Assessment & Save to My Food'}
                  </span>
                </>
              )}
            </button>
          </form>
        )}

        {/* Food Safety Boundary Notice */}
        <div className="p-4 rounded-2xl bg-warning/10 border border-warning/25 flex items-start gap-3 text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
          <ShieldAlert className="w-4 h-4 text-warning shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            <strong>Important:</strong> An ordinary photograph cannot establish
            food safety or detect invisible bacterial contamination. NutriScan
            always separates <strong>visible condition</strong>,{' '}
            <strong>estimated freshness</strong>, and{' '}
            <strong>actual food safety</strong>.
          </p>
        </div>
      </div>
    </AppShell>
  );
}

export default function ScannerPage() {
  return (
    <Suspense
      fallback={
        <AppShell>
          <div className="flex items-center justify-center py-20 text-sm gap-2">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Preparing scanner...</span>
          </div>
        </AppShell>
      }
    >
      <ScannerWorkflow />
    </Suspense>
  );
}
