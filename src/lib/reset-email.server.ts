export const DEFAULT_SUPABASE_URL = "https://fmjmbamksnnduzwyqfbu.supabase.co";

export function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

export function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!local || !domain) return email;
  if (local.length <= 2) return `${local[0] ?? "*"}***@${domain}`;
  return `${local.slice(0, 2)}***${local.slice(-1)}@${domain}`;
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function buildResetEmailHtml({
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

export async function sendPasswordResetEmail({
  resendApiKey,
  fromEmail,
  toEmail,
  donorName,
  resetUrl,
}: {
  resendApiKey: string;
  fromEmail: string;
  toEmail: string;
  donorName: string;
  resetUrl: string;
}): Promise<{ ok: true } | { ok: false; error: string; status: number }> {
  const resendRes = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${resendApiKey.trim()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: fromEmail.trim(),
      to: [toEmail.trim()],
      subject: "পাসওয়ার্ড পরিবর্তন করুন — RoktoFinder",
      html: buildResetEmailHtml({ donorName, resetUrl }),
    }),
  });

  if (resendRes.ok) {
    return { ok: true };
  }

  const rawText = await resendRes.text().catch(() => "");
  let resendMsg = rawText;
  try {
    const parsed = JSON.parse(rawText) as { message?: string };
    if (parsed?.message) resendMsg = parsed.message;
  } catch {
    /* keep rawText */
  }

  console.error("[forgot-password] Resend error:", resendRes.status, resendMsg);

  if (/only send testing emails to your own email address/i.test(resendMsg)) {
    return {
      ok: false,
      status: 502,
      error:
        "Resend ফ্রি টেস্টিং মোডে (onboarding@resend.dev) শুধু আপনার Resend অ্যাকাউন্টের নিজের ইমেইলেই মেইল পাঠানো যায়। অন্যদের কাছে পাঠাতে Resend-এ ডোমেইন ভেরিফাই করে RESEND_FROM_EMAIL সেট করুন।",
    };
  }

  if (/domain is not verified/i.test(resendMsg)) {
    return {
      ok: false,
      status: 502,
      error:
        "Resend-এ আপনার ডোমেইনটি এখনো ভেরিফাই হয়নি। Resend Dashboard -> Domains থেকে DNS ভেরিফাই করুন অথবা RESEND_FROM_EMAIL সরিয়ে ডিফল্ট ব্যবহার করুন।",
    };
  }

  if (resendRes.status === 401 || /api key is invalid/i.test(resendMsg)) {
    return {
      ok: false,
      status: 502,
      error: "RESEND_API_KEY সঠিক নয়। Vercel Environment Variables-এ কী-টি আবার চেক করুন।",
    };
  }

  return {
    ok: false,
    status: 502,
    error: `ইমেইল পাঠানো যায়নি (${resendRes.status}): ${resendMsg || "কিছুক্ষণ পর আবার চেষ্টা করুন।"}`,
  };
}
