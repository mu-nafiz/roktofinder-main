import { createFileRoute } from "@tanstack/react-router";
import type {} from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import {
  DEFAULT_SUPABASE_URL,
  jsonResponse,
  sendPasswordResetEmail,
} from "@/lib/reset-email.server";

const SUPABASE_ANON_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZtam1iYW1rc25uZHV6d3lxZmJ1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzY2MDc5NTcsImV4cCI6MjA5MjE4Mzk1N30.CkoAyH-YWVUfFdVlqvOZy3OlwCqpIf0Ks4aboAaPo3o";

export const Route = createFileRoute("/api/admin/send-reset-link")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const authHeader = request.headers.get("authorization") || "";
          const accessToken = authHeader.replace(/^Bearer\s+/i, "").trim();
          if (!accessToken) {
            return jsonResponse({ ok: false, error: "অননুমোদিত অনুরোধ" }, 401);
          }

          const body = (await request.json().catch(() => null)) as {
            requestId?: string;
            email?: string;
          } | null;

          const requestId = body?.requestId?.trim() ?? "";
          const email = body?.email?.trim().toLowerCase() ?? "";

          if (!requestId || !email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
            return jsonResponse({ ok: false, error: "সঠিক রিকোয়েস্ট আইডি ও ইমেইল দিন" }, 400);
          }

          const supabaseUrl = process.env.SUPABASE_URL || DEFAULT_SUPABASE_URL;
          const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
          const resendApiKey = process.env.RESEND_API_KEY;

          if (!serviceRoleKey || !resendApiKey) {
            return jsonResponse(
              { ok: false, error: "সার্ভারে SUPABASE_SERVICE_ROLE_KEY বা RESEND_API_KEY সেট নেই।" },
              503,
            );
          }

          // 1. Run admin_approve_email_reset as the authenticated admin (enforces is_rf_admin)
          const adminUserClient = createClient(supabaseUrl, SUPABASE_ANON_KEY, {
            global: { headers: { Authorization: `Bearer ${accessToken}` } },
            auth: { persistSession: false, autoRefreshToken: false },
          });

          const { data: boundEmail, error: approveError } = await adminUserClient.rpc(
            "admin_approve_email_reset",
            {
              _request_id: requestId,
              _email: email,
            },
          );

          if (approveError || !boundEmail) {
            return jsonResponse(
              {
                ok: false,
                error: approveError?.message || "অনুমোদন ব্যর্থ হয়েছে (অ্যাডমিন যাচাই ব্যর্থ)",
              },
              403,
            );
          }

          // 2. Create reset token via service_role and send email
          const supabaseService = createClient(supabaseUrl, serviceRoleKey, {
            auth: { persistSession: false, autoRefreshToken: false },
          });

          const { data: tokData, error: tokErr } = await supabaseService.rpc(
            "create_password_reset_token",
            { _email: email },
          );

          const row = Array.isArray(tokData) ? tokData[0] : tokData;
          if (tokErr || !row?.token || !row?.donor_email) {
            return jsonResponse(
              {
                ok: false,
                error: "ইমেইল যুক্ত হয়েছে, কিন্তু রিসেট টোকেন তৈরি করা যায়নি।",
              },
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
            return jsonResponse(
              {
                ok: false,
                error: `ইমেইল ডোনার প্রোফাইলে যুক্ত হয়েছে, তবে মেইল যায়নি: ${mailResult.error}`,
              },
              mailResult.status,
            );
          }

          return jsonResponse({
            ok: true,
            message: `${row.donor_email} ঠিকানায় পাসওয়ার্ড রিসেট লিঙ্ক পাঠানো হয়েছে!`,
          });
        } catch (err) {
          console.error("[admin/send-reset-link] Error:", err);
          return jsonResponse({ ok: false, error: "সার্ভার ত্রুটি হয়েছে।" }, 500);
        }
      },
    },
  },
});
