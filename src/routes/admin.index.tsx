import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  Users,
  UserPlus,
  Droplet,
  Archive,
  Clock,
  RefreshCw,
  Loader2,
  Mail,
  Send,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AdminShell } from "@/components/admin/AdminShell";
import { toBnNum, bnTimeAgo } from "@/lib/supabase";
import {
  supabaseAdminAuth,
  ADMIN_ACTION_LABEL,
  type AdminDonorStats,
  type AdminActivityRow,
} from "@/lib/admin";

export const Route = createFileRoute("/admin/")({
  head: () => ({
    meta: [
      { title: "অ্যাডমিন ওভারভিউ — RoktoFinder" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: () => <AdminShell>{() => <AdminOverview />}</AdminShell>,
});

interface ResetRequestRow {
  id: string;
  phone: string;
  requested_email: string | null;
  contact_info: string | null;
  status: string;
  created_at: string;
  donor_id: string | null;
  donor_name: string | null;
  blood_group: string | null;
  area: string | null;
  current_email: string | null;
}

function AdminOverview() {
  const [stats, setStats] = useState<AdminDonorStats | null>(null);
  const [log, setLog] = useState<AdminActivityRow[]>([]);
  const [resetRequests, setResetRequests] = useState<ResetRequestRow[]>([]);
  const [emailInputs, setEmailInputs] = useState<Record<string, string>>({});
  const [actingId, setActingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    const [statsRes, logRes, reqRes] = await Promise.all([
      supabaseAdminAuth.rpc("admin_donor_stats"),
      supabaseAdminAuth
        .from("admin_activity_log")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(20),
      supabaseAdminAuth.rpc("admin_list_reset_requests"),
    ]);
    const row = Array.isArray(statsRes.data) ? statsRes.data[0] : statsRes.data;
    setStats((row as AdminDonorStats) ?? null);
    setLog((logRes.data as AdminActivityRow[]) ?? []);
    const reqList = (reqRes.data as ResetRequestRow[]) ?? [];
    setResetRequests(reqList);
    setEmailInputs((prev) => {
      const next = { ...prev };
      for (const r of reqList) {
        if (next[r.id] === undefined) {
          next[r.id] = r.requested_email || r.current_email || "";
        }
      }
      return next;
    });
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const approveAndSendReset = async (req: ResetRequestRow) => {
    const email = (emailInputs[req.id] || "").trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      toast.error("সঠিক ইমেইল ঠিকানা দিন");
      return;
    }
    setActingId(req.id);
    try {
      const { data: sessionData } = await supabaseAdminAuth.auth.getSession();
      const accessToken = sessionData.session?.access_token;
      if (!accessToken) {
        toast.error("সেশন মেয়াদোত্তীর্ণ। আবার অ্যাডমিন লগইন করুন।");
        return;
      }
      const res = await fetch("/api/admin/send-reset-link", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ requestId: req.id, email }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        message?: string;
      };
      if (!res.ok || !json.ok) {
        toast.error(json.error || "রিসেট লিঙ্ক পাঠানো যায়নি");
        return;
      }
      toast.success(json.message || "ইমেইল যুক্ত করে রিসেট লিঙ্ক পাঠানো হয়েছে!");
      load();
    } catch {
      toast.error("নেটওয়ার্ক সমস্যা হয়েছে");
    } finally {
      setActingId(null);
    }
  };

  const dismissRequest = async (reqId: string) => {
    setActingId(reqId);
    const { error } = await supabaseAdminAuth.rpc("admin_dismiss_reset_request", {
      _request_id: reqId,
    });
    setActingId(null);
    if (error) {
      toast.error("বাতিল করা যায়নি: " + error.message);
      return;
    }
    toast.success("অনুরোধ বাতিল করা হয়েছে");
    load();
  };

  const cards = [
    { label: "মোট ডোনার", value: stats?.total, icon: Users },
    { label: "নিজে রেজিস্টার করা", value: stats?.self_registered, icon: UserPlus },
    { label: "অ্যাডমিন ডিরেক্টরি", value: stats?.directory, icon: Droplet },
    { label: "এখন উপলব্ধ", value: stats?.available_now, icon: Clock },
    { label: "৭ দিনে নতুন", value: stats?.recently_added, icon: UserPlus },
    { label: "আর্কাইভ", value: stats?.archived, icon: Archive },
  ];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-foreground">ওভারভিউ</h1>
          <p className="text-xs text-muted-foreground">
            ডোনার ডাটাবেস ও অ্যাডমিন কার্যক্রমের সারসংক্ষেপ
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={load} disabled={loading}>
          {loading ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <RefreshCw className="h-4 w-4" />
          )}
          রিফ্রেশ
        </Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map((c) => (
          <Card key={c.label} className="p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs text-muted-foreground">{c.label}</span>
              <c.icon className="h-4 w-4 text-primary" />
            </div>
            <div className="mt-2 text-2xl font-bold text-foreground">
              {c.value === undefined || c.value === null ? "—" : toBnNum(c.value)}
            </div>
          </Card>
        ))}
      </div>

      <Card className="p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Mail className="h-4 w-4 text-primary" />
            <h2 className="font-semibold text-foreground">
              পাসওয়ার্ড ও ইমেইল রিসেট অনুরোধ (পুরোনো অ্যাকাউন্ট)
            </h2>
          </div>
          {resetRequests.filter((r) => r.status === "pending").length > 0 && (
            <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-bold text-primary">
              {toBnNum(resetRequests.filter((r) => r.status === "pending").length)}টি অপেক্ষমাণ
            </span>
          )}
        </div>

        {resetRequests.filter((r) => r.status === "pending").length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">
            বর্তমানে কোনো অপেক্ষমাণ ইমেইল-বাইন্ডিং বা পাসওয়ার্ড রিসেট অনুরোধ নেই।
          </p>
        ) : (
          <div className="mt-3 space-y-3">
            {resetRequests
              .filter((r) => r.status === "pending")
              .map((req) => (
                <div
                  key={req.id}
                  className="flex flex-col gap-3 rounded-xl border border-border bg-muted/20 p-3.5 lg:flex-row lg:items-center lg:justify-between"
                >
                  <div className="space-y-1 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-foreground">
                        {req.donor_name || "অজানা ডোনার"}
                      </span>
                      {req.blood_group ? (
                        <span className="rounded bg-primary/10 px-1.5 py-0.5 font-bold text-primary">
                          {req.blood_group}
                        </span>
                      ) : null}
                      <span className="font-mono text-muted-foreground">{req.phone}</span>
                      <span className="text-muted-foreground">• {bnTimeAgo(req.created_at)}</span>
                    </div>
                    <div className="text-muted-foreground">
                      {req.area ? <span>এলাকা: {req.area} · </span> : null}
                      {req.contact_info ? <span>নোট: {req.contact_info}</span> : null}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      type="email"
                      value={emailInputs[req.id] ?? ""}
                      onChange={(e) =>
                        setEmailInputs((prev) => ({ ...prev, [req.id]: e.target.value }))
                      }
                      placeholder="ডোনারের ইমেইল"
                      className="h-9 w-full text-xs sm:w-56"
                    />
                    <Button
                      size="sm"
                      onClick={() => approveAndSendReset(req)}
                      disabled={actingId === req.id}
                      className="h-9"
                    >
                      {actingId === req.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Send className="h-3.5 w-3.5" />
                      )}
                      ইমেইল যুক্ত ও লিঙ্ক পাঠান
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => dismissRequest(req.id)}
                      disabled={actingId === req.id}
                      className="h-9 text-muted-foreground hover:text-destructive"
                    >
                      <X className="h-3.5 w-3.5" />
                      বাতিল
                    </Button>
                  </div>
                </div>
              ))}
          </div>
        )}
      </Card>

      <Card className="p-4">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold text-foreground">সাম্প্রতিক অ্যাডমিন কার্যক্রম</h2>
          <Button asChild size="sm" variant="ghost">
            <Link to="/admin/donors">ডিরেক্টরি খুলুন</Link>
          </Button>
        </div>
        {log.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">এখনো কোনো কার্যক্রম নেই।</p>
        ) : (
          <ul className="mt-3 divide-y divide-border/60">
            {log.map((l) => (
              <li key={l.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                <span className="text-foreground">
                  {ADMIN_ACTION_LABEL[l.action] ?? l.action}
                  {l.details ? <span className="text-muted-foreground"> · {l.details}</span> : null}
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {bnTimeAgo(l.created_at)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
