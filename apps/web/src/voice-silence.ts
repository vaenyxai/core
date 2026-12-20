// A recogniser can invent words from codec noise alone. Only reject a
// confirmed near-silent recording. Quiet speech, unknown formats and long
// clips still take the normal path. Never gate on the visual meter: phones
// throttle animation frames and can suspend the meter while recording.
export function nearSilence(samples: Float32Array): boolean {
  if (!samples.length) return false;
  for (const sample of samples) {
    if (!Number.isFinite(sample) || Math.abs(sample) >= 0.001) return false;
  }
  return true;
}

export async function silentRecording(
  blob: Blob,
  durationMs: number,
): Promise<boolean> {
  if (!blob.size) return true;
  if (
    durationMs > 30_000 ||
    blob.size > 1_500_000 ||
    typeof OfflineAudioContext === "undefined"
  )
    return false;

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const context = new OfflineAudioContext(1, 1, 16_000);
    const decoded = await Promise.race([
      context.decodeAudioData(await blob.arrayBuffer()),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), 1200);
      }),
    ]);
    if (!decoded?.numberOfChannels) return false;
    for (let index = 0; index < decoded.numberOfChannels; index++) {
      if (!nearSilence(decoded.getChannelData(index))) return false;
    }
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
