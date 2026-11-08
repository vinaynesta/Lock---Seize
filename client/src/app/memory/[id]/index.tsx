import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { api } from '@/api/lock';
import type { Asset, Memory } from '@/api/types';
import { assetTypeOf, mimeTypeOf, uploadPickedAsset } from '@/api/upload';
import { TimestampProofs } from '@/components/TimestampProofs';
import { AudiencePanel } from '@/components/AudiencePanel';
import { AssetGallery } from '@/components/AssetGallery';
import { Body, Button, Card, ErrorText, Field, Loading, Screen, Section, StateBadge, TextLink, Title } from '@/components/ui';
import { PendingSync } from '@/components/PendingSync';
import { SealedGate } from '@/components/SealedGate';
import { uploadSealedFile } from '@/lib/sealedFiles';
import { readPhotoMeta, type PhotoMeta } from '@/lib/exif';
import { withoutLocation } from '@/lib/photoPrivacy';
import { formatPin } from '@/lib/geo';
import { VoiceRecorder } from '@/components/VoiceRecorder';
import { addSealedReflection, updateSealedDraft } from '@/lib/sealedVault';
import { useSealedVault, type SealedState } from '@/lib/useSealed';
import { confirm } from '@/lib/confirm';
import { drain, offlineSupported, queueSealedUpload, queueUpload } from '@/lib/offlineQueue';
import { formatDate, formatDateTime, timeUntil } from '@/lib/format';
import { mono, space, useTheme } from '@/theme';

export default function MemoryDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const queryClient = useQueryClient();
  const memory = useQuery({
    queryKey: ['memory', id],
    queryFn: () => api.memory(id),
    // Uploads are scanned in the background: refresh until every file has a verdict.
    refetchInterval: (q) => (q.state.data?.assets.some((a) => a.uploadStatus === 'PENDING_SCAN') ? 3000 : false),
  });
  const me = useQuery({ queryKey: ['me'], queryFn: api.me });
  const vault = useQuery({
    queryKey: ['vault', memory.data?.vaultId],
    queryFn: () => api.vault(memory.data!.vaultId),
    enabled: !!memory.data,
  });
  const sealed = useSealedVault(vault.data);

  const onUpdated = (m: Memory) => {
    queryClient.setQueryData(['memory', id], m);
    queryClient.invalidateQueries({ queryKey: ['timeline', m.vaultId] });
  };

  if (memory.isPending) return <Loading />;
  if (memory.error) {
    return (
      <Screen>
        <ErrorText error={memory.error} />
      </Screen>
    );
  }

  const m = memory.data;
  const isCreator = me.data?.id === m.createdBy;

  return (
    <Screen>
      <View style={{ gap: space.md }}>
        <StateBadge state={m.state} capsule={m.sealedCapsule} />
        <Title
          subtitle={`${formatDate(m.occurredAt)}${m.location && !m.sealedCapsule ? ` · ${m.location}` : ''}`}>
          {m.sealedCapsule ? 'Sealed time capsule' : (m.title ?? 'Encrypted memory')}
        </Title>
        {m.coordinates && !m.sealedCapsule ? (
          <View style={{ alignSelf: 'flex-start' }}>
            <TextLink title="📍 See on the map" onPress={() => router.push({ pathname: '/vault/[id]/map', params: { id: m.vaultId } })} />
          </View>
        ) : null}
      </View>

      {m.sealedCapsule ? (
        <Card>
          <Body>This memory is sealed until {formatDate(m.revealAt)}.</Body>
          <Body muted>Its content stays hidden, even from you, until then.</Body>
        </Card>
      ) : (
        <>
          {m.thought ? <Body style={{ fontSize: 18, lineHeight: 29 }}>{m.thought}</Body> : null}
          {m.feeling ? <Body muted style={{ fontStyle: 'italic' }}>Feeling {m.feeling}</Body> : null}
        </>
      )}

      {m.encrypted && m.title === null && !m.sealedCapsule ? <SealedGate state={sealed} /> : null}
      <AudiencePanel memory={m} vault={vault.data} isCreator={isCreator} onUpdated={onUpdated} />
      {m.state === 'DRAFT' ? (
        <DraftActions memory={m} onUpdated={onUpdated} sealed={sealed} />
      ) : (
        <AssetGallery assets={m.assets} sealed={sealed.status === 'ready' ? { keyVersion: m.encrypted?.keyVersion ?? sealed.keyVersion, memoryId: m.id, vaultId: m.vaultId } : undefined} />
      )}
      {m.state === 'SEALING' ? <SealingPanel memory={m} isCreator={isCreator} onUpdated={onUpdated} /> : null}
      {(m.state === 'LOCKED' || m.state === 'ARCHIVED') && !m.sealedCapsule ? (
        <LockedPanel memory={m} isCreator={isCreator} onUpdated={onUpdated} sealed={sealed} />
      ) : null}
    </Screen>
  );
}

