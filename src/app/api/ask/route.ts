import { createHash } from "node:crypto";
import { z } from "zod";

const question = z.object({
  name: z.string().trim().min(1).max(80).regex(/^[^\r\n]+$/),
  email: z.string().trim().email().max(254),
  question: z.string().trim().min(1).max(900),
  companyUrl: z.literal(""),
});

const attempts = new Map<string, number[]>();

function limited(ip: string) {
  const now = Date.now();
  const recent = (attempts.get(ip) || []).filter(t => now - t < 600000);
  if (recent.length >= 5) return true;
  if (attempts.size >= 2000) attempts.delete(attempts.keys().next().value!);
  attempts.set(ip, [...recent, now]);
  return false;
}

async function notifyCRM(token: string, email: string, text: string) {
  async function call(path: string, method: string, data: object) {
    const res = await fetch("https://api.attio.com/v2/" + path, {
      method, headers: {Authorization: "Bearer " + token, "Content-Type":"application/json"},
      body: JSON.stringify({data}), signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) throw Error("CRM unavailable");
    return (await res.json()).data;
  }
  const person = await call("objects/people/records?matching_attribute=email_addresses", "PUT",
    {values:{email_addresses:[email]}});
  await call("notes", "POST", {parent_object:"people",parent_record_id:person.id.record_id,
    title:"Founder sessions · Ask Thomas",format:"plaintext",content:text});
}

export async function POST(req: Request) {
  const fail = (status:number) => Response.json({sent:false},{status});
  if (req.headers.get("origin") !== new URL(req.url).origin ||
      req.headers.get("content-type") !== "application/json") return fail(403);
  const size = Number(req.headers.get("content-length"));
  if (!size || size > 8192) return fail(413);
  const result = question.safeParse(await req.json().catch(()=>null));
  if (!result.success) return fail(400);
  const {name,email,question:message} = result.data;
  const key = process.env.RESEND_API_KEY;
  const to = process.env.NOTIFICATION_EMAIL;
  if (!key || !to) return fail(503);
  if (limited(req.headers.get("x-real-ip") || "local")) return fail(429);
  const text = [name,email,"",message].join("\n");
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method:"POST",
      headers:{Authorization:"Bearer "+key,"Content-Type":"application/json",
        "Idempotency-Key":"ask-"+createHash("sha256").update(text).digest("hex")},
      body:JSON.stringify({from:"AI Native Club <"+(process.env.RESEND_FROM_EMAIL || "notifications@ainativeclub.com")+">",
        to:[to],reply_to:email,subject:"Founder sessions · Ask Thomas",text}),
      signal:AbortSignal.timeout(6000),
    });
    if (!res.ok || !(await res.json()).id) return fail(502);
  } catch { return fail(502); }
  if (process.env.ATTIO_API_KEY) {
    await notifyCRM(process.env.ATTIO_API_KEY,email,text)
      .catch(()=>console.warn("Ask Thomas CRM sync failed. Check notification inbox."));
  }
  return Response.json({sent:true});
}
