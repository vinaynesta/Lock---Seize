import { useQuery } from '@tanstack/react-query';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';

import { api } from '@/api/lock';
import type { Asset, Memory } from '@/api/types';
import { formatDate } from '@/lib/format';
import { elevation, radius, serif, space, useTheme } from '@/theme';

import { LockMark, StateBadge, useReducedMotion } from './ui';

/** "2 years ago", "8 months ago", "today": how long ago a memory happened. */
export function sinceThen(iso: string, now = new Date()): string {
  const then = new Date(iso);
  const months = (now.getFullYear() - then.getFullYear()) * 12 + (now.getMonth() - then.getMonth());
  if (months >= 12) {
    const years = Math.floor(months / 12);
    return `${years} year${years === 1 ? '' : 's'} ago`;
  }
  if (months >= 1) return `${months} month${months === 1 ? '' : 's'} ago`;
  const days = Math.round((now.getTime() - then.getTime()) / 86_400_000);
  if (days <= 0) return 'today';
  return `${days} day${days === 1 ? '' : 's'} ago`;
}

/** The cover photo's best still: PREVIEW (1024 px), else THUMB. Server-side vaults only. */
function useCover(memory: Memory): string | undefined {
  const cover: Asset | undefined = memory.encrypted ? undefined : memory.assets.find((a) => a.type === 'PHOTO');
  const variant = cover?.variants.includes('PREVIEW') ? 'PREVIEW' : cover?.variants.includes('THUMB') ? 'THUMB' : undefined;
  const url = useQuery({
    queryKey: ['asset-url', cover?.id, variant ?? 'original'],
    queryFn: () => api.downloadUrl(cover!.id, variant),
    enabled: !!cover && !memory.sealedCapsule,
    staleTime: 10 * 60_000, // presigned URLs last 15 minutes
  });
  return url.data?.url;
}

/**
 * A memory on the timeline ("Warm keepsake"): photo-first when it has a photo, with the title set in
 * serif over a soft scrim; otherwise a paper card with an amber spine. Time capsules show when they open.
 */
export function MemoryCard({ memory }: { memory: Memory }) {
  const t = useTheme();
  const still = useReducedMotion();
  const coverUrl = useCover(memory);
  const capsule = memory.sealedCapsule;
  const title = capsule ? 'A sealed time capsule' : (memory.title ?? 'Encrypted memory');
  const open = () => router.push({ pathname: '/memory/[id]', params: { id: memory.id } });
  const label = [
    title,
    formatDate(memory.occurredAt),
    capsule ? `opens ${formatDate(memory.revealAt)}` : memory.state.toLowerCase(),
    memory.feeling && !capsule ? `feeling ${memory.feeling}` : null,
  ]
    .filter(Boolean)
    .join(', ');

  const frame = ({ pressed }: { pressed: boolean }) => [
    styles.card,
    { backgroundColor: t.surface, borderColor: t.border },
    elevation(t),
    pressed && { opacity: 0.92 },
    pressed && !still && { transform: [{ scale: 0.99 }] },
  ];

  if (coverUrl) {
    return (
      <Pressable onPress={open} accessibilityRole="button" accessibilityLabel={label} style={frame}>
        <View style={styles.cover}>
          <Image source={{ uri: coverUrl }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityIgnoresInvertColors />
          <LinearGradient
            colors={['transparent', t.scrim]}
            locations={[0.35, 1]}
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          />
          <View style={[styles.badgePill, { backgroundColor: t.surface }]}>
            <StateBadge state={memory.state} capsule={capsule} />
          </View>
          <View style={styles.coverText}>
            <Text style={[styles.eyebrow, { color: t.onPhoto }]}>
              {formatDate(memory.occurredAt)} · {sinceThen(memory.occurredAt)}
            </Text>
            <Text numberOfLines={2} style={[styles.title, { color: t.onPhoto }]}>
              {title}
            </Text>
          </View>
        </View>
        {memory.feeling ? (
          <Text style={[styles.feeling, { color: t.textMuted, paddingHorizontal: space.lg + 2, paddingVertical: space.md }]}>
            Feeling {memory.feeling}
          </Text>
        ) : null}
      </Pressable>
    );
  }

  if (capsule) {
    return (
      <Pressable onPress={open} accessibilityRole="button" accessibilityLabel={label} style={frame}>
        <View style={[styles.capsule, { backgroundColor: t.accentSoft }]}>
          <LockMark size={44} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[styles.eyebrow, { color: t.sealing }]}>Opens {formatDate(memory.revealAt)}</Text>
            <Text style={[styles.title, { color: t.text, fontSize: 20 }]}>{title}</Text>
            <Text style={{ color: t.textMuted, fontSize: 14 }}>Hidden from everyone until then, even you.</Text>
          </View>
        </View>
      </Pressable>
    );
  }

  return (
    <Pressable onPress={open} accessibilityRole="button" accessibilityLabel={label} style={frame}>
      <View style={styles.paper}>
        <View style={[styles.spine, { backgroundColor: memory.state === 'DRAFT' ? t.border : t.accent }]} />
        <View style={{ flex: 1, gap: space.sm }}>
          <View style={styles.row}>
            <Text style={[styles.eyebrow, { color: t.textMuted }]}>
              {formatDate(memory.occurredAt)} · {sinceThen(memory.occurredAt)}
            </Text>
            <StateBadge state={memory.state} capsule={capsule} />
          </View>
          <Text numberOfLines={2} style={[styles.title, { color: t.text }]}>
            {title}
          </Text>
          {memory.feeling ? <Text style={[styles.feeling, { color: t.textMuted }]}>Feeling {memory.feeling}</Text> : null}
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  cover: { aspectRatio: 16 / 10, justifyContent: 'flex-end' },
  coverText: { padding: space.lg + 2, gap: space.xs },
  badgePill: {
    position: 'absolute',
    top: space.md,
    right: space.md,
    borderRadius: radius.pill,
    paddingHorizontal: space.md,
    paddingVertical: 6,
  },
  paper: { flexDirection: 'row', gap: space.lg, padding: space.lg + 2 },
  spine: { width: 3, borderRadius: 2 },
  capsule: { flexDirection: 'row', alignItems: 'center', gap: space.lg, padding: space.lg + 2 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.sm },
  eyebrow: { fontSize: 12, fontWeight: '700', letterSpacing: 0.8, textTransform: 'uppercase' },
  title: { fontFamily: serif, fontSize: 22, fontWeight: '600', letterSpacing: -0.3, lineHeight: 28 },
  feeling: { fontSize: 15, fontStyle: 'italic' },
});
