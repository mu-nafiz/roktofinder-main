import { createFileRoute } from "@tanstack/react-router";
import type {} from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import {
  DEFAULT_SUPABASE_URL,
  jsonResponse,
  maskEmail,
  sendPasswordResetEmail,
} from "@/lib/reset-email.server";

export const Route = createFileRoute("/api/forgot-password")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const body = (await request.json().catch(() => null)) as {
            identifier?: string;
            email?: string;
          } | null;
          const rawIdent = (body?.identifier ?? body?.email ?? "").trim();

          const isPhone = /^01[3-9]\d{8}$/.test(rawIdent);
          const isEmail = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(rawIdent);

          if (!rawIdent || (!isPhone && !isEmail)) {
            return jsonResponse(
              { ok: false, error: "সঠিক ইমেইল ঠিকানা অথবা ১১ ডিজিটের মোবাইল নম্বর দিন" },
              400,
            );
          }

          const supabaseUrl = process.env.SUPABASE_URL || DEFAULT_SUPABASE_URL;
          const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
          const resendApiKey = process.env.RESEND_API_KEY;

          if (!serviceRoleKey || !resendApiKey) {
            console.error(
              "[forgot-password] Missing server env:",
              !serviceRoleKey ? "SUPABASE_SERVICE_ROLE_KEY" : "",
              !resendApiKey ? "RESEND_API_KEY" : "",
            );
            return jsonResponse(
              {
                ok: false,
                error:
                  "ইমেইল রিসেট সার্ভিস এখনও সার্ভার এ কনফিগার করা হয়নি। অ্যাডমিনের সাথে যোগাযোগ করুন।",
              },
              503,
            );
          }

          const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
            auth: { persistSession: false, autoRefreshToken: false },
          });

          const { data, error } = await supabaseAdmin.rpc("create_password_reset_token", {
            _email: isEmail ? rawIdent.toLowerCase() : rawIdent,
          });

          if (error) {
            console.error("[forgot-password] RPC error:", error);
            return jsonResponse(
              { ok: false, error: "টোকেন তৈরি করতে সমস্যা হয়েছে। পরে আবার চেষ্টা করুন।" },
              500,
            );
          }

          const row = Array.isArray(data) ? data[0] : data;
          if (!row) {
            return jsonResponse(
              {
                ok: false,
                error: "এই ইমেইল বা মোবাইল নম্বর দিয়ে কোনো ডোনার অ্যাকাউন্ট নিবন্ধিত নেই।",
              },
              404,
            );
          }

          if (row.needs_email) {
            return jsonResponse({
              ok: true,
              needsEmailBinding: true,
              donorName: row.donor_name || "ডোনার",
            });
          }

          if (!row.token || !row.donor_email) {
            return jsonResponse(
              { ok: false, error: "রিসেট টোকেন তৈরি করা যায়নি। আবার চেষ্টা করুন।" },
              500,
            );
          }

          const origin =
            process.env.PUBLIC_SITE_URL?.replace(/\/$/, "") || new URL(request.url).origin;
          const resetUrl = `${origin}/reset-password?token=${encodeURIComponent(row.token)}`;
          const fromEmail = process.env.RESEND_FROM_EMAIL || "RoktoFinder <onboarding@resend.dev>";

          const mailResult = await sendPasswordResetEmail({
            resendApiKey,
            fromEmail,
            toEmail: row.donor_email,
            donorName: row.donor_name || "সম্মানিত রক্তদাতা",
            resetUrl,
          });

          if (!mailResult.ok) {
            return jsonResponse({ ok: false, error: mailResult.error }, mailResult.status);
          }

          return jsonResponse({
            ok: true,
            maskedEmail: maskEmail(row.donor_email),
            message: "আপনার ইমেইলে পাসওয়ার্ড রিসেট লিঙ্ক পাঠানো হয়েছে।",
          });
        } catch (err) {
          console.error("[forgot-password] Unexpected error:", err);
          return jsonResponse({ ok: false, error: "সার্ভার ত্রুটি হয়েছে।" }, 500);
        }
      },
    },
  },
});
