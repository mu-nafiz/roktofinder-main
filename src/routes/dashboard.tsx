import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import {
  LogIn,
  User,
  LogOut,
  Lock,
  CalendarPlus,
  Eye,
  EyeOff,
  X,
  Check,
  Sparkles,
  Mail,
  CheckCircle2,
} from "lucide-react";
import { toast } from "sonner";
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import { supabase, toBnNum, type Donor, type EmergencyRequest } from "@/lib/supabase";
import { computeDonorMetrics, computeFreshness } from "@/lib/donor-metrics";
import { AvailabilityConfirmCard } from "@/components/dashboard/AvailabilityConfirmCard";

import { ProfileSummary } from "@/components/dashboard/ProfileSummary";
import { DigitalDonorCard } from "@/components/dashboard/DigitalDonorCard";
import { DonationTracker } from "@/components/dashboard/DonationTracker";
import {
  NotificationCenter,
  type NotificationItem,
} from "@/components/dashboard/NotificationCenter";
import { NearbyRequests } from "@/components/dashboard/NearbyRequests";
import { SettingsPanel, type DonorSettings } from "@/components/dashboard/SettingsPanel";
import { notifyDonorSessionChange } from "@/lib/auth-session";

export const Route = createFileRoute("/dashboard")({
  head: () => ({
    meta: [
      { title: "ডোনার ড্যাশবোর্ড — RoktoFinder" },
      {
        name: "description",
        content: "আপনার রক্তদান, ব্যাজ, এলাকার অনুরোধ ও সেটিংস এক জায়গায়।",
      },
      { property: "og:title", content: "ডোনার ড্যাশবোর্ড — RoktoFinder" },
      {
        property: "og:description",
        content: "আপনার প্রভাব, ব্যাজ, এবং নোটিফিকেশন এক ক্লিকে দেখুন।",
      },
    ],
  }),
  component: DashboardPage,
});

const SETTINGS_KEY = "rf_donor_settings_v1";
const SESSION_KEY = "rf_donor_session_v1";

function loadSettings(): DonorSettings {
  if (typeof localStorage === "undefined") {
    return { notificationsOn: true };
  }
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<DonorSettings>;
      return { notificationsOn: parsed.notificationsOn ?? true };
    }
  } catch {
    /* ignore */
  }
  return { notificationsOn: true };
}

interface SavedSession {
  donor: Donor;
  /** short-lived server-issued session token — never the raw password */
  token: string;
}

function loadSession(): { session: SavedSession; remember: boolean } | null {
  if (typeof window === "undefined") return null;
  try {
    const local = localStorage.getItem(SESSION_KEY);
    if (local) {
      const parsed = JSON.parse(local) as Partial<SavedSession>;
      if (parsed.token && parsed.donor) {
        return { session: parsed as SavedSession, remember: true };
      }
      localStorage.removeItem(SESSION_KEY); // legacy password-based session
    }
    const sess = sessionStorage.getItem(SESSION_KEY);
    if (sess) {
      const parsed = JSON.parse(sess) as Partial<SavedSession>;
      if (parsed.token && parsed.donor) {
        return { session: parsed as SavedSession, remember: false };
      }
      sessionStorage.removeItem(SESSION_KEY);
    }
  } catch {
    /* ignore */
  }
  return null;
}

function saveSession(s: SavedSession | null, remember: boolean) {
  if (typeof window === "undefined") return;
  try {
    // Always clear both first to avoid stale duplicates
    localStorage.removeItem(SESSION_KEY);
    sessionStorage.removeItem(SESSION_KEY);
    if (s) {
      const store = remember ? localStorage : sessionStorage;
      store.setItem(SESSION_KEY, JSON.stringify(s));
    }
    notifyDonorSessionChange();
  } catch {
    /* ignore */
  }
}

