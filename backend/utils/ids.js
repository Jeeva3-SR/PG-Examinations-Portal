/** Helpers for matching faculty IDs and emails safely. */

// Exact, case-insensitive match for an ID (special characters escaped, anchored)
const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const idMatcher = (id) => new RegExp(`^${escapeRegex(String(id).trim())}$`, 'i');

// Simple, permissive email check (something@something.tld, no spaces)
const isValidEmail = (email) => typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

module.exports = { idMatcher, isValidEmail, escapeRegex };
