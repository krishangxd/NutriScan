'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  Barcode,
  Camera,
  CheckCircle2,
  HeartPulse,
  Info,
  Loader2,
  Package,
  RotateCcw,
  Save,
  Search,
  ShieldAlert,
  Upload,
} from 'lucide-react';
import { useNutriScan } from '@/components/NutriScanProvider';
import { postAiJson } from '@/src/lib/api-client';
import {
  formatCategoryLabel,
  serializeMedicalGuidance,
  type BarcodeProductInfo,
  type MedicalVerdict,
} from '@/src/lib/types';

interface NativeBarcodeDetector {
  detect: (
    source: HTMLVideoElement | HTMLImageElement | ImageBitmap
  ) => Promise<Array<{ rawValue?: string }>>;
}

interface WindowWithBarcodeDetector extends Window {
  BarcodeDetector?: new (options?: {
    formats?: string[];
  }) => NativeBarcodeDetector;
}

const BARCODE_FORMATS = [
  'ean_13',
  'ean_8',
  'upc_a',
  'upc_e',
  'code_128',
  'code_39',
  'itf',
];

function nutriScoreBadgeClass(grade: string): string {
  switch (grade) {
    case 'A':
      return 'bg-emerald-600 text-white';
    case 'B':
      return 'bg-lime-600 text-white';
    case 'C':
      return 'bg-amber-500 text-white';
    case 'D':
      return 'bg-orange-600 text-white';
    case 'E':
      return 'bg-red-600 text-white';
    default:
      return 'bg-light-surface-container-high dark:bg-dark-surface-container-high';
  }
}

function novaBadgeClass(group: number): string {
  switch (group) {
    case 1:
      return 'bg-emerald-600 text-white';
    case 2:
      return 'bg-lime-600 text-white';
    case 3:
      return 'bg-amber-500 text-white';
    case 4:
      return 'bg-red-600 text-white';
    default:
      return 'bg-light-surface-container-high dark:bg-dark-surface-container-high';
  }
}

function levelBadgeClass(level: string | null): string {
  if (level === 'low') return 'bg-success/15 text-success';
  if (level === 'moderate') return 'bg-warning/15 text-warning';
  if (level === 'high') {
    return 'bg-light-error-container dark:bg-dark-error-container text-light-on-error-container dark:text-dark-on-error-container';
  }
  return 'bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant';
}

function verdictStyle(verdict: MedicalVerdict): string {
  if (verdict === 'Generally compatible') {
    return 'bg-success/15 text-success border-success/30';
  }
  if (verdict === 'Generally avoid') {
    return 'bg-light-error-container/80 dark:bg-dark-error-container/80 text-light-on-error-container dark:text-dark-on-error-container border-light-error/30 dark:border-dark-error/30';
  }
  return 'bg-warning/15 text-warning border-warning/30';
}

