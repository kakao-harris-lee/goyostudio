import { storeGet, storeSet, studioKey } from '../lib/storage';
import type { Registration, TrialApplication, TrialSlot } from '../lib/types';

export type TrialState = {
  result: TrialApplication | null;
  slots: TrialSlot[] | null;
  date: string | null;
  slot: TrialSlot | null;
  symptoms: string[];
  healthAgreed: boolean;
};

export type RegisterState = {
  submitted: Registration | null;
  productId: number | null;
  symptoms: string[];
  healthAgreed: boolean;
};

export function initialTrial(code: string): TrialState {
  const key = studioKey('goyo_trial', code);
  const saved = storeGet<TrialApplication>(key);
  const result = saved?.booking?.id && saved.payment_guide && saved.phone ? saved : null;
  if (!result) storeSet(key, null);
  return { result, slots: null, date: null, slot: null, symptoms: [], healthAgreed: false };
}

export function initialRegister(code: string): RegisterState {
  const key = studioKey('goyo_register', code);
  const saved = storeGet<Registration>(key);
  const submitted = saved?.member_id ? saved : null;
  if (!submitted) storeSet(key, null);
  return { submitted, productId: null, symptoms: [], healthAgreed: false };
}
