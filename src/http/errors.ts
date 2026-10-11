export const errors = {
  badRequest: { error: 'bad_request' },
  unauthorized: { error: 'unauthorized' },
  invalidCredentials: { error: 'invalid_credentials' },
  tooLarge: { error: 'too_large' },
  notFound: { error: 'not_found' },
  rateLimited: { error: 'rate_limited' },
  unavailable: { error: 'unavailable' },
  internal: { error: 'internal' },
} as const;