function DashboardPage() {
  const initialSession = typeof window !== "undefined" ? loadSession() : null;
  const [phone, setPhone] = useState(initialSession?.session.donor.phone ?? "");
  const [password, setPassword] = useState("");
  const [sessionToken, setSessionToken] = useState(initialSession?.session.token ?? "");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(initialSession?.remember ?? true);
  const [donor, setDonor] = useState<Donor | null>(initialSession?.session.donor ?? null);
  const [draft, setDraft] = useState<Donor | null>(initialSession?.session.donor ?? null);
  const [loggingIn, setLoggingIn] = useState(false);
  const [saving, setSaving] = useState(false);

  const [requests, setRequests] = useState<EmergencyRequest[]>([]);
  const [settings, setSettings] = useState<DonorSettings>(loadSettings);

  const [donationDialog, setDonationDialog] = useState(false);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotIdent, setForgotIdent] = useState("");
  const [forgotStep, setForgotStep] = useState<"lookup" | "sent" | "bind-email" | "bind-sent">(
    "lookup",
  );
  const [maskedSentEmail, setMaskedSentEmail] = useState("");
  const [legacyDonorName, setLegacyDonorName] = useState("");
  const [bindEmail, setBindEmail] = useState("");
  const [bindNote, setBindNote] = useState("");
  const [forgotSubmitting, setForgotSubmitting] = useState(false);
  const [bannerEmail, setBannerEmail] = useState("");
  const [bannerEmailSaving, setBannerEmailSaving] = useState(false);
  const [newDonationDate, setNewDonationDate] = useState(new Date().toISOString().slice(0, 10));

  const resetForgotState = () => {
    setForgotStep("lookup");
    setMaskedSentEmail("");
    setLegacyDonorName("");
    setBindEmail("");
    setBindNote("");
  };

  const submitForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    const ident = forgotIdent.trim();
    const isPhone = /^01[3-9]\d{8}$/.test(ident);
    const isEmail = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(ident);
    if (!isPhone && !isEmail) {
      toast.error("সঠিক ইমেইল ঠিকানা অথবা ১১ ডিজিটের মোবাইল নম্বর দিন");
      return;
    }
    setForgotSubmitting(true);
    try {
      const res = await fetch("/api/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: ident }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        message?: string;
        needsEmailBinding?: boolean;
        donorName?: string;
        maskedEmail?: string;
      };
      if (!res.ok || !json.ok) {
        toast.error(json.error || "অনুরোধ পাঠানো যায়নি। আবার চেষ্টা করুন।");
        return;
      }
      if (json.needsEmailBinding) {
        setLegacyDonorName(json.donorName || "");
        setForgotStep("bind-email");
        return;
      }
      setMaskedSentEmail(json.maskedEmail || (isEmail ? ident : ""));
      setForgotStep("sent");
      toast.success("পাসওয়ার্ড রিসেট লিঙ্ক আপনার ইমেইলে পাঠানো হয়েছে!");
    } catch {
      toast.error("নেটওয়ার্ক সমস্যা হয়েছে। আবার চেষ্টা করুন।");
    } finally {
      setForgotSubmitting(false);
    }
  };

  const submitLegacyEmailBind = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = bindEmail.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cleanEmail)) {
      toast.error("সঠিক ইমেইল ঠিকানা দিন (যেমন: name@gmail.com)");
      return;
    }
    setForgotSubmitting(true);
    const { data, error } = await supabase.rpc("request_legacy_email_reset", {
      _phone: forgotIdent.trim(),
      _requested_email: cleanEmail,
      _contact_info: bindNote.trim() || null,
    });
    setForgotSubmitting(false);
    if (error) {
      toast.error("অনুরোধ পাঠানো যায়নি: " + error.message);
      return;
    }
    if (data === false) {
      toast.error("এই নম্বর দিয়ে কোনো ডোনার নিবন্ধিত নয়");
      return;
    }
    setForgotStep("bind-sent");
    toast.success("রিকভারি ইমেইল যুক্ত ও রিসেট অনুরোধ পাঠানো হয়েছে!");
  };

  const saveRecoveryEmail = async (newEmail: string): Promise<boolean> => {
    if (!sessionToken || !donor) return false;
    const clean = newEmail.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(clean)) {
      toast.error("সঠিক ইমেইল ঠিকানা দিন (যেমন: name@gmail.com)");
      return false;
    }
    const { error } = await supabase.rpc("update_donor_email", {
      _token: sessionToken,
      _email: clean,
    });
    if (error) {
      if (error.code === "23505" || /duplicate|unique/i.test(error.message)) {
        toast.error("এই ইমেইলটি অন্য অ্যাকাউন্টে ব্যবহৃত হচ্ছে");
      } else {
        toast.error("ইমেইল সেভ ব্যর্থ: " + error.message);
      }
      return false;
    }
    const updated = { ...donor, email: clean };
    setDonor(updated);
    setDraft((d) => (d ? { ...d, email: clean } : d));
    saveSession({ donor: updated, token: sessionToken }, rememberMe);
    toast.success("রিকভারি ইমেইল সফলভাবে সংরক্ষিত হয়েছে ✓");
    return true;
  };

  const metrics = useMemo(() => (donor ? computeDonorMetrics(donor) : null), [donor]);

  const freshness = useMemo(() => (donor ? computeFreshness(donor) : null), [donor]);

  const confirmAvailability = async (available: boolean) => {
    if (!donor) return;
    setSaving(true);
    const { data, error } = await supabase.rpc("confirm_availability", {
      _token: sessionToken,
      _available: available,
      _source: "dashboard",
    });
    setSaving(false);
    if (error) {
      toast.error("নিশ্চিত করা যায়নি: " + error.message);
      return;
    }
    const row = Array.isArray(data) ? (data[0] as Donor | undefined) : (data as Donor | null);
    if (row) {
      setDonor(row);
      setDraft((d) => (d ? { ...d, ...row } : d));
    }
    toast.success(
      available ? "✅ আপনার উপলব্ধতা নিশ্চিত হয়েছে" : "আপনাকে অনুপলব্ধ হিসেবে রাখা হলো",
    );
  };

  // Auto-set unavailable if not eligible
  useEffect(() => {
    if (!donor || !draft || !metrics) return;
    if (!metrics.isEligible && draft.is_available) {
      setDraft({ ...draft, is_available: false });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [metrics?.isEligible]);

  // Persist settings
  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      /* ignore */
    }
  }, [settings]);

  // Load nearby (same blood group OR same area) requests after login
  useEffect(() => {
    if (!donor) return;
    let cancelled = false;
    void (async () => {
      const { data } = await supabase
        .from("emergency_requests_public")
        .select("*")
        .eq("is_active", true)
        .or(`blood_group.eq.${donor.blood_group},location.ilike.%${donor.area ?? ""}%`)
        .order("created_at", { ascending: false })
        .limit(10);
      if (!cancelled && data) setRequests(data as EmergencyRequest[]);
    })();
    return () => {
      cancelled = true;
    };
  }, [donor]);

  const login = async (e: React.FormEvent) => {
    e.preventDefault();
    const ident = phone.trim();
    const isPhone = /^01[3-9]\d{8}$/.test(ident);
    const isEmail = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(ident);
    if (!isPhone && !isEmail) {
      toast.error("সঠিক ১১ ডিজিটের মোবাইল নম্বর অথবা ইমেইল ঠিকানা দিন");
      return;
    }
    if (password.length < 6) {
      toast.error("পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে");
      return;
    }
    setLoggingIn(true);
    const { data, error } = await supabase.rpc("donor_login", {
      _phone: ident,
      _password: password,
    });
    setLoggingIn(false);
    if (error) {
      toast.error("লগইন ব্যর্থ: " + error.message);
      return;
    }
    const row = Array.isArray(data) ? data[0] : data;
    if (!row) {
      toast.error("ভুল মোবাইল নম্বর অথবা পাসওয়ার্ড");
      return;
    }
    const { session_token: token, ...rest } = row as Donor & { session_token: string };
    const loggedDonor = rest as Donor;
    setDonor(loggedDonor);
    setDraft(loggedDonor);
    setSessionToken(token);
    setPassword("");
    saveSession({ donor: loggedDonor, token }, rememberMe);
    toast.success("সফলভাবে লগইন হয়েছে");
  };

  const logout = () => {
    if (sessionToken) void supabase.rpc("donor_logout", { _token: sessionToken });
    setSessionToken("");
    setDonor(null);
    setDraft(null);
    setPassword("");
    setPhone("");
    setRequests([]);
    saveSession(null, false);
  };

  const save = async () => {
    if (!donor || !draft) return;
    setSaving(true);
    const { data, error } = await supabase.rpc("update_donor_profile_v2", {
      _token: sessionToken,
      _name: draft.name,
      _blood_group: draft.blood_group,
      _address: draft.address,
      _area: draft.area,
      _last_donation_date: draft.last_donation_date,
      _is_available: draft.is_available,
      _phone_visible: draft.phone_visible ?? true,
    });
    setSaving(false);
    if (error) {
      toast.error("আপডেট ব্যর্থ: " + error.message);
      return;
    }
    const row = Array.isArray(data) ? data[0] : data;
    const updated = (row ?? draft) as Donor;
    setDonor(updated);
    setDraft(updated);
    saveSession({ donor: updated, token: sessionToken }, rememberMe);
    toast.success("প্রোফাইল আপডেট হয়েছে ✓");
  };

  // Quick toggle helper for settings panel — saves immediately
  const quickUpdate = async (patch: Partial<Donor>) => {
    if (!donor) return;
    const next = { ...donor, ...patch } as Donor;
    setDonor(next);
    setDraft((d) => (d ? { ...d, ...patch } : d));
    setSaving(true);
    const { data, error } = await supabase.rpc("update_donor_profile_v2", {
      _token: sessionToken,
      _name: next.name,
      _blood_group: next.blood_group,
      _address: next.address,
      _area: next.area,
      _last_donation_date: next.last_donation_date,
      _is_available: next.is_available,
      _phone_visible: next.phone_visible ?? true,
    });
    setSaving(false);
    if (error) {
      toast.error("আপডেট ব্যর্থ: " + error.message);
      // rollback
      setDonor(donor);
      setDraft((d) => (d ? { ...d, ...donor } : d));
      return;
    }
    const row = Array.isArray(data) ? data[0] : data;
    const updated = (row ?? next) as Donor;
    setDonor(updated);
    setDraft(updated);
    saveSession({ donor: updated, token: sessionToken }, rememberMe);
    toast.success("সেটিংস সংরক্ষিত ✓");
  };

  const submitNewDonation = async () => {
    if (!donor) return;
    setSaving(true);
    const { data, error } = await supabase.rpc("record_donation_v2", {
      _token: sessionToken,
      _donation_date: newDonationDate,
    });
    setSaving(false);
    if (error) {
      toast.error("আপডেট ব্যর্থ: " + error.message);
      return;
    }
    const row = Array.isArray(data) ? data[0] : data;
    const fallback: Donor = {
      ...donor,
      last_donation_date: newDonationDate,
      is_available: false,
      donation_count: (donor.donation_count ?? 0) + 1,
    };
    const updated = (row ?? fallback) as Donor;
    setDonor(updated);
    setDraft(updated);
    saveSession({ donor: updated, token: sessionToken }, rememberMe);
    setDonationDialog(false);
    toast.success(`রক্তদান রেকর্ড হয়েছে ❤️ মোট: ${toBnNum(updated.donation_count)} বার`);
  };

  // Build derived notifications from nearby requests
  const notifications: NotificationItem[] = useMemo(() => {
    if (!donor || !metrics) return [];
    const items: NotificationItem[] = requests.slice(0, 3).map((r) => ({
      id: r.id,
      type: "request" as const,
      title: `${r.blood_group} রক্তের জরুরি প্রয়োজন`,
      description: `${r.location} — ${r.patient_name}`,
      time: r.created_at,
      area: r.location,
    }));
    if (!metrics.isEligible && metrics.daysUntilEligible <= 14) {
      items.push({
        id: "reminder-eligible",
        type: "reminder",
        title: "শীঘ্রই আবার দান করতে পারবেন",
        description: `আর মাত্র ${metrics.daysUntilEligible} দিন বাকি`,
        time: new Date().toISOString(),
      });
    }
    return items;
  }, [requests, donor, metrics]);

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <Navbar />
      <main className="container mx-auto px-4 py-8 md:py-12">
        {!donor && (
          <div className="mx-auto max-w-md">
            <div className="mb-8 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                <User className="h-6 w-6" />
              </div>
              <h1 className="mt-4 text-3xl font-bold text-foreground">ডোনার ড্যাশবোর্ড</h1>
              <p className="mt-2 text-sm text-muted-foreground">
                আপনার মোবাইল নম্বর অথবা ইমেইল ও পাসওয়ার্ড দিয়ে লগইন করুন।
              </p>
            </div>

            <Card className="p-6 md:p-8">
              <form onSubmit={login} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="lphone">মোবাইল নম্বর বা ইমেইল</Label>
                  <Input
                    id="lphone"
                    type="text"
                    placeholder="01XXXXXXXXX অথবা name@gmail.com"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    required
                    autoComplete="username"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="lpass">পাসওয়ার্ড</Label>
                  <div className="relative">
                    <Input
                      id="lpass"
                      type={showPassword ? "text" : "password"}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                      autoComplete="current-password"
                      className="pr-10"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                      aria-label={showPassword ? "পাসওয়ার্ড লুকান" : "পাসওয়ার্ড দেখান"}
                      tabIndex={-1}
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  <p className="flex items-center gap-1 text-xs text-muted-foreground">
                    <Lock className="h-3 w-3" />
                    নিবন্ধনের সময় দেওয়া পাসওয়ার্ড।
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="remember"
                    checked={rememberMe}
                    onCheckedChange={(v) => setRememberMe(v === true)}
                  />
                  <Label
                    htmlFor="remember"
                    className="cursor-pointer text-sm font-normal text-muted-foreground"
                  >
                    আমাকে মনে রাখুন (পরবর্তীতে স্বয়ংক্রিয় লগইন)
                  </Label>
                </div>
                <Button type="submit" size="lg" className="w-full" disabled={loggingIn}>
                  <LogIn className="h-4 w-4" />
                  {loggingIn ? "লগইন হচ্ছে..." : "লগইন করুন"}
                </Button>
                <div className="text-center">
                  <button
                    type="button"
                    onClick={() => {
                      resetForgotState();
                      if (phone.trim()) setForgotIdent(phone.trim());
                      setForgotOpen(true);
                    }}
                    className="text-xs font-medium text-primary hover:underline cursor-pointer"
                  >
                    পাসওয়ার্ড ভুলে গেছেন?
                  </button>
                </div>
                <p className="text-center text-xs text-muted-foreground">
                  এখনো নিবন্ধিত নন?{" "}
                  <a href="/register" className="text-primary hover:underline">
                    ডোনার হিসেবে যুক্ত হন
                  </a>
                </p>
              </form>
            </Card>

            {/* Donor Card Highlight for unregistered / not-logged-in visitors */}
            <div className="mt-6 rounded-2xl border border-primary/20 bg-primary/5 p-4 text-center">
              <div className="flex items-center justify-center gap-2 text-xs font-semibold text-primary">
                <Sparkles className="h-4 w-4" />
                <span>ডিজিটাল ডোনার কার্ড ও সার্টিফিকেট</span>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                লগইন করার পর আপনার ব্যক্তিগত ভেরিফাইড ডোনার আইডি কার্ড ও সার্টিফিকেট ডাউনলোড করতে
                পারবেন।
              </p>
            </div>
          </div>
        )}

        {donor && draft && metrics && (
          <div className="mx-auto max-w-6xl space-y-6">
            <div className="flex items-center justify-between">
              <div>
                <h1 className="text-2xl font-bold text-foreground md:text-3xl">আপনার ড্যাশবোর্ড</h1>
                <p className="text-sm text-muted-foreground">স্বাগতম, আপনার সব তথ্য এক জায়গায়।</p>
              </div>
              <Button onClick={logout} variant="outline" size="sm">
                <LogOut className="h-4 w-4" />
                লগআউট
              </Button>
            </div>

            {/* Legacy Donor Alert: Prompt to bind recovery email if missing */}
            {!donor.email && (
              <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 sm:p-5">
                <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-sm font-bold text-foreground">
                      <Mail className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                      <span>নিরাপত্তার জন্য রিকভারি ইমেইল যুক্ত করুন</span>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      আপনার অ্যাকাউন্টে এখনো কোনো ইমেইল যুক্ত নেই। ভবিষ্যতে পাসওয়ার্ড ভুলে গেলে
                      স্বয়ংক্রিয়ভাবে রিসেট করতে এখনই ইমেইল সেভ করে রাখুন।
                    </p>
                  </div>
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      setBannerEmailSaving(true);
                      const ok = await saveRecoveryEmail(bannerEmail);
                      setBannerEmailSaving(false);
                      if (ok) setBannerEmail("");
                    }}
                    className="flex w-full gap-2 md:w-auto md:min-w-[320px]"
                  >
                    <Input
                      type="email"
                      placeholder="name@gmail.com"
                      value={bannerEmail}
                      onChange={(e) => setBannerEmail(e.target.value)}
                      required
                      className="h-9 bg-background text-xs"
                    />
                    <Button
                      type="submit"
                      size="sm"
                      disabled={bannerEmailSaving}
                      className="h-9 shrink-0"
                    >
                      {bannerEmailSaving ? "সেভ হচ্ছে..." : "ইমেইল সেভ করুন"}
                    </Button>
                  </form>
                </div>
              </div>
            )}

            {/* Top: Profile */}
            <ProfileSummary
              donor={donor}
              draft={draft}
              setDraft={setDraft}
              onSave={save}
              saving={saving}
              status={metrics.status}
              completion={metrics.profileCompletion}
            />
            {/* Availability freshness */}
            {freshness && (
              <AvailabilityConfirmCard
                freshness={freshness}
                metrics={metrics}
                lastDonationDate={donor.last_donation_date}
                onConfirm={confirmAvailability}
                saving={saving}
              />
            )}

            {/* Digital Donor ID Card & Certificate */}
            <DigitalDonorCard donor={donor} />

            {/* Middle: Donation tracker */}
            <DonationTracker metrics={metrics} onUpdate={() => setDonationDialog(true)} />

            {/* Bottom: Requests + Notifications */}
            <div className="grid gap-6 lg:grid-cols-2">
              <NearbyRequests requests={requests} />
              <NotificationCenter items={notifications} />
            </div>

            <SettingsPanel
              donor={donor}
              settings={settings}
              onSettingsChange={setSettings}
              onAvailabilityToggle={(v) => quickUpdate({ is_available: v })}
              onUpdateEmail={saveRecoveryEmail}
              saving={saving}
            />
          </div>
        )}
      </main>

      <Dialog open={donationDialog} onOpenChange={setDonationDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CalendarPlus className="h-5 w-5 text-primary" />
              রক্তদান আপডেট করুন
            </DialogTitle>
            <DialogDescription>
              নতুন রক্তদানের তারিখ দিন। ৯০ দিনের cooldown শুরু হবে।
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <Label htmlFor="ddate">রক্তদানের তারিখ</Label>
            <Input
              id="ddate"
              type="date"
              value={newDonationDate}
              max={new Date().toISOString().slice(0, 10)}
              onChange={(e) => setNewDonationDate(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDonationDialog(false)}>
              <X className="h-4 w-4" />
              বাতিল
            </Button>
            <Button onClick={submitNewDonation} disabled={saving}>
              <Check className="h-4 w-4" />
              {saving ? "সংরক্ষণ..." : "নিশ্চিত করুন"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={forgotOpen}
        onOpenChange={(open) => {
          setForgotOpen(open);
          if (!open) {
            resetForgotState();
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Mail className="h-5 w-5 text-primary" />
              {forgotStep === "bind-email"
                ? "পুরোনো অ্যাকাউন্টে ইমেইল যুক্ত করুন"
                : "পাসওয়ার্ড রিসেট করুন"}
            </DialogTitle>
            <DialogDescription>
              {forgotStep === "bind-email"
                ? "আপনার পুরোনো অ্যাকাউন্টে এখনো কোনো ইমেইল যুক্ত নেই। নিচে আপনার নতুন ইমেইল দিন।"
                : "আপনার নিবন্ধিত ইমেইল অথবা মোবাইল নম্বর দিন।"}
            </DialogDescription>
          </DialogHeader>

          {forgotStep === "sent" ? (
            <div className="space-y-4 py-3 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-600">
                <CheckCircle2 className="h-6 w-6" />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-base font-bold text-foreground">রিসেট লিঙ্ক পাঠানো হয়েছে!</h3>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  <span className="font-semibold text-foreground">{maskedSentEmail}</span> ঠিকানায়
                  একটি ইমেইল পাঠানো হয়েছে। ইনবক্সে না পেলে Spam/Promotions ফোল্ডার চেক করুন এবং ৩০
                  মিনিটের মধ্যে লিঙ্কে ক্লিক করুন।
                </p>
              </div>
              <Button
                type="button"
                className="w-full"
                onClick={() => {
                  setForgotOpen(false);
                  resetForgotState();
                  setForgotIdent("");
                }}
              >
                ঠিক আছে
              </Button>
            </div>
          ) : forgotStep === "bind-sent" ? (
            <div className="space-y-4 py-3 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-600">
                <CheckCircle2 className="h-6 w-6" />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-base font-bold text-foreground">অনুরোধ গৃহীত হয়েছে!</h3>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  অ্যাডমিন আপনার নম্বর যাচাই করে{" "}
                  <span className="font-semibold text-foreground">{bindEmail}</span> ইমেইলটি যুক্ত
                  করে দেবেন এবং সাথে সাথেই ওই ইমেইলে পাসওয়ার্ড রিসেট লিঙ্ক চলে যাবে ইনশাআল্লাহ।
                </p>
              </div>
              <Button
                type="button"
                className="w-full"
                onClick={() => {
                  setForgotOpen(false);
                  resetForgotState();
                  setForgotIdent("");
                }}
              >
                ঠিক আছে
              </Button>
            </div>
          ) : forgotStep === "bind-email" ? (
            <form onSubmit={submitLegacyEmailBind} className="space-y-3 py-2">
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs leading-relaxed text-foreground">
                {legacyDonorName ? (
                  <>
                    প্রিয় <span className="font-bold">{legacyDonorName}</span>,{" "}
                  </>
                ) : null}
                আপনার মোবাইল নম্বর (<span className="font-mono font-semibold">{forgotIdent}</span>)
                পাওয়া গেছে, তবে অ্যাকাউন্টটি পুরোনো হওয়ায় এতে কোনো ইমেইল সেভ করা নেই।
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="bind-email">নতুন রিকভারি ইমেইল দিন *</Label>
                <Input
                  id="bind-email"
                  type="email"
                  placeholder="name@gmail.com"
                  value={bindEmail}
                  onChange={(e) => setBindEmail(e.target.value)}
                  required
                  autoComplete="email"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="bind-note">পরিচয় নিশ্চিতকরণ তথ্য (ঐচ্ছিক)</Label>
                <Input
                  id="bind-note"
                  type="text"
                  placeholder="যেমন: রক্তের গ্রুপ ও এলাকা"
                  value={bindNote}
                  onChange={(e) => setBindNote(e.target.value)}
                />
                <p className="text-[11px] text-muted-foreground">
                  অ্যাডমিন দ্রুত যাচাই করে আপনার এই ইমেইলে রিসেট লিঙ্ক পাঠিয়ে দেবেন।
                </p>
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setForgotStep("lookup")}>
                  পিছনে যান
                </Button>
                <Button type="submit" disabled={forgotSubmitting}>
                  {forgotSubmitting ? "পাঠানো হচ্ছে..." : "অনুরোধ পাঠান"}
                </Button>
              </DialogFooter>
            </form>
          ) : (
            <form onSubmit={submitForgot} className="space-y-3 py-2">
              <div className="space-y-2">
                <Label htmlFor="fident">ইমেইল অথবা মোবাইল নম্বর *</Label>
                <Input
                  id="fident"
                  type="text"
                  placeholder="name@gmail.com অথবা 01XXXXXXXXX"
                  value={forgotIdent}
                  onChange={(e) => setForgotIdent(e.target.value)}
                  required
                  autoComplete="username"
                />
                <p className="text-[11px] text-muted-foreground">
                  ইমেইল যুক্ত থাকলে সাথে সাথে ইনবক্সে রিসেট লিঙ্ক যাবে; পুরোনো অ্যাকাউন্টে ইমেইল না
                  থাকলে ইমেইল যুক্ত করার অপশন পাবেন।
                </p>
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setForgotOpen(false)}>
                  বাতিল
                </Button>
                <Button type="submit" disabled={forgotSubmitting}>
                  {forgotSubmitting ? "যাচাই হচ্ছে..." : "পরবর্তী ধাপ"}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <Footer />
    </div>
  );
}
