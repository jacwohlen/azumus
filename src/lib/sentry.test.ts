import { describe, expect, it } from 'vitest';
import {
  isReportedError,
  browserBeforeSend,
  DEFAULT_TRACES_SAMPLE_RATE,
  isBrowserNetworkNoise,
  parseSampleRate,
  sentryEnvironment,
  sentryOptions
} from './sentry';

describe('sentryEnvironment', () => {
  it('maps Netlify deploy contexts', () => {
    expect(sentryEnvironment('production')).toBe('production');
    expect(sentryEnvironment('branch-deploy')).toBe('dev');
    expect(sentryEnvironment('deploy-preview')).toBe('preview');
    expect(sentryEnvironment('')).toBe('local');
    expect(sentryEnvironment(undefined)).toBe('local');
  });
});

describe('browserBeforeSend', () => {
  const report = (...values: string[]) => ({
    exception: { values: values.map((value) => ({ type: 'TypeError', value })) }
  });

  it('drops dropped connections and stale deploy files', () => {
    for (const message of [
      'Failed to fetch',
      'Failed to fetch (admin.jacwohlen.ch)',
      'Load failed',
      'Load failed (admin.jacwohlen.ch)',
      'NetworkError when attempting to fetch resource.',
      'Failed to fetch dynamically imported module: https://admin.jacwohlen.ch/_app/immutable/nodes/11.js',
      'Importing a module script failed.'
    ]) {
      expect(browserBeforeSend(report(message)), message).toBeNull();
      expect(isBrowserNetworkNoise(message), message).toBe(true);
    }
  });

  it('keeps real errors and scrubs them', () => {
    const event = report("Cannot read properties of undefined (reading 'title')");
    expect(browserBeforeSend(event)).toBe(event);
    const withMail = report('Failed for anna@example.ch');
    expect(JSON.stringify(browserBeforeSend(withMail))).not.toContain('anna@example.ch');
  });

  it('keeps messages without an exception', () => {
    const event = { message: 'Upload failed' };
    expect(browserBeforeSend(event)).toBe(event);
  });
});

describe('sentryOptions', () => {
  it('scrubs streamed spans: tokens in paths, e-mails and filter values', () => {
    const { beforeSendSpan } = sentryOptions('https://key@o0.ingest.de.sentry.io/0', 'production');
    // The shape Sentry 11 passes with traceLifecycle 'stream' (the default)
    const span = {
      trace_id: 't',
      span_id: 's',
      name: 'GET https://x.supabase.co/rest/v1/members?select=id&lastname=eq.Muster',
      start_timestamp: 0,
      status: 'ok' as const,
      is_segment: true,
      attributes: {
        'url.full': 'https://admin.example/api/calendar/SECRET123/mine.ics?email=anna@example.ch',
        'url.path': '/probetraining/status/00000000-0000-4000-8000-000000000001',
        'url.query': 'select=id&lastname=eq.Muster'
      }
    };
    const json = JSON.stringify(beforeSendSpan(span));
    expect(json).not.toContain('SECRET123');
    expect(json).not.toContain('00000000-0000-4000-8000-000000000001');
    expect(json).not.toContain('anna');
    expect(json).not.toContain('Muster');
    expect(json).toContain('/api/calendar/[token]/mine.ics');
    expect(json).toContain('select=id');
  });

  it('collects no personal data: no bodies, AI prompts or stack frame variables', () => {
    const { dataCollection } = sentryOptions('https://key@o0.ingest.de.sentry.io/0', 'production');
    expect(dataCollection).toMatchObject({
      userInfo: false,
      cookies: false,
      httpBodies: [],
      genAI: { inputs: false, outputs: false },
      stackFrameVariables: false
    });
    const headers = dataCollection.httpHeaders.request as { allow: string[] };
    expect(headers.allow).not.toContain('x-nf-client-connection-ip');
    expect(headers.allow).not.toContain('x-forwarded-for');
  });
});

describe('parseSampleRate', () => {
  it('takes a share between 0 and 1, else the default', () => {
    expect(parseSampleRate('0')).toBe(0);
    expect(parseSampleRate('1')).toBe(1);
    expect(parseSampleRate(' 0.5 ')).toBe(0.5);
    expect(parseSampleRate(undefined)).toBe(DEFAULT_TRACES_SAMPLE_RATE);
    expect(parseSampleRate('')).toBe(DEFAULT_TRACES_SAMPLE_RATE);
    expect(parseSampleRate('2')).toBe(DEFAULT_TRACES_SAMPLE_RATE);
    expect(parseSampleRate('abc')).toBe(DEFAULT_TRACES_SAMPLE_RATE);
  });
});

describe('isReportedError', () => {
  it('reports unknown errors and errors from status 500 on', () => {
    expect(isReportedError('unknown', new Error('boom'))).toBe(true);
    expect(isReportedError('app', { status: 500, message: 'Loading failed' })).toBe(true);
    expect(isReportedError('framework', { status: 503, message: 'x' })).toBe(true);
  });

  it('leaves out expected errors and invalid arguments', () => {
    expect(isReportedError('app', { status: 404, message: 'Member not found' })).toBe(false);
    expect(isReportedError('framework', { status: 404, message: 'Not Found' })).toBe(false);
    expect(isReportedError('validation', { status: 400, message: 'Bad Request' })).toBe(false);
  });
});