function DraftActions({
  memory,
  onUpdated,
  sealed,
}: {
  memory: Memory;
  onUpdated: (m: Memory) => void;
  sealed: SealedState;
}) {
  const sealedVault = sealed.status !== 'server';
  const queryClient = useQueryClient();
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<unknown>(null);
  // Roadmap 7.2: a date and place read from a picked photo, offered for the memory itself.
  const [suggestion, setSuggestion] = useState<PhotoMeta | null>(null);
  // Roadmap 7.1: a voice memory's on-device transcript, offered for the memory's thought.
  const [transcript, setTranscript] = useState<string | null>(null);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['memory', memory.id] });

  const applyTranscript = useMutation({
    mutationFn: async (text: string) => {
      const input = {
        title: memory.title ?? '',
        thought: [memory.thought, text].filter(Boolean).join('\n\n'),
        feeling: memory.feeling,
        location: memory.location,
        revealAt: memory.revealAt,
        occurredAt: memory.occurredAt,
        coordinates: memory.coordinates ?? null,
      };
      return sealed.status === 'ready' ? updateSealedDraft(memory, sealed.keyVersion, input) : api.updateDraft(memory.id, input);
    },
    onSuccess: (m) => {
      setTranscript(null);
      onUpdated(m);
    },
  });

  const applySuggestion = useMutation({
    mutationFn: async (meta: PhotoMeta) => {
      const input = {
        title: memory.title ?? '',
        thought: memory.thought,
        feeling: memory.feeling,
        location: memory.location,
        revealAt: memory.revealAt,
        occurredAt: meta.takenAt ?? memory.occurredAt,
        coordinates: meta.coordinates ?? memory.coordinates ?? null,
      };
      return sealed.status === 'ready' ? updateSealedDraft(memory, sealed.keyVersion, input) : api.updateDraft(memory.id, input);
    },
    onSuccess: (m) => {
      setSuggestion(null);
      onUpdated(m);
    },
  });

  const pick = async () => {
    setUploadError(null);
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      setUploadError(new Error('Lock needs photo access to add media.'));
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images', 'videos'],
      allowsMultipleSelection: true,
      quality: 1,
      exif: true,
    });
    if (result.canceled) return;
    setUploading(true);
    try {
      // Roadmap 7.2: offer the first photo's date and place, then take the place out of every JPEG we
      // upload, so the location lives only in the memory's encrypted pin.
      const meta = result.assets.map((a) => (a.type === 'video' ? null : readPhotoMeta(a.exif))).find((x) => x && (x.takenAt || x.coordinates));
      const files = await Promise.all(
        result.assets.map(async (a) => ({
          picked: a,
          uri: a.type === 'video' ? a.uri : await withoutLocation(a.uri, mimeTypeOf(a)),
        })),
      );
      if (sealedVault) {
        if (sealed.status !== 'ready') throw new Error('Unlock your Sealed Vault keys first.');
        // Encrypted on this device first. On native the ciphertext waits in the queue and uploads when
        // online (survives going offline or closing the app); nothing plaintext is queued or sent.
        for (const { picked, uri } of files) {
          if (offlineSupported) {
            await queueSealedUpload(memory.vaultId, sealed.keyVersion, memory.id, uri, assetTypeOf(picked), mimeTypeOf(picked));
          } else {
            await uploadSealedFile(memory.vaultId, sealed.keyVersion, memory.id, uri, assetTypeOf(picked), mimeTypeOf(picked));
          }
        }
        if (offlineSupported) await drain();
      } else if (offlineSupported) {
        // Copied to app storage and uploaded in the background: survives going offline or closing the app.
        for (const { picked, uri } of files) {
          await queueUpload(memory.id, uri, assetTypeOf(picked), mimeTypeOf(picked));
        }
        await drain();
      } else {
        for (const { picked, uri } of files) {
          await uploadPickedAsset(memory.id, { ...picked, uri });
        }
      }
      if (meta) setSuggestion(meta);
    } catch (e) {
      setUploadError(e);
    } finally {
      setUploading(false);
      refresh();
    }
  };

  const removeAsset = useMutation({ mutationFn: (asset: Asset) => api.removeAsset(asset.id), onSuccess: refresh });
  const lock = useMutation({ mutationFn: () => api.lock(memory.id), onSuccess: onUpdated });
  const discard = useMutation({
    mutationFn: () => api.discardDraft(memory.id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['timeline', memory.vaultId] });
      router.back();
    },
  });

  return (
    <View style={{ gap: space.lg }}>
      <AssetGallery
        assets={memory.assets}
        onRemove={(a) => removeAsset.mutate(a)}
        sealed={sealed.status === 'ready' ? { keyVersion: memory.encrypted?.keyVersion ?? sealed.keyVersion, memoryId: memory.id, vaultId: memory.vaultId } : undefined}
      />
      <PendingSync />
      <Button title={uploading ? (sealedVault ? 'Encrypting and uploading…' : 'Uploading…') : 'Add photos or videos'} variant="secondary" onPress={pick} loading={uploading} />
      <VoiceRecorder memory={memory} sealed={sealed} onDone={refresh} onTranscript={(text) => setTranscript(text)} />
      {sealedVault ? <Body muted style={{ fontSize: 13 }}>Encrypted on this device before upload. Not virus-scanned: only members can open it.</Body> : null}
      <Body muted style={{ fontSize: 13 }}>Photo locations are removed from JPEG files before upload. Use a photo&apos;s place as the memory&apos;s pin instead: it&apos;s stored encrypted.</Body>
      <ErrorText error={uploadError ?? removeAsset.error} />
      {suggestion ? (
        <Card style={{ gap: space.md }}>
          <Body style={{ fontWeight: '600' }}>Use this photo&apos;s date and place?</Body>
          <Body muted>
            {[suggestion.takenAt ? `Taken ${formatDate(suggestion.takenAt)}` : null, suggestion.coordinates ? `near ${formatPin(suggestion.coordinates)}` : null]
              .filter(Boolean)
              .join(' · ')}
          </Body>
          <ErrorText error={applySuggestion.error} />
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <View style={{ flex: 1 }}>
              <Button title="Not now" variant="secondary" onPress={() => setSuggestion(null)} />
            </View>
            <View style={{ flex: 1 }}>
              <Button title="Use it" onPress={() => applySuggestion.mutate(suggestion)} loading={applySuggestion.isPending} />
            </View>
          </View>
        </Card>
      ) : null}
      {transcript ? (
        <Card style={{ gap: space.md }}>
          <Body style={{ fontWeight: '600' }}>Transcript</Body>
          <Body selectable>{transcript}</Body>
          <ErrorText error={applyTranscript.error} />
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <View style={{ flex: 1 }}>
              <Button title="Dismiss" variant="secondary" onPress={() => setTranscript(null)} />
            </View>
            <View style={{ flex: 1 }}>
              <Button title="Add to thought" onPress={() => applyTranscript.mutate(transcript)} loading={applyTranscript.isPending} />
            </View>
          </View>
        </Card>
      ) : null}

      <Button
        title="Edit draft"
        variant="secondary"
        onPress={() => router.push({ pathname: '/memory/[id]/edit', params: { id: memory.id } })}
      />

      <Card style={{ gap: space.md }}>
        <Body style={{ fontWeight: '600', fontSize: 17 }}>Lock this memory</Body>
        <Body muted>
          Locking preserves it as it is now. You get a 24-hour window to change your mind. After that it is permanent
          and can’t be edited.
        </Body>
        <ErrorText error={lock.error} />
        <Button
          title="Lock"
          loading={lock.isPending}
          disabled={uploading || memory.assets.some((a) => a.uploadStatus === 'PENDING_SCAN')}
          onPress={() =>
            confirm(
              'Lock this memory?',
              'Its content will be frozen. You can undo within 24 hours; after that it is preserved permanently.',
              'Lock',
              () => lock.mutate(),
            )
          }
        />
      </Card>

      <ErrorText error={discard.error} />
      <Button
        title="Discard draft"
        variant="ghost"
        onPress={() => confirm('Discard this draft?', 'It has not been locked, so it will be deleted.', 'Discard', () => discard.mutate())}
      />
    </View>
  );
}

