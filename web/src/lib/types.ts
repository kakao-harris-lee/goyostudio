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
  categories: string;
  phone?: string;
};

export type StudioAddress = {
  zonecode: string;
  road: string;
  jibun: string;
  building: string;
  sido: string;
  sigungu: string;
  bname: string;
  bcode: string;
  detail: string;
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
    days_left?: number;
    carry_until?: string;
    paused_at?: string;
    closure_extended?: string;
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
  address: StudioAddress | null;
  link_instagram: string;
  link_kakao: string;
  link_map: string;
  photos: { profile: number | null; logo: number | null; studio: number[]; urls: Record<number, string> };
  classes: AboutClass[];
  products: AboutProduct[];
};

export type AboutClass = {
  title: string;
  weekdays: string | null;
  start_time: string;
  duration_min: number;
  allow_trial: boolean;
  trial_price: number;
  one_off_date: string | null;
  closed_this_week: string[];
};

export type AboutProduct = {
  title: string;
  pass_type: 'BOTH' | 'WEEKLY' | 'PERIOD';
  total_count: number;
  weekly_limit: number;
  days: number;
  price: number;
};

export type TrialSlot = {
  class_id: number;
  title: string;
  target_date: string;
  weekday: number;
  start_time: string;
  duration_min: number;
  capacity: number;
  remaining: number;
  trial_price: number;
};

export type TrialBooking = {
  id: number;
  name: string;
  class_title: string;
  target_date: string;
  start_time: string;
  status: 'REQUESTED' | 'CONFIRMED' | 'ATTENDED' | 'REJECTED' | 'CANCELLED' | 'EXPIRED' | 'NO_SHOW' | 'CONVERTED';
  payment_status: 'UNPAID' | 'PAID_REPORTED' | 'CONFIRMED' | 'REFUND_NEEDED' | 'REFUNDED';
  expires_at: string | null;
  decision_note?: string | null;
};

export type PaymentInfo = { price: number; bank_info: string };

export type TrialApplication = {
  booking: TrialBooking;
  payment_guide: PaymentInfo;
  phone: string;
  depositor_name?: string;
};

export type Registration = {
  member_id: number;
  name: string;
  phone: string;
  product: { title: string } | null;
  payment_guide: PaymentInfo | null;
  paid_reported: boolean;
  depositor_name: string;
};

export type DashboardStudio = Studio & {
  status: 'PENDING' | 'VERIFIED' | 'SUSPENDED';
  phone_public: number;
  cash_receipt_enabled: boolean;
  bank_holder: string;
  closed_dates: string;
  studio_guide: string;
  address: StudioAddress | null;
  msg_soft: string;
  msg_plain: string;
  grace_days: number;
  remind_days: number;
  remind_count: number;
  owner_email: string;
  intro_tagline: string;
  intro_studio: string;
  intro_instructor: string;
  link_instagram: string;
  link_kakao: string;
  link_map: string;
};

export type ClassRow = {
  id: number;
  title: string;
  weekdays: string;
  start_time: string;
  duration_min: number;
  capacity: number;
  allow_trial: number;
  trial_price: number;
  closed_dates: string;
  one_off_date: string | null;
  is_active: number;
};

export type MessageTemplate = {
  id: number;
  code: string;
  title: string;
  tone: string;
  body: string;
  is_custom: number;
  is_builtin: number;
};

export type PassType = 'BOTH' | 'WEEKLY' | 'PERIOD';

export type InstructorMember = {
  id: number;
  name: string;
  phone: string;
  phone_last4: string;
  preferred_product_id: number | null;
  register_paid_at: string | null;
  register_depositor: string;
  preferred_pass: string;
  memo: string;
  health_agreed: boolean;
  emergency_contact: string;
  emergency_relation: string;
  last_renewal: { confirmed_at: string | null; pass_title: string } | null;
  pass: {
    title: string;
    pass_type: PassType;
    total_count: number | null;
    used_count: number | null;
    status: 'PENDING' | 'ACTIVE' | 'PAUSED' | 'CANCELLED';
    end_date: string;
    cancelled_at: string | null;
  } | null;
  status: Member['status'] & { dormant?: boolean };
  contacted_today: { channel: string; sent_at: string } | null;
};

