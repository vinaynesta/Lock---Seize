import { ExpoSpeechRecognitionModule, type ExpoSpeechRecognitionResultEvent } from 'expo-speech-recognition';
import { Platform } from 'react-native';

/**
 * On-device transcription of a recorded voice memory (roadmap 7.1). The audio never leaves the phone
 * for this: `requiresOnDeviceRecognition` makes the recognizer fail rather than fall back to a network
 * service. Returns null when the device can't do it (no on-device model for the language, Android
 * versions that can't read the file, web), and the memory keeps its audio without a transcript.
 */
export const transcriptionSupported = Platform.OS === 'ios' || Platform.OS === 'android';

export async function transcribeOnDevice(uri: string, timeoutMs = 120_000): Promise<string | null> {
  if (!transcriptionSupported) return null;
  try {
    if (!ExpoSpeechRecognitionModule.isRecognitionAvailable() || !ExpoSpeechRecognitionModule.supportsOnDeviceRecognition()) {
      return null;
    }
    const permission = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    if (!permission.granted) return null;
  } catch {
    return null;
  }

  return new Promise<string | null>((resolve) => {
    let best = '';
    let finished = false;
    const subs: { remove: () => void }[] = [];
    const done = (text: string | null) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      subs.forEach((s) => s.remove());
      resolve(text && text.trim() ? text.trim() : null);
    };
    const timer = setTimeout(() => {
      try {
        ExpoSpeechRecognitionModule.abort();
      } catch {
        // ignore
      }
      done(best);
    }, timeoutMs);

    subs.push(
      ExpoSpeechRecognitionModule.addListener('result', (e: ExpoSpeechRecognitionResultEvent) => {
        const text = e.results[0]?.transcript ?? '';
        // File recognition reports segments; keep the longest final text seen.
        if (e.isFinal) best = best && !text.startsWith(best) ? `${best} ${text}` : text;
        else if (!best) best = text;
      }),
      ExpoSpeechRecognitionModule.addListener('error', () => done(best || null)),
      ExpoSpeechRecognitionModule.addListener('end', () => done(best)),
    );

    try {
      ExpoSpeechRecognitionModule.start({
        requiresOnDeviceRecognition: true,
        addsPunctuation: true,
        continuous: true,
        audioSource: { uri },
      });
    } catch {
      done(null);
    }
  });
}
