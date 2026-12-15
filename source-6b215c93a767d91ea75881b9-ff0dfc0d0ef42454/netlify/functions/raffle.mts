import { getDatabase } from "@netlify/database";
import type { Config, Context } from "@netlify/functions";
import { getUser } from "@netlify/identity";
import { drizzle } from "drizzle-orm/netlify-db";
import * as schema from "../../db/schema.ts";
import { raffle, RaffleError } from "../../db/raffle.ts";

export const config: Config = { path: "/api/raffle" };

const reply = (data: object, status = 200) => Response.json(data, {
  status,
  headers: { "Cache-Control": "no-store" },
});
const string = (value: unknown) => typeof value === "string" ? value.trim() : "";
const entryReference = (value: unknown) => {
  const reference = string(value).toUpperCase();
  if (!/^NZ-[A-F0-9]{16}$/.test(reference)) throw new RaffleError(400, "Enter a valid entry reference.");
  return reference;
};

export default async (request: Request, context: Context) => {
  const url = new URL(request.url);
  const preview = context.deploy.context === "deploy-preview";
  const live = context.deploy.context === "production" && context.deploy.published;
  const hostEmail = process.env.RAFFLE_HOST_EMAIL?.trim().toLowerCase();
  const accepting = preview || Boolean(live && hostEmail);
  const access = async () => {
    if (preview && context.user) return;
    if (!hostEmail) throw new RaffleError(403, "Host access is not available here.");
    const user = await getUser();
    if (!user) throw new RaffleError(401, "Sign in as the host to continue.");
    if (!user.confirmedAt || user.email?.toLowerCase() !== hostEmail) throw new RaffleError(403, "This confirmed account is not the raffle host.");
  };

  try {
    if (!preview && !live) return reply({ error: "This raffle is not available on this deployment." }, 403);
    const getService = () => raffle(drizzle({ client: getDatabase(), schema }), preview);
    if (request.method === "GET") {
      if (url.searchParams.has("host")) {
        await access();
        return reply({ entries: await getService().hostEntries() });
      }
      return reply({ ...await getService().state(), preview, accepting });
    }
    if (request.method !== "POST") return reply({ error: "Method not allowed." }, 405);
    const origin = request.headers.get("origin");
    if (origin && origin !== url.origin) return reply({ error: "Request origin is not allowed." }, 403);
    if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") return reply({ error: "Expected JSON." }, 415);
    const text = await request.text();
    if (text.length > 2048) return reply({ error: "Request is too large." }, 413);
    let body: Record<string, unknown>;
    try {
      body = JSON.parse(text);
      if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error();
    } catch {
      return reply({ error: "Invalid request." }, 400);
    }

    if (body.action === "reserve") {
      if (!accepting) throw new RaffleError(409, "Entries are not open. Do not send a payment.");
      const name = string(body.name);
      const handle = string(body.handle).replace(/^@/, "").toLowerCase();
      if (!name || name.length > 80 || !/^[a-z0-9._-]{2,40}$/.test(handle)) throw new RaffleError(400, "Enter a name and a valid Snapchat handle.");
      return reply({ ...await getService().reserve(name, handle), preview }, 201);
    }
    if (body.action === "lookup") return reply({ ...await getService().lookup(entryReference(body.reference)), preview });

    await access();
    const service = getService();
    switch (body.action) {
      case "approve": {
        const reference = entryReference(body.reference);
        const transfer = preview ? `demo-${reference}` : string(body.transfer).replace(/\s/g, "").toLowerCase();
        if (!/^[a-z0-9/_-]{4,128}$/i.test(transfer)) throw new RaffleError(400, "Enter the verified reference from the bank transaction.");
        return reply(await service.approve(reference, transfer));
      }
      case "cancel": return reply(await service.cancel(entryReference(body.reference)));
      case "spin": return reply(await service.spin());
      case "fill-preview": return reply(await service.fillPreview());
      case "reset-preview": return reply(await service.resetPreview());
      default: return reply({ error: "Unknown action." }, 400);
    }
  } catch (error) {
    if (error instanceof RaffleError) return reply({ error: error.message }, error.status);
    console.error("Raffle request failed.");
    return reply({ error: "The raffle is temporarily unavailable. Try again before sending payment." }, 503);
  }
};
