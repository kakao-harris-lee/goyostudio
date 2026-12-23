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
  bank_holder: string;
  closed_dates: string;
  studio_guide: string;
  msg_soft: string;
  msg_plain: string;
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

export type MessageTemplate = { code: string; tone: string; body: string };

export type Dashboard = {
  today: string;
  studio: DashboardStudio;
  classes: ClassRow[];
  templates: MessageTemplate[];
  trial_bookings: { class_id: number; target_date: string; status: TrialBooking['status'] }[];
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