export function BarcodeScannerPanel() {
  const router = useRouter();
  const { nutritionProfile, saveScanAssessment } = useNutriScan();

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const zxingControlsRef = useRef<{ stop: () => void } | null>(null);
  const rafRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const scanLockedRef = useRef(false);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const [manualCode, setManualCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [product, setProduct] = useState<BarcodeProductInfo | null>(null);
  const [servingView, setServingView] = useState<'100g' | 'serving'>('100g');

  const stopBarcodeCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (zxingControlsRef.current) {
      try {
        zxingControlsRef.current.stop();
      } catch {
        // ignore stop errors
      }
      zxingControlsRef.current = null;
    }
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
    return () => stopBarcodeCamera();
  }, [stopBarcodeCamera]);

  const lookupBarcode = useCallback(
    async (rawCode: string) => {
      const cleaned = rawCode.replace(/[\s-]+/g, '').trim();
      if (!/^\d{6,14}$/.test(cleaned)) {
        setError('Please enter or scan a valid 6 to 14 digit product barcode.');
        return;
      }

      stopBarcodeCamera();
      setManualCode(cleaned);
      setError(null);
      setCameraError(null);
      setLoading(true);
      setServingView('100g');

      try {
        const res = await postAiJson<{ product: BarcodeProductInfo }>(
          '/api/scanning/barcode',
          {
            barcode: cleaned,
            medicalConditions: nutritionProfile?.medicalConditions ?? [],
          },
          30000
        );
        setProduct(res.product);
      } catch (err) {
        setProduct(null);
        setError(
          err instanceof Error
            ? err.message
            : 'Could not look up that barcode right now.'
        );
      } finally {
        setLoading(false);
        scanLockedRef.current = false;
      }
    },
    [nutritionProfile, stopBarcodeCamera]
  );

  // Start live decoding once the <video> element mounts
  useEffect(() => {
    if (!cameraActive || !videoRef.current) return;
    let cancelled = false;
    scanLockedRef.current = false;

    const startDecoder = async () => {
      const video = videoRef.current;
      if (!video) return;

      const win = window as WindowWithBarcodeDetector;
      const hasNativeDetector = typeof win.BarcodeDetector === 'function';

      if (hasNativeDetector && win.BarcodeDetector) {
        try {
          let stream: MediaStream;
          try {
            stream = await navigator.mediaDevices.getUserMedia({
              video: {
                facingMode: { ideal: 'environment' },
                width: { ideal: 1280 },
                height: { ideal: 720 },
              },
              audio: false,
            });
          } catch {
            stream = await navigator.mediaDevices.getUserMedia({
              video: true,
              audio: false,
            });
          }

          if (cancelled) {
            stream.getTracks().forEach((t) => t.stop());
            return;
          }

          streamRef.current = stream;
          video.srcObject = stream;
          await video.play().catch(() => {});

          const detector = new win.BarcodeDetector({
            formats: BARCODE_FORMATS,
          });

          let lastCheck = 0;
          const scanLoop = async (ts: number) => {
            if (cancelled || scanLockedRef.current) return;
            if (video.readyState >= 2 && video.videoWidth > 0) {
              setCameraReady(true);
              if (ts - lastCheck > 180) {
                lastCheck = ts;
                try {
                  const codes = await detector.detect(video);
                  const found = codes.find(
                    (c) =>
                      typeof c.rawValue === 'string' &&
                      /^\d{6,14}$/.test(c.rawValue.trim())
                  );
                  if (found?.rawValue && !scanLockedRef.current) {
                    scanLockedRef.current = true;
                    void lookupBarcode(found.rawValue.trim());
                    return;
                  }
                } catch {
                  // Ignore single-frame detection errors
                }
              }
            }
            rafRef.current = requestAnimationFrame((nextTs) => {
              void scanLoop(nextTs);
            });
          };

          rafRef.current = requestAnimationFrame((ts) => {
            void scanLoop(ts);
          });
          return;
        } catch {
          // Fall through to ZXing universal decoder below
        }
      }

      // Universal fallback using @zxing/browser (Safari, iOS, Firefox, Desktop)
      try {
        const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] =
          await Promise.all([
            import('@zxing/browser'),
            import('@zxing/library'),
          ]);

        if (cancelled || !videoRef.current) return;

        const hints = new Map();
        hints.set(DecodeHintType.POSSIBLE_FORMATS, [
          BarcodeFormat.EAN_13,
          BarcodeFormat.EAN_8,
          BarcodeFormat.UPC_A,
          BarcodeFormat.UPC_E,
          BarcodeFormat.CODE_128,
          BarcodeFormat.CODE_39,
          BarcodeFormat.ITF,
        ]);
        hints.set(DecodeHintType.TRY_HARDER, true);

        const reader = new BrowserMultiFormatReader(hints, {
          delayBetweenScanAttempts: 200,
        });

        const controls = await reader.decodeFromConstraints(
          {
            video: {
              facingMode: { ideal: 'environment' },
            },
            audio: false,
          },
          videoRef.current,
          (result) => {
            if (cancelled || scanLockedRef.current || !result) return;
            const raw = result.getText().replace(/[\s-]+/g, '').trim();
            if (/^\d{6,14}$/.test(raw)) {
              scanLockedRef.current = true;
              void lookupBarcode(raw);
            }
          }
        );

        if (cancelled) {
          controls.stop();
          return;
        }

        zxingControlsRef.current = controls;
        setCameraReady(true);
      } catch {
        if (!cancelled) {
          stopBarcodeCamera();
          setCameraError(
            'Camera permission was denied or no camera is available. You can upload a barcode photo or type the barcode numbers below.'
          );
        }
      }
    };

    void startDecoder();

    return () => {
      cancelled = true;
    };
  }, [cameraActive, lookupBarcode, stopBarcodeCamera]);

  const handleStartCamera = () => {
    setError(null);
    setCameraError(null);
    setProduct(null);
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      setCameraError(
        'Live camera scanning is not supported in this browser. Upload a barcode photo or type the digits below.'
      );
      return;
    }
    setCameraReady(false);
    setCameraActive(true);
  };

  const handleBarcodeImageUpload = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    setError(null);
    setCameraError(null);
    stopBarcodeCamera();

    const objectUrl = URL.createObjectURL(file);
    try {
      let decoded: string | null = null;
      const win = window as WindowWithBarcodeDetector;

      if (typeof win.BarcodeDetector === 'function') {
        try {
          const img = await new Promise<HTMLImageElement>((resolve, reject) => {
            const el = new Image();
            el.onload = () => resolve(el);
            el.onerror = () => reject(new Error('Could not decode image.'));
            el.src = objectUrl;
          });
          const detector = new win.BarcodeDetector({ formats: BARCODE_FORMATS });
          const results = await detector.detect(img);
          const match = results.find(
            (r) =>
              typeof r.rawValue === 'string' &&
              /^\d{6,14}$/.test(r.rawValue.trim())
          );
          if (match?.rawValue) decoded = match.rawValue.trim();
        } catch {
          // Fall through to ZXing
        }
      }

      if (!decoded) {
        const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] =
          await Promise.all([
            import('@zxing/browser'),
            import('@zxing/library'),
          ]);
        const hints = new Map();
        hints.set(DecodeHintType.POSSIBLE_FORMATS, [
          BarcodeFormat.EAN_13,
          BarcodeFormat.EAN_8,
          BarcodeFormat.UPC_A,
          BarcodeFormat.UPC_E,
          BarcodeFormat.CODE_128,
          BarcodeFormat.CODE_39,
          BarcodeFormat.ITF,
        ]);
        hints.set(DecodeHintType.TRY_HARDER, true);
        const reader = new BrowserMultiFormatReader(hints);
        const result = await reader.decodeFromImageUrl(objectUrl);
        const text = result.getText().replace(/[\s-]+/g, '').trim();
        if (/^\d{6,14}$/.test(text)) {
          decoded = text;
        }
      }

      if (!decoded) {
        setError(
          'Could not read a barcode in that photo. Make sure the lines are sharp and well-lit, or type the barcode digits below.'
        );
        return;
      }

      await lookupBarcode(decoded);
    } catch {
      setError(
        'No barcode could be detected in that image. Try holding the barcode flatter and brighter, or type the digits directly.'
      );
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  };

  const handleSaveToMyFood = async () => {
    if (!product) return;
    setSaving(true);
    setError(null);
    try {
      const displayName = product.brand
        ? `${product.productName} (${product.brand})`.slice(0, 120)
        : product.productName.slice(0, 120);

      const saved = await saveScanAssessment({
        name: displayName,
        category: product.category,
        quantityAmount: 1,
        quantityUnit: product.quantity || 'pack',
        purchaseDate: '',
        openingDate: '',
        storageLocation: product.suggestedStorageLocation || 'Pantry',
        storageConditions: product.barcode
          ? `Packaged barcode ${product.barcode}`
          : '',
        capturedSource: 'camera',
        photoId: '',
        visibleCondition: `Packaged product (${product.barcode})${product.brand ? ` by ${product.brand}` : ''}. ${product.healthSummary}`,
        abnormalities: product.allergens.length
          ? [`Allergens: ${product.allergens.join(', ')}`]
          : [],
        estimatedFreshness:
          'Check the best-before or expiry date printed on the package.',
        suitabilityStatus: 'suitable_for_use',
        confidenceScore: 95,
        uncertaintyLevel: 'Low',
        uncertaintyNote:
          'Nutrition facts and ingredient disclosures were fetched directly from packaged product barcode records (Open Food Facts). Always verify the physical label for recent recipe changes.',
        canDetermine: [
          'Official packaged nutrition facts per 100g / serving',
          'Disclosed ingredients, allergens, additives, Nutri-Score, and NOVA group',
          'Informational medical condition suitability notes based on label values',
        ],
        cannotDetermine: [
          'Printed expiry / best-before date on your physical package',
          'Seal integrity, storage temperature history, or unreported factory cross-contact',
        ],
        storageRecommendation: product.storageRecommendation,
        caloriesNote: product.caloriesNote,
        keyNutrients: product.keyNutrients,
        medicalGuidance: serializeMedicalGuidance(product.medicalGuidance),
        modelVersion: 'open-food-facts+groq',
      });

      router.push(
        `/analysis?itemId=${encodeURIComponent(saved.foodItem.id)}&scanId=${encodeURIComponent(saved.scan.id)}`
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not save packaged product.'
      );
    } finally {
      setSaving(false);
    }
  };

  const activeNutrients =
    product && servingView === 'serving' && product.nutrientsPerServing
      ? product.nutrientsPerServing
      : product?.nutrientsPer100g ?? null;

  return (
    <div className="space-y-5">
      {error ? (
        <div
          role="alert"
          className="p-4 rounded-2xl bg-light-error-container/75 dark:bg-dark-error-container/75 text-light-on-error-container dark:text-dark-on-error-container text-sm flex items-start gap-2.5"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      ) : null}

      {/* Scanner & Input Card */}
      {!product ? (
        <div className="rounded-3xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/50 dark:border-dark-outline-variant/50 overflow-hidden">
          <div className="relative aspect-[16/10] sm:aspect-[16/9] bg-light-surface-container dark:bg-dark-surface-container flex flex-col items-center justify-center overflow-hidden">
            {loading ? (
              <div className="flex flex-col items-center justify-center p-6 text-center space-y-2.5">
                <Loader2 className="w-7 h-7 animate-spin text-light-primary dark:text-dark-primary" />
                <p className="font-headline font-semibold text-base">
                  Fetching product nutrition &amp; ingredients...
                </p>
                <p className="text-xs font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Barcode {manualCode}
                </p>
              </div>
            ) : cameraActive ? (
              <>
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  aria-label="Live camera preview for scanning a packaged food barcode"
                  className="w-full h-full object-cover"
                />
                {!cameraReady ? (
                  <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/55 text-white gap-2">
                    <Loader2 className="w-6 h-6 animate-spin" />
                    <span className="text-xs font-medium">
                      Starting barcode scanner...
                    </span>
                  </div>
                ) : (
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center p-6">
                    <div className="w-full max-w-xs h-32 border-2 border-white/85 rounded-2xl relative flex items-center justify-center">
                      <div className="w-[88%] h-0.5 bg-red-500/90 shadow-sm" />
                    </div>
                    <p className="mt-3 px-3 py-1 rounded-full bg-black/65 text-white text-xs font-medium">
                      Align the barcode lines inside the box
                    </p>
                  </div>
                )}
              </>
            ) : (
              <div className="p-8 text-center space-y-3 max-w-md">
                <div className="w-12 h-12 rounded-2xl bg-light-secondary-container/70 dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container flex items-center justify-center mx-auto">
                  <Barcode className="w-6 h-6" />
                </div>
                <h2 className="font-headline font-semibold text-lg">
                  Scan Any Packaged Food Barcode
                </h2>
                <p className="text-xs sm:text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant leading-relaxed">
                  Point your camera at any EAN or UPC barcode to get full
                  nutrition facts, ingredients, allergens, Nutri-Score, NOVA
                  processing level, and medical suitability.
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

          <div className="p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-center gap-3">
              {cameraActive ? (
                <button
                  type="button"
                  onClick={stopBarcodeCamera}
                  className="min-h-[48px] px-5 py-3 rounded-xl border border-light-outline-variant dark:border-dark-outline-variant text-sm font-semibold hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition cursor-pointer"
                >
                  Stop Barcode Camera
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={handleStartCamera}
                    disabled={loading}
                    className="min-h-[48px] px-5 py-3 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-semibold text-sm inline-flex items-center gap-2 hover:opacity-95 transition cursor-pointer disabled:opacity-50"
                  >
                    <Camera className="w-4 h-4" />
                    <span>Scan Barcode with Camera</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={loading}
                    className="min-h-[48px] px-5 py-3 rounded-xl bg-light-surface-container dark:bg-dark-surface-container hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high font-semibold text-sm inline-flex items-center gap-2 transition cursor-pointer disabled:opacity-50"
                  >
                    <Upload className="w-4 h-4" />
                    <span>Upload Barcode Photo</span>
                  </button>
                </>
              )}

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={(e) => void handleBarcodeImageUpload(e)}
                className="hidden"
              />
            </div>

            <div className="relative flex items-center py-1">
              <div className="flex-1 border-t border-light-outline-variant/40 dark:border-dark-outline-variant/40" />
              <span className="px-3 text-[11px] font-semibold uppercase tracking-wider text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Or enter barcode digits
              </span>
              <div className="flex-1 border-t border-light-outline-variant/40 dark:border-dark-outline-variant/40" />
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void lookupBarcode(manualCode);
              }}
              className="flex flex-col sm:flex-row gap-2.5"
            >
              <input
                type="text"
                inputMode="numeric"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                placeholder="Enter EAN / UPC number (e.g. 3017620422003)"
                aria-label="Enter packaged food barcode digits"
                className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-light-primary dark:focus:ring-dark-primary"
              />
              <button
                type="submit"
                disabled={loading || !manualCode.trim()}
                className="min-h-[46px] px-5 py-2.5 rounded-xl bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container font-semibold text-sm inline-flex items-center justify-center gap-2 hover:opacity-90 transition cursor-pointer disabled:opacity-50 shrink-0"
              >
                <Search className="w-4 h-4" />
                <span>Look Up</span>
              </button>
            </form>
          </div>
        </div>
      ) : (
        /* Full Packaged Product Info Card */
        <div className="space-y-5">
          <div className="rounded-3xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/50 dark:border-dark-outline-variant/50 p-5 sm:p-7 space-y-6">
            {/* Top Product Overview */}
            <div className="flex flex-col sm:flex-row gap-5 items-start">
              {product.imageUrl ? (
                <div className="w-28 h-28 sm:w-32 sm:h-32 rounded-2xl bg-white border border-light-outline-variant/40 dark:border-dark-outline-variant/40 overflow-hidden shrink-0 flex items-center justify-center p-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={product.imageUrl}
                    alt={product.productName}
                    className="max-w-full max-h-full object-contain"
                  />
                </div>
              ) : (
                <div className="w-28 h-28 sm:w-32 sm:h-32 rounded-2xl bg-light-surface-container dark:bg-dark-surface-container flex items-center justify-center shrink-0">
                  <Package className="w-8 h-8 text-light-on-surface-variant dark:text-dark-on-surface-variant" />
                </div>
              )}

              <div className="flex-1 min-w-0 space-y-2.5">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="inline-flex items-center gap-1 font-semibold text-success">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Verified Barcode</span>
                  </span>
                  <span className="font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    {product.barcode}
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant font-medium">
                    {formatCategoryLabel(product.category)}
                  </span>
                </div>

                <div>
                  <h2 className="font-headline text-xl sm:text-2xl font-bold leading-snug">
                    {product.productName}
                  </h2>
                  <p className="text-xs sm:text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
                    {[product.brand, product.quantity, product.servingSize ? `Serving: ${product.servingSize}` : '']
                      .filter(Boolean)
                      .join(' · ') || 'Packaged food product'}
                  </p>
                </div>

                {/* Scores Row */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {product.nutriScore ? (
                    <span
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold ${nutriScoreBadgeClass(
                        product.nutriScore
                      )}`}
                    >
                      Nutri-Score {product.nutriScore}
                    </span>
                  ) : null}
                  {product.novaGroup ? (
                    <span
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold ${novaBadgeClass(
                        product.novaGroup
                      )}`}
                    >
                      NOVA {product.novaGroup}
                    </span>
                  ) : null}
                  {product.ecoScore ? (
                    <span
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold ${nutriScoreBadgeClass(
                        product.ecoScore
                      )}`}
                    >
                      Eco-Score {product.ecoScore}
                    </span>
                  ) : null}
                </div>

                {product.novaLabel ? (
                  <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    <strong>Processing:</strong> {product.novaLabel}
                  </p>
                ) : null}
              </div>
            </div>

            {/* Summary & Storage */}
            <div className="p-4 rounded-2xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/40 dark:border-dark-outline-variant/40 space-y-2 text-xs sm:text-sm">
              <p className="leading-relaxed">{product.healthSummary}</p>
              <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                <strong>Storage:</strong> {product.storageRecommendation}
              </p>
            </div>

            {/* Allergens Alert */}
            {product.allergens.length > 0 || product.traces.length > 0 ? (
              <div className="p-4 rounded-2xl bg-warning/10 border border-warning/30 space-y-1.5 text-xs">
                <div className="flex items-center gap-2 font-semibold text-warning">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>Allergen &amp; Trace Disclosures</span>
                </div>
                {product.allergens.length > 0 ? (
                  <p>
                    <strong>Contains:</strong> {product.allergens.join(', ')}
                  </p>
                ) : null}
                {product.traces.length > 0 ? (
                  <p className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    <strong>May contain traces of:</strong>{' '}
                    {product.traces.join(', ')}
                  </p>
                ) : null}
              </div>
            ) : null}

            {/* Nutrition Facts */}
            {activeNutrients ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-headline font-semibold text-base">
                    Nutrition Facts
                  </h3>
                  {product.nutrientsPerServing ? (
                    <div className="inline-flex rounded-xl bg-light-surface-container dark:bg-dark-surface-container p-1 text-xs">
                      <button
                        type="button"
                        onClick={() => setServingView('100g')}
                        className={`px-3 py-1 rounded-lg font-semibold transition cursor-pointer ${
                          servingView === '100g'
                            ? 'bg-light-surface-container-lowest dark:bg-dark-surface-container-high shadow-xs'
                            : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
                        }`}
                      >
                        Per 100g
                      </button>
                      <button
                        type="button"
                        onClick={() => setServingView('serving')}
                        className={`px-3 py-1 rounded-lg font-semibold transition cursor-pointer ${
                          servingView === 'serving'
                            ? 'bg-light-surface-container-lowest dark:bg-dark-surface-container-high shadow-xs'
                            : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
                        }`}
                      >
                        Per Serving
                      </button>
                    </div>
                  ) : (
                    <span className="text-xs font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Per 100g
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="p-3 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/40 dark:border-dark-outline-variant/40">
                    <p className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Calories
                    </p>
                    <p className="font-headline font-bold text-lg">
                      {activeNutrients.calories}{' '}
                      <span className="text-xs font-normal">kcal</span>
                    </p>
                  </div>
                  <div className="p-3 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/40 dark:border-dark-outline-variant/40">
                    <p className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Protein
                    </p>
                    <p className="font-headline font-bold text-lg">
                      {activeNutrients.proteinGrams}g
                    </p>
                  </div>
                  <div className="p-3 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/40 dark:border-dark-outline-variant/40">
                    <p className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Carbs
                    </p>
                    <p className="font-headline font-bold text-lg">
                      {activeNutrients.carbsGrams}g
                    </p>
                  </div>
                  <div className="p-3 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/40 dark:border-dark-outline-variant/40">
                    <div className="flex items-center justify-between gap-1">
                      <p className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        Sugars
                      </p>
                      {product.nutrientLevels.sugars ? (
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase ${levelBadgeClass(
                            product.nutrientLevels.sugars
                          )}`}
                        >
                          {product.nutrientLevels.sugars}
                        </span>
                      ) : null}
                    </div>
                    <p className="font-headline font-bold text-lg">
                      {activeNutrients.sugarGrams}g
                    </p>
                  </div>
                  <div className="p-3 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/40 dark:border-dark-outline-variant/40">
                    <div className="flex items-center justify-between gap-1">
                      <p className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        Total Fat
                      </p>
                      {product.nutrientLevels.fat ? (
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase ${levelBadgeClass(
                            product.nutrientLevels.fat
                          )}`}
                        >
                          {product.nutrientLevels.fat}
                        </span>
                      ) : null}
                    </div>
                    <p className="font-headline font-bold text-lg">
                      {activeNutrients.fatGrams}g
                    </p>
                  </div>
                  <div className="p-3 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/40 dark:border-dark-outline-variant/40">
                    <div className="flex items-center justify-between gap-1">
                      <p className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        Sat. Fat
                      </p>
                      {product.nutrientLevels.saturatedFat ? (
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase ${levelBadgeClass(
                            product.nutrientLevels.saturatedFat
                          )}`}
                        >
                          {product.nutrientLevels.saturatedFat}
                        </span>
                      ) : null}
                    </div>
                    <p className="font-headline font-bold text-lg">
                      {activeNutrients.saturatedFatGrams}g
                    </p>
                  </div>
                  <div className="p-3 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/40 dark:border-dark-outline-variant/40">
                    <p className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Fiber
                    </p>
                    <p className="font-headline font-bold text-lg">
                      {activeNutrients.fiberGrams}g
                    </p>
                  </div>
                  <div className="p-3 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/40 dark:border-dark-outline-variant/40">
                    <div className="flex items-center justify-between gap-1">
                      <p className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        Sodium
                      </p>
                      {product.nutrientLevels.salt ? (
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase ${levelBadgeClass(
                            product.nutrientLevels.salt
                          )}`}
                        >
                          {product.nutrientLevels.salt}
                        </span>
                      ) : null}
                    </div>
                    <p className="font-headline font-bold text-lg">
                      {activeNutrients.sodiumMg}{' '}
                      <span className="text-xs font-normal">mg</span>
                    </p>
                  </div>
                </div>
              </div>
            ) : null}

            {/* Ingredients & Additives */}
            <div className="space-y-3">
              <h3 className="font-headline font-semibold text-base">
                Ingredients &amp; Product Details
              </h3>
              <p className="text-xs sm:text-sm leading-relaxed text-light-on-surface-variant dark:text-dark-on-surface-variant">
                {product.ingredientsText ||
                  'Ingredient list was not provided for this barcode entry.'}
              </p>

              {product.additives.length > 0 ? (
                <div className="text-xs">
                  <span className="font-semibold">Additives: </span>
                  <span className="font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    {product.additives.join(', ')}
                  </span>
                </div>
              ) : null}

              {product.labels.length > 0 ? (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {product.labels.map((lbl) => (
                    <span
                      key={lbl}
                      className="px-2.5 py-1 rounded-lg text-[11px] font-medium bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant"
                    >
                      {lbl}
                    </span>
                  ))}
                </div>
              ) : null}

              {(product.packaging || product.countries || product.stores) ? (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  {product.packaging ? (
                    <p>
                      <strong>Packaging:</strong> {product.packaging}
                    </p>
                  ) : null}
                  {product.countries ? (
                    <p>
                      <strong>Markets:</strong> {product.countries}
                    </p>
                  ) : null}
                  {product.stores ? (
                    <p>
                      <strong>Stores:</strong> {product.stores}
                    </p>
                  ) : null}
                </div>
              ) : null}
            </div>

            {/* Medical Condition Suitability */}
            {product.medicalGuidance.length > 0 ? (
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <HeartPulse className="w-4 h-4 text-light-primary dark:text-dark-primary" />
                  <h3 className="font-headline font-semibold text-base">
                    Medical Condition Suitability
                  </h3>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {product.medicalGuidance.map((item) => (
                    <div
                      key={item.condition}
                      className="p-3.5 rounded-2xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/40 dark:border-dark-outline-variant/40 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold">
                          {item.condition}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[11px] font-semibold border ${verdictStyle(
                            item.verdict
                          )}`}
                        >
                          {item.verdict}
                        </span>
                      </div>
                      <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant leading-relaxed">
                        {item.reason}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {/* Action Buttons */}
            <div className="flex flex-col sm:flex-row gap-3 pt-2">
              <button
                type="button"
                onClick={() => void handleSaveToMyFood()}
                disabled={saving}
                className="flex-1 min-h-[48px] px-5 py-3 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-semibold text-sm inline-flex items-center justify-center gap-2 hover:opacity-95 transition cursor-pointer disabled:opacity-50"
              >
                {saving ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Saving to My Food...</span>
                  </>
                ) : (
                  <>
                    <Save className="w-4 h-4" />
                    <span>Save to My Food &amp; View Full Report</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setProduct(null);
                  setManualCode('');
                  setError(null);
                }}
                className="min-h-[48px] px-5 py-3 rounded-xl border border-light-outline-variant dark:border-dark-outline-variant text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Scan Another Barcode</span>
              </button>
            </div>

            <p className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant flex items-center gap-1.5">
              <Info className="w-3.5 h-3.5 shrink-0" />
              <span>
                Product data sourced from {product.source}. Always check the
                physical label for latest ingredients and allergen warnings.
              </span>
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
