// Server-side error reporting for the staff portal (settings and cleaning: lib/errorReport.ts).
// Off until SENTRY_DSN is set on the host; the browser never talks to the error service.
import * as Sentry from '@sentry/nextjs';
import { errorReportOptions } from './lib/errorReport';

export async function register() {
  const options = errorReportOptions(process.env);
  if (!options) return;
  // beforeSend's event type is wider than our cleaner's; the cleaner keeps every field it doesn't strip.
  Sentry.init(options as Parameters<typeof Sentry.init>[0]);
}

export const onRequestError = Sentry.captureRequestError;
