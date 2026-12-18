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
  Layers,
  Loader2,
  Plus,
  RotateCcw,
  ScanLine,
  ShieldAlert,
  Sparkles,
  Trash2,
  Upload,
  Utensils,
  X,
  Zap,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { BarcodeScannerPanel } from '@/components/BarcodeScannerPanel';
import {
  FssaiComparisonCard,
  FssaiIngredientsCard,
  HealthVerdictCard,
} from '@/components/HealthFssaiSections';
import { useNutriScan } from '@/components/NutriScanProvider';
import { postAiJson } from '@/src/lib/api-client';
import {
  evaluateNutrientThresholds,
  normalizeThresholds,
} from '@/src/lib/nutrition-thresholds';
import { localPhotoStorage } from '@/src/lib/photo-storage';
import {
  FOOD_CATEGORIES,
  MEDICAL_CONDITION_PRESETS,
  STORAGE_LOCATIONS,
  serializeFssaiComparisons,
  serializeFssaiIngredients,
  serializeMedicalGuidance,
  serializeNutritionFactors,
  type AnalyzeFoodResponse,
  type DetectedFoodItem,
  type FoodCategory,
  type FoodClassificationResult,
} from '@/src/lib/types';

const MAX_SCAN_DIMENSION = 1088;
const SCAN_JPEG_QUALITY = 0.85;

interface EditableDetectedItem extends DetectedFoodItem {
  selected: boolean;
}

