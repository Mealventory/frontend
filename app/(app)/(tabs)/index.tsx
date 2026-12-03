
import { BrandLogo } from "@/src/components/atoms/BrandLogo";
import { useState, useEffect, useMemo } from "react";
import {
    View,
    FlatList,
    ScrollView,
    TextInput,
    TouchableOpacity,
    RefreshControl,
    AppState,
    ActivityIndicator,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Typography, Button } from "@/src/components/atoms";
import { Icon } from "@/src/components/atoms/Icon";
import { PantryItemCard } from "@/src/components/domain/PantryItemCard";
import { PantryFilterSheet } from "@/src/components/domain/PantryFilterSheet";
import { EmptyState } from "@/src/components/molecules/EmptyState";
import { useInventory } from "@/src/context/InventoryContext";
import { useAuth } from "@/src/context/AuthContext";
import { localDay, pantryView, ExpiryGroup } from "@/src/lib/pantryExpiry";
import { APP_GUTTER } from "@/src/lib/layout";
import {
    BULK_ZONE_OPTIONS,
    DISCARD_REASON_OPTIONS,
    type BulkExecutionResult,
    type BulkOperation,
    type BulkUndoEntry,
    type DiscardReason,
    buildBulkPreview,
    clearVisibleSelection,
    executeBulkPantryOperation,
    selectVisibleItems,
    toggleItemSelection,
    undoBulkPantryOperation,
} from "@/src/lib/bulkPantry";
import type { StorageZone } from "@/src/types";

let bulkActionLock = false;

const categories = [
    "All",
    "Produce",
    "Dairy",
    "Meat",
    "Bakery",
    "Pantry",
    "Beverage",
    "Snacks",
];

const zones: Record<string, string> = {
    "All zones": "all",
    Fridge: "fridge",
    Freezer: "freezer",
    Pantry: "pantry",
    Spices: "spicerack",
};

const buckets = [
    {
        id: "expired" as const,
        title: "Expired",
        hint: "Review these items",
        tone: "critical" as const,
    },
    {
        id: "today" as const,
        title: "Today",
        hint: "Check these first",
        tone: "critical" as const,
    },
    {
        id: "soon" as const,
        title: "Next 48 hours",
        hint: "Plan something tasty",
        tone: "soon" as const,
    },
];

