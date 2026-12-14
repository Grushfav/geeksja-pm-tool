export type EmailMessage = {
  to: string;
  subject: string;
  text: string;
  html: string;
  replyTo?: string;
};

export type EmailGateway = {
  apiUrl: string;
  apiKey?: string;
  from: string;
  fromName: string;
};

const shell = (title: string, body: string, footer = "GeeksJA Hub. This message was sent because of an account action.") => `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)}</title>
</head>
<body style="margin:0;background:#ECEEF2;color:#14142B;font-family:Arial,Helvetica,sans-serif;line-height:1.5;">
  <div style="max-width:560px;margin:0 auto;padding:32px 16px;">
    <p style="margin:0 0 24px;font-size:22px;font-weight:800;letter-spacing:-0.03em;">
      <span style="display:inline-block;width:28px;height:28px;border-radius:8px;background:#FFB627;color:#14142B;text-align:center;line-height:28px;font-size:15px;">g</span>
      geeksja
    </p>
    <div style="background:#FFFFFF;border-radius:24px;padding:28px;">
      ${body}
    </div>
    <p style="margin:16px 0 0;font-size:13px;color:#5B5D73;">${escapeHtml(footer)}</p>
  </div>
</body>
</html>`;

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function button(href: string, label: string) {
  return `<p style="margin:24px 0 0;"><a href="${escapeHtml(href)}" style="display:inline-block;background:#2E3BDB;color:#FFFFFF;text-decoration:none;font-weight:700;font-size:16px;line-height:48px;padding:0 20px;border-radius:999px;">${escapeHtml(label)}</a></p>`;
}

export function inviteEmail(input: {
  to: string;
  inviterName: string;
  projects: string[];
  note?: string | null;
  link: string;
  expiresAt: Date;
}) {
  const when = input.expiresAt.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
  const projectLine =
    input.projects.length === 0
      ? "You'll join GeeksJA Hub. Projects can be shared with you after you join."
      : input.projects.length === 1
        ? `You'll follow ${input.projects[0]}.`
        : `You'll follow ${input.projects.join(", ")}.`;
  const note = input.note?.trim() ? `\n\nNote from ${input.inviterName}: ${input.note.trim()}` : "";
  const text = `${input.inviterName} invited you to GeeksJA Hub.\n\n${projectLine}${note}\n\nSet your name and password (the link works once and expires ${when}):\n${input.link}\n`;
  const html = shell(
    "You're invited to GeeksJA Hub",
    `<h1 style="margin:0;font-size:28px;line-height:1.15;">You're invited</h1>
     <p style="margin:12px 0 0;font-size:16px;color:#55576B;"><strong style="color:#14142B;">${escapeHtml(input.inviterName)}</strong> invited you to GeeksJA Hub. ${escapeHtml(projectLine)}</p>
     ${input.note?.trim() ? `<p style="margin:16px 0 0;font-size:16px;">${escapeHtml(input.note.trim())}</p>` : ""}
     ${button(input.link, "Accept invite")}
     <p style="margin:16px 0 0;font-size:13px;color:#5B5D73;">This link works once and expires ${escapeHtml(when)}. If you weren't expecting it, you can ignore this email.</p>`,
  );
  return { to: input.to, subject: `${input.inviterName} invited you to GeeksJA Hub`, text, html } satisfies EmailMessage;
}

export function resetEmail(input: { to: string; name: string; link: string }) {
  const text = `Hi ${input.name},\n\nSet a new password for your GeeksJA Hub account:\n${input.link}\n\nThis link expires in one hour. If you didn't ask for it, you can ignore this email.\n`;
  const html = shell(
    "Reset your password",
    `<h1 style="margin:0;font-size:28px;line-height:1.15;">Reset your password</h1>
     <p style="margin:12px 0 0;font-size:16px;color:#55576B;">Hi ${escapeHtml(input.name)}. Choose a new password for your GeeksJA Hub account.</p>
     ${button(input.link, "Choose a new password")}
     <p style="margin:16px 0 0;font-size:13px;color:#5B5D73;">This link expires in one hour. If you didn't ask for it, you can ignore this email.</p>`,
  );
  return { to: input.to, subject: "Reset your GeeksJA Hub password", text, html } satisfies EmailMessage;
}

export function verificationEmail(input: { to: string; name: string; link: string }) {
  const text = `Hi ${input.name},\n\nConfirm this email address for your GeeksJA Hub account:\n${input.link}\n`;
  const html = shell(
    "Confirm your email",
    `<h1 style="margin:0;font-size:28px;line-height:1.15;">Confirm your email</h1>
     <p style="margin:12px 0 0;font-size:16px;color:#55576B;">Hi ${escapeHtml(input.name)}. Confirm this address so GeeksJA Hub knows it's yours.</p>
     ${button(input.link, "Confirm email")}`,
  );
  return { to: input.to, subject: "Confirm your email for GeeksJA Hub", text, html } satisfies EmailMessage;
}

export function activityEmail(input: { to: string; title: string; body: string; link: string }) {
  const text = `${input.title}\n\n${input.body}\n\nOpen it in GeeksJA Hub:\n${input.link}\n`;
  const html = shell(
    input.title,
    `<h1 style="margin:0;font-size:28px;line-height:1.15;">${escapeHtml(input.title)}</h1>
     <p style="margin:12px 0 0;font-size:16px;color:#55576B;">${escapeHtml(input.body)}</p>
     ${button(input.link, "Open in GeeksJA Hub")}`,
    "GeeksJA Hub. You are receiving this because you follow this project. Turn email off in Notifications.",
  );
  return { to: input.to, subject: input.title, text, html } satisfies EmailMessage;
}

export function joinedWithoutProjectsEmail(input: { to: string; name: string; joiner: string }) {
  const text = `${input.joiner} joined GeeksJA Hub, and no projects are shared with them yet.\n\nShare a project from the hub when you're ready.\n`;
  const html = shell(
    `${input.joiner} joined`,
    `<h1 style="margin:0;font-size:28px;line-height:1.15;">${escapeHtml(input.joiner)} joined</h1>
     <p style="margin:12px 0 0;font-size:16px;color:#55576B;">They can sign in, and no projects are shared with them yet. Share a project from the hub when you're ready.</p>`,
  );
  return { to: input.to, subject: `${input.joiner} joined GeeksJA Hub`, text, html } satisfies EmailMessage;
}

export async function deliverEmail(gateway: EmailGateway, message: EmailMessage, sink?: EmailMessage[]) {
  sink?.push(message);
  if (!gateway.apiKey) {
    console.info(
      JSON.stringify({
        event: "email_logged",
        to: message.to,
        subject: message.subject,
        reason: "EMAIL_API_KEY is unset",
      }),
    );
    return { queued: false as const, logged: true as const };
  }
  const endpoint = `${gateway.apiUrl.replace(/\/$/, "")}/v1/email`;
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      authorization: `Bearer ${gateway.apiKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      to: message.to,
      subject: message.subject,
      text: message.text,
      html: message.html,
      from: gateway.from,
      fromName: gateway.fromName,
      replyTo: message.replyTo ?? gateway.from,
      metadata: { appId: "geeksja-hub" },
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    console.error(JSON.stringify({ event: "email_failed", status: response.status }));
    throw new Error("Email could not be queued.");
  }
  return { queued: true as const, logged: false as const };
}