async function compressFileToDataUrl(file: File): Promise<{
  dataUrl: string;
  base64: string;
  mimeType: 'image/jpeg';
  sizeKb: number;
}> {
  if (file.type && !file.type.startsWith('image/')) {
    throw new Error(
      'Please choose an image file (JPEG, PNG, WebP, or phone photo).'
    );
  }

  let bitmap: ImageBitmap | null = null;
  try {
    if (typeof createImageBitmap === 'function') {
      bitmap = await createImageBitmap(file);
    }
  } catch {
    bitmap = null;
  }

  if (bitmap) {
    try {
      let width = bitmap.width;
      let height = bitmap.height;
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
      if (!ctx) throw new Error('Browser image processing is unavailable.');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(bitmap, 0, 0, width, height);
      const dataUrl = canvas.toDataURL('image/jpeg', SCAN_JPEG_QUALITY);
      const base64 = dataUrl.split(',')[1] || '';
      if (base64.length < 64) {
        throw new Error('Could not encode image. Please try another photo.');
      }
      const sizeKb = Math.max(1, Math.round((base64.length * 3) / 4 / 1024));
      return { dataUrl, base64, mimeType: 'image/jpeg', sizeKb };
    } finally {
      bitmap.close();
    }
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
  const nativeCameraInputRef = useRef<HTMLInputElement | null>(null);

  const [scanMode, setScanMode] = useState<'photo' | 'barcode'>(initialMode);
  const [step, setStep] = useState<'capture' | 'identify'>('capture');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [instantScanMode, setInstantScanMode] = useState(false);
  const [photoHint, setPhotoHint] = useState('');
  const [quickDescribeInput, setQuickDescribeInput] = useState('');

  const [capturedImage, setCapturedImage] = useState<{
    dataUrl: string;
    base64: string;
    mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
    source: 'camera' | 'gallery';
    sizeKb: number;
  } | null>(null);

  const [classification, setClassification] =
    useState<FoodClassificationResult | null>(null);
  const [detectedItems, setDetectedItems] = useState<EditableDetectedItem[]>(
    []
  );
  const [saveMode, setSaveMode] = useState<'individual' | 'meal'>('meal');
  const [newManualItemName, setNewManualItemName] = useState('');

  const [identifying, setIdentifying] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string>(
    'Identifying food items...'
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
    existingItem?.quantityUnit || 'serving'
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

  // Medical conditions to check during this scan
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

  const selectedDetectedItems = useMemo(
    () => detectedItems.filter((item) => item.selected && item.name.trim()),
    [detectedItems]
  );

  const selectedTotals = useMemo(() => {
    if (selectedDetectedItems.length === 0) return null;
    return {
      calories: selectedDetectedItems.reduce((s, i) => s + (i.calories || 0), 0),
      proteinGrams: Number(
        selectedDetectedItems
          .reduce((s, i) => s + (i.proteinGrams || 0), 0)
          .toFixed(1)
      ),
      carbsGrams: Number(
        selectedDetectedItems
          .reduce((s, i) => s + (i.carbsGrams || 0), 0)
          .toFixed(1)
      ),
      fatGrams: Number(
        selectedDetectedItems
          .reduce((s, i) => s + (i.fatGrams || 0), 0)
          .toFixed(1)
      ),
      fiberGrams: Number(
        selectedDetectedItems
          .reduce((s, i) => s + (i.fiberGrams || 0), 0)
          .toFixed(1)
      ),
      sugarGrams: Number(
        selectedDetectedItems
          .reduce((s, i) => s + (i.sugarGrams || 0), 0)
          .toFixed(1)
      ),
      sodiumMg: selectedDetectedItems.reduce((s, i) => s + (i.sodiumMg || 0), 0),
    };
  }, [selectedDetectedItems]);

  const liveThresholdAlerts = useMemo(() => {
    if (!selectedTotals || selectedTotals.calories <= 0) return [];
    return evaluateNutrientThresholds(selectedTotals, activeThresholds);
  }, [selectedTotals, activeThresholds]);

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

  useEffect(() => {
    if (!cameraActive || !streamRef.current || !videoRef.current) return;
    const video = videoRef.current;
    video.srcObject = streamRef.current;
    void video.play().catch(() => {});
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
        'Live camera preview is unavailable here. Use "Take Photo" or "Upload Photo" instead.'
      );
      return;
    }

    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 960 },
          },
          audio: false,
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: false,
        });
      }
      streamRef.current = stream;
      setCameraActive(true);
    } catch {
      setCameraError(
        'Camera permission was denied or unavailable. Use "Take Photo" or upload/drop an image from your device.'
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
    } | null;
    foodName: string;
    category: FoodCategory;
    qtyAmount: string;
    qtyUnit: string;
    storageLoc: string;
    cls: FoodClassificationResult | null;
    itemsForSave: EditableDetectedItem[];
    mode: 'individual' | 'meal';
  }) => {
    const itemsList = params.itemsForSave.filter((it) => it.name.trim());
    const payload: Record<string, unknown> = {
      confirmedFoodName: params.foodName,
      confirmedCategory: params.category,
      classificationConfidence: params.cls?.classificationConfidence ?? 75,
      medicalConditions: selectedConditions,
      thresholds: activeThresholds,
      ...(nutritionProfile?.age !== undefined
        ? { userAge: nutritionProfile.age }
        : {}),
      detectedItems: itemsList.map((it) => ({
        name: it.name.trim(),
        category: it.category,
        estimatedPortion: it.estimatedPortion,
        calories: it.calories,
        proteinGrams: it.proteinGrams,
        carbsGrams: it.carbsGrams,
        fatGrams: it.fatGrams,
      })),
      ...(params.cls?.nutrientsPer100g
        ? { nutrientsPer100g: params.cls.nutrientsPer100g }
        : {}),
      ...(params.cls?.fssaiIngredients &&
      params.cls.fssaiIngredients.length > 0
        ? { estimatedIngredients: params.cls.fssaiIngredients }
        : {}),
      userContext: {
        ...(purchaseDate ? { purchaseDate } : {}),
        ...(openingDate ? { openingDate } : {}),
        storageLocation: params.storageLoc,
        ...(storageConditions.trim()
          ? { storageConditions: storageConditions.trim() }
          : {}),
      },
    };

    if (params.cls?.visualInspection?.visibleConditionSummary) {
      payload.visualInspection = params.cls.visualInspection;
    } else if (params.image && params.image.base64.length >= 64) {
      payload.imageBase64 = params.image.base64;
      payload.mimeType = params.image.mimeType;
    } else {
      payload.visualInspection = {
        visibleConditionSummary:
          'Assessment requested from user food description without a photograph.',
        abnormalities: [],
        hasConcerningVisualCues: false,
      };
    }

    const res = await postAiJson<{ analysis: AnalyzeFoodResponse }>(
      '/api/assessments/analyze',
      payload
    );

    const photoId = params.image?.dataUrl
      ? await localPhotoStorage.savePhoto(params.image.dataUrl)
      : '';

    const parsedQty = Number(params.qtyAmount);
    const shouldSplitItems =
      !existingItem &&
      params.mode === 'individual' &&
      itemsList.length > 1;

    if (shouldSplitItems) {
      let firstSaved: { foodItemId: string; scanId: string } | null = null;
      for (const component of itemsList) {
        const compKeyNutrients = [
          `Calories: ~${component.calories} kcal (${component.estimatedPortion})`,
          `Protein: ~${component.proteinGrams}g`,
          `Carbs: ~${component.carbsGrams}g`,
          `Fat: ~${component.fatGrams}g`,
          `Fiber: ~${component.fiberGrams}g`,
          `Sugar: ~${component.sugarGrams}g`,
          `Sodium: ~${component.sodiumMg}mg`,
        ];
        const savedItem = await saveScanAssessment({
          name: component.name.trim(),
          category: component.category,
          quantityAmount: component.quantityAmount || 1,
          quantityUnit: component.quantityUnit || 'serving',
          purchaseDate,
          openingDate,
          storageLocation:
            component.suggestedStorageLocation || params.storageLoc,
          storageConditions: storageConditions.trim(),
          capturedSource: params.image?.source || 'gallery',
          photoId,
          visibleCondition:
            component.visibleCues || res.analysis.visibleCondition,
          abnormalities: res.analysis.abnormalities,
          estimatedFreshness: res.analysis.estimatedFreshness,
          suitabilityStatus: res.analysis.suitabilityStatus,
          confidenceScore: Math.min(
            95,
            Math.max(25, component.confidence || res.analysis.confidenceScore)
          ),
          uncertaintyLevel: res.analysis.uncertaintyLevel,
          uncertaintyNote: res.analysis.uncertaintyNote,
          canDetermine: res.analysis.canDetermine,
          cannotDetermine: res.analysis.cannotDetermine,
          storageRecommendation: res.analysis.storageRecommendation,
          caloriesNote: `~${component.calories} kcal (${component.estimatedPortion})`,
          keyNutrients: compKeyNutrients,
          medicalGuidance: serializeMedicalGuidance(
            res.analysis.medicalGuidance ?? []
          ),
          ...(res.analysis.healthEvaluation
            ? {
                healthVerdict: res.analysis.healthEvaluation.verdict,
                healthScore: res.analysis.healthEvaluation.score,
                healthSummary: res.analysis.healthEvaluation.summary,
                nutritionFactors: serializeNutritionFactors(
                  res.analysis.healthEvaluation
                ),
              }
            : {}),
          ...(res.analysis.fssaiComparison
            ? {
                fssaiBasisLabel: res.analysis.fssaiComparison.basisLabel,
                fssaiComparisons: serializeFssaiComparisons(
                  res.analysis.fssaiComparison
                ),
              }
            : {}),
          ...(res.analysis.fssaiIngredients &&
          res.analysis.fssaiIngredients.length > 0
            ? {
                fssaiIngredients: serializeFssaiIngredients(
                  res.analysis.fssaiIngredients
                ),
              }
            : {}),
          modelVersion: res.analysis.modelVersion,
        });
        if (!firstSaved) {
          firstSaved = {
            foodItemId: savedItem.foodItem.id,
            scanId: savedItem.scan.id,
          };
        }
      }
      if (firstSaved) {
        router.push(
          `/analysis?itemId=${encodeURIComponent(firstSaved.foodItemId)}&scanId=${encodeURIComponent(firstSaved.scanId)}`
        );
        return;
      }
    }

    const saved = await saveScanAssessment({
      existingItem,
      name: params.foodName,
      category: params.category,
      quantityAmount:
        Number.isFinite(parsedQty) && parsedQty >= 0 ? parsedQty : 1,
      quantityUnit: params.qtyUnit.trim() || 'serving',
      purchaseDate,
      openingDate,
      storageLocation: params.storageLoc,
      storageConditions: storageConditions.trim(),
      capturedSource: params.image?.source || 'gallery',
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
      ...(res.analysis.healthEvaluation
        ? {
            healthVerdict: res.analysis.healthEvaluation.verdict,
            healthScore: res.analysis.healthEvaluation.score,
            healthSummary: res.analysis.healthEvaluation.summary,
            nutritionFactors: serializeNutritionFactors(
              res.analysis.healthEvaluation
            ),
          }
        : {}),
      ...(res.analysis.fssaiComparison
        ? {
            fssaiBasisLabel: res.analysis.fssaiComparison.basisLabel,
            fssaiComparisons: serializeFssaiComparisons(
              res.analysis.fssaiComparison
            ),
          }
        : {}),
      ...(res.analysis.fssaiIngredients &&
      res.analysis.fssaiIngredients.length > 0
        ? {
            fssaiIngredients: serializeFssaiIngredients(
              res.analysis.fssaiIngredients
            ),
          }
        : {}),
      modelVersion: res.analysis.modelVersion,
    });

    router.push(
      `/analysis?itemId=${encodeURIComponent(saved.foodItem.id)}&scanId=${encodeURIComponent(saved.scan.id)}`
    );
  };

  const applyClassificationResult = async (
    cls: FoodClassificationResult,
    imgObj: {
      dataUrl: string;
      base64: string;
      mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
      source: 'camera' | 'gallery';
      sizeKb: number;
    } | null
  ) => {
    setClassification(cls);

    const editableItems: EditableDetectedItem[] = (cls.detectedItems || []).map(
      (item) => ({
        ...item,
        selected: true,
      })
    );
    setDetectedItems(editableItems);
    setSaveMode(editableItems.length > 1 ? 'individual' : 'meal');

    const resolvedName = existingItem ? existingItem.name : cls.detectedName;
    const resolvedCategory = existingItem
      ? existingItem.category
      : cls.detectedCategory;
    const resolvedQtyAmount = existingItem
      ? String(existingItem.quantityAmount ?? 1)
      : String(cls.suggestedQuantityAmount || 1);
    const resolvedQtyUnit = existingItem
      ? existingItem.quantityUnit || 'serving'
      : cls.suggestedQuantityUnit || 'serving';
    const resolvedStorage =
      !existingItem &&
      STORAGE_LOCATIONS.includes(
        cls.suggestedStorageLocation as (typeof STORAGE_LOCATIONS)[number]
      )
        ? cls.suggestedStorageLocation
        : storageLocation;

    if (!existingItem) {
      setConfirmedName(resolvedName);
      setConfirmedCategory(resolvedCategory);
      setQuantityAmount(resolvedQtyAmount);
      setQuantityUnit(resolvedQtyUnit);
      setStorageLocation(resolvedStorage);
    }

    if (instantScanMode && cls.isFoodDetected) {
      setStatusMessage(`Analyzing ${resolvedName} nutrients & freshness...`);
      await completeAssessmentAndSave({
        image: imgObj,
        foodName: resolvedName,
        category: resolvedCategory,
        qtyAmount: resolvedQtyAmount,
        qtyUnit: resolvedQtyUnit,
        storageLoc: resolvedStorage,
        cls,
        itemsForSave: editableItems,
        mode: editableItems.length > 1 ? 'individual' : 'meal',
      });
      return;
    }

    setStep('identify');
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
    setStatusMessage('Detecting all food items & surface condition...');
    setCapturedImage(imgObj);

    try {
      const payload: Record<string, unknown> = { imageBase64, mimeType };
      if (photoHint.trim()) {
        payload.hint = photoHint.trim();
      }
      if (nutritionProfile?.age !== undefined) {
        payload.userAge = nutritionProfile.age;
      }
      const res = await postAiJson<{ classification: FoodClassificationResult }>(
        '/api/scanning/identify',
        payload
      );
      await applyClassificationResult(res.classification, imgObj);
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

  const runTextDescriptionScan = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = quickDescribeInput.trim();
    if (clean.length < 2) {
      setError('Describe at least one food item or meal (e.g. "2 eggs and toast").');
      return;
    }
    setError(null);
    setIdentifying(true);
    setCapturedImage(null);
    setStatusMessage('Identifying described food items & macros...');
    try {
      const res = await postAiJson<{ classification: FoodClassificationResult }>(
        '/api/scanning/identify',
        {
          hint: clean,
          ...(nutritionProfile?.age !== undefined
            ? { userAge: nutritionProfile.age }
            : {}),
        }
      );
      await applyClassificationResult(res.classification, null);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not analyze food description.'
      );
    } finally {
      setIdentifying(false);
    }
  };

  const processSelectedFile = useCallback(
    async (file: File, source: 'camera' | 'gallery') => {
      setError(null);
      try {
        stopCamera();
        const prepared = await compressFileToDataUrl(file);
        await runIdentification(
          prepared.base64,
          prepared.mimeType,
          prepared.dataUrl,
          source,
          prepared.sizeKb
        );
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'Unable to process image file.'
        );
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [photoHint, instantScanMode, nutritionProfile?.age, stopCamera]
  );

  // Support Ctrl+V clipboard paste of food photos on Step 1
  useEffect(() => {
    if (scanMode !== 'photo' || step !== 'capture') return;
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            void processSelectedFile(file, 'gallery');
            break;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [scanMode, step, processSelectedFile]);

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

  const handleFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>,
    source: 'camera' | 'gallery'
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    await processSelectedFile(file, source);
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    await processSelectedFile(file, 'gallery');
  };

  const toggleDetectedItem = (index: number) => {
    setDetectedItems((prev) =>
      prev.map((it, idx) =>
        idx === index ? { ...it, selected: !it.selected } : it
      )
    );
  };

  const updateDetectedItemName = (index: number, nextName: string) => {
    setDetectedItems((prev) =>
      prev.map((it, idx) => (idx === index ? { ...it, name: nextName } : it))
    );
  };

  const removeDetectedItem = (index: number) => {
    setDetectedItems((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleAddManualDetectedItem = () => {
    const clean = newManualItemName.trim();
    if (!clean) return;
    setDetectedItems((prev) => [
      ...prev,
      {
        name: clean,
        category: confirmedCategory,
        estimatedPortion: '1 serving',
        quantityAmount: 1,
        quantityUnit: 'serving',
        suggestedStorageLocation: storageLocation,
        calories: 0,
        proteinGrams: 0,
        carbsGrams: 0,
        fatGrams: 0,
        fiberGrams: 0,
        sugarGrams: 0,
        sodiumMg: 0,
        confidence: 80,
        visibleCues: 'Added manually to scan.',
        selected: true,
      },
    ]);
    setNewManualItemName('');
  };

  const handleRunAssessment = async (e: React.FormEvent) => {
    e.preventDefault();
    const activeItems = selectedDetectedItems;
    const effectiveName =
      confirmedName.trim() ||
      (activeItems.length > 0
        ? activeItems.map((i) => i.name.trim()).join(', ')
        : '');
    if (!effectiveName) {
      setError('Please select or enter at least one food item name.');
      return;
    }

    setAnalyzing(true);
    setError(null);

    try {
      await completeAssessmentAndSave({
        image: capturedImage,
        foodName: effectiveName,
        category: confirmedCategory,
        qtyAmount: quantityAmount,
        qtyUnit: quantityUnit,
        storageLoc: storageLocation,
        cls: classification,
        itemsForSave: activeItems,
        mode: saveMode,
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
    setDetectedItems([]);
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
              <h1 className="font-headline text-xl sm:text-2xl font-bold leading-tight">
                {scanMode === 'barcode'
                  ? 'Packaged Barcode Scanner'
                  : step === 'capture'
                    ? 'Scan Any Food or Meal'
                    : 'Review Detected Items & Save'}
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
              <span>Scan Another</span>
            </button>
          ) : null}
        </div>

        {/* Mode Switcher */}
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
                <span className="truncate">Capture &amp; Detect</span>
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
                <span className="truncate">Items &amp; Macros</span>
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
              <div className="space-y-4">
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOver(true);
                  }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={handleDrop}
                  className={`rounded-3xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border overflow-hidden transition ${
                    dragOver
                      ? 'border-light-primary dark:border-dark-primary ring-2 ring-light-primary/30'
                      : 'border-light-outline-variant/50 dark:border-dark-outline-variant/50'
                  }`}
                >
                  <div
                    className={`relative bg-light-surface-container dark:bg-dark-surface-container flex flex-col items-center justify-center overflow-hidden ${
                      cameraActive || capturedImage || identifying
                        ? 'aspect-[4/3]'
                        : 'min-h-[210px] sm:min-h-[240px]'
                    }`}
                  >
                    {identifying && capturedImage ? (
                      <>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={capturedImage.dataUrl}
                          alt="Captured food preview"
                          className="w-full h-full object-cover opacity-50"
                        />
                        <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/50 text-white p-6 text-center space-y-2">
                          <Loader2 className="w-7 h-7 animate-spin" />
                          <p className="font-headline font-semibold text-base">
                            {statusMessage}
                          </p>
                          <p className="text-xs opacity-85 max-w-xs">
                            Optimized to {capturedImage.sizeKb} KB · Scanning every visible item on the plate.
                          </p>
                        </div>
                      </>
                    ) : identifying ? (
                      <div className="p-8 text-center space-y-3">
                        <Loader2 className="w-7 h-7 animate-spin mx-auto text-light-primary dark:text-dark-primary" />
                        <p className="font-headline font-semibold text-base">
                          {statusMessage}
                        </p>
                      </div>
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
                            <span className="text-xs font-medium">
                              Starting camera...
                            </span>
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
                      <div className="p-6 sm:p-8 text-center space-y-3 max-w-md">
                        <div className="w-12 h-12 rounded-2xl bg-light-secondary-container/70 dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container flex items-center justify-center mx-auto">
                          <Utensils className="w-6 h-6" />
                        </div>
                        <h2 className="font-headline font-semibold text-lg">
                          Snap, Drop, or Paste Any Meal or Produce
                        </h2>
                        <p className="text-xs sm:text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant leading-relaxed">
                          Automatically detects every distinct item on plates,
                          homemade meals, fruit bowls, and countertops with
                          per-item calories, macros, and freshness cues.
                        </p>
                        <p className="text-[11px] font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          Drag &amp; drop a photo here or press Ctrl+V to paste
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
                    <div className="flex flex-wrap items-center justify-center gap-2.5">
                      {cameraActive ? (
                        <>
                          <button
                            type="button"
                            onClick={() => void captureFromCamera()}
                            disabled={identifying || !cameraReady}
                            className="min-h-[48px] px-6 py-3 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-semibold text-sm inline-flex items-center gap-2 hover:opacity-95 transition cursor-pointer disabled:opacity-50"
                          >
                            <Camera className="w-4 h-4" />
                            <span>
                              {cameraReady
                                ? 'Capture Photo'
                                : 'Loading Camera...'}
                            </span>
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
                            className="min-h-[46px] px-4 py-2.5 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-semibold text-sm inline-flex items-center gap-2 hover:opacity-95 transition cursor-pointer disabled:opacity-50"
                          >
                            <Camera className="w-4 h-4" />
                            <span>Live Camera</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => nativeCameraInputRef.current?.click()}
                            disabled={identifying}
                            className="min-h-[46px] px-4 py-2.5 rounded-xl bg-light-secondary-container/70 dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container font-semibold text-sm inline-flex items-center gap-2 hover:opacity-95 transition cursor-pointer disabled:opacity-50"
                          >
                            <Camera className="w-4 h-4" />
                            <span>Device Camera</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            disabled={identifying}
                            className="min-h-[46px] px-4 py-2.5 rounded-xl bg-light-surface-container dark:bg-dark-surface-container hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high font-semibold text-sm inline-flex items-center gap-2 transition cursor-pointer disabled:opacity-50"
                          >
                            <Upload className="w-4 h-4" />
                            <span>Upload Photo</span>
                          </button>
                        </>
                      )}
                    </div>

                    {/* Optional dish hint + Instant Scan */}
                    <div className="space-y-3 pt-1">
                      <div>
                        <label
                          htmlFor="photo-dish-hint"
                          className="block text-[11px] font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant mb-1"
                        >
                          Optional dish note before scanning (helps with sauces, curries, or dim lighting)
                        </label>
                        <input
                          id="photo-dish-hint"
                          type="text"
                          value={photoHint}
                          onChange={(e) => setPhotoHint(e.target.value)}
                          placeholder="e.g. Homemade paneer curry with 2 chapatis and cucumber"
                          className="w-full min-h-[40px] px-3.5 py-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-xs"
                        />
                      </div>

                      <div className="flex items-center justify-center">
                        <label className="inline-flex items-center gap-2 text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={instantScanMode}
                            onChange={(e) =>
                              setInstantScanMode(e.target.checked)
                            }
                            disabled={identifying}
                            className="w-4 h-4 rounded accent-light-primary dark:accent-dark-primary cursor-pointer"
                          />
                          <Zap className="w-3.5 h-3.5 text-light-primary dark:text-dark-primary" />
                          <span>
                            Instant Scan (auto-analyze &amp; save right after
                            photo)
                          </span>
                        </label>
                      </div>
                    </div>

                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      onChange={(e) => void handleFileChange(e, 'gallery')}
                      className="hidden"
                    />
                    <input
                      ref={nativeCameraInputRef}
                      type="file"
                      accept="image/*"
                      capture="environment"
                      onChange={(e) => void handleFileChange(e, 'camera')}
                      className="hidden"
                    />
                  </div>
                </div>

                {/* Quick Unpackaged Food Text Scan (No Photo Required) */}
                {!existingItem ? (
                  <form
                    onSubmit={runTextDescriptionScan}
                    className="rounded-3xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/50 dark:border-dark-outline-variant/50 p-5 space-y-3"
                  >
                    <div className="flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-light-primary dark:text-dark-primary" />
                      <h2 className="font-headline font-semibold text-sm">
                        Or Describe Homemade / Unpackaged Food Directly
                      </h2>
                    </div>
                    <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      No photo handy? Type what is on your plate or counter to break it into individual food items, calories, macros, and medical checks.
                    </p>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={quickDescribeInput}
                        onChange={(e) => setQuickDescribeInput(e.target.value)}
                        placeholder="e.g. 2 scrambled eggs, 1 slice whole wheat toast, half avocado"
                        aria-label="Describe unpackaged food or meal"
                        className="flex-1 min-h-[44px] px-3.5 py-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-sm"
                      />
                      <button
                        type="submit"
                        disabled={identifying || quickDescribeInput.trim().length < 2}
                        className="min-h-[44px] px-5 py-2 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-semibold text-sm inline-flex items-center justify-center gap-2 hover:opacity-95 transition disabled:opacity-50 cursor-pointer shrink-0"
                      >
                        <ScanLine className="w-4 h-4" />
                        <span>Scan Items</span>
                      </button>
                    </div>
                  </form>
                ) : null}
              </div>
            ) : (
              /* STEP 2: DETECTED FOOD ITEMS, STORAGE & MEDICAL CONDITIONS */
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
                      No clear food item was automatically detected. Enter the
                      food name below or retake the photo in clearer lighting.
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
                        <span>
                          {detectedItems.length > 1
                            ? `${detectedItems.length} Food Items Detected`
                            : 'Food Identified'}
                        </span>
                      </span>
                      {classification ? (
                        <span className="text-xs font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          {classification.classificationConfidence}% visual
                          match
                        </span>
                      ) : null}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label
                          htmlFor="food-name"
                          className="text-xs font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant"
                        >
                          Primary Meal / Food Name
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

                {/* Detected Food Items Breakdown */}
                <div className="p-4 rounded-2xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/45 dark:border-dark-outline-variant/45 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Layers className="w-4 h-4 text-light-primary dark:text-dark-primary" />
                      <h2 className="font-headline font-semibold text-sm">
                        Detected Food Items ({selectedDetectedItems.length}{' '}
                        selected)
                      </h2>
                    </div>
                    {selectedTotals && selectedTotals.calories > 0 ? (
                      <span className="text-xs font-mono font-semibold px-2.5 py-1 rounded-lg bg-light-secondary-container/70 dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container">
                        Total ~{selectedTotals.calories} kcal ·{' '}
                        {selectedTotals.proteinGrams}g P ·{' '}
                        {selectedTotals.carbsGrams}g C ·{' '}
                        {selectedTotals.fatGrams}g F
                      </span>
                    ) : null}
                  </div>

                  {liveThresholdAlerts.length > 0 ? (
                    <div className="p-3 rounded-xl bg-light-error-container/65 dark:bg-dark-error-container/65 text-light-on-error-container dark:text-dark-on-error-container text-xs space-y-1">
                      <p className="font-semibold flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>Threshold Check (combined selection)</span>
                      </p>
                      {liveThresholdAlerts.map((a) => (
                        <p key={a.metric}>• {a.detail}</p>
                      ))}
                    </div>
                  ) : null}

                  <div className="space-y-2">
                    {detectedItems.map((item, idx) => (
                      <div
                        key={`${idx}-${item.estimatedPortion}`}
                        className={`p-3 rounded-xl border transition space-y-1.5 ${
                          item.selected
                            ? 'bg-light-surface-container-lowest dark:bg-dark-surface-container-low border-light-outline-variant/60 dark:border-dark-outline-variant/60'
                            : 'bg-light-surface-container/40 dark:bg-dark-surface-container/40 border-transparent opacity-60'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={item.selected}
                            onChange={() => toggleDetectedItem(idx)}
                            aria-label={`Include ${item.name}`}
                            className="w-4 h-4 rounded accent-light-primary dark:accent-dark-primary cursor-pointer shrink-0"
                          />
                          <input
                            type="text"
                            value={item.name}
                            onChange={(e) =>
                              updateDetectedItemName(idx, e.target.value)
                            }
                            aria-label={`Edit item ${idx + 1} name`}
                            className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/40 dark:border-dark-outline-variant/40 text-sm font-semibold"
                          />
                          <button
                            type="button"
                            onClick={() => removeDetectedItem(idx)}
                            aria-label={`Remove ${item.name}`}
                            className="p-1.5 rounded-lg text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-error dark:hover:text-dark-error cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <div className="pl-6 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          <span className="font-mono font-medium">
                            {item.estimatedPortion}
                          </span>
                          {item.calories > 0 ? (
                            <span className="font-mono font-semibold text-light-on-surface dark:text-dark-on-surface">
                              · ~{item.calories} kcal · {item.proteinGrams}g P ·{' '}
                              {item.carbsGrams}g C · {item.fatGrams}g F
                            </span>
                          ) : null}
                          <span>· {item.suggestedStorageLocation}</span>
                          {item.visibleCues ? (
                            <span className="truncate max-w-full">
                              · {item.visibleCues}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Add missed food item */}
                  <div className="flex gap-2 pt-1">
                    <input
                      type="text"
                      value={newManualItemName}
                      onChange={(e) => setNewManualItemName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddManualDetectedItem();
                        }
                      }}
                      placeholder="Missed an item on the plate? Type to add it..."
                      className="flex-1 min-w-0 min-h-[38px] px-3 py-1.5 rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/50 dark:border-dark-outline-variant/50 text-xs"
                    />
                    <button
                      type="button"
                      onClick={handleAddManualDetectedItem}
                      className="min-h-[38px] px-3 rounded-xl border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-xs font-semibold inline-flex items-center gap-1 hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high transition cursor-pointer shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Item</span>
                    </button>
                  </div>

                  {/* Save Individual Items vs Combined Meal */}
                  {!existingItem && selectedDetectedItems.length > 1 ? (
                    <div className="pt-2 border-t border-light-outline-variant/35 dark:border-dark-outline-variant/35 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold">
                        How should NutriScan save these {selectedDetectedItems.length} items?
                      </span>
                      <div className="inline-flex rounded-xl bg-light-surface-container dark:bg-dark-surface-container p-1 gap-1">
                        <button
                          type="button"
                          onClick={() => setSaveMode('individual')}
                          className={`px-3 py-1.5 rounded-lg font-semibold transition cursor-pointer ${
                            saveMode === 'individual'
                              ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary'
                              : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
                          }`}
                        >
                          Each Item ({selectedDetectedItems.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setSaveMode('meal')}
                          className={`px-3 py-1.5 rounded-lg font-semibold transition cursor-pointer ${
                            saveMode === 'meal'
                              ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary'
                              : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
                          }`}
                        >
                          1 Combined Meal
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>

                {/* Live Health Verdict, FSSAI 100g Preview & Ingredients */}
                {classification?.healthEvaluation ? (
                  <HealthVerdictCard
                    evaluation={classification.healthEvaluation}
                    compact
                  />
                ) : null}

                {classification?.fssaiComparison ? (
                  <FssaiComparisonCard
                    comparison={classification.fssaiComparison}
                    compact
                  />
                ) : null}

                {classification?.fssaiIngredients &&
                classification.fssaiIngredients.length > 0 ? (
                  <FssaiIngredientsCard
                    ingredients={classification.fssaiIngredients}
                    basisLabel={
                      classification.fssaiComparison?.basisLabel || 'per 100g'
                    }
                    compact
                  />
                ) : null}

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
                    Active accuracy floor:{' '}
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

                {/* Quantity & Storage Context */}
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
                      Opening / Prep Date (optional)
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
                  disabled={
                    analyzing ||
                    (!confirmedName.trim() &&
                      selectedDetectedItems.length === 0)
                  }
                  className="w-full min-h-[48px] px-6 py-3 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-semibold text-sm inline-flex items-center justify-center gap-2 hover:opacity-95 transition disabled:opacity-50 cursor-pointer"
                >
                  {analyzing ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>
                        Analyzing Freshness, Nutrients &amp; Suitability...
                      </span>
                    </>
                  ) : (
                    <>
                      <ScanLine className="w-4 h-4" />
                      <span>
                        {existingItem
                          ? 'Run Assessment & Update History'
                          : saveMode === 'individual' &&
                              selectedDetectedItems.length > 1
                            ? `Analyze & Save ${selectedDetectedItems.length} Items to My Food`
                            : 'Analyze & Save Full Report to My Food'}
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
