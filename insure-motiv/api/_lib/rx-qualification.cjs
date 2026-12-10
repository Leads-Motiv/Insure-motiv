'use strict';

const POLICY_VERSION = 'rx-medication-carrier-v1';
const MIN_MEDICATION_COUNT = 6;
const EXCLUDED_CARRIERS = Object.freeze([
  'Kaiser Permanente', 'VA/TriCare', 'Humana', 'MediCal', 'Mass Health',
  'Care Plus', 'McGill Ins', 'Fidelis', 'Geisinger', 'IEHP'
]);
const OTHER_CARRIERS = Object.freeze([
  'UnitedHealthcare', 'Aetna', 'Cigna', 'Wellcare', 'Blue Cross Blue Shield',
  'Anthem', 'Molina', 'SilverScript', 'Other'
]);
const CARRIER_NAMES = Object.freeze([...EXCLUDED_CARRIERS, ...OTHER_CARRIERS]);
const canonicalCarrier = new Map(CARRIER_NAMES.map(name => [name.toLowerCase(), name]));
const excluded = new Set(EXCLUDED_CARRIERS);

function normalizeMedicationCount(value) {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (typeof value === 'string' && !/^\d+(?:\.0+)?$/.test(value.trim())) return null;
  const count = Number(value);
  return Number.isSafeInteger(count) && count >= 0 ? count : null;
}

function normalizeCarrier(value) {
  if (typeof value !== 'string') return null;
  const answer = value.trim().slice(0, 120);
  return canonicalCarrier.get(answer.toLowerCase()) || answer || null;
}

function qualifyRx({medication_count, insurance_carrier}) {
  const count = normalizeMedicationCount(medication_count);
  const carrier = normalizeCarrier(insurance_carrier);
  const reasons = [];
  if (count === null) reasons.push('medication_count_missing_or_invalid');
  else if (count < MIN_MEDICATION_COUNT) reasons.push('medication_count_below_minimum');
  if (!carrier || !canonicalCarrier.has(carrier.toLowerCase())) reasons.push('insurance_carrier_missing_or_unknown');
  else if (excluded.has(carrier)) reasons.push('insurance_carrier_excluded');
  return {policy_version: POLICY_VERSION, qualified: reasons.length === 0, reasons};
}

module.exports = {POLICY_VERSION, MIN_MEDICATION_COUNT, EXCLUDED_CARRIERS, OTHER_CARRIERS,
  CARRIER_NAMES, normalizeMedicationCount, normalizeCarrier, qualifyRx};
