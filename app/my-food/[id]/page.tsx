'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  ArrowLeft,
  Camera,
  Check,
  History,
  Loader2,
  Save,
  Trash2,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { FoodImage } from '@/components/FoodImage';
import { useNutriScan } from '@/components/NutriScanProvider';
import {
  getFoodItemById,
  listScansForFoodItem,
} from '@/src/lib/firestore-repository';
import {
  FOOD_CATEGORIES,
  STORAGE_LOCATIONS,
  formatRelativeDate,
  formatSuitabilityLabel,
  type ConsumptionStatus,
  type FoodCategory,
  type NutriFoodItem,
  type NutriScanAssessment,
} from '@/src/lib/types';

export default function FoodItemDetailPage() {
  const params = useParams();
  const router = useRouter();
  const itemId = String(params?.id || '');

  const {
    firebaseUser,
    foodItems,
    editFoodItem,
    setFoodItemStatus,
    removeFoodItem,
  } = useNutriScan();

  const [item, setItem] = useState<NutriFoodItem | null>(null);
  const [scans, setScans] = useState<NutriScanAssessment[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedBanner, setSavedBanner] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Editable fields
  const [name, setName] = useState('');
  const [category, setCategory] = useState<FoodCategory>('produce');
  const [quantityAmount, setQuantityAmount] = useState('1');
  const [quantityUnit, setQuantityUnit] = useState('item');
  const [purchaseDate, setPurchaseDate] = useState('');
  const [openingDate, setOpeningDate] = useState('');
  const [storageLocation, setStorageLocation] = useState('Fridge');
  const [storageConditions, setStorageConditions] = useState('');

  useEffect(() => {
    let active = true;
    const load = async () => {
      if (!firebaseUser || !itemId) return;
      setLoading(true);
      try {
        const found =
          foodItems.find((i) => i.id === itemId) ||
          (await getFoodItemById(firebaseUser.uid, itemId));

        if (!found) {
          if (active) setItem(null);
          return;
        }

        const history = await listScansForFoodItem(firebaseUser.uid, found.id);
        if (active) {
          setItem(found);
          setScans(history);
          setName(found.name);
          setCategory(found.category);
          setQuantityAmount(String(found.quantityAmount));
          setQuantityUnit(found.quantityUnit);
          setPurchaseDate(found.purchaseDate);
          setOpeningDate(found.openingDate);
          setStorageLocation(found.storageLocation);
          setStorageConditions(found.storageConditions);
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    void load();
    return () => {
      active = false;
    };
  }, [firebaseUser, foodItems, itemId]);

  const handleSaveMetadata = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!item || !name.trim()) return;
    setSaving(true);
    try {
      const parsedQty = Number(quantityAmount);
      const updated = await editFoodItem(item, {
        name: name.trim(),
        category,
        quantityAmount:
          Number.isFinite(parsedQty) && parsedQty >= 0
            ? parsedQty
            : item.quantityAmount,
        quantityUnit: quantityUnit.trim() || item.quantityUnit,
        purchaseDate,
        openingDate,
        storageLocation,
        storageConditions: storageConditions.trim(),
      });
      setItem(updated);
      setSavedBanner(true);
      setTimeout(() => setSavedBanner(false), 2200);
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (status: ConsumptionStatus) => {
    if (!item) return;
    const updated = await setFoodItemStatus(item, status);
    setItem(updated);
  };

  const handleDelete = async () => {
    if (!item) return;
    setDeleting(true);
    try {
      await removeFoodItem(item);
      router.push('/my-food');
    } finally {
      setDeleting(false);
    }
  };

  if (loading) {
    return (
      <AppShell>
        <div className="flex items-center justify-center py-24 text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant gap-2">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Loading food details...</span>
        </div>
      </AppShell>
    );
  }

  if (!item) {
    return (
      <AppShell>
        <div className="max-w-md mx-auto py-16 text-center space-y-4">
          <h1 className="font-headline text-2xl font-bold">Item not found</h1>
          <p className="text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            This food record may have been deleted from your inventory.
          </p>
          <Link
            href="/my-food"
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary text-sm font-semibold inline-flex items-center gap-2"
          >
            Back to My Food
          </Link>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="max-w-4xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              href="/my-food"
              className="w-10 h-10 rounded-xl border border-light-outline-variant/60 dark:border-dark-outline-variant/60 flex items-center justify-center hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition"
              aria-label="Back to My Food"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-light-secondary dark:text-dark-secondary">
                Individual Food Details
              </p>
              <h1 className="font-headline text-2xl sm:text-3xl font-bold">
                {item.name}
              </h1>
            </div>
          </div>

          <Link
            href={`/scanner?rescanItemId=${encodeURIComponent(item.id)}`}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary text-sm font-semibold inline-flex items-center gap-2 hover:opacity-95 transition"
          >
            <Camera className="w-4 h-4" />
            <span>Rescan Food</span>
          </Link>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Photo, Status Controls, Metadata Form */}
          <div className="lg:col-span-7 space-y-5">
            <div className="rounded-3xl overflow-hidden bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/45 dark:border-dark-outline-variant/45">
              <FoodImage
                photoId={item.photoId}
                alt={item.name}
                fallbackLabel={item.name}
                className="w-full h-56 object-cover"
              />
              <div className="p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Consumption Status
                  </span>
                  <span className="text-xs font-semibold text-light-primary dark:text-dark-primary">
                    {formatSuitabilityLabel(item.latestSuitability)}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { value: 'active', label: 'Active' },
                      { value: 'consumed', label: 'Consumed' },
                      { value: 'discarded', label: 'Discarded' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => void handleStatusChange(opt.value)}
                      className={`min-h-[40px] rounded-xl text-xs font-semibold transition cursor-pointer ${
                        item.consumptionStatus === opt.value
                          ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary'
                          : 'bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Editable Metadata Form */}
            <form
              onSubmit={handleSaveMetadata}
              className="rounded-3xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/45 dark:border-dark-outline-variant/45 p-6 space-y-4"
            >
              <h2 className="font-headline font-semibold text-base">
                Item Details & Storage
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="sm:col-span-2 space-y-1">
                  <label
                    htmlFor="detail-name"
                    className="text-xs font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant"
                  >
                    Food Name
                  </label>
                  <input
                    id="detail-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-sm"
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="detail-cat"
                    className="text-xs font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant"
                  >
                    Category
                  </label>
                  <select
                    id="detail-cat"
                    value={category}
                    onChange={(e) =>
                      setCategory(e.target.value as FoodCategory)
                    }
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-sm"
                  >
                    {FOOD_CATEGORIES.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="detail-loc"
                    className="text-xs font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant"
                  >
                    Storage Location
                  </label>
                  <select
                    id="detail-loc"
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
                    htmlFor="detail-qty"
                    className="text-xs font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant"
                  >
                    Quantity
                  </label>
                  <input
                    id="detail-qty"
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
                    htmlFor="detail-unit"
                    className="text-xs font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant"
                  >
                    Unit
                  </label>
                  <input
                    id="detail-unit"
                    type="text"
                    value={quantityUnit}
                    onChange={(e) => setQuantityUnit(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-sm"
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="detail-purchase"
                    className="text-xs font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant"
                  >
                    Purchase Date
                  </label>
                  <input
                    id="detail-purchase"
                    type="date"
                    value={purchaseDate}
                    onChange={(e) => setPurchaseDate(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-sm"
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="detail-open"
                    className="text-xs font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant"
                  >
                    Opening Date
                  </label>
                  <input
                    id="detail-open"
                    type="date"
                    value={openingDate}
                    onChange={(e) => setOpeningDate(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-sm"
                  />
                </div>

                <div className="sm:col-span-2 space-y-1">
                  <label
                    htmlFor="detail-cond"
                    className="text-xs font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant"
                  >
                    Storage Conditions
                  </label>
                  <input
                    id="detail-cond"
                    type="text"
                    value={storageConditions}
                    onChange={(e) => setStorageConditions(e.target.value)}
                    placeholder="e.g. Sealed glass container, refrigerated"
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-sm"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="min-h-[42px] px-3.5 py-2 rounded-xl text-xs font-semibold text-light-error dark:text-dark-error hover:bg-light-error-container/40 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Delete Item</span>
                </button>

                <div className="flex items-center gap-3">
                  {savedBanner ? (
                    <span className="text-xs font-semibold text-success inline-flex items-center gap-1">
                      <Check className="w-3.5 h-3.5" />
                      <span>Saved</span>
                    </span>
                  ) : null}
                  <button
                    type="submit"
                    disabled={saving}
                    className="min-h-[44px] px-5 py-2 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary text-sm font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    {saving ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Save className="w-4 h-4" />
                    )}
                    <span>Save Changes</span>
                  </button>
                </div>
              </div>
            </form>
          </div>

          {/* Right Column: Longitudinal Scan History */}
          <div className="lg:col-span-5 space-y-4">
            <section className="rounded-3xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/45 dark:border-dark-outline-variant/45 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <History className="w-4 h-4 text-light-primary dark:text-dark-primary" />
                  <h2 className="font-headline font-semibold text-base">
                    Scan History
                  </h2>
                </div>
                <span className="text-xs font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  {scans.length} record{scans.length === 1 ? '' : 's'}
                </span>
              </div>

              {scans.length === 0 ? (
                <div className="p-5 rounded-2xl bg-light-surface-container-low dark:bg-dark-surface-container text-center space-y-3">
                  <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    No visual condition scans yet. Scan this item to evaluate
                    visible condition and unlock Smart Kitchen eligibility.
                  </p>
                  <Link
                    href={`/scanner?rescanItemId=${encodeURIComponent(item.id)}`}
                    className="min-h-[40px] px-4 py-2 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>Scan Now</span>
                  </Link>
                </div>
              ) : (
                <div className="space-y-3">
                  {scans.map((scanRecord, index) => {
                    const pillStyle =
                      scanRecord.suitabilityStatus === 'do_not_recommend'
                        ? 'bg-light-error-container/70 dark:bg-dark-error-container/70 text-light-on-error-container dark:text-dark-on-error-container'
                        : scanRecord.suitabilityStatus === 'inspect_carefully'
                          ? 'bg-warning/12 text-warning'
                          : 'bg-success/12 text-success';

                    return (
                      <Link
                        key={scanRecord.id}
                        href={`/analysis?itemId=${encodeURIComponent(item.id)}&scanId=${encodeURIComponent(scanRecord.id)}`}
                        className="block p-3.5 rounded-2xl bg-light-surface-container-low dark:bg-dark-surface-container hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high transition space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold">
                            {index === 0
                              ? 'Latest Assessment'
                              : `Scan #${scans.length - index}`}
                          </span>
                          <span className="font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant">
                            {formatRelativeDate(scanRecord.createdAt)}
                          </span>
                        </div>
                        <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant line-clamp-2">
                          {scanRecord.visibleCondition}
                        </p>
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span
                            className={`px-2 py-0.5 rounded-md font-semibold ${pillStyle}`}
                          >
                            {formatSuitabilityLabel(
                              scanRecord.suitabilityStatus
                            )}
                          </span>
                          <span className="font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant">
                            {scanRecord.confidenceScore}% conf.
                          </span>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        </div>
      </div>

      {/* Delete Confirmation Modal */}
      {confirmDelete ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-item-title"
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="max-w-sm w-full rounded-2xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-6 space-y-4 shadow-xl">
            <h2
              id="delete-item-title"
              className="font-headline text-lg font-bold"
            >
              Delete {item.name}?
            </h2>
            <p className="text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              This permanently removes this food item and all of its historical
              scans from your account.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="min-h-[42px] px-4 py-2 rounded-xl border border-light-outline-variant dark:border-dark-outline-variant text-sm font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleDelete()}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-light-error dark:bg-dark-error text-light-on-error dark:text-dark-on-error text-sm font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {deleting ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                <span>Delete</span>
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </AppShell>
  );
}
