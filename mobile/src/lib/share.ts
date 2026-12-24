import { Alert, Platform, Share } from 'react-native';

import { type Job } from '@/lib/jobs';
import { PLAY_STORE_URL } from '@/lib/theme';

/**
 * Social share text for a vacancy card — always carries the app name and
 * the Play Store link so every share is a referral back to the app.
 */
export function buildShareText(job: Job): string {
  return [
    `${job.title || 'Pharma vacancy'}${job.company ? ` at ${job.company}` : ''}`,
    `📍 ${[job.hq, job.state].filter(Boolean).join(', ') || 'India'}`,
    [job.exp, job.ctc].filter(Boolean).join(' • '),
    '',
    'Via Pharma Jobs Sales — The MR to NSM Jobs Network',
    `📲 Download the app: ${PLAY_STORE_URL}`,
  ].join('\n');
}

/**
 * Opens the platform share sheet (Android/iOS) or the browser share sheet;
 * on desktop web it copies the text and confirms, so a share is always
 * possible from the preview too.
 */
export async function shareJob(job: Job): Promise<void> {
  const message = buildShareText(job);

  if (Platform.OS === 'web') {
    const nav: Navigator | undefined = typeof navigator === 'undefined' ? undefined : navigator;
    if (nav && typeof nav.share === 'function') {
      try {
        await nav.share({ text: message });
        return;
      } catch {
        // User cancelled the sheet or share failed — fall through to copy.
      }
    }
    try {
      await nav?.clipboard?.writeText(message);
      Alert.alert('Copied ✅', 'Vacancy text with the app link is copied — paste it anywhere to share.');
      return;
    } catch {
      Alert.alert('Share', 'Sharing is not available in this browser.');
    }
    return;
  }

  try {
    await Share.share({ message });
  } catch {
    // User closed the share sheet — nothing to do.
  }
}
