export type Studio = {
  code: string;
  name: string;
  instructor_name: string;
  verified: boolean;
  bank_info: string;
  bank_name: string;
  bank_account: string;
  toss_link_enabled: boolean;
  kakaopay_url: string;
  renewal_guide: string;
  hold_guide: string;
  is_demo: boolean;
  phone?: string;
};

export type Product = { id: number; title: string; days: number; price: number };

export type PaymentMethod = 'TRANSFER' | 'CARD' | 'CASH';

export type PendingRenewal = { pass_title: string; amount: number; payment_method: PaymentMethod };

export type Member = {
  id: number;
  name: string;
  phone_last4: string;
  pass: { title: string } | null;
  status: {
    state: 'NORMAL' | 'EXPIRING' | 'OVERDUE' | 'PENDING' | 'PAUSED' | 'CANCELLED';
    label: string;
    remain: number | null;
    remain_text: string;
    end_date: string;
    carry_until?: string;
    paused_at?: string;
  };
  pending_renewal: PendingRenewal | null;
  rejected_renewal: { decision_note: string | null; refund_status: string | null } | null;
};

export type ClassSlot = { id: number; title: string; start_time: string; duration_min: number };

export type CheckinResult = {
  status: 'CHECKED';
  check_status: 'NORMAL' | 'EXPIRING' | 'OVERDUE_VISIT' | 'DUPLICATE_SLOT';
  log_id: number;
  matched_class: ClassSlot | null;
  today_classes: ClassSlot[];
  message: string;
  member: Member;
};

export type ClassSelection = {
  status: 'NEED_CLASS_SELECTION';
  reason: 'OVERLAP' | 'OUT_OF_WINDOW';
  member: Pick<Member, 'id' | 'name' | 'phone_last4'>;
  check_time: string;
  candidates: ClassSlot[];
  message: string;
};

export type Candidate = { id: number; name: string; kind: 'member' | 'trial' };

export type TrialCheckin = { already: boolean; trial: { name: string; class_title: string; start_time: string } };

export type About = {
  intro_tagline: string;
  intro_studio: string;
  intro_instructor: string;
  studio_guide: string;
  link_instagram: string;
  link_kakao: string;
  link_map: string;
  photos: { profile: number | null; studio: number[] };
  classes: unknown[];
};
