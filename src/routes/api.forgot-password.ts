import { createFileRoute } from "@tanstack/react-router";
import type {} from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";

const DEFAULT_SUPABASE_URL = "https://fmjmbamksnnduzwyqfbu.supabase.co";

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildResetEmailHtml({
  donorName,
  resetUrl,
}: {
  donorName: string;
  resetUrl: string;
}): string {
  const safeName = escapeHtml(donorName);
  const safeUrl = escapeHtml(resetUrl);

  return `<!DOCTYPE html>
<html lang="bn">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>পাসওয়ার্ড রিসেট — RoktoFinder</title>
</head>
<body style="margin:0;padding:0;background-color:#FFF8F6;font-family:'Hind Siliguri','Noto Sans Bengali',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#231418;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#FFF8F6;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background-color:#FFFFFF;border-radius:16px;border:1px solid #F3DCE0;overflow:hidden;box-shadow:0 8px 30px rgba(228,0,43,0.06);">
          <tr>
            <td style="height:6px;background-color:#E4002B;"></td>
          </tr>
          <tr>
            <td style="padding:28px 32px 20px;text-align:center;border-bottom:1px solid #F7E8EB;">
              <div style="font-size:24px;font-weight:800;color:#C8102E;letter-spacing:-0.02em;">RoktoFinder</div>
              <div style="font-size:13px;color:#6B565B;margin-top:4px;">ময়মনসিংহ ব্লাড নেটওয়ার্ক</div>
            </td>
          </tr>
          <tr>
            <td style="padding:32px;">
              <h1 style="margin:0 0 12px;font-size:22px;font-weight:700;color:#231418;">
                পাসওয়ার্ড পরিবর্তনের অনুরোধ
              </h1>
              <p style="margin:0 0 16px;font-size:15px;line-height:1.7;color:#47383C;">
                প্রিয় <strong>${safeName}</strong>,
              </p>
              <p style="margin:0 0 24px;font-size:15px;line-height:1.7;color:#47383C;">
                আমরা আপনার RoktoFinder ডোনার অ্যাকাউন্টের পাসওয়ার্ড রিসেট করার একটি অনুরোধ পেয়েছি। নতুন পাসওয়ার্ড সেট করতে নিচের বাটনে ক্লিক করুন:
              </p>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td align="center" style="padding:8px 0 24px;">
                    <a href="${safeUrl}" target="_blank" rel="noopener noreferrer"
                       style="display:inline-block;background-color:#E4002B;color:#FFFFFF;font-size:15px;font-weight:700;text-decoration:none;padding:14px 32px;border-radius:10px;box-shadow:0 6px 16px rgba(228,0,43,0.25);">
                      পাসওয়ার্ড পরিবর্তন করুন
                    </a>
                  </td>
                </tr>
              </table>
              <div style="background-color:#FFF8F6;border:1px solid #F5D5DC;border-radius:10px;padding:14px 16px;margin-bottom:20px;">
                <p style="margin:0;font-size:13px;line-height:1.6;color:#6B565B;">
                  ⏳ নিরাপত্তার স্বার্থে এই লিঙ্কটি <strong>৩০ মিনিট</strong> পর্যন্ত কার্যকর থাকবে এবং একবার ব্যবহারের পর স্বয়ংক্রিয়ভাবে বাতিল হয়ে যাবে।
                </p>
              </div>
              <p style="margin:0 0 8px;font-size:12px;color:#6B565B;">
                বাটনে ক্লিক করতে সমস্যা হলে নিচের লিঙ্কটি কপি করে ব্রাউজারে ওপেন করুন:
              </p>
              <p style="margin:0 0 24px;font-size:12px;word-break:break-all;color:#C8102E;">
                ${safeUrl}
              </p>
              <p style="margin:0;font-size:13px;line-height:1.6;color:#6B565B;border-top:1px solid #F3DCE0;padding-top:16px;">
                যদি আপনি এই অনুরোধ না করে থাকেন, তবে অনুগ্রহ করে এই ইমেইলটি এড়িয়ে চলুন। আপনার অ্যাকাউন্ট সম্পূর্ণ নিরাপদ রয়েছে।
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:16px 32px;background-color:#FFF8F6;text-align:center;font-size:12px;color:#8D757A;">
              © ${new Date().getFullYear()} RoktoFinder • স্বেচ্ছাসেবী রক্তদান উদ্যোগ, ময়মনসিংহ
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export const Route = createFileRoute("/api/forgot-password")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const body = (await request.json().catch(() => null)) as { email?: string } | null;
          const email = body?.email?.trim().toLowerCase() ?? "";

          if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
            return jsonResponse({ ok: false, error: "সঠিক ইমেইল ঠিকানা দিন" }, 400);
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
            _email: email,
          });

          if (error) {
            console.error("[forgot-password] RPC error:", error);
            return jsonResponse(
              { ok: false, error: "টোকেন তৈরি করতে সমস্যা হয়েছে। পরে আবার চেষ্টা করুন।" },
              500,
            );
          }

          const row = Array.isArray(data) ? data[0] : data;
          if (!row?.token || !row?.donor_email) {
            return jsonResponse(
              {
                ok: false,
                error: "এই ইমেইল ঠিকানা দিয়ে কোনো ডোনার অ্যাকাউন্ট নিবন্ধিত নেই।",
              },
              404,
            );
          }

          const origin =
            process.env.PUBLIC_SITE_URL?.replace(/\/$/, "") || new URL(request.url).origin;
          const resetUrl = `${origin}/reset-password?token=${encodeURIComponent(row.token)}`;
          const fromEmail = process.env.RESEND_FROM_EMAIL || "RoktoFinder <onboarding@resend.dev>";

          const resendRes = await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${resendApiKey}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              from: fromEmail,
              to: [row.donor_email],
              subject: "পাসওয়ার্ড পরিবর্তন করুন — RoktoFinder",
              html: buildResetEmailHtml({
                donorName: row.donor_name || "সম্মানিত রক্তদাতা",
                resetUrl,
              }),
            }),
          });

          if (!resendRes.ok) {
            const errText = await resendRes.text().catch(() => "");
            console.error("[forgot-password] Resend error:", resendRes.status, errText);
            return jsonResponse(
              {
                ok: false,
                error: "ইমেইল পাঠানো যায়নি। কিছুক্ষণ পর আবার চেষ্টা করুন।",
              },
              502,
            );
          }

          return jsonResponse({
            ok: true,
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