function SealingPanel({ memory, isCreator, onUpdated }: { memory: Memory; isCreator: boolean; onUpdated: (m: Memory) => void }) {
  const t = useTheme();
  const cancel = useMutation({ mutationFn: () => api.cancelLock(memory.id), onSuccess: onUpdated });
  return (
    <Card style={{ borderColor: t.sealing }}>
      <Body style={{ fontWeight: '600' }}>Sealing</Body>
      <Body muted>
        The content is frozen. It becomes permanently locked {timeUntil(memory.sealingUntil!)} (
        {formatDateTime(memory.sealingUntil)}).
      </Body>
      {isCreator ? (
        <>
          <ErrorText error={cancel.error} />
          <Button title="Undo lock" variant="secondary" onPress={() => cancel.mutate()} loading={cancel.isPending} />
        </>
      ) : null}
    </Card>
  );
}

function LockedPanel({
  memory,
  isCreator,
  onUpdated,
  sealed,
}: {
  memory: Memory;
  isCreator: boolean;
  onUpdated: (m: Memory) => void;
  sealed: SealedState;
}) {
  const queryClient = useQueryClient();
  const t = useTheme();
  const [reflection, setReflection] = useState('');
  const [showProof, setShowProof] = useState(false);
  const reflections = useQuery({
    queryKey: ['reflections', memory.id, sealed.status],
    queryFn: () => api.reflections(memory.id, memory.vaultId),
  });
  const integrity = useQuery({
    queryKey: ['integrity', memory.id],
    queryFn: () => api.integrity(memory.id),
    enabled: showProof,
  });
  const addReflection = useMutation({
    mutationFn: async () =>
      sealed.status === 'ready'
        ? addSealedReflection(memory.vaultId, sealed.keyVersion, memory.id, reflection.trim(), (await api.me()).id)
        : api.addReflection(memory.id, reflection.trim()),
    onSuccess: () => {
      setReflection('');
      queryClient.invalidateQueries({ queryKey: ['reflections', memory.id] });
    },
  });
  const archive = useMutation({
    mutationFn: () => api.archive(memory.id, memory.state !== 'ARCHIVED'),
    onSuccess: onUpdated,
  });

  return (
    <View style={{ gap: space.lg }}>
      <Body muted style={{ fontSize: 14 }}>Locked {formatDate(memory.lockedAt)}</Body>
      <Button
        title="Relive"
        onPress={() => router.push({ pathname: '/memory/[id]/relive', params: { id: memory.id } })}
      />

      <Section title="Reflections">
        <Body muted style={{ fontSize: 15 }}>The original stays sealed. Reflections add to it over time.</Body>
        {reflections.data?.map((r) => (
          <View key={r.id} style={{ gap: space.xs, paddingLeft: space.md, borderLeftWidth: 2, borderLeftColor: t.border }}>
            <Body muted style={{ fontSize: 13 }}>
              {formatDate(r.createdAt)}
            </Body>
            <Body>{r.body ?? 'Encrypted'}</Body>
          </View>
        ))}
        <Field
          label="Add a reflection"
          placeholder="Reading this again…"
          value={reflection}
          onChangeText={setReflection}
          multiline
          maxLength={10000}
        />
        <ErrorText error={addReflection.error} />
        <Button
          title="Add reflection"
          variant="secondary"
          onPress={() => addReflection.mutate()}
          loading={addReflection.isPending}
          disabled={!reflection.trim() || (sealed.status !== 'server' && sealed.status !== 'ready')}
        />
      </Section>

      <Section title="Proof of preservation">
        {!showProof ? (
          <Button title="Verify integrity" variant="secondary" onPress={() => setShowProof(true)} />
        ) : integrity.isPending ? (
          <Loading />
        ) : integrity.data ? (
          <Card style={{ borderColor: integrity.data.intact ? t.locked : t.danger }}>
            <Body style={{ fontWeight: '600', color: integrity.data.intact ? t.locked : t.danger }}>
              {integrity.data.intact
                ? `Verified intact · ${integrity.data.daysPreserved} days preserved · 0 changes`
                : 'Integrity check failed'}
            </Body>
            <Body muted style={{ fontSize: 12 }}>
              {integrity.data.assetsChecked} media file{integrity.data.assetsChecked === 1 ? '' : 's'} checked
            </Body>
            <Body muted selectable style={{ fontSize: 11, fontFamily: mono }}>
              SHA-256 {integrity.data.sealedHash}
            </Body>
            <TimestampProofs memoryId={memory.id} sealedHash={integrity.data.sealedHash} />
          </Card>
        ) : (
          <ErrorText error={integrity.error} />
        )}
      </Section>

      {isCreator ? (
        <View style={{ gap: space.sm }}>
          <ErrorText error={archive.error} />
          <Button
            title={memory.state === 'ARCHIVED' ? 'Move back to timeline' : 'Archive'}
            variant="ghost"
            onPress={() => archive.mutate()}
            loading={archive.isPending}
          />
          <Button
            title="Request deletion"
            variant="ghost"
            onPress={() => router.push({ pathname: '/memory/[id]/delete', params: { id: memory.id } })}
          />
        </View>
      ) : null}
    </View>
  );
}
