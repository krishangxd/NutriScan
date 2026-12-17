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
  Barcode,
  Camera,
  CheckCircle2,
  HeartPulse,
  Loader2,
  Plus,
  RotateCcw,
  ScanLine,
  ShieldAlert,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { BarcodeScannerPanel } from '@/components/BarcodeScannerPanel';
import { useNutriScan } from '@/components/NutriScanProvider';
import { postAiJson } from '@/src/lib/api-client';
import { normalizeThresholds } from '@/src/lib/nutrition-thresholds';
import { localPhotoStorage } from '@/src/lib/photo-storage';
import {
  FOOD_CATEGORIES,
  MEDICAL_CONDITION_PRESETS,
  STORAGE_LOCATIONS,
  serializeMedicalGuidance,
  type AnalyzeFoodResponse,
  type FoodCategory,
  type FoodClassificationResult,
} from '@/src/lib/types';

const MAX_SCAN_DIMENSION = 640;
const SCAN_JPEG_QUALITY = 0.72;

async function compressFileToDataUrl(
  file: File
): Promise<{
  dataUrl: string;
  base64: string;
  mimeType: 'image/jpeg';
  sizeKb: number;
}> {
  if (file.type && !file.type.startsWith('image/')) {
    throw new Error('Please choose an image file (JPEG, PNG, WebP, or phone photo).');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () =>
        reject(
          new Error(
            'This image format could not be decoded by your browser. Try a JPEG, PNG, or WebP photo.'
          )
        );
      el.src = objectUrl;
    });

    let width = img.naturalWidth || img.width;
    let height = img.naturalHeight || img.height;
    if (!width || !height) {
      throw new Error('Selected image appears empty or corrupted.');
    }

    if (width > MAX_SCAN_DIMENSION || height > MAX_SCAN_DIMENSION) {
      const ratio = Math.min(
        MAX_SCAN_DIMENSION / width,
        MAX_SCAN_DIMENSION / height
      );
      width = Math.max(1, Math.round(width * ratio));
      height = Math.max(1, Math.round(height * ratio));
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Browser image processing is unavailable.');
    }
    // Fill white background so transparent PNGs convert cleanly to JPEG
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const dataUrl = canvas.toDataURL('image/jpeg', SCAN_JPEG_QUALITY);
    const base64 = dataUrl.split(',')[1] || '';
    if (base64.length < 64) {
      throw new Error('Could not encode image. Please try another photo.');
    }
    const sizeKb = Math.max(1, Math.round((base64.length * 3) / 4 / 1024));
    return { dataUrl, base64, mimeType: 'image/jpeg', sizeKb };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function ScannerWorkflow() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rescanItemId = searchParams.get('rescanItemId');
  const initialMode =
    searchParams.get('mode') === 'barcode' && !rescanItemId
      ? 'barcode'
      : 'photo';
  const { foodItems, nutritionProfile, saveScanAssessment } = useNutriScan();
  const activeThresholds = useMemo(
    () => normalizeThresholds(nutritionProfile),
    [nutritionProfile]
  );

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

  const [scanMode, setScanMode] = useState<'photo' | 'barcode'>(initialMode);
  const [step, setStep] = useState<'capture' | 'identify'>('capture');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [instantScanMode, setInstantScanMode] = useState(false);

  const [capturedImage, setCapturedImage] = useState<{
    dataUrl: string;
    base64: string;
    mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
    source: 'camera' | 'gallery';
    sizeKb: number;
  } | null>(null);

  const [classification, setClassification] =
    useState<FoodClassificationResult | null>(null);

  const [identifying, setIdentifying] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string>(
    'Identifying food item...'
  );
  const [error, setError] = useState<string | null>(null);

  // Silently wake up the backend while the user takes or chooses a photo
  useEffect(() => {
    fetch('/api/health', { cache: 'no-store' }).catch(() => {});
  }, []);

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

  // Medical conditions to check during this scan (defaults to user's saved medical conditions)
  const [extraConditions, setExtraConditions] = useState<string[]>([]);
  const [removedProfileConditions, setRemovedProfileConditions] = useState<
    string[]
  >([]);
  const [customConditionInput, setCustomConditionInput] = useState('');

  const selectedConditions = useMemo(() => {
    const profileBase = (nutritionProfile?.medicalConditions ?? []).filter(
      (c) => !removedProfileConditions.includes(c)
    );
    const merged = [...profileBase];
    for (const c of extraConditions) {
      if (!merged.some((m) => m.toLowerCase() === c.toLowerCase())) {
        merged.push(c);
      }
    }
    return merged.slice(0, 10);
  }, [
    nutritionProfile?.medicalConditions,
    removedProfileConditions,
    extraConditions,
  ]);

  const toggleCondition = (condition: string) => {
    const isSelected = selectedConditions.some(
      (c) => c.toLowerCase() === condition.toLowerCase()
    );
    if (isSelected) {
      if (
        (nutritionProfile?.medicalConditions ?? []).some(
          (c) => c.toLowerCase() === condition.toLowerCase()
        )
      ) {
        setRemovedProfileConditions((prev) =>
          prev.includes(condition) ? prev : [...prev, condition]
        );
      }
      setExtraConditions((prev) =>
        prev.filter((c) => c.toLowerCase() !== condition.toLowerCase())
      );
    } else {
      setRemovedProfileConditions((prev) =>
        prev.filter((c) => c.toLowerCase() !== condition.toLowerCase())
      );
      setExtraConditions((prev) =>
        prev.some((c) => c.toLowerCase() === condition.toLowerCase())
          ? prev
          : [...prev, condition]
      );
    }
  };

  const addCustomCondition = () => {
    const clean = customConditionInput.trim();
    if (!clean) return;
    if (
      !selectedConditions.some((c) => c.toLowerCase() === clean.toLowerCase())
    ) {
      setExtraConditions((prev) => [...prev, clean]);
    }
    setCustomConditionInput('');
  };

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraReady(false);
    setCameraActive(false);
  }, []);

  useEffect(() => {
    return () => stopCamera();
  }, [stopCamera]);

  // Reliably bind MediaStream AFTER React mounts the <video> element
  useEffect(() => {
    if (!cameraActive || !streamRef.current || !videoRef.current) return;
    const video = videoRef.current;
    video.srcObject = streamRef.current;
    void video.play().catch(() => {
      // Autoplay handled on user gesture; onCanPlay will mark ready when frames arrive
    });
  }, [cameraActive]);

  const startCamera = async () => {
    setCameraError(null);
    setError(null);
    setCameraReady(false);

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      setCameraError(
        'Live camera access is unavailable in this browser. Please upload a photo from your device instead.'
      );
      return;
    }

    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1024 },
            height: { ideal: 768 },
          },
          audio: false,
        });
      } catch {
        // Fallback for webcams that reject facingMode / resolution constraints
        stream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: false,
        });
      }
      streamRef.current = stream;
      setCameraActive(true);
    } catch {
      setCameraError(
        'Camera permission was denied or no camera is available. You can upload a photo from your device instead.'
      );
    }
  };

  const completeAssessmentAndSave = async (params: {
    image: {
      dataUrl: string;
      base64: string;
      mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
      source: 'camera' | 'gallery';
      sizeKb: number;
    };
    foodName: string;
    category: FoodCategory;
    qtyAmount: string;
    qtyUnit: string;
    storageLoc: string;
    cls: FoodClassificationResult | null;
  }) => {
    const payload: Record<string, unknown> = {
      confirmedFoodName: params.foodName,
      confirmedCategory: params.category,
      classificationConfidence: params.cls?.classificationConfidence ?? 75,
      medicalConditions: selectedConditions,
      thresholds: activeThresholds,
      userContext: {
        ...(purchaseDate ? { purchaseDate } : {}),
        ...(openingDate ? { openingDate } : {}),
        storageLocation: params.storageLoc,
        ...(storageConditions.trim()
          ? { storageConditions: storageConditions.trim() }
          : {}),
      },
    };

    // Fast path: reuse Step 1 visualInspection so Step 2 never re-uploads the photo!
    if (params.cls?.visualInspection?.visibleConditionSummary) {
      payload.visualInspection = params.cls.visualInspection;
    } else {
      payload.imageBase64 = params.image.base64;
      payload.mimeType = params.image.mimeType;
    }

    const res = await postAiJson<{ analysis: AnalyzeFoodResponse }>(
      '/api/assessments/analyze',
      payload
    );

    // Save compressed image locally in IndexedDB so Firestore stays fast & private
    const photoId = await localPhotoStorage.savePhoto(params.image.dataUrl);

    const parsedQty = Number(params.qtyAmount);
    const saved = await saveScanAssessment({
      existingItem,
      name: params.foodName,
      category: params.category,
      quantityAmount:
        Number.isFinite(parsedQty) && parsedQty >= 0 ? parsedQty : 1,
      quantityUnit: params.qtyUnit.trim() || 'item',
      purchaseDate,
      openingDate,
      storageLocation: params.storageLoc,
      storageConditions: storageConditions.trim(),
      capturedSource: params.image.source,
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
      keyNutrients: res.analysis.keyNutrients ?? [],
      medicalGuidance: serializeMedicalGuidance(
        res.analysis.medicalGuidance ?? []
      ),
      modelVersion: res.analysis.modelVersion,
    });

    router.push(
      `/analysis?itemId=${encodeURIComponent(saved.foodItem.id)}&scanId=${encodeURIComponent(saved.scan.id)}`
    );
  };

  const runIdentification = async (
    imageBase64: string,
    mimeType: 'image/jpeg' | 'image/png' | 'image/webp',
    dataUrl: string,
    source: 'camera' | 'gallery',
    sizeKb: number
  ) => {
    const imgObj = { dataUrl, base64: imageBase64, mimeType, source, sizeKb };
    setError(null);
    setIdentifying(true);
    setStatusMessage('Identifying food & inspecting surface...');
    setCapturedImage(imgObj);

    try {
      const res = await postAiJson<{ classification: FoodClassificationResult }>(
        '/api/scanning/identify',
        { imageBase64, mimeType }
      );

      setClassification(res.classification);

      const resolvedName = existingItem
        ? existingItem.name
        : res.classification.detectedName;
      const resolvedCategory = existingItem
        ? existingItem.category
        : res.classification.detectedCategory;
      const resolvedQtyAmount = existingItem
        ? String(existingItem.quantityAmount ?? 1)
        : String(res.classification.suggestedQuantityAmount || 1);
      const resolvedQtyUnit = existingItem
        ? existingItem.quantityUnit || 'item'
        : res.classification.suggestedQuantityUnit || 'item';
      const resolvedStorage =
        !existingItem &&
        STORAGE_LOCATIONS.includes(
          res.classification.suggestedStorageLocation as (typeof STORAGE_LOCATIONS)[number]
        )
          ? res.classification.suggestedStorageLocation
          : storageLocation;

      if (!existingItem) {
        setConfirmedName(resolvedName);
        setConfirmedCategory(resolvedCategory);
        setQuantityAmount(resolvedQtyAmount);
        setQuantityUnit(resolvedQtyUnit);
        setStorageLocation(resolvedStorage);
      }

      if (instantScanMode && res.classification.isFoodDetected) {
        setStatusMessage(`Analyzing ${resolvedName} nutrients & freshness...`);
        await completeAssessmentAndSave({
          image: imgObj,
          foodName: resolvedName,
          category: resolvedCategory,
          qtyAmount: resolvedQtyAmount,
          qtyUnit: resolvedQtyUnit,
          storageLoc: resolvedStorage,
          cls: res.classification,
        });
        return;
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
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) {
      setCameraError(
        'Camera is still initializing. Wait a moment for the preview to appear, then tap Capture Photo.'
      );
      return;
    }
    const canvas = document.createElement('canvas');
    let width = video.videoWidth;
    let height = video.videoHeight;
    if (width > MAX_SCAN_DIMENSION || height > MAX_SCAN_DIMENSION) {
      const ratio = Math.min(
        MAX_SCAN_DIMENSION / width,
        MAX_SCAN_DIMENSION / height
      );
      width = Math.max(1, Math.round(width * ratio));
      height = Math.max(1, Math.round(height * ratio));
    }
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, width, height);
    const dataUrl = canvas.toDataURL('image/jpeg', SCAN_JPEG_QUALITY);
    const base64 = dataUrl.split(',')[1] || '';
    const sizeKb = Math.max(1, Math.round((base64.length * 3) / 4 / 1024));
    stopCamera();
    await runIdentification(base64, 'image/jpeg', dataUrl, 'camera', sizeKb);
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
        'gallery',
        prepared.sizeKb
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to process image file.'
      );
    }
  };

  const handleRunAssessment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!capturedImage || !confirmedName.trim()) {
      setError('Please enter a food name before running the assessment.');
      return;
    }

    setAnalyzing(true);
    setError(null);

    try {
      await completeAssessmentAndSave({
        image: capturedImage,
        foodName: confirmedName.trim(),
        category: confirmedCategory,
        qtyAmount: quantityAmount,
        qtyUnit: quantityUnit,
        storageLoc: storageLocation,
        cls: classification,
      });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not complete food assessment.'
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
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href={existingItem ? `/my-food/${existingItem.id}` : '/'}
              className="w-10 h-10 rounded-xl border border-light-outline-variant/60 dark:border-dark-outline-variant/60 flex items-center justify-center hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition shrink-0"
              aria-label="Go back"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wider text-light-secondary dark:text-dark-secondary">
                {existingItem
                  ? `Rescanning ${existingItem.name}`
                  : 'Food Scanner'}
              </p>
              <h1 className="font-headline text-2xl font-bold truncate">
                {scanMode === 'barcode'
                  ? 'Packaged Barcode Scanner'
                  : step === 'capture'
                    ? 'Capture or Upload Food'
                    : 'Confirm Details & Medical Checks'}
              </h1>
            </div>
          </div>
          {scanMode === 'photo' && step === 'identify' ? (
            <button
              type="button"
              onClick={resetScanner}
              className="min-h-[40px] px-3.5 py-2 rounded-xl border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Retake</span>
            </button>
          ) : null}
        </div>

        {/* Mode Switcher: Food Photo Scan vs Packaged Barcode Scan */}
        {!existingItem ? (
          <div
            role="tablist"
            aria-label="Scanner mode"
            className="grid grid-cols-2 gap-2 p-1.5 rounded-2xl bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant/40 dark:border-dark-outline-variant/40"
          >
            <button
              type="button"
              role="tab"
              aria-selected={scanMode === 'photo'}
              onClick={() => setScanMode('photo')}
              className={`min-h-[44px] px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition cursor-pointer ${
                scanMode === 'photo'
                  ? 'bg-light-surface-container-lowest dark:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface shadow-xs'
                  : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
              }`}
            >
              <Camera className="w-4 h-4 shrink-0" />
              <span>Food Photo Scan</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={scanMode === 'barcode'}
              onClick={() => {
                stopCamera();
                setScanMode('barcode');
              }}
              className={`min-h-[44px] px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition cursor-pointer ${
                scanMode === 'barcode'
                  ? 'bg-light-surface-container-lowest dark:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface shadow-xs'
                  : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
              }`}
            >
              <Barcode className="w-4 h-4 shrink-0" />
              <span>Packaged Barcode</span>
            </button>
          </div>
        ) : null}

        {scanMode === 'barcode' ? (
          <BarcodeScannerPanel />
        ) : (
          <>
        {/* Stepper */}
        <div className="grid grid-cols-2 gap-3 text-xs font-medium">
          <div
            className={`p-3 rounded-xl border flex items-center gap-2 ${
              step === 'capture'
                ? 'bg-light-secondary-container/60 dark:bg-dark-secondary-container border-light-primary/30 dark:border-dark-primary/30 text-light-on-secondary-container dark:text-dark-on-secondary-container font-semibold'
                : 'bg-light-surface-container-low dark:bg-dark-surface-container-low border-light-outline-variant/40 dark:border-dark-outline-variant/40 text-light-on-surface-variant dark:text-dark-on-surface-variant'
            }`}
          >
            <span className="w-5 h-5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary flex items-center justify-center text-[11px] font-mono shrink-0">
              1
            </span>
            <span className="truncate">Photo & Identify</span>
          </div>
          <div
            className={`p-3 rounded-xl border flex items-center gap-2 ${
              step === 'identify'
                ? 'bg-light-secondary-container/60 dark:bg-dark-secondary-container border-light-primary/30 dark:border-dark-primary/30 text-light-on-secondary-container dark:text-dark-on-secondary-container font-semibold'
                : 'bg-light-surface-container-low dark:bg-dark-surface-container-low border-light-outline-variant/40 dark:border-dark-outline-variant/40 text-light-on-surface-variant dark:text-dark-on-surface-variant'
            }`}
          >
            <span className="w-5 h-5 rounded-full bg-light-surface-container-highest dark:bg-dark-surface-container-highest flex items-center justify-center text-[11px] font-mono shrink-0">
              2
            </span>
            <span className="truncate">Nutrients & Suitability</span>
          </div>
        </div>

        {error ? (
          <div
            role="alert"
            className="p-4 rounded-2xl bg-light-error-container/75 dark:bg-dark-error-container/75 text-light-on-error-container dark:text-dark-on-error-container text-sm flex items-start gap-2.5"
          >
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
                  <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/45 text-white p-6 text-center space-y-2">
                    <Loader2 className="w-7 h-7 animate-spin" />
                    <p className="font-headline font-semibold text-base">
                      {statusMessage}
                    </p>
                    <p className="text-xs opacity-85 max-w-xs">
                      Compressed to {capturedImage.sizeKb} KB for fast vision scan.
                    </p>
                  </div>
                </>
              ) : cameraActive ? (
                <>
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    onLoadedMetadata={(e) => {
                      const v = e.currentTarget;
                      if (v.videoWidth > 0 && v.videoHeight > 0) {
                        setCameraReady(true);
                      }
                    }}
                    onCanPlay={(e) => {
                      const v = e.currentTarget;
                      if (v.videoWidth > 0 && v.videoHeight > 0) {
                        setCameraReady(true);
                      }
                    }}
                    aria-label="Live camera preview for capturing a food photograph"
                    className="w-full h-full object-cover"
                  />
                  {!cameraReady ? (
                    <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/50 text-white gap-2">
                      <Loader2 className="w-6 h-6 animate-spin" />
                      <span className="text-xs font-medium">Starting camera...</span>
                    </div>
                  ) : null}
                  <div className="pointer-events-none absolute inset-6 border-2 border-white/60 rounded-2xl" />
                </>
              ) : capturedImage ? (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={capturedImage.dataUrl}
                    alt="Captured food ready to retry"
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute bottom-3 left-3 px-2.5 py-1 rounded-lg bg-black/65 text-white text-[11px] font-mono">
                    Ready · {capturedImage.sizeKb} KB
                  </div>
                </>
              ) : (
                <div className="p-8 text-center space-y-3 max-w-sm">
                  <div className="w-12 h-12 rounded-2xl bg-light-secondary-container/70 dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container flex items-center justify-center mx-auto">
                    <Camera className="w-6 h-6" />
                  </div>
                  <h2 className="font-headline font-semibold text-lg">
                    Take a clear, well-lit photograph
                  </h2>
                  <p className="text-xs sm:text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant leading-relaxed">
                    Photos are automatically optimized in your browser for fast
                    freshness, nutrient, and medical suitability checks.
                  </p>
                </div>
              )}
            </div>

            {cameraError ? (
              <div
                role="alert"
                className="mx-5 mt-4 p-3.5 rounded-xl bg-warning/10 border border-warning/30 text-xs text-warning"
              >
                {cameraError}
              </div>
            ) : null}

            <div className="p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-center gap-3">
                {cameraActive ? (
                  <>
                    <button
                      type="button"
                      onClick={() => void captureFromCamera()}
                      disabled={identifying || !cameraReady}
                      className="min-h-[48px] px-6 py-3 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-semibold text-sm inline-flex items-center gap-2 hover:opacity-95 transition cursor-pointer disabled:opacity-50"
                    >
                      <Camera className="w-4 h-4" />
                      <span>{cameraReady ? 'Capture Photo' : 'Loading Camera...'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={stopCamera}
                      className="min-h-[48px] px-4 py-3 rounded-xl border border-light-outline-variant dark:border-dark-outline-variant text-sm font-medium hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition cursor-pointer"
                    >
                      Cancel Camera
                    </button>
                  </>
                ) : capturedImage && !identifying ? (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        void runIdentification(
                          capturedImage.base64,
                          capturedImage.mimeType,
                          capturedImage.dataUrl,
                          capturedImage.source,
                          capturedImage.sizeKb
                        )
                      }
                      className="min-h-[48px] px-5 py-3 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-semibold text-sm inline-flex items-center gap-2 hover:opacity-95 transition cursor-pointer"
                    >
                      <RotateCcw className="w-4 h-4" />
                      <span>Retry Scan</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="min-h-[48px] px-5 py-3 rounded-xl bg-light-surface-container dark:bg-dark-surface-container hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high font-semibold text-sm inline-flex items-center gap-2 transition cursor-pointer"
                    >
                      <Upload className="w-4 h-4" />
                      <span>Choose Different Photo</span>
                    </button>
                    <button
                      type="button"
                      onClick={resetScanner}
                      className="min-h-[48px] px-4 py-3 rounded-xl border border-light-outline-variant dark:border-dark-outline-variant text-sm font-medium hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition cursor-pointer"
                    >
                      Clear
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => void startCamera()}
                      disabled={identifying}
                      className="min-h-[48px] px-5 py-3 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-semibold text-sm inline-flex items-center gap-2 hover:opacity-95 transition cursor-pointer disabled:opacity-50"
                    >
                      <Camera className="w-4 h-4" />
                      <span>Open Camera</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={identifying}
                      className="min-h-[48px] px-5 py-3 rounded-xl bg-light-surface-container dark:bg-dark-surface-container hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high font-semibold text-sm inline-flex items-center gap-2 transition cursor-pointer disabled:opacity-50"
                    >
                      <Upload className="w-4 h-4" />
                      <span>Upload from Gallery</span>
                    </button>
                  </>
                )}
              </div>

              <div className="flex items-center justify-center pt-1">
                <label className="inline-flex items-center gap-2 text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={instantScanMode}
                    onChange={(e) => setInstantScanMode(e.target.checked)}
                    disabled={identifying}
                    className="w-4 h-4 rounded accent-light-primary dark:accent-dark-primary cursor-pointer"
                  />
                  <Zap className="w-3.5 h-3.5 text-light-primary dark:text-dark-primary" />
                  <span>
                    Instant Scan (automatically analyze &amp; save right after photo)
                  </span>
                </label>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleFileChange}
                className="hidden"
              />
            </div>
          </div>
        ) : (
          /* STEP 2: FOOD IDENTIFICATION, STORAGE & MEDICAL CONDITIONS */
          <form
            onSubmit={handleRunAssessment}
            className="rounded-3xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/50 dark:border-dark-outline-variant/50 p-5 sm:p-7 space-y-6"
          >
            {classification && !classification.isFoodDetected ? (
              <div
                role="alert"
                className="p-3.5 rounded-xl bg-warning/10 border border-warning/30 text-xs text-warning flex items-start gap-2"
              >
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  No clear food item was automatically detected. Enter the food
                  name below or retake the photo in clearer lighting.
                </span>
              </div>
            ) : null}

            <div className="flex flex-col sm:flex-row gap-5 items-start">
              {capturedImage ? (
                <div className="w-full sm:w-36 shrink-0 space-y-1.5">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={capturedImage.dataUrl}
                    alt={confirmedName || 'Captured food'}
                    className="w-full sm:w-36 h-36 rounded-2xl object-cover border border-light-outline-variant/40 dark:border-dark-outline-variant/40"
                  />
                  <p className="text-[11px] font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant text-center">
                    Optimized · {capturedImage.sizeKb} KB
                  </p>
                </div>
              ) : null}

              <div className="flex-1 space-y-3 w-full min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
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

            {/* Medical Conditions to Check */}
            <div className="p-4 rounded-2xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/40 dark:border-dark-outline-variant/40 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <HeartPulse className="w-4 h-4 text-light-primary dark:text-dark-primary" />
                  <p className="text-xs font-semibold">
                    Check Medical Condition Suitability (optional)
                  </p>
                </div>
                <Link
                  href="/nutrition"
                  className="text-[11px] font-medium text-light-primary dark:text-dark-primary hover:underline"
                >
                  Save defaults in Nutrition
                </Link>
              </div>
              <p className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Select any conditions to evaluate whether someone with that
                condition should eat this food. Active accuracy floor:{' '}
                <strong className="font-mono">
                  {activeThresholds.minConfidenceThreshold}% confidence
                </strong>{' '}
                · Max{' '}
                <strong className="font-mono">
                  {activeThresholds.maxCaloriesPerServing} kcal /{' '}
                  {activeThresholds.maxSugarGrams}g sugar /{' '}
                  {activeThresholds.maxSodiumMg}mg sodium
                </strong>
                .
              </p>

              <div className="flex flex-wrap gap-1.5">
                {MEDICAL_CONDITION_PRESETS.slice(0, 8).map((cond) => {
                  const active = selectedConditions.some(
                    (c) => c.toLowerCase() === cond.toLowerCase()
                  );
                  return (
                    <button
                      key={cond}
                      type="button"
                      onClick={() => toggleCondition(cond)}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer ${
                        active
                          ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary'
                          : 'bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/50 dark:border-dark-outline-variant/50 hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high'
                      }`}
                    >
                      {cond}
                    </button>
                  );
                })}
                {selectedConditions
                  .filter(
                    (c) =>
                      !MEDICAL_CONDITION_PRESETS.slice(0, 8).some(
                        (p) => p.toLowerCase() === c.toLowerCase()
                      )
                  )
                  .map((custom) => (
                    <span
                      key={custom}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary"
                    >
                      {custom}
                      <button
                        type="button"
                        onClick={() => toggleCondition(custom)}
                        aria-label={`Remove ${custom}`}
                        className="cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={customConditionInput}
                  onChange={(e) => setCustomConditionInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addCustomCondition();
                    }
                  }}
                  placeholder="Add another condition (e.g. Fatty Liver, Lactose Intolerance)..."
                  className="flex-1 min-w-0 min-h-[38px] px-3 py-1.5 rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/50 dark:border-dark-outline-variant/50 text-xs"
                />
                <button
                  type="button"
                  onClick={addCustomCondition}
                  className="min-h-[38px] px-3 rounded-xl border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-xs font-semibold inline-flex items-center gap-1 hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high transition cursor-pointer shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add</span>
                </button>
              </div>
            </div>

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
                  <span>Analyzing Freshness, Nutrients & Suitability...</span>
                </>
              ) : (
                <>
                  <ScanLine className="w-4 h-4" />
                  <span>
                    {existingItem
                      ? 'Run Fast Assessment & Update History'
                      : 'Run Fast Assessment & Save to My Food'}
                  </span>
                </>
              )}
            </button>
          </form>
        )}
          </>
        )}

        {/* Food Safety Boundary Notice */}
        <div className="p-4 rounded-2xl bg-warning/10 border border-warning/25 flex items-start gap-3 text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
          <ShieldAlert className="w-4 h-4 text-warning shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            <strong>Important:</strong> Visual scans separate{' '}
            <strong>visible condition</strong>,{' '}
            <strong>estimated freshness</strong>, and{' '}
            <strong>actual food safety</strong>. Nutrient figures and medical
            suitability notes are informational estimates and never replace
            medical care.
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