export default function PantryDashboardScreen() {
    const router = useRouter();

    const routeParams = useLocalSearchParams<{
        zone?: string | string[];
    }>();

    const routeZone = Array.isArray(routeParams.zone)
        ? routeParams.zone[0]
        : routeParams.zone;

    const requestedZone = routeZone
        ? Object.keys(zones).find((label) => zones[label] === routeZone)
        : undefined;

    const { household, session } = useAuth();

    const {
        inventory,
        openItem,
        refreshInventory,
        updateItem,
        transitionItem,
        inventoryLoading,
        inventoryError,
    } = useInventory();

    const [selectedCat, setSelectedCat] = useState("All");
    const [zone, setZone] = useState(requestedZone ?? "All zones");
    const [group, setGroup] = useState<ExpiryGroup>("all");
    const [filterOpen, setFilterOpen] = useState(false);
    const [search, setSearch] = useState("");
    const [query, setQuery] = useState("");
    const [today, setToday] = useState(localDay);
    const [selectMode, setSelectMode] = useState(false);
    const [selectedIds, setSelectedIds] = useState<string[]>([]);
    const [bulkActionType, setBulkActionType] = useState<"move" | "expiry" | "consume" | "discard">("move");
    const [bulkTargetZone, setBulkTargetZone] = useState<StorageZone>("fridge");
    const [bulkExpiryDate, setBulkExpiryDate] = useState("");
    const [bulkUndatedPolicy, setBulkUndatedPolicy] = useState<"skip" | "apply">("skip");
    const [bulkDiscardReason, setBulkDiscardReason] = useState<DiscardReason>("expired");
    const [bulkConfirmDiscard, setBulkConfirmDiscard] = useState(false);
    const [bulkPreviewOpen, setBulkPreviewOpen] = useState(false);
    const [bulkBusy, setBulkBusy] = useState(false);
    const [bulkError, setBulkError] = useState("");
    const [bulkResult, setBulkResult] = useState<BulkExecutionResult | null>(null);
    const [bulkUndo, setBulkUndo] = useState<{ householdId: string; entries: BulkUndoEntry[] } | null>(null);

    useEffect(() => {
        const timer = setTimeout(() => setQuery(search), 250);
        return () => clearTimeout(timer);
    }, [search]);

    useEffect(() => {
        const update = () => setToday(localDay());

        const timer = setInterval(update, 30000);

        const listener = AppState.addEventListener("change", (state) => {
            if (state === "active") update();
        });

        return () => {
            clearInterval(timer);
            listener.remove();
        };
    }, []);

    const clear = () => {
        setSearch("");
        setQuery("");
        setSelectedCat("All");
        setZone("All zones");
        setGroup("all");
        setFilterOpen(false);
    };

    useEffect(() => {
        setSearch("");
        setQuery("");
        setSelectedCat("All");
        setZone(requestedZone ?? "All zones");
        setGroup("all");
        setFilterOpen(false);
        setSelectMode(false);
        setSelectedIds([]);
        setBulkConfirmDiscard(false);
        setBulkPreviewOpen(false);
        setBulkError("");
        setBulkResult(null);
        setBulkUndo(null);
    }, [household?.id, session?.user.id, requestedZone]);

    const activeFilterCount =
        (zone === "All zones" ? 0 : 1) +
        (selectedCat === "All" ? 0 : 1);

    const view = useMemo(
        () =>
            pantryView(
                inventory,
                today,
                zones[zone],
                selectedCat,
                query,
                group
            ),
        [inventory, today, zone, selectedCat, query, group]
    );

    const bulkOperation: BulkOperation = useMemo(() => {
        if (bulkActionType === "move") {
            return { type: "move", targetZone: bulkTargetZone };
        }
        if (bulkActionType === "expiry") {
            return {
                type: "expiry",
                expiryDate: bulkExpiryDate.trim(),
                undatedPolicy: bulkUndatedPolicy,
            };
        }
        return {
            type: "status",
            action: bulkActionType,
            reason: bulkActionType === "discard" ? bulkDiscardReason : undefined,
        };
    }, [bulkActionType, bulkTargetZone, bulkExpiryDate, bulkUndatedPolicy, bulkDiscardReason]);

    const bulkPreview = useMemo(
        () => buildBulkPreview(inventory, selectedIds, bulkOperation),
        [inventory, selectedIds, bulkOperation]
    );

    const runBulkOperation = async () => {
        if (bulkBusy || bulkActionLock || !household?.id) return;
        setBulkBusy(true);
        setBulkError("");
        setBulkResult(null);
        const lockRef = {
            get current() {
                return bulkActionLock;
            },
            set current(value: boolean) {
                bulkActionLock = value;
            },
        };
        try {
            const result = await executeBulkPantryOperation({
                activeHouseholdId: household.id,
                requestHouseholdId: household.id,
                householdItems: inventory,
                selectedIds,
                operation: bulkOperation,
                confirmed: bulkConfirmDiscard,
                lockRef,
                updateItem,
                transitionItem,
            });
            setBulkResult(result);
            setBulkUndo(
                result.undoEntries.length > 0
                    ? { householdId: household.id, entries: result.undoEntries }
                    : null
            );
            if (result.status === "success") {
                setSelectedIds([]);
                setBulkPreviewOpen(false);
                setBulkConfirmDiscard(false);
            } else {
                const retryIds = new Set([
                    ...result.conflicted.map((item) => item.id),
                    ...result.failed.map((item) => item.id),
                ]);
                setSelectedIds((current) => current.filter((id) => retryIds.has(id)));
            }
        } catch (error) {
            setBulkError(error instanceof Error ? error.message : "Could not apply bulk changes.");
        } finally {
            setBulkBusy(false);
        }
    };

    const runBulkUndo = async () => {
        if (!bulkUndo || bulkBusy || !household?.id) return;
        setBulkBusy(true);
        setBulkError("");
        try {
            const undoRes = await undoBulkPantryOperation({
                activeHouseholdId: household.id,
                originalHouseholdId: bulkUndo.householdId,
                currentInventory: inventory,
                undoEntries: bulkUndo.entries,
                updateItem,
            });
            setBulkUndo(null);
            if (undoRes.failed.length > 0) {
                setBulkError(
                    `Restored ${undoRes.restored.length}; could not undo: ${undoRes.failed.map((f) => f.name).join(", ")}.`
                );
            } else {
                setBulkResult(null);
            }
        } catch (error) {
            setBulkError(error instanceof Error ? error.message : "Could not undo bulk changes.");
        } finally {
            setBulkBusy(false);
        }
    };

    const header = (
        <View className="gap-3 pb-4">
            <BrandLogo />

            <View className="flex-row items-center justify-between gap-3 pt-3">
                <View className="flex-1">
                    <Typography variant="h1">My Kitchen</Typography>
                    <Typography variant="caption" color="muted">
                        {inventory.length} items in your household
                    </Typography>
                </View>

                <View className="flex-row items-center gap-2">
                    <TouchableOpacity
                        onPress={() => router.push("/(app)/activity" as any)}
                        accessibilityRole="button"
                        accessibilityLabel="Open household activity"
                        className="w-11 h-11 items-center justify-center rounded-xl border bg-ground-surface border-border-default"
                    >
                        <Icon name="History" size={21} color="#64748B" />
                    </TouchableOpacity>

                    <TouchableOpacity
                        onPress={() => router.push("/(app)/expiry-calendar" as any)}
                        accessibilityRole="button"
                        accessibilityLabel="Open expiry calendar"
                        className="w-11 h-11 items-center justify-center rounded-xl border bg-ground-surface border-border-default"
                    >
                        <Icon name="CalendarDays" size={21} color="#64748B" />
                    </TouchableOpacity>

                    <TouchableOpacity
                        onPress={() => setFilterOpen(true)}
                        accessibilityRole="button"
                        accessibilityLabel={
                            activeFilterCount > 0
                                ? `Filter pantry, ${activeFilterCount} active ${activeFilterCount === 1 ? "filter" : "filters"
                                }`
                                : "Filter pantry"
                        }
                        className={`relative w-11 h-11 items-center justify-center rounded-xl border ${activeFilterCount > 0
                                ? "bg-brand-50 dark:bg-brand-500/20 border-brand-500"
                                : "bg-ground-surface border-border-default"
                            }`}
                    >
                        <Icon
                            name="Filter"
                            size={21}
                            color={activeFilterCount > 0 ? "#10B981" : "#64748B"}
                        />

                        {activeFilterCount > 0 && (
                            <View className="absolute -top-1.5 -right-1.5 min-w-[20px] h-5 px-1 rounded-full bg-brand-500 items-center justify-center border-2 border-ground-canvas">
                                <Typography variant="tiny" className="text-white font-bold">
                                    {activeFilterCount}
                                </Typography>
                            </View>
                        )}
                    </TouchableOpacity>

                    <TouchableOpacity
                        testID="e2e-add-manual"
                        onPress={() => router.push("/(modal)/manual-add" as any)}
                        accessibilityRole="button"
                        accessibilityLabel="Add food item manually"
                        className="w-11 h-11 items-center justify-center bg-brand-500 rounded-xl"
                    >
                        <Icon name="Plus" size={22} color="#FFFFFF" />
                    </TouchableOpacity>
                </View>
            </View>

            {!inventoryError && inventory.length > 0 && (
                <View className="flex-row items-center justify-between gap-2">
                    <TouchableOpacity
                        accessibilityRole="button"
                        accessibilityState={{ selected: selectMode }}
                        accessibilityLabel={selectMode ? "Done selecting items" : "Select items"}
                        onPress={() => {
                            setSelectMode((current) => {
                                const next = !current;
                                if (!next) {
                                    setBulkPreviewOpen(false);
                                    setBulkConfirmDiscard(false);
                                }
                                return next;
                            });
                        }}
                        className={`min-h-[44px] px-4 rounded-xl border flex-row items-center gap-2 ${selectMode
                                ? "bg-brand-50 dark:bg-brand-500/20 border-brand-500"
                                : "bg-ground-surface border-border-default"
                            }`}
                    >
                        <Icon
                            name={selectMode ? "Check" : "ListChecks"}
                            size={18}
                            color={selectMode ? "#10B981" : "#64748B"}
                        />
                        <Typography variant="caption" className="font-semibold">
                            {selectMode ? `Done (${selectedIds.length} selected)` : "Select items"}
                        </Typography>
                    </TouchableOpacity>

                    {bulkUndo && bulkUndo.entries.length > 0 && (
                        <Button
                            label="Undo last bulk change"
                            variant="ghost"
                            disabled={bulkBusy}
                            onPress={() => void runBulkUndo()}
                        />
                    )}
                </View>
            )}

            {selectMode && (
                <View className="p-4 rounded-2xl bg-ground-surface border border-border-default gap-3">
                    <View className="flex-row items-center justify-between flex-wrap gap-2">
                        <Typography variant="body" className="font-bold">
                            {selectedIds.length} selected
                        </Typography>
                        <View className="flex-row gap-2">
                            <Button
                                label={`Select visible (${view.items.length})`}
                                variant="outline"
                                size="sm"
                                disabled={view.items.length === 0 || bulkBusy}
                                onPress={() =>
                                    setSelectedIds((current) =>
                                        selectVisibleItems(current, view.items)
                                    )
                                }
                            />
                            <Button
                                label="Clear"
                                variant="ghost"
                                size="sm"
                                disabled={selectedIds.length === 0 || bulkBusy}
                                onPress={() =>
                                    setSelectedIds((current) =>
                                        clearVisibleSelection(current, view.items)
                                    )
                                }
                            />
                        </View>
                    </View>

                    <View className="flex-row flex-wrap gap-2">
                        {(
                            [
                                { id: "move", label: "Move zone" },
                                { id: "expiry", label: "Expiry date" },
                                { id: "consume", label: "Consume" },
                                { id: "discard", label: "Discard" },
                            ] as const
                        ).map((op) => (
                            <TouchableOpacity
                                key={op.id}
                                accessibilityRole="button"
                                accessibilityState={{ selected: bulkActionType === op.id }}
                                accessibilityLabel={`Bulk action ${op.label}`}
                                onPress={() => {
                                    setBulkActionType(op.id);
                                    setBulkConfirmDiscard(false);
                                }}
                                className={`min-h-[44px] px-3 py-2 rounded-xl border justify-center ${bulkActionType === op.id
                                        ? "bg-brand-50 dark:bg-brand-500/20 border-brand-500"
                                        : "bg-ground-canvas border-border-default"
                                    }`}
                            >
                                <Typography variant="caption" className="font-semibold">
                                    {op.label}
                                </Typography>
                            </TouchableOpacity>
                        ))}
                    </View>

                    {bulkActionType === "move" && (
                        <View className="flex-row flex-wrap gap-2">
                            {BULK_ZONE_OPTIONS.map((opt) => (
                                <TouchableOpacity
                                    key={opt.id}
                                    accessibilityRole="button"
                                    accessibilityState={{ selected: bulkTargetZone === opt.id }}
                                    accessibilityLabel={`Move to ${opt.label}`}
                                    onPress={() => setBulkTargetZone(opt.id)}
                                    className={`min-h-[44px] px-3 py-2 rounded-xl border justify-center ${bulkTargetZone === opt.id
                                            ? "bg-brand-50 dark:bg-brand-500/20 border-brand-500"
                                            : "bg-ground-canvas border-border-default"
                                        }`}
                                >
                                    <Typography variant="caption">{opt.label}</Typography>
                                </TouchableOpacity>
                            ))}
                        </View>
                    )}

                    {bulkActionType === "expiry" && (
                        <View className="gap-2">
                            <TextInput
                                accessibilityLabel="Bulk expiry date YYYY-MM-DD"
                                placeholder="YYYY-MM-DD"
                                placeholderTextColor="#94A3B8"
                                value={bulkExpiryDate}
                                onChangeText={setBulkExpiryDate}
                                className="min-h-[44px] px-3 rounded-xl border border-border-default bg-ground-canvas text-text-primary"
                            />
                            <TouchableOpacity
                                accessibilityRole="checkbox"
                                accessibilityState={{ checked: bulkUndatedPolicy === "apply" }}
                                accessibilityLabel="Also set expiry date on undated items"
                                onPress={() =>
                                    setBulkUndatedPolicy((p) => (p === "skip" ? "apply" : "skip"))
                                }
                                className="min-h-[44px] px-3 rounded-xl border border-border-default bg-ground-canvas justify-center"
                            >
                                <Typography variant="caption">
                                    {bulkUndatedPolicy === "apply"
                                        ? "Undated items: confirm applying this date"
                                        : "Undated items: skip (safe default)"}
                                </Typography>
                            </TouchableOpacity>
                        </View>
                    )}

                    {bulkActionType === "discard" && (
                        <View className="gap-2">
                            <View className="flex-row flex-wrap gap-2">
                                {DISCARD_REASON_OPTIONS.map((reason) => (
                                    <TouchableOpacity
                                        key={reason.id}
                                        accessibilityRole="button"
                                        accessibilityState={{ selected: bulkDiscardReason === reason.id }}
                                        accessibilityLabel={`Discard reason ${reason.label}`}
                                        onPress={() => setBulkDiscardReason(reason.id)}
                                        className={`min-h-[44px] px-3 py-2 rounded-xl border justify-center ${bulkDiscardReason === reason.id
                                                ? "bg-brand-50 dark:bg-brand-500/20 border-brand-500"
                                                : "bg-ground-canvas border-border-default"
                                            }`}
                                    >
                                        <Typography variant="caption">{reason.label}</Typography>
                                    </TouchableOpacity>
                                ))}
                            </View>
                            <TouchableOpacity
                                accessibilityRole="checkbox"
                                accessibilityState={{ checked: bulkConfirmDiscard }}
                                accessibilityLabel="Confirm discarding selected items"
                                onPress={() => setBulkConfirmDiscard((c) => !c)}
                                className="min-h-[44px] px-3 rounded-xl border border-border-default bg-ground-canvas justify-center"
                            >
                                <Typography variant="caption" color="critical">
                                    {bulkConfirmDiscard
                                        ? "Confirmed: discard selected items"
                                        : "Tap to confirm discarding selected items"}
                                </Typography>
                            </TouchableOpacity>
                        </View>
                    )}

                    <View className="gap-2">
                        <Button
                            label={bulkPreviewOpen ? "Hide preview" : "Preview changes"}
                            variant="outline"
                            disabled={selectedIds.length === 0}
                            onPress={() => setBulkPreviewOpen((o) => !o)}
                        />
                        {bulkPreviewOpen && (
                            <View className="p-3 rounded-xl bg-ground-canvas border border-border-default gap-1">
                                <Typography variant="caption" className="font-bold">
                                    Will update: {bulkPreview.applicable.length} · Skipped: {bulkPreview.skipped.length}
                                </Typography>
                                {bulkPreview.validationError && (
                                    <Typography variant="caption" color="critical">
                                        {bulkPreview.validationError}
                                    </Typography>
                                )}
                                {bulkPreview.applicable.map((entry) => (
                                    <Typography key={entry.id} variant="caption">
                                        {entry.name}: {entry.actionSummary}
                                    </Typography>
                                ))}
                                {bulkPreview.skipped.map((entry) => (
                                    <Typography key={entry.id} variant="caption" color="muted">
                                        Skipped {entry.name}: {entry.reason}
                                    </Typography>
                                ))}
                            </View>
                        )}
                        <Button
                            label={bulkBusy ? "Applying..." : `Apply to ${bulkPreview.applicable.length} items`}
                            loading={bulkBusy}
                            disabled={
                                bulkBusy ||
                                bulkPreview.applicable.length === 0 ||
                                Boolean(bulkPreview.validationError) ||
                                (bulkPreview.requiresConfirmation && !bulkConfirmDiscard)
                            }
                            onPress={() => void runBulkOperation()}
                        />
                    </View>
                </View>
            )}

            {!!bulkError && (
                <View className="p-3 rounded-xl bg-urgency-critical-bg border border-urgency-critical/30">
                    <Typography variant="caption" color="critical">
                        {bulkError}
                    </Typography>
                </View>
            )}

            {bulkResult && (
                <View className="p-3 rounded-xl bg-ground-surface border border-border-default gap-1">
                    <Typography variant="caption" className="font-bold">
                        {bulkResult.status === "success"
                            ? `Updated ${bulkResult.completed.length} item(s).`
                            : bulkResult.status === "partial"
                            ? `Partial batch: ${bulkResult.completed.length} updated, ${bulkResult.conflicted.length + bulkResult.failed.length} need attention.`
                            : `Batch failed: ${bulkResult.conflicted.length + bulkResult.failed.length} item(s) could not be updated.`}
                    </Typography>
                    {bulkResult.skipped.length > 0 && (
                        <Typography variant="caption" color="muted">
                            Skipped: {bulkResult.skipped.map((s) => `${s.name} (${s.reason})`).join(", ")}
                        </Typography>
                    )}
                    {bulkResult.conflicted.map((item) => (
                        <Typography key={item.id} variant="caption" color="critical">
                            Conflict ({item.name}): {item.message}
                        </Typography>
                    ))}
                    {bulkResult.failed.map((item) => (
                        <Typography key={item.id} variant="caption" color="critical">
                            Failed ({item.name}): {item.message}
                        </Typography>
                    ))}
                </View>
            )}

            <View className="flex-row items-center min-h-[44px] px-3.5 bg-ground-surface border border-border-default rounded-xl">
                <Icon name="Search" size={16} color="#94A3B8" />
                <TextInput
                    accessibilityLabel="Search your kitchen"
                    placeholder="Search your kitchen..."
                    placeholderTextColor="#94A3B8"
                    value={search}
                    onChangeText={setSearch}
                    className="flex-1 ml-2.5 text-text-primary py-3"
                />
            </View>

            {!inventoryError && inventory.length > 0 && (
                <View className="gap-3">
                    <View className="flex-row items-center gap-3 flex-wrap">
                        <Typography variant="h2">Expiry radar</Typography>

                        <TouchableOpacity
                            onPress={() => router.push("/(app)/analytics" as any)}
                            accessibilityRole="button"
                            accessibilityLabel="Open Waste Analytics"
                            className="rounded-full border border-brand-500 bg-brand-500/10 px-4 py-2"
                        >
                            <View className="flex-row items-center gap-2">
                                <Icon
                                    name="ChartNoAxesCombined"
                                    size={16}
                                    color="#10B981"
                                />
                                <Typography
                                    variant="caption"
                                    className="font-semibold text-brand-500"
                                >
                                    Waste Analytics
                                </Typography>
                            </View>
                        </TouchableOpacity>
                    </View>

                    <Typography variant="caption" color="muted">
                        Counts follow your filters. Next 48 hours covers tomorrow and the
                        following day.
                    </Typography>

                    <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                    >
                        {buckets.map((bucket) => (
                            <TouchableOpacity
                                key={bucket.id}
                                accessibilityRole="button"
                                accessibilityState={{ selected: group === bucket.id }}
                                accessibilityLabel={`${bucket.title}, ${view.counts[bucket.id]} items`}
                                onPress={() =>
                                    setGroup(group === bucket.id ? "all" : bucket.id)
                                }
                                className={`mr-3 p-4 rounded-2xl border min-w-[145px] ${group === bucket.id
                                        ? "bg-ground-subtle border-brand-500"
                                        : "bg-ground-surface border-border-default"
                                    }`}
                            >
                                <Typography variant="h2" color={bucket.tone}>
                                    {view.counts[bucket.id]}
                                </Typography>
                                <Typography variant="body">{bucket.title}</Typography>
                                <Typography variant="caption" color="muted">
                                    {bucket.hint}
                                </Typography>
                            </TouchableOpacity>
                        ))}
                    </ScrollView>

                    {group !== "all" && (
                        <Button
                            label="Show all expiry dates"
                            variant="ghost"
                            onPress={() => setGroup("all")}
                        />
                    )}

                    <Typography variant="caption" color="muted">
                        {view.items.length} items · Nearest expiry first · Undated items
                        last
                    </Typography>
                </View>
            )}

            {!!inventoryError && (
                <EmptyState
                    icon="WifiOff"
                    title="A little connection hiccup"
                    description={inventoryError}
                    actionLabel="Try again"
                    onAction={() => void refreshInventory()}
                />
            )}
        </View>
    );

    return (
        <SafeAreaView
            edges={["top", "left", "right"]}
            className="flex-1 bg-ground-canvas"
        >
            <FlatList
                data={inventoryError ? [] : view.items}
                keyExtractor={(item) => item.id}
                ListHeaderComponent={header}
                renderItem={({ item }) =>
                    selectMode ? (
                        <TouchableOpacity
                            accessibilityRole="checkbox"
                            accessibilityState={{ checked: selectedIds.includes(item.id) }}
                            accessibilityLabel={`Select ${item.name}`}
                            onPress={() =>
                                setSelectedIds((current) => toggleItemSelection(current, item.id))
                            }
                            className={`p-4 rounded-[20px] border flex-row items-center justify-between gap-3 ${selectedIds.includes(item.id)
                                    ? "bg-brand-50 dark:bg-brand-500/15 border-brand-500"
                                    : "bg-ground-surface border-border-default"
                                }`}
                        >
                            <View className="flex-1">
                                <Typography variant="body" className="font-bold">
                                    {item.name}
                                </Typography>
                                <Typography variant="caption" color="muted">
                                    {item.quantity} · {item.storageZone || "pantry"} · {item.expDate}
                                </Typography>
                            </View>
                            <Icon
                                name={selectedIds.includes(item.id) ? "CheckCircle2" : "Circle"}
                                size={22}
                                color={selectedIds.includes(item.id) ? "#10B981" : "#94A3B8"}
                            />
                        </TouchableOpacity>
                    ) : (
                        <PantryItemCard
                            key={`${session?.user.id}:${household?.id}:${item.id}`}
                            item={item}
                            today={today}
                            onPress={(selected) => {
                                openItem(selected);
                                router.push(`/(app)/inventory/${selected.id}` as any);
                            }}
                        />
                    )
                }
                ItemSeparatorComponent={() => <View className="h-2.5" />}
                refreshControl={
                    <RefreshControl
                        refreshing={inventoryLoading}
                        onRefresh={() => void refreshInventory()}
                    />
                }
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{
                    paddingHorizontal: APP_GUTTER,
                    paddingBottom: 32,
                }}
                showsVerticalScrollIndicator={false}
                ListEmptyComponent={
                    inventoryError ? undefined : inventoryLoading ? (
                        <ActivityIndicator
                            accessibilityLabel="Loading pantry"
                            color="#10B981"
                        />
                    ) : inventory.length === 0 ? (
                        <EmptyState
                            icon="Refrigerator"
                            title="A fresh start for your kitchen"
                            description="Add a few ingredients and let's see what's cooking."
                            actionLabel="Scan your first product"
                            onAction={() => router.push("/(app)/(tabs)/scan" as any)}
                            secondaryLabel="Add food manually"
                            onSecondary={() => router.push("/(modal)/manual-add" as any)}
                        />
                    ) : (
                        <EmptyState
                            icon="Search"
                            title={
                                group === "all"
                                    ? "Nothing on this shelf"
                                    : "Nothing in this expiry group"
                            }
                            description="Try another shelf, ingredient or expiry group."
                            actionLabel="Clear filters"
                            onAction={clear}
                        />
                    )
                }
            />

            <PantryFilterSheet
                visible={filterOpen}
                zones={Object.keys(zones)}
                categories={categories}
                selectedZone={zone}
                selectedCategory={selectedCat}
                onClose={() => setFilterOpen(false)}
                onApply={(nextZone, nextCategory) => {
                    setZone(nextZone);
                    setSelectedCat(nextCategory);
                    setFilterOpen(false);
                }}
            />
        </SafeAreaView>
    );
}