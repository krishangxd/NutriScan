'use client';

import React, { Suspense, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  Camera,
  Check,
  Loader2,
  PackageOpen,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { FoodImage } from '@/components/FoodImage';
import { useNutriScan } from '@/components/NutriScanProvider';
import {
  FOOD_CATEGORIES,
  STORAGE_LOCATIONS,
  formatCategoryLabel,
  formatRelativeDate,
  formatSuitabilityLabel,
  type ConsumptionStatus,
  type FoodCategory,
} from '@/src/lib/types';

function MyFoodContent() {
  const searchParams = useSearchParams();
  const { foodItems, addManualFood, setFoodItemStatus } = useNutriScan();

  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | FoodCategory>(
    'all'
  );
  const [statusFilter, setStatusFilter] = useState<ConsumptionStatus | 'all'>(
    'active'
  );
  const [addOpen, setAddOpen] = useState(searchParams.get('add') === 'true');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  // Manual Add Form state
  const [name, setName] = useState('');
  const [category, setCategory] = useState<FoodCategory>('produce');
  const [quantityAmount, setQuantityAmount] = useState('1');
  const [quantityUnit, setQuantityUnit] = useState('item');
  const [purchaseDate, setPurchaseDate] = useState('');
  const [openingDate, setOpeningDate] = useState('');
  const [storageLocation, setStorageLocation] = useState('Fridge');
  const [storageConditions, setStorageConditions] = useState('');

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return foodItems.filter((item) => {
      const matchesStatus =
        statusFilter === 'all' || item.consumptionStatus === statusFilter;
      const matchesCat =
        categoryFilter === 'all' || item.category === categoryFilter;
      const matchesText =
        !q ||
        item.name.toLowerCase().includes(q) ||
        item.storageLocation.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q);
      return matchesStatus && matchesCat && matchesText;
    });
  }, [foodItems, statusFilter, categoryFilter, searchQuery]);

  const activeCount = useMemo(
    () => foodItems.filter((i) => i.consumptionStatus === 'active').length,
    [foodItems]
  );

  const handleManualAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setFormError('Please enter a food name.');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const parsedQty = Number(quantityAmount);
      await addManualFood({
        name: name.trim(),
        category,
        quantityAmount:
          Number.isFinite(parsedQty) && parsedQty >= 0 ? parsedQty : 1,
        quantityUnit: quantityUnit.trim() || 'item',
        purchaseDate,
        openingDate,
        storageLocation,
        storageConditions: storageConditions.trim(),
      });
      const savedName = name.trim();
      setName('');
      setQuantityAmount('1');
      setQuantityUnit('item');
      setPurchaseDate('');
      setOpeningDate('');
      setStorageConditions('');
      setAddOpen(false);
      setStatusNotice(`Added "${savedName}" to My Food.`);
      setTimeout(() => setStatusNotice(null), 3000);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Unable to save food item.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleQuickStatus = async (
    item: (typeof foodItems)[number],
    nextStatus: ConsumptionStatus
  ) => {
    await setFoodItemStatus(item, nextStatus);
    const label =
      nextStatus === 'consumed'
        ? 'marked as consumed'
        : nextStatus === 'discarded'
          ? 'marked as discarded'
          : 'restored to active';
    setStatusNotice(`"${item.name}" ${label}.`);
    setTimeout(() => setStatusNotice(null), 2600);
  };

  return (
    <AppShell>
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-light-secondary dark:text-dark-secondary">
              Personal Inventory
            </p>
            <h1 className="font-headline text-3xl font-bold tracking-tight">
              My Food
            </h1>
            <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5 tabular-nums">
              {activeCount} active {activeCount === 1 ? 'item' : 'items'} ·{' '}
              {foodItems.length} total tracked
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setAddOpen(true)}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-light-outline-variant dark:border-dark-outline-variant text-sm font-semibold inline-flex items-center gap-1.5 hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Add Manually</span>
            </button>
            <Link
              href="/scanner"
              className="min-h-[44px] px-4 py-2 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary text-sm font-semibold inline-flex items-center gap-1.5 hover:opacity-95 transition"
            >
              <Camera className="w-4 h-4" />
              <span>Scan Food</span>
            </Link>
          </div>
        </div>

        {statusNotice ? (
          <div
            role="status"
            className="p-3 rounded-xl bg-success/12 border border-success/30 text-success text-xs font-medium"
          >
            {statusNotice}
          </div>
        ) : null}

        {/* Status Tabs + Search */}
        <div className="flex flex-col md:flex-row gap-3 md:items-center justify-between">
          <div
            role="tablist"
            aria-label="Consumption status filter"
            className="inline-flex p-1 rounded-xl bg-light-surface-container dark:bg-dark-surface-container gap-1 self-start"
          >
            {(
              [
                { value: 'active', label: 'Active' },
                { value: 'consumed', label: 'Consumed' },
                { value: 'discarded', label: 'Discarded' },
                { value: 'all', label: 'All' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.value}
                type="button"
                role="tab"
                aria-selected={statusFilter === tab.value}
                onClick={() => setStatusFilter(tab.value)}
                className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  statusFilter === tab.value
                    ? 'bg-light-surface-container-lowest dark:bg-dark-surface-container-low text-light-primary dark:text-dark-primary shadow-xs'
                    : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-light-on-surface-variant dark:text-dark-on-surface-variant absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search items or storage location..."
              className="w-full min-h-[44px] pl-10 pr-4 py-2 rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-sm focus:outline-none focus:ring-2 focus:ring-light-primary dark:focus:ring-dark-primary"
            />
          </div>
        </div>

        {/* Category Filter Strip */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setCategoryFilter('all')}
            className={`px-3.5 py-1.5 min-h-[36px] rounded-xl text-xs font-semibold shrink-0 transition cursor-pointer ${
              categoryFilter === 'all'
                ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary'
                : 'bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/60 dark:border-dark-outline-variant/60'
            }`}
          >
            All Categories
          </button>
          {FOOD_CATEGORIES.map((cat) => (
            <button
              key={cat.value}
              type="button"
              onClick={() => setCategoryFilter(cat.value)}
              className={`px-3.5 py-1.5 min-h-[36px] rounded-xl text-xs font-semibold shrink-0 transition cursor-pointer ${
                categoryFilter === cat.value
                  ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary'
                  : 'bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/60 dark:border-dark-outline-variant/60'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        {/* Inventory Grid or Empty State */}
        {filteredItems.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredItems.map((item) => {
              const badgeStyle =
                item.latestSuitability === 'do_not_recommend'
                  ? 'bg-light-error-container/70 dark:bg-dark-error-container/70 text-light-on-error-container dark:text-dark-on-error-container'
                  : item.latestSuitability === 'inspect_carefully'
                    ? 'bg-warning/12 text-warning'
                    : item.latestSuitability === 'suitable_for_use'
                      ? 'bg-success/12 text-success'
                      : 'bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant';

              return (
                <article
                  key={item.id}
                  className="rounded-2xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/45 dark:border-dark-outline-variant/45 p-4 flex flex-col gap-3.5 hover:border-light-primary/40 transition"
                >
                  <Link
                    href={`/my-food/${item.id}`}
                    className="flex items-start gap-3.5 min-w-0"
                  >
                    <FoodImage
                      photoId={item.photoId}
                      alt={item.name}
                      fallbackLabel={item.name}
                      className="w-16 h-16 rounded-xl object-cover shrink-0"
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-start justify-between gap-2">
                        <h2 className="font-semibold text-base truncate">
                          {item.name}
                        </h2>
                        <span className="text-[11px] font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0">
                          {formatRelativeDate(item.updatedAt)}
                        </span>
                      </div>
                      <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        {item.quantityAmount} {item.quantityUnit} ·{' '}
                        {item.storageLocation} ·{' '}
                        {formatCategoryLabel(item.category)}
                      </p>
                      <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[11px]">
                        <span
                          className={`px-2 py-0.5 rounded-md font-semibold ${badgeStyle}`}
                        >
                          {formatSuitabilityLabel(item.latestSuitability)}
                        </span>
                        {item.scanCount > 0 ? (
                          <span className="font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant">
                            {item.scanCount} scan
                            {item.scanCount === 1 ? '' : 's'}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </Link>

                  <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-light-outline-variant/35 dark:border-dark-outline-variant/35 text-xs">
                    <Link
                      href={`/my-food/${item.id}`}
                      className="font-semibold text-light-primary dark:text-dark-primary hover:underline"
                    >
                      Details & History
                    </Link>

                    <div className="flex items-center gap-2">
                      {item.consumptionStatus === 'active' ? (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleQuickStatus(item, 'consumed')}
                            className="px-2.5 py-1.5 rounded-lg bg-success/12 text-success font-semibold inline-flex items-center gap-1 hover:bg-success/20 transition cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Consumed</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleQuickStatus(item, 'discarded')}
                            className="px-2.5 py-1.5 rounded-lg bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-error dark:hover:text-dark-error font-medium inline-flex items-center gap-1 transition cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Discard</span>
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleQuickStatus(item, 'active')}
                          className="px-2.5 py-1.5 rounded-lg bg-light-surface-container dark:bg-dark-surface-container font-semibold hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high transition cursor-pointer"
                        >
                          Restore to Active
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="rounded-3xl bg-light-surface-container-low dark:bg-dark-surface-container-low border border-dashed border-light-outline-variant dark:border-dark-outline-variant p-10 text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-light-surface-container-lowest dark:bg-dark-surface-container flex items-center justify-center mx-auto">
              <PackageOpen className="w-6 h-6 text-light-primary dark:text-dark-primary" />
            </div>
            <div className="space-y-1 max-w-md mx-auto">
              <h2 className="font-headline font-semibold text-lg">
                {foodItems.length === 0
                  ? 'Your food inventory is empty'
                  : 'No items match these filters'}
              </h2>
              <p className="text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                {foodItems.length === 0
                  ? 'Scan a food item with your camera or add pantry staples manually to start tracking freshness and Smart Kitchen matches.'
                  : 'Try clearing your search or switching category and status filters.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3">
              {foodItems.length === 0 ? (
                <>
                  <Link
                    href="/scanner"
                    className="min-h-[44px] px-5 py-2.5 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary text-sm font-semibold inline-flex items-center gap-2"
                  >
                    <Camera className="w-4 h-4" />
                    <span>Scan Food</span>
                  </Link>
                  <button
                    type="button"
                    onClick={() => setAddOpen(true)}
                    className="min-h-[44px] px-4 py-2.5 rounded-xl border border-light-outline-variant dark:border-dark-outline-variant text-sm font-medium inline-flex items-center gap-2 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Add Manually</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setCategoryFilter('all');
                    setStatusFilter('all');
                  }}
                  className="min-h-[44px] px-5 py-2.5 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary text-sm font-semibold cursor-pointer"
                >
                  Clear Filters
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Add Food Manually Modal */}
      {addOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-food-title"
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-4"
        >
          <form
            onSubmit={handleManualAdd}
            className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-3xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/50 dark:border-dark-outline-variant/50 p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between gap-2">
              <h2
                id="add-food-title"
                className="font-headline text-xl font-bold"
              >
                Add Food Manually
              </h2>
              <button
                type="button"
                onClick={() => setAddOpen(false)}
                aria-label="Close modal"
                className="w-9 h-9 rounded-xl flex items-center justify-center hover:bg-light-surface-container dark:hover:bg-dark-surface-container cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="sm:col-span-2 space-y-1">
                <label
                  htmlFor="manual-name"
                  className="text-xs font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant"
                >
                  Food Name
                </label>
                <input
                  id="manual-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Baby Spinach, Greek Yogurt, Sourdough"
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-sm"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="manual-cat"
                  className="text-xs font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant"
                >
                  Category
                </label>
                <select
                  id="manual-cat"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as FoodCategory)}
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
                  htmlFor="manual-loc"
                  className="text-xs font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant"
                >
                  Storage Location
                </label>
                <select
                  id="manual-loc"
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
                  htmlFor="manual-qty"
                  className="text-xs font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant"
                >
                  Quantity
                </label>
                <input
                  id="manual-qty"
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
                  htmlFor="manual-unit"
                  className="text-xs font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant"
                >
                  Unit
                </label>
                <input
                  id="manual-unit"
                  type="text"
                  value={quantityUnit}
                  onChange={(e) => setQuantityUnit(e.target.value)}
                  placeholder="items, g, ml, pack"
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-sm"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="manual-purchase"
                  className="text-xs font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant"
                >
                  Purchase Date (optional)
                </label>
                <input
                  id="manual-purchase"
                  type="date"
                  value={purchaseDate}
                  onChange={(e) => setPurchaseDate(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-sm"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="manual-open"
                  className="text-xs font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant"
                >
                  Opening Date (optional)
                </label>
                <input
                  id="manual-open"
                  type="date"
                  value={openingDate}
                  onChange={(e) => setOpeningDate(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-sm"
                />
              </div>

              <div className="sm:col-span-2 space-y-1">
                <label
                  htmlFor="manual-cond"
                  className="text-xs font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant"
                >
                  Storage Notes (optional)
                </label>
                <input
                  id="manual-cond"
                  type="text"
                  value={storageConditions}
                  onChange={(e) => setStorageConditions(e.target.value)}
                  placeholder="e.g. Airtight box, top shelf"
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-sm"
                />
              </div>
            </div>

            {formError ? (
              <p role="alert" className="text-xs text-light-error dark:text-dark-error">
                {formError}
              </p>
            ) : null}

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setAddOpen(false)}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-light-outline-variant dark:border-dark-outline-variant text-sm font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[44px] px-5 py-2 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary text-sm font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                <span>Save Item</span>
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </AppShell>
  );
}

export default function MyFoodPage() {
  return (
    <Suspense
      fallback={
        <AppShell>
          <div className="flex items-center justify-center py-20 text-sm gap-2">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Loading My Food...</span>
          </div>
        </AppShell>
      }
    >
      <MyFoodContent />
    </Suspense>
  );
}
