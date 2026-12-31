/**
 * Log fields that must never be written, whatever gets logged in future: session cookies,
 * credentials and password fields one level inside any logged object.
 */
export const LOG_REDACT = {
  paths: [
    'req.headers.cookie',
    'req.headers.authorization',
    'res.headers["set-cookie"]',
    '*.password',
    '*.currentPassword',
    '*.newPassword',
    '*.passwordHash',
    '*.sess',
    '*.sessionId',
    '*.secret',
  ],
  censor: '[redacted]',
};