export type DashboardProduct = {
  id: number;
  title: string;
  pass_type: PassType;
  total_count: number | null;
  weekly_limit: number | null;
  days: number;
  price: number;
  is_active: number;
};

export type DashboardRenewal = {
  id: number;
  status: 'REQUESTED' | 'REJECTED';
  member_id: number;
  refund_status: string | null;
  member_name: string;
  phone: string;
  pass_title: string;
  add_days: number;
  amount: number;
  payment_method: PaymentMethod;
  depositor_name: string | null;
  requested_at: string;
  decision_note: string | null;
};

export type DashboardTrial = {
  id: number;
  class_id: number;
  name: string;
  phone: string;
  class_title: string;
  target_date: string;
  start_time: string;
  price: number;
  status: TrialBooking['status'];
  payment_status: TrialBooking['payment_status'];
  depositor_name: string | null;
  memo: string | null;
};

export type CashReceipt = {
  id: number;
  member_name: string;
  product_title: string;
  amount: number;
  payment_method: PaymentMethod;
  paid_at: string;
};

export type ClosureNotice = { ids: number[]; code: string; date: string };

export type Dashboard = {
  today: string;
  studio: DashboardStudio;
  closure_extensions: Record<string, number>;
  counts: {
    renewals: number;
    trials_pending: number;
    overdue: number;
    today_checkins: number;
    dormant: number;
  };
  care_list: InstructorMember[];
  pending_list: InstructorMember[];
  paused_visits: InstructorMember[];
  members: InstructorMember[];
  products: DashboardProduct[];
  renewal_requests: DashboardRenewal[];
  trial_bookings: DashboardTrial[];
  cash_receipts: CashReceipt[];
  classes: ClassRow[];
  templates: MessageTemplate[];
};

export type Attendee = {
  log_id: number;
  member_id: number;
  name: string;
  phone_last4: string;
  checked_at: string;
  check_status: 'NORMAL' | 'EXPIRING' | 'OVERDUE_VISIT' | 'MAKEUP_APPROVED';
};

export type Roster = {
  date: string;
  classes: { id: number; title: string; start_time: string; attendees: Attendee[]; trials: string[] }[];
  others: Attendee[];
};

export type ScheduleSession = {
  date: string;
  weekday: number;
  class_id: number;
  title: string;
  start_time: string;
  capacity: number;
  booked: number;
  remaining: number;
};

export type CheckStatus = 'NORMAL' | 'EXPIRING' | 'OVERDUE_VISIT' | 'MAKEUP_APPROVED';

export type AttendanceHistory = {
  month: string;
  kpi: { total: number; normal: number; overdue: number; makeup: number };
  logs: { id: number; member_name: string; checked_at: string; check_status: CheckStatus; note: string | null }[];
};

export type PaymentKind = 'REGISTER' | 'RENEWAL' | 'EXTEND' | 'TRIAL' | 'REFUND' | 'REFUND_REVERSAL';

export type ItemHistory =
  | {
      month: string;
      kind: 'cancellations';
      items: {
        member_name: string;
        session_date: string;
        class_title: string;
        checked_at: string;
        count_restored: number;
        cancelled_at: string;
      }[];
    }
  | {
      month: string;
      kind: 'payments';
      items: {
        member_name: string;
        kind: PaymentKind;
        product_title: string;
        amount: number;
        payment_method: PaymentMethod;
        paid_at: string;
        cash_receipt_status: string | null;
      }[];
    }
  | {
      month: string;
      kind: 'trials';
      items: {
        id: number;
        name: string;
        target_date: string;
        start_time: string;
        class_title: string;
        status: TrialBooking['status'];
        payment_status: TrialBooking['payment_status'];
        price: number;
      }[];
    }
  | {
      month: string;
      kind: 'contacts';
      items: { member_name: string; channel: string; reason: string; sent_at: string }[];
    };

export type PaySummary = {
  month: string;
  paid: { total: number; by_method: Record<string, number>; by_kind: Record<string, number> };
  receivable: {
    count: number;
    total: number;
    items: { kind: 'REGISTER' | 'RENEWAL' | 'TRIAL'; name: string; amount: number; payment_status?: string }[];
  };
  cash_receipt_needed: number;
};
