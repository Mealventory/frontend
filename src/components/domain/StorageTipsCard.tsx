import { useEffect, useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import { useAuth } from '@/src/context/AuthContext';
import { fetchStorageTips, StorageTip } from '@/src/lib/storageTipsApi';

const zoneLabels = {
  pantry: 'Pantry',
  fridge: 'Fridge',
  freezer: 'Freezer',
} as const;

export function StorageTipsCard({ name }: { name: string }) {
  const { session, household } = useAuth();
  const [tips, setTips] = useState<StorageTip[]>([]);
  const [dismissed, setDismissed] = useState<Set<string>>(() => new Set());
  const [loadedName, setLoadedName] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setTips([]);
    setDismissed(new Set());
    setLoadedName(null);
    if (!session?.access_token || !household?.id || !name.trim()) {
      return () => controller.abort();
    }
    void fetchStorageTips(session.access_token, household.id, name, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) {
          setTips(result.tips);
          setLoadedName(name);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoadedName(name);
      });
    return () => controller.abort();
  }, [name, session?.access_token, household?.id]);

  const visibleTips = tips.filter((tip) => !dismissed.has(tip.id));
  if (loadedName !== name || !visibleTips.length) return null;

  const openSource = (url: string) => {
    try {
      const source = new URL(url);
      if (source.protocol !== 'https:' || !source.hostname) return;
      void Linking.openURL(source.toString()).catch(() => {});
    } catch {
      // A bad source link should never interfere with pantry use.
    }
  };

  return (
    <View
      testID="storage-tips-card"
      className="p-4 mb-4 rounded-[22px] bg-ground-surface border border-border-default"
    >
      <View className="flex-row items-start justify-between mb-2">
        <View className="flex-1 pr-3">
          <Text className="text-[15px] font-bold text-text-primary">Storage tips</Text>
          <Text className="text-[12px] text-text-muted mt-1">
            Helpful quality guidance, not a food-safety guarantee.
          </Text>
        </View>
      </View>
      {visibleTips.map((tip) => (
        <View key={tip.id} className="pt-3 mt-2 border-t border-border-default">
          <View className="flex-row items-center justify-between mb-1">
            <Text className="text-[12px] font-bold text-brand-600 dark:text-brand-400">
              {'Suggested storage: ' + zoneLabels[tip.storage_zone]}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={'Dismiss ' + zoneLabels[tip.storage_zone] + ' storage tip'}
              onPress={() => setDismissed((current) => new Set(current).add(tip.id))}
              className="min-w-[44px] min-h-[44px] items-end justify-center"
            >
              <Text className="text-[12px] font-semibold text-text-muted">Dismiss</Text>
            </Pressable>
          </View>
          <Text className="text-[14px] leading-5 text-text-primary">{tip.tip}</Text>
          {!!tip.caveat && (
            <Text className="text-[12px] leading-4 text-text-muted mt-1">{tip.caveat}</Text>
          )}
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={'Source: ' + tip.source_name}
            onPress={() => openSource(tip.source_url)}
            className="self-start min-h-[44px] justify-center mt-1"
          >
            <Text className="text-[12px] font-semibold text-brand-600 dark:text-brand-400 underline">
              {'Source: ' + tip.source_name + ' · Reviewed ' + tip.last_reviewed}
            </Text>
          </Pressable>
        </View>
      ))}
    </View>
  );
}
