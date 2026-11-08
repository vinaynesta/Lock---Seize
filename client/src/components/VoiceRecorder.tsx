import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import type { Memory } from '@/api/types';
import { uploadFile } from '@/api/upload';
import { drain, offlineSupported, queueSealedUpload, queueUpload } from '@/lib/offlineQueue';
import { uploadSealedFile } from '@/lib/sealedFiles';
import { transcribeOnDevice, transcriptionSupported } from '@/lib/transcribe';
import type { SealedState } from '@/lib/useSealed';
import { radius, space, useTheme } from '@/theme';

import { Body, ErrorText, useReducedMotion } from './ui';

/** m4a (AAC) on iOS and Android; the browser records WebM/Opus. Both are accepted audio types. */
const MIME = Platform.OS === 'web' ? 'audio/webm' : 'audio/mp4';

function clock(ms: number): string {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * Voice memories (roadmap 7.1). Records in the app, keeps the original audio as the memory's AUDIO asset
 * (encrypted first in a sealed vault, queued offline like photos), then transcribes it on this device.
 * The transcript is only offered: the person decides whether it becomes part of the memory's text.
 */
export function VoiceRecorder({
  memory,
  sealed,
  onDone,
  onTranscript,
}: {
  memory: Memory;
  sealed: SealedState;
  onDone: () => void;
  onTranscript: (text: string) => void;
}) {
  const t = useTheme();
  const still = useReducedMotion();
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const state = useAudioRecorderState(recorder, 250);
  const [phase, setPhase] = useState<'idle' | 'recording' | 'saving' | 'transcribing'>('idle');
  const [error, setError] = useState<unknown>(null);

  const start = async () => {
    setError(null);
    try {
      const permission = await requestRecordingPermissionsAsync();
      if (!permission.granted) throw new Error('Lock needs microphone access to record a voice memory.');
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      setPhase('recording');
    } catch (e) {
      setError(e);
      setPhase('idle');
    }
  };

  const stop = async () => {
    setPhase('saving');
    try {
      await recorder.stop();
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
      const uri = recorder.uri;
      if (!uri) throw new Error('The recording could not be saved.');
      if (sealed.status !== 'server') {
        if (sealed.status !== 'ready') throw new Error('Unlock your Sealed Vault keys first.');
        if (offlineSupported) {
          await queueSealedUpload(memory.vaultId, sealed.keyVersion, memory.id, uri, 'AUDIO', MIME);
          await drain();
        } else {
          await uploadSealedFile(memory.vaultId, sealed.keyVersion, memory.id, uri, 'AUDIO', MIME);
        }
      } else if (offlineSupported) {
        await queueUpload(memory.id, uri, 'AUDIO', MIME);
        await drain();
      } else {
        await uploadFile(memory.id, uri, 'AUDIO', MIME);
      }
      onDone();
      if (transcriptionSupported) {
        setPhase('transcribing');
        const text = await transcribeOnDevice(uri);
        if (text) onTranscript(text);
      }
    } catch (e) {
      setError(e);
    } finally {
      setPhase('idle');
    }
  };

  const recording = phase === 'recording';
  const busy = phase === 'saving' || phase === 'transcribing';
  const label =
    phase === 'recording'
      ? `Stop · ${clock(state.durationMillis)}`
      : phase === 'saving'
        ? 'Saving…'
        : phase === 'transcribing'
          ? 'Writing it down on this device…'
          : 'Record a voice memory';

  return (
    <View style={{ gap: space.sm }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={recording ? `Stop recording, ${clock(state.durationMillis)}` : label}
        accessibilityState={{ busy, disabled: busy }}
        disabled={busy}
        onPress={recording ? stop : start}
        style={({ pressed }) => [
          styles.button,
          { borderColor: recording ? t.danger : t.border, backgroundColor: recording ? t.dangerSoft : t.surface },
          pressed && { opacity: 0.8 },
          pressed && !still && { transform: [{ scale: 0.985 }] },
        ]}>
        <View style={[styles.dot, { backgroundColor: recording ? t.danger : t.accent }, recording && styles.square]} />
        <Text style={{ color: recording ? t.danger : t.text, fontSize: 16, fontWeight: '600' }}>{label}</Text>
      </Pressable>
      {transcriptionSupported ? (
        <Body muted style={{ fontSize: 13 }}>
          The original audio is kept. A transcript is made on this phone, never sent anywhere, if your phone supports it.
        </Body>
      ) : null}
      <ErrorText error={error} />
    </View>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 52,
    borderRadius: radius.pill,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
    paddingHorizontal: space.xl,
  },
  dot: { width: 12, height: 12, borderRadius: 6 },
  square: { borderRadius: 3 },
});
