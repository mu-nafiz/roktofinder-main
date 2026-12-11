import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { z } from "zod";
import { zodValidator } from "@tanstack/zod-adapter";
import {
  Lock,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  ArrowRight,
  KeyRound,
} from "lucide-react";
import { toast } from "sonner";
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase, type Donor } from "@/lib/supabase";
import { notifyDonorSessionChange } from "@/lib/auth-session";

const searchSchema = z.object({
  token: z.string().optional(),
});

const SESSION_KEY = "rf_donor_session_v1";

export const Route = createFileRoute("/reset-password")({
  validateSearch: zodValidator(searchSchema),
  head: () => ({
    meta: [
      { title: "নতুন পাসওয়ার্ড সেট করুন — RoktoFinder" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const { token } = Route.useSearch();
  const navigate = useNavigate();

  const [checking, setChecking] = useState(true);
  const [valid, setValid] = useState(false);
  const [donorName, setDonorName] = useState<string | null>(null);

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function verify() {
      if (!token || !token.trim()) {
        if (!cancelled) {
          setValid(false);
          setChecking(false);
        }
        return;
      }

      setChecking(true);
      const { data, error } = await supabase.rpc("verify_password_reset_token", {
        _token: token.trim(),
      });

      if (cancelled) return;
      setChecking(false);

      if (error) {
        setValid(false);
        return;
      }

      const row = Array.isArray(data) ? data[0] : data;
      if (row?.valid) {
        setValid(true);
        setDonorName(row.donor_name ?? null);
      } else {
        setValid(false);
      }
    }

    verify();
    return () => {
      cancelled = true;
    };
  }, [token]);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;

    if (newPassword.length < 6) {
      toast.error("পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে");
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error("দুইটি পাসওয়ার্ড মেলেনি");
      return;
    }

    setSubmitting(true);
    const { data, error } = await supabase.rpc("complete_password_reset", {
      _token: token.trim(),
      _new_password: newPassword,
    });
    setSubmitting(false);

    if (error) {
      if (/invalid_or_expired_token/i.test(error.message)) {
        toast.error("এই রিসেট লিঙ্কটির মেয়াদ শেষ বা ইতিমধ্যে ব্যবহৃত হয়েছে");
        setValid(false);
      } else {
        toast.error("পাসওয়ার্ড পরিবর্তন ব্যর্থ: " + error.message);
      }
      return;
    }

    const row = Array.isArray(data) ? data[0] : data;
    if (row) {
      const { session_token: sessionToken, ...rest } = row as Donor & {
        session_token: string;
      };
      try {
        localStorage.removeItem(SESSION_KEY);
        sessionStorage.setItem(
          SESSION_KEY,
          JSON.stringify({ donor: rest as Donor, token: sessionToken }),
        );
        notifyDonorSessionChange();
      } catch {
        /* ignore storage errors */
      }
    }

    setDone(true);
    toast.success("পাসওয়ার্ড সফলভাবে পরিবর্তন হয়েছে!");
    setTimeout(() => {
      navigate({ to: "/dashboard", replace: true });
    }, 1200);
  };

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <Navbar />

      <main className="container mx-auto flex flex-1 items-center justify-center px-4 py-12">
        <div className="w-full max-w-md">
          {checking ? (
            <Card className="p-8 text-center">
              <Loader2 className="mx-auto h-8 w-8 animate-spin text-primary" />
              <h1 className="mt-4 text-lg font-bold text-foreground">
                রিসেট লিঙ্ক যাচাই করা হচ্ছে...
              </h1>
              <p className="mt-1 text-xs text-muted-foreground">অনুগ্রহ করে একটু অপেক্ষা করুন</p>
            </Card>
          ) : done ? (
            <Card className="p-8 text-center">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-600">
                <CheckCircle2 className="h-7 w-7" />
              </div>
              <h1 className="mt-4 text-2xl font-bold text-foreground">পাসওয়ার্ড আপডেট হয়েছে!</h1>
              <p className="mt-2 text-sm text-muted-foreground">
                আপনাকে ডোনার ড্যাশবোর্ডে নিয়ে যাওয়া হচ্ছে...
              </p>
              <Button asChild className="mt-6 w-full">
                <Link to="/dashboard">
                  ড্যাশবোর্ডে যান
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>
            </Card>
          ) : !valid ? (
            <Card className="p-8 text-center">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-destructive/10 text-destructive">
                <AlertTriangle className="h-7 w-7" />
              </div>
              <h1 className="mt-4 text-xl font-bold text-foreground">
                লিঙ্কটির মেয়াদ শেষ বা সঠিক নয়
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                নিরাপত্তার স্বার্থে পাসওয়ার্ড রিসেট লিঙ্ক ৩০ মিনিটের মধ্যে ব্যবহার করতে হয় এবং
                একবার ব্যবহারের পর বাতিল হয়ে যায়।
              </p>
              <Button asChild className="mt-6 w-full">
                <Link to="/dashboard">
                  নতুন রিসেট লিঙ্ক পাঠান
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>
            </Card>
          ) : (
            <Card className="p-6 md:p-8 shadow-sm">
              <div className="mb-6 text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                  <KeyRound className="h-6 w-6" />
                </div>
                <h1 className="mt-4 text-2xl font-bold text-foreground">
                  নতুন পাসওয়ার্ড সেট করুন
                </h1>
                <p className="mt-1.5 text-sm text-muted-foreground">
                  {donorName ? (
                    <>
                      স্বাগতম <span className="font-semibold text-foreground">{donorName}</span> —
                      আপনার অ্যাকাউন্টের জন্য নতুন পাসওয়ার্ড দিন।
                    </>
                  ) : (
                    "আপনার ডোনার অ্যাকাউন্টের জন্য নতুন পাসওয়ার্ড দিন।"
                  )}
                </p>
              </div>

              <form onSubmit={onSubmit} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="new-pass">নতুন পাসওয়ার্ড *</Label>
                  <div className="relative">
                    <Input
                      id="new-pass"
                      type={showNew ? "text" : "password"}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="কমপক্ষে ৬ অক্ষর বা ডিজিট"
                      minLength={6}
                      maxLength={72}
                      required
                      autoComplete="new-password"
                      className="h-11 pr-10"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNew((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                      aria-label={showNew ? "পাসওয়ার্ড লুকান" : "পাসওয়ার্ড দেখান"}
                      tabIndex={-1}
                    >
                      {showNew ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="confirm-pass">পাসওয়ার্ড নিশ্চিত করুন *</Label>
                  <div className="relative">
                    <Input
                      id="confirm-pass"
                      type={showConfirm ? "text" : "password"}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="পুনরায় নতুন পাসওয়ার্ড লিখুন"
                      minLength={6}
                      maxLength={72}
                      required
                      autoComplete="new-password"
                      className="h-11 pr-10"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirm((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                      aria-label={showConfirm ? "পাসওয়ার্ড লুকান" : "পাসওয়ার্ড দেখান"}
                      tabIndex={-1}
                    >
                      {showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <Button type="submit" size="lg" className="w-full" disabled={submitting}>
                  {submitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      সংরক্ষণ হচ্ছে...
                    </>
                  ) : (
                    <>
                      <Lock className="h-4 w-4" />
                      পাসওয়ার্ড পরিবর্তন করুন
                    </>
                  )}
                </Button>
              </form>
            </Card>
          )}
        </div>
      </main>

      <Footer />
    </div>
  );
}
