import type { ReactNode } from 'react';

export type Draft = Record<string, any>;

export type Step = {
  key: string;
  title: string;
  label?: string;
  hint?: string;
  note?: string;
  kind: 'text' | 'email' | 'password' | 'tel' | 'textarea' | 'date' | 'number' | 'choice' | 'multi' | 'preset' | 'consent' | 'address';
  input?: 'text' | 'number' | 'date' | 'time';
  num?: boolean;
  digits?: boolean;
  maxlength?: number;
  placeholder?: string;
  emptyError?: string;
  optional?: boolean | ((draft: Draft) => boolean);
  hidden?: boolean;
  options?: (readonly [any, string])[];
  items?: (readonly [string, string])[];
  consent?: { label: string; description: string; below: ReactNode };
  when?: (draft: Draft) => unknown;
  check?: (value: any, draft: Draft) => string;
  show?: (value: any) => string;
  parse?: (draft: Draft) => void;
};

export type Flow = {
  key: string;
  title: string;
  steps: Step[];
  draft: Draft;
  submitLabel: string;
  noSummary?: boolean;
  startAt?: string;
  summaryExtra?: (draft: Draft) => ReactNode;
  summaryFooter?: ReactNode;
  submit: (draft: Draft) => Promise<void>;
};

export type Progress = { id: number; draft: Draft; cur: string; fromSummary: boolean; error: string };

type Patch = Partial<Progress> | ((now: Progress) => Partial<Progress>);
export type ProgressChange = (id: number, patch: Patch) => void;

export const patched = (now: Progress, patch: Patch): Progress => ({
  ...now,
  ...(typeof patch === 'function' ? patch(now) : patch),
});

let lastId = 0;

export const startProgress = (flow: Flow): Progress => ({
  id: ++lastId,
  draft: flow.draft,
  cur: flow.startAt ?? flow.steps[0].key,
  fromSummary: false,
  error: '',
});

export const isEmpty = (v: unknown) => v === undefined || v === null || v === '' || Number.isNaN(v);

export const shownValue = (step: Step, v: unknown) => (isEmpty(v) ? '-' : (step.show?.(v) ?? String(v)));

export const isOptional = (step: Step, draft: Draft) =>
  typeof step.optional === 'function' ? step.optional(draft) : !!step.optional;

export const activeSteps = (flow: Flow, draft: Draft) => flow.steps.filter((s) => !s.when || s.when(draft));

export const missingStep = (flow: Flow, draft: Draft) =>
  activeSteps(flow, draft).find((s) => !isOptional(s, draft) && isEmpty(draft[s.key]));
