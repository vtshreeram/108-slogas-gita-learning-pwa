import withoutAudio from "@/data/verses-without-audio.json";

/**
 * Verses with no correct recording yet (their file is left out rather than playing another verse).
 * Remove a reference here once its recording is added to public/audio; a unit test keeps the two in step.
 */
export const VERSES_WITHOUT_AUDIO: ReadonlySet<string> = new Set(withoutAudio);
export const hasRecording = (reference: string) => !VERSES_WITHOUT_AUDIO.has(reference);
