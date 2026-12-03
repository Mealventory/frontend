import { useEffect, useMemo, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, ActivityIndicator } from "react-native";
import { FoodItem, Recipe } from "@/src/types";
import { APP_GUTTER, APP_PAGE_TOP } from "@/src/lib/layout";
import {
  SUBSTITUTION_DISCLAIMER,
  type ConfirmedSubstitution,
  type SubstitutionCandidate,
  computeRecipeWithSubstitutions,
  confirmSubstitution,
  getSubstitutionsForRecipe,
  revertSubstitution,
} from "@/src/lib/ingredientSubstitutions";
import { Icon } from "../atoms/Icon";

export interface RecipeDetailViewProps {
  recipe: Recipe;
  inventoryItemNames: Set<string>;
  inventory?: FoodItem[];
  householdId?: string;
  pantryLoading?: boolean;
  pantryError?: string;
  onBack: () => void;
  saved?: boolean;
  onToggleSaved?: () => void | Promise<void>;
  onEdit?: () => void;
  onStartCooking?: () => void;
  onPlanMeal?: () => void;
  onAddMissingIngredients?: (
    ingredients: string[]
  ) => Promise<{ addedIngredients: string[]; skippedIngredients: string[] }>;
}

export function RecipeDetailView({
  recipe,
  inventoryItemNames,
  inventory = [],
  householdId,
  pantryLoading = false,
  pantryError = "",
  onBack,
  saved = false,
  onToggleSaved,
  onEdit,
  onStartCooking,
  onPlanMeal,
  onAddMissingIngredients,
}: RecipeDetailViewProps) {
  const [shoppingBusy, setShoppingBusy] = useState(false);
  const [shoppingNotice, setShoppingNotice] = useState("");
  const [shoppingError, setShoppingError] = useState("");
  const [showSubstitutions, setShowSubstitutions] = useState(false);
  const [reviewCandidate, setReviewCandidate] = useState<SubstitutionCandidate | null>(null);
  const [confirmedSubstitutions, setConfirmedSubstitutions] = useState<Record<string, ConfirmedSubstitution>>({});
  const [rejectedKeys, setRejectedKeys] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setShowSubstitutions(false);
    setReviewCandidate(null);
    setConfirmedSubstitutions({});
    setRejectedKeys({});
  }, [recipe.id, householdId]);

  const rawMissingIngredients = useMemo(
    () =>
      recipe.uses.filter(
        (ingredient) => !inventoryItemNames.has(ingredient.trim().toLocaleLowerCase())
      ),
    [inventoryItemNames, recipe.uses]
  );

  const { missingIngredients, match, substitutedCount } = useMemo(
    () =>
      computeRecipeWithSubstitutions(
        recipe.uses,
        inventoryItemNames,
        confirmedSubstitutions
      ),
    [recipe.uses, inventoryItemNames, confirmedSubstitutions]
  );

  const substitutionGroups = useMemo(() => {
    if (!showSubstitutions || !householdId || rawMissingIngredients.length === 0) {
      return [];
    }
    return getSubstitutionsForRecipe({
      householdId,
      requestHouseholdId: householdId,
      missingIngredients: rawMissingIngredients,
      inventory,
    });
  }, [showSubstitutions, householdId, rawMissingIngredients, inventory]);

  const pantryUnavailable = pantryLoading || Boolean(pantryError);
  const haveAll = !pantryUnavailable && missingIngredients.length === 0;

  const addMissing = async () => {
    if (!onAddMissingIngredients || missingIngredients.length === 0 || shoppingBusy) return;
    setShoppingBusy(true);
    setShoppingError("");
    setShoppingNotice("");
    try {
      const result = await onAddMissingIngredients(missingIngredients);
      const addedText = result.addedIngredients.length
        ? `Added: ${result.addedIngredients.join(", ")}.`
        : "Added: none.";
      const skippedText = result.skippedIngredients.length
        ? ` Already listed: ${result.skippedIngredients.join(", ")}.`
        : " Already listed: none.";
      setShoppingNotice(addedText + skippedText);
    } catch (error) {
      setShoppingError(
        error instanceof Error
          ? error.message
          : "Could not add ingredients to the shopping list."
      );
    } finally {
      setShoppingBusy(false);
    }
  };

  return (
    <ScrollView
      contentContainerStyle={{ paddingHorizontal: APP_GUTTER, paddingTop: APP_PAGE_TOP, paddingBottom: 100 }}
      showsVerticalScrollIndicator={false}
      className="flex-1"
    >
      <View className="flex-row items-center gap-3 mb-4">
        <TouchableOpacity
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="Back to recipes"
          onPress={onBack}
          className="w-11 h-11 rounded-[14px] bg-ground-subtle dark:bg-ground-elevated items-center justify-center border border-border-default"
        >
          <Icon name="ArrowLeft" size={18} />
        </TouchableOpacity>
        <Text className="text-[17px] font-bold text-text-primary flex-1">
          Recipe
        </Text>
        {onEdit && (
          <TouchableOpacity
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={`Edit ${recipe.name}`}
            onPress={onEdit}
            className="w-11 h-11 rounded-[14px] bg-ground-subtle dark:bg-ground-elevated items-center justify-center border border-border-default"
          >
            <Icon name="Pencil" size={17} color="#64748B" />
          </TouchableOpacity>
        )}
        {onToggleSaved && (
          <TouchableOpacity
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityState={{ selected: saved }}
            accessibilityLabel={saved ? "Remove from household saved recipes" : "Save recipe for household"}
            onPress={() => void onToggleSaved()}
            className={`h-11 rounded-[14px] border items-center justify-center flex-row gap-1.5 ${saved ? "px-3" : "w-11"} ${
              saved
                ? "bg-brand-500 border-brand-500"
                : "bg-ground-subtle dark:bg-ground-elevated border-border-default"
            }`}
          >
            <Icon
              name={saved ? "Trash2" : "Heart"}
              size={18}
              color={saved ? "#FFFFFF" : "#64748B"}
              strokeWidth={2.5}
            />
            {saved && <Text className="text-[13px] font-bold text-white">Remove</Text>}
          </TouchableOpacity>
        )}
      </View>

      <View className="h-[150px] rounded-[24px] bg-brand-50 dark:bg-brand-500/15 border border-brand-500/20 items-center justify-center mb-5">
        <Text className="text-[72px]">{recipe.emoji}</Text>
      </View>

      <View className="flex-row items-start justify-between mb-4">
        <View className="flex-1 mr-3">
          <Text className="text-[22px] font-bold text-text-primary leading-tight">
            {recipe.name}
          </Text>
          <Text className="text-[14px] font-regular text-text-muted mt-1.5 leading-relaxed">
            {recipe.description}
          </Text>
        </View>
        <View className="px-3 py-1.5 rounded-full bg-brand-50 dark:bg-brand-500/20 border border-brand-500/30">
          <Text className="text-[14px] font-bold text-brand-500">
            {match}%
          </Text>
        </View>
      </View>

      <View className="flex-row gap-2 mb-6">
        {[recipe.time, recipe.difficulty, recipe.tag].map((val) => (
          <View
            key={val}
            className="px-3.5 py-2 rounded-[16px] bg-ground-surface dark:bg-ground-card border border-border-default shadow-sm"
          >
            <Text className="text-[13px] font-bold text-text-secondary">
              {val}
            </Text>
          </View>
        ))}
      </View>

      {recipe.priorityIngredients?.length ? (
        <Text className="text-brand-500 mb-3">
          Expiring soon: {recipe.priorityIngredients.join(", ")}
        </Text>
      ) : null}

      {(onStartCooking || onPlanMeal) && (
        <View className="gap-2 mb-6">
          {onStartCooking && (
            <TouchableOpacity
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel={`Start cooking ${recipe.name}`}
              onPress={onStartCooking}
              className="min-h-[56px] px-5 rounded-2xl bg-brand-500 flex-row items-center justify-center gap-2"
            >
              <Icon name="ChefHat" size={19} color="#FFFFFF" />
              <Text className="text-[16px] font-bold text-white">Start Cooking</Text>
            </TouchableOpacity>
          )}
          {onPlanMeal && (
            <TouchableOpacity
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel={`Plan ${recipe.name}`}
              onPress={onPlanMeal}
              className="min-h-[50px] px-5 rounded-2xl border border-border-default bg-ground-surface dark:bg-ground-card flex-row items-center justify-center gap-2"
            >
              <Icon name="CalendarPlus" size={18} color="#10B981" />
              <Text className="text-[15px] font-bold text-text-primary">Add to Meal Plan</Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      <View className="mb-6">
        <View className="flex-row items-end justify-between gap-3 mb-3">
          <View className="flex-1">
            <Text className="text-[12px] font-bold text-text-subtle uppercase tracking-widest">
              Ingredients
            </Text>
            <Text className="text-[12px] text-text-muted mt-1">
              {pantryError
                ? "Pantry readiness unavailable"
                : pantryLoading
                ? "Checking pantry…"
                : `${recipe.uses.length - missingIngredients.length - substitutedCount} available${substitutedCount > 0 ? ` · ${substitutedCount} substituted` : ""} · ${missingIngredients.length} missing`}
            </Text>
          </View>
        </View>

        <View className="gap-2">
          {recipe.uses.map((ing) => {
            const key = ing.trim().toLocaleLowerCase();
            const have = !pantryUnavailable && inventoryItemNames.has(key);
            const swap = !pantryUnavailable ? confirmedSubstitutions[key] : undefined;
            const covered = have || Boolean(swap);
            const status = pantryError ? "Unavailable" : pantryLoading ? "Checking" : have ? "Available" : swap ? "Substituted" : "Missing";
            return (
              <View
                key={ing}
                className="flex-row items-center justify-between p-3.5 bg-ground-surface dark:bg-ground-card rounded-[16px] border border-border-default shadow-sm"
              >
                <View className="flex-row items-center gap-3 flex-1">
                  <View
                    className={`w-5 h-5 rounded-full items-center justify-center ${
                      covered
                        ? "bg-brand-50 dark:bg-brand-500/20"
                        : "bg-ground-subtle"
                    }`}
                  >
                    <Icon
                      name={covered ? "Check" : "Plus"}
                      size={12}
                      color={covered ? "#10B981" : "#94A3B8"}
                      strokeWidth={3}
                    />
                  </View>
                  <View className="flex-1">
                    <Text
                      className={`text-[14px] font-medium ${
                        covered ? "text-text-primary" : "text-text-muted"
                      }`}
                    >
                      {ing}
                    </Text>
                    {swap && (
                      <Text className="text-[12px] text-brand-500 mt-0.5">
                        Using {swap.pantryItemName} ({swap.ratioNote})
                      </Text>
                    )}
                  </View>
                </View>

                <View className="flex-row items-center gap-2">
                  {swap && (
                    <TouchableOpacity
                      accessibilityRole="button"
                      accessibilityLabel={`Revert substitution for ${ing}`}
                      onPress={() =>
                        setConfirmedSubstitutions((current) =>
                          revertSubstitution(current, ing)
                        )
                      }
                      className="min-h-[32px] px-2.5 rounded-full border border-border-default justify-center"
                    >
                      <Text className="text-[11px] font-semibold text-text-secondary">
                        Revert
                      </Text>
                    </TouchableOpacity>
                  )}
                  <View
                    className={`px-2.5 py-0.5 rounded-full ${
                      covered
                        ? "bg-brand-50 dark:bg-brand-500/20"
                        : "bg-ground-subtle dark:bg-ground-elevated"
                    }`}
                  >
                    <Text
                      className={`text-[11px] font-bold ${
                        covered ? "text-brand-500" : "text-text-muted"
                      }`}
                    >
                      {status}
                    </Text>
                  </View>
                </View>
              </View>
            );
          })}
        </View>

        {pantryError ? <Text accessibilityRole="alert" className="mb-3 text-[12px] font-semibold text-urgency-critical">{pantryError}</Text> : null}

        {!pantryUnavailable && rawMissingIngredients.length > 0 && householdId && (
          <View className="mt-3 gap-2">
            <TouchableOpacity
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel="Use what's in my kitchen"
              onPress={() => {
                setShowSubstitutions((open) => !open);
                setReviewCandidate(null);
              }}
              className="min-h-[46px] px-4 rounded-xl border border-brand-500 bg-brand-50 dark:bg-brand-500/15 flex-row items-center justify-center gap-2"
            >
              <Icon name="Sparkles" size={16} color="#10B981" />
              <Text className="text-[14px] font-bold text-brand-500">
                {showSubstitutions ? "Hide kitchen substitutions" : "Use what's in my kitchen"}
              </Text>
            </TouchableOpacity>

            {showSubstitutions && (
              <View className="p-3.5 rounded-2xl bg-ground-surface dark:bg-ground-card border border-border-default gap-3">
                <Text className="text-[12px] text-text-muted">
                  {SUBSTITUTION_DISCLAIMER}
                </Text>

                {reviewCandidate && (
                  <View className="p-3 rounded-xl bg-brand-50 dark:bg-brand-500/15 border border-brand-500/30 gap-2">
                    <Text className="text-[13px] font-bold text-text-primary">
                      Review substitution for {reviewCandidate.missingIngredient}
                    </Text>
                    <Text className="text-[12px] text-text-secondary">
                      Use {reviewCandidate.pantryItemName} ({reviewCandidate.quantity}, {reviewCandidate.storageZone}) — {reviewCandidate.ratioNote}
                    </Text>
                    <Text className="text-[11px] text-text-muted">
                      Confirming updates only this recipe plan; pantry inventory stays untouched until you cook.
                    </Text>
                    <View className="flex-row gap-2">
                      <TouchableOpacity
                        accessibilityRole="button"
                        accessibilityLabel="Confirm substitution"
                        onPress={() => {
                          setConfirmedSubstitutions((current) =>
                            confirmSubstitution(current, reviewCandidate)
                          );
                          setReviewCandidate(null);
                        }}
                        className="min-h-[44px] flex-1 px-3 rounded-xl bg-brand-500 items-center justify-center"
                      >
                        <Text className="text-[13px] font-bold text-white">Confirm substitution</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        accessibilityRole="button"
                        accessibilityLabel="Cancel review"
                        onPress={() => setReviewCandidate(null)}
                        className="min-h-[44px] px-3 rounded-xl border border-border-default items-center justify-center"
                      >
                        <Text className="text-[13px] font-semibold text-text-secondary">Cancel</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                )}

                {substitutionGroups.map((group) => {
                  const visibleCandidates = group.candidates.filter((c) => !rejectedKeys[c.key]);
                  const confirmed = confirmedSubstitutions[group.ingredient.trim().toLocaleLowerCase()];
                  return (
                    <View key={group.ingredient} className="p-3 rounded-xl bg-ground-canvas border border-border-default gap-2">
                      <Text className="text-[13px] font-bold text-text-primary">
                        Missing: {group.ingredient}
                      </Text>

                      {!group.hasDocumentedOptions || visibleCandidates.length === 0 ? (
                        <Text className="text-[12px] text-text-muted">
                          No credible pantry substitution available for this ingredient.
                        </Text>
                      ) : (
                        visibleCandidates.map((candidate) => {
                          const tierLabel =
                            candidate.tier === "equivalent"
                              ? "Equivalent"
                              : candidate.tier === "approximate"
                              ? "Approximate"
                              : "Not recommended";
                          const isConfirmed = confirmed?.pantryItemId === candidate.pantryItemId;
                          return (
                            <View key={candidate.key} className="p-2.5 rounded-xl bg-ground-surface border border-border-default gap-1.5">
                              <View className="flex-row items-center justify-between gap-2">
                                <Text className="text-[13px] font-bold text-text-primary flex-1">
                                  {candidate.pantryItemName} ({candidate.quantity})
                                </Text>
                                <Text className="text-[11px] font-bold text-brand-500">
                                  {tierLabel}
                                </Text>
                              </View>
                              <Text className="text-[12px] text-text-secondary">
                                {candidate.whyItWorks} ({candidate.ratioNote})
                              </Text>
                              <Text className="text-[11px] text-text-muted">
                                Note: {candidate.limitations} · Source: {candidate.sourceNote}
                              </Text>
                              {!candidate.available ? (
                                <Text className="text-[11px] font-semibold text-urgency-critical">
                                  Unavailable: {candidate.unavailableReason?.replace("_", " ")}
                                </Text>
                              ) : isConfirmed ? (
                                <TouchableOpacity
                                  accessibilityRole="button"
                                  accessibilityLabel={`Revert ${candidate.pantryItemName} substitution`}
                                  onPress={() =>
                                    setConfirmedSubstitutions((current) =>
                                      revertSubstitution(current, candidate.missingIngredient)
                                    )
                                  }
                                  className="min-h-[44px] px-3 rounded-xl border border-border-default items-center justify-center"
                                >
                                  <Text className="text-[12px] font-semibold text-text-secondary">
                                    Revert substitution
                                  </Text>
                                </TouchableOpacity>
                              ) : (
                                <View className="flex-row gap-2">
                                  <TouchableOpacity
                                    accessibilityRole="button"
                                    accessibilityLabel={`Review substitution ${candidate.pantryItemName}`}
                                    onPress={() => setReviewCandidate(candidate)}
                                    className="min-h-[44px] flex-1 px-3 rounded-xl bg-brand-500 items-center justify-center"
                                  >
                                    <Text className="text-[12px] font-bold text-white">
                                      Review substitution
                                    </Text>
                                  </TouchableOpacity>
                                  <TouchableOpacity
                                    accessibilityRole="button"
                                    accessibilityLabel={`Reject substitution ${candidate.pantryItemName}`}
                                    onPress={() =>
                                      setRejectedKeys((current) => ({ ...current, [candidate.key]: true }))
                                    }
                                    className="min-h-[44px] px-3 rounded-xl border border-border-default items-center justify-center"
                                  >
                                    <Text className="text-[12px] font-semibold text-text-secondary">
                                      Reject
                                    </Text>
                                  </TouchableOpacity>
                                </View>
                              )}
                            </View>
                          );
                        })
                      )}
                    </View>
                  );
                })}
              </View>
            )}
          </View>
        )}

        {!pantryUnavailable && missingIngredients.length > 0 && onAddMissingIngredients && (
          <TouchableOpacity
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityLabel="Add missing ingredients to shopping list"
            disabled={shoppingBusy}
            onPress={() => void addMissing()}
            className="min-h-[48px] mt-3 px-4 rounded-xl bg-brand-500 flex-row items-center justify-center gap-2"
            style={{ opacity: shoppingBusy ? 0.6 : 1 }}
          >
            {shoppingBusy ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Icon name="ShoppingBasket" size={17} color="#FFFFFF" />
            )}
            <Text className="text-white font-bold">
              {shoppingBusy
                ? "Adding…"
                : `Add ${missingIngredients.length} Missing to Shopping`}
            </Text>
          </TouchableOpacity>
        )}

        {!!shoppingNotice && (
          <View
            accessibilityLiveRegion="polite"
            className="mt-3 p-3 rounded-xl bg-brand-50 dark:bg-brand-500/15 border border-brand-500/20"
          >
            <Text className="text-[12px] font-semibold text-brand-600 dark:text-brand-400">
              {shoppingNotice}
            </Text>
          </View>
        )}

        {!!shoppingError && (
          <View
            accessibilityRole="alert"
            className="mt-3 p-3 rounded-xl bg-urgency-critical-bg border border-urgency-critical/30"
          >
            <Text className="text-[12px] font-semibold text-urgency-critical">
              {shoppingError}
            </Text>
          </View>
        )}
      </View>

      <View className="mb-6">
        <Text className="text-[12px] font-bold text-text-subtle uppercase tracking-widest mb-3">
          Steps
        </Text>
        <View className="gap-3">
          {recipe.steps.map((step, i) => (
            <View key={i} className="flex-row items-start gap-3">
              <View className="w-6 h-6 rounded-full bg-brand-500 items-center justify-center mt-0.5">
                <Text className="text-[12px] font-bold text-white">
                  {i + 1}
                </Text>
              </View>
              <Text className="flex-1 text-[14px] text-text-secondary leading-relaxed">
                {step}
              </Text>
            </View>
          ))}
        </View>
      </View>

      {haveAll && (
        <View className="p-4 bg-brand-50 dark:bg-brand-500/15 border border-brand-500/30 rounded-[20px] flex-row items-center gap-3">
          <Text className="text-3xl">🎉</Text>
          <View className="flex-1">
            <Text className="text-[15px] font-bold text-brand-500">
              Ready to cook!
            </Text>
            <Text className="text-[13px] text-brand-600 dark:text-brand-400 mt-0.5">
              You have all the ingredients in your kitchen.
            </Text>
          </View>
        </View>
      )}
    </ScrollView>
  );
}
